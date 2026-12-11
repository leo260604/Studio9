/**
 * Demo-Backend im Browser.
 *
 * Wird nur im Demo-Build (VITE_DEMO=true) geladen. Es bildet die REST-API von apps/api nach,
 * damit die Oberfläche ohne Server, Datenbank und Installation ausprobiert werden kann.
 * Die Fachlogik (Status-Workflow, Validierung, Rollenrechte, Feiertage, E-Mail-Betreffzeilen)
 * wird direkt aus apps/api importiert; Verfügbarkeit, Pufferzeiten und Konfliktprüfung sind
 * 1:1 aus den Services portiert. Daten liegen im localStorage des Browsers.
 *
 * Nicht enthalten: echte Datenbank-Constraints, Sitzungs-Sicherheit, E-Mail-Versand, M365.
 */
import { DateTime } from "luxon";
import { z } from "zod";
import {
  ACTIVE_STATUSES,
  allowedTargets,
  canTransition,
  EDITABLE_BY_REQUESTER,
  OPEN_STATUSES,
  STATUS_DEFINITIONS,
  statusLabel,
  type Actor,
  type StatusCode,
} from "../../../api/src/domain/statuses";
import { hasPermission, PERMISSIONS, ROLE_PERMISSIONS, type Permission, type RoleCode } from "../../../api/src/domain/roles";
import * as S from "../../../api/src/domain/schemas";
import { austrianHolidays } from "../../../api/src/services/holidays";
import { subjectFor, type TemplateKey } from "../../../api/src/mail/templates";

const ZONE = "Europe/Vienna";
const STORAGE_KEY = "studio9-demo-v1";
export const DEMO_PASSWORD = "Studio9-Demo!";
const LINK_BASE = "https://studio9.demo";

// ───────────────────────────── Datenmodell ─────────────────────────────

type Iso = string;
interface DUser { id: string; email: string; name: string; role: RoleCode; department: string | null; costCenter: string | null; isActive: boolean; authProvider: string; password: string; lastLoginAt: Iso | null; createdAt: Iso }
interface DService { id: string; key: string; name: string; description: string | null; category: "RECORDING" | "LIVE"; icon: string; isActive: boolean; sortOrder: number }
interface DDuration { id: string; key: string; label: string; minutes: number; isActive: boolean; sortOrder: number }
interface DRule { id: string; name: string; description: string | null; serviceId: string | null; category: "RECORDING" | "LIVE" | null; durationOptionId: string | null; includes: string[]; priceCents: number | null; priority: number; isActive: boolean }
interface DSettings { bufferMinutes: number; slotIntervalMinutes: number; minLeadHours: number; maxAdvanceDays: number; allowWeekends: boolean; requestHoldHours: number; reminderHoursBefore: number; contactEmail: string | null; infoText: string | null }
interface DWindow { id: string; weekday: number; startMinute: number; endMinute: number; validFrom: Iso | null; validUntil: Iso | null }
interface DBlocked { id: string; type: string; title: string; note: string | null; startsAt: Iso; endsAt: Iso; allDay: boolean; createdAt: Iso }
interface DBooking {
  id: string; bookingNumber: string; serviceId: string; durationOptionId: string; packageRuleId: string | null; packageName: string | null;
  statusCode: StatusCode; requesterId: string; requesterName: string; requesterEmail: string; title: string; description: string | null;
  costCenter: string; speakerCount: number | null; technicalRequirements: string | null; microphones: number | null; additionalSupport: string | null;
  specialRequests: string | null; startsAt: Iso; endsAt: Iso; bufferMinutes: number; blockedUntil: Iso; holdsSlot: boolean; holdExpiresAt: Iso | null;
  cancellationReason: string | null; version: number; createdAt: Iso; updatedAt: Iso;
}
interface DHistory { id: string; bookingId: string; action: string; fromStatus: string | null; toStatus: string | null; actorId: string | null; comment: string | null; changes: Record<string, unknown> | null; createdAt: Iso }
interface DOffer { id: string; bookingId: string; number: number; status: "SENT" | "ACCEPTED" | "DECLINED" | "SUPERSEDED"; items: { label: string; quantity: number; unitPriceCents: number }[]; totalCents: number; currency: string; validUntil: Iso | null; notes: string | null; confirmedCostCenter: string | null; respondedAt: Iso | null; createdAt: Iso }
interface DReschedule { id: string; bookingId: string; proposedStart: Iso; proposedEnd: Iso; reason: string | null; status: "PENDING" | "ACCEPTED" | "DECLINED" | "WITHDRAWN"; decisionNote: string | null; createdAt: Iso }
interface DNote { id: string; bookingId: string; authorId: string; body: string; createdAt: Iso }
interface DNotification { id: string; type: string; channel: "IN_APP" | "EMAIL"; userId: string | null; bookingId: string | null; recipient: string | null; subject: string; link: string | null; status: string; attempts: number; readAt: Iso | null; sentAt: Iso | null; createdAt: Iso }
interface DAudit { id: string; actorId: string | null; action: string; entityType: string; entityId: string | null; createdAt: Iso }

interface State {
  version: 1;
  sessionUserId: string | null;
  seq: number;
  users: DUser[];
  services: DService[];
  durations: DDuration[];
  rules: DRule[];
  studio: { id: string; slug: string; name: string; location: string | null; description: string | null; capacity: number | null; equipment: string[]; timezone: string };
  settings: DSettings;
  windows: DWindow[];
  blocked: DBlocked[];
  bookings: DBooking[];
  history: DHistory[];
  offers: DOffer[];
  reschedules: DReschedule[];
  notes: DNote[];
  notifications: DNotification[];
  audit: DAudit[];
  systemSettings: Record<string, unknown>;
}

const ROLES = [
  { code: "EMPLOYEE", name: "Mitarbeiter", description: "Eigene Buchungen erstellen, ansehen und verwalten" },
  { code: "STUDIO_ADMIN", name: "Studio-9-Administrator", description: "Alle Buchungen verwalten, Termine freigeben, Verfügbarkeiten und Angebote verwalten" },
  { code: "SYSTEM_ADMIN", name: "Systemadministrator", description: "Benutzerrollen und Systemeinstellungen verwalten" },
].map((r) => ({ ...r, id: `role-${r.code.toLowerCase()}` }));

const uuid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
const nowIso = () => new Date().toISOString();
const ms = (iso: Iso) => Date.parse(iso);

// ───────────────────────────── Fehler ─────────────────────────────

export class DemoHttpError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
const badRequest = (m: string, d?: unknown) => new DemoHttpError(400, "BAD_REQUEST", m, d);
const unauthorized = () => new DemoHttpError(401, "UNAUTHORIZED", "Bitte melde dich an.");
const forbidden = () => new DemoHttpError(403, "FORBIDDEN", "Dafür fehlen dir die Berechtigungen.");
const notFound = (m = "Nicht gefunden.") => new DemoHttpError(404, "NOT_FOUND", m);
const conflict = (m: string, code = "CONFLICT") => new DemoHttpError(409, code, m);
const unprocessable = (m: string, code = "UNPROCESSABLE") => new DemoHttpError(422, code, m);

function validate<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of result.error.issues) fieldErrors[issue.path.join(".") || "_"] ??= issue.message;
    throw badRequest("Bitte überprüfe deine Eingaben.", { fieldErrors });
  }
  return result.data;
}

// ───────────────────────────── Persistenz ─────────────────────────────

let state: State;
let memoryOnly = false;

function load(): State {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as State;
      if (parsed?.version === 1) return parsed;
    }
  } catch {
    memoryOnly = true;
  }
  return seed();
}

function save() {
  if (memoryOnly) return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    memoryOnly = true;
  }
}

export function resetDemo() {
  state = seed();
  save();
}

function db() {
  state ??= load();
  return state;
}

// ───────────────────────────── Seed ─────────────────────────────

function resolvePackage(rules: DRule[], input: { serviceId: string; category: string; durationOptionId: string }) {
  const candidates = rules.filter(
    (r) =>
      r.isActive &&
      (r.serviceId === null || r.serviceId === input.serviceId) &&
      (r.category === null || r.category === input.category) &&
      (r.durationOptionId === null || r.durationOptionId === input.durationOptionId),
  );
  const score = (r: DRule) => (r.serviceId ? 4 : 0) + (r.category ? 2 : 0) + (r.durationOptionId ? 1 : 0);
  candidates.sort((a, b) => score(b) - score(a) || b.priority - a.priority);
  return candidates[0] ?? null;
}

function seed(): State {
  const services: DService[] = (
    [
      ["video-recording", "Videoaufnahme", "Professionelle Videoproduktion mit Kamera-, Licht- und Tonsetup.", "RECORDING", "video"],
      ["interview", "Interviews", "Ein- oder Mehrpersonen-Interviews mit mehreren Kameraperspektiven.", "RECORDING", "mic"],
      ["management-statement", "Management-Statements", "Kurze Botschaften der Führungsebene, inkl. Teleprompter.", "RECORDING", "presentation"],
      ["training-video", "Schulungsvideos", "Lern- und Schulungsinhalte mit Bildschirm- und Präsentationsaufnahme.", "RECORDING", "graduation-cap"],
      ["explainer-video", "Erklärvideos", "Kompakte Erklärformate für Produkte, Prozesse und Tools.", "RECORDING", "lightbulb"],
      ["livestream", "Livestream", "Live-Übertragung in Teams, Stream oder weitere Plattformen.", "LIVE", "radio"],
      ["townhall", "Townhalls", "Unternehmensweite Veranstaltungen mit Live-Q&A.", "LIVE", "users"],
      ["webcast", "Webcasts", "Moderierte Webcasts mit Präsentationen und Gästen.", "LIVE", "cast"],
      ["live-event", "Live-Veranstaltungen", "Hybride Live-Formate mit Publikum vor Ort und online.", "LIVE", "sparkles"],
    ] as const
  ).map(([key, name, description, category, icon], i) => ({ id: uuid(), key, name, description, category, icon, isActive: true, sortOrder: i }));
  const durations: DDuration[] = (
    [
      ["H1", "1 Stunde", 60],
      ["H2", "2 Stunden", 120],
      ["H4", "4 Stunden", 240],
      ["FULL_DAY", "Ganzer Produktionstag", 480],
    ] as const
  ).map(([key, label, minutes], i) => ({ id: uuid(), key, label, minutes, isActive: true, sortOrder: i }));
  const dur = Object.fromEntries(durations.map((d) => [d.key, d]));
  const svc = Object.fromEntries(services.map((s) => [s.key, s]));
  const rule = (r: Partial<DRule> & { name: string }): DRule => ({
    id: uuid(), description: null, serviceId: null, category: null, durationOptionId: null, includes: [], priceCents: null, priority: 0, isActive: true, ...r,
  });
  const rules: DRule[] = [
    rule({ name: "Quick Shot", category: "RECORDING", durationOptionId: dur.H1.id, includes: ["1 Kamera", "Ansteckmikrofon", "Grundlicht", "Rohschnitt"], priceCents: 25000, description: "Kurze Aufnahme, ideal für Statements." }),
    rule({ name: "Studio Standard", category: "RECORDING", durationOptionId: dur.H2.id, includes: ["2 Kameras", "2 Mikrofone", "Lichtsetup", "Schnitt (1 Korrekturschleife)"], priceCents: 48000 }),
    rule({ name: "Studio Plus", category: "RECORDING", durationOptionId: dur.H4.id, includes: ["3 Kameras", "Teleprompter", "Lichtsetup", "Schnitt + Grafiken"], priceCents: 85000 }),
    rule({ name: "Production Day", category: "RECORDING", durationOptionId: dur.FULL_DAY.id, includes: ["Komplettes Studio", "Crew ganztägig", "Postproduktion nach Aufwand"], priceCents: 160000 }),
    rule({ name: "Live Basic", category: "LIVE", includes: ["Streaming-Setup", "1 Kamera", "Technik-Support während der Übertragung"], priceCents: 60000, description: "Gilt für Live-Formate bis 2 Stunden." }),
    rule({ name: "Live Professional", category: "LIVE", durationOptionId: dur.H4.id, includes: ["Multi-Kamera-Regie", "Bauchbinden & Grafiken", "Q&A-Moderation", "Aufzeichnung"], priceCents: 140000, priority: 1 }),
    rule({ name: "Live Event Day", category: "LIVE", durationOptionId: dur.FULL_DAY.id, includes: ["Vollständige Live-Regie", "Generalprobe", "Crew ganztägig", "Aufzeichnung & Highlights"], priceCents: 260000, priority: 1 }),
    rule({ name: "Management Express", serviceId: svc["management-statement"].id, durationOptionId: dur.H1.id, includes: ["Teleprompter", "Make-up-Ecke", "Schnitt am selben Tag"], priceCents: 30000, priority: 5 }),
  ];

  const created = nowIso();
  const user = (email: string, name: string, role: RoleCode, department: string, costCenter: string): DUser => ({
    id: uuid(), email, name, role, department, costCenter, isActive: true, authProvider: "LOCAL", password: DEMO_PASSWORD, lastLoginAt: null, createdAt: created,
  });
  const users = [
    user("mitarbeiter@studio9.local", "Anna Berger", "EMPLOYEE", "Digital Sales", "KST-4711"),
    user("markus.huber@studio9.local", "Markus Huber", "EMPLOYEE", "HR & Learning", "KST-2210"),
    user("studio@studio9.local", "Lena Studio-Team", "STUDIO_ADMIN", "Corporate Communications", "KST-1009"),
    user("admin@studio9.local", "Stefan System-Admin", "SYSTEM_ADMIN", "IT Operations", "KST-9000"),
  ];
  const byEmail = Object.fromEntries(users.map((u) => [u.email, u]));

  const blocked: DBlocked[] = [];
  const year = DateTime.now().setZone(ZONE).year;
  for (const y of [year, year + 1])
    for (const h of austrianHolidays(y)) {
      const start = DateTime.fromISO(h.date, { zone: ZONE }).startOf("day");
      blocked.push({ id: uuid(), type: "HOLIDAY", title: h.name, note: null, startsAt: start.toUTC().toISO()!, endsAt: start.plus({ days: 1 }).toUTC().toISO()!, allDay: true, createdAt: created });
    }

  const s: State = {
    version: 1,
    sessionUserId: null,
    seq: 0,
    users,
    services,
    durations,
    rules,
    studio: {
      id: uuid(),
      slug: "studio-9",
      name: "Studio 9",
      location: "Porsche Informatik, Gebäude 9 · 1. OG",
      description: "Professionelles Aufnahme- und Livestream-Studio für interne Kommunikation, Schulungen und Events.",
      capacity: 8,
      equipment: ["3 × 4K-Kameras", "Funk- und Ansteckmikrofone", "Teleprompter", "LED-Lichtsetup", "Greenscreen", "Streaming-Regie (Teams, Stream)"],
      timezone: ZONE,
    },
    settings: {
      bufferMinutes: 30, slotIntervalMinutes: 30, minLeadHours: 24, maxAdvanceDays: 180, allowWeekends: false, requestHoldHours: 72, reminderHoursBefore: 24,
      contactEmail: "studio9@studio9.local",
      infoText: "Bitte plane 15 Minuten vor Beginn für Ankunft und Mikrofon-Check ein. Das Studio-9-Team berät dich gerne zu Format, Ablauf und Technik.",
    },
    windows: [1, 2, 3, 4, 5].map((weekday) => ({ id: uuid(), weekday, startMinute: 8 * 60, endMinute: 18 * 60, validFrom: null, validUntil: null })),
    blocked,
    bookings: [],
    history: [],
    offers: [],
    reschedules: [],
    notes: [],
    notifications: [],
    audit: [],
    systemSettings: { "privacy.retentionMonths": 24, "platform.announcement": "Demo-Modus: Alle Daten liegen nur in deinem Browser. Probiere alles aus, es kann nichts kaputtgehen." },
  };

  // Beispielbuchungen auf den nächsten Werktagen (ohne Feiertage)
  const holidayDates = new Set(blocked.map((b) => DateTime.fromISO(b.startsAt, { zone: ZONE }).toISODate()));
  let day = DateTime.now().setZone(ZONE).startOf("day").plus({ days: 2 });
  const workdays: DateTime[] = [];
  while (workdays.length < 15) {
    if (day.weekday <= 5 && !holidayDates.has(day.toISODate())) workdays.push(day);
    day = day.plus({ days: 1 });
  }
  const studioTeam = byEmail["studio@studio9.local"];
  const demo = [
    { user: "markus.huber@studio9.local", service: "training-video", dur: "H4", day: 0, hour: 9, status: "CONFIRMED", title: "Onboarding-Serie Teil 3: Tools & Prozesse" },
    { user: "mitarbeiter@studio9.local", service: "interview", dur: "H2", day: 1, hour: 13, status: "OFFERED", title: "Kundeninterview: Digitale Werkstatt" },
    { user: "markus.huber@studio9.local", service: "townhall", dur: "FULL_DAY", day: 3, hour: 9, status: "CONFIRMED", title: "Townhall Q1 – Strategie 2027" },
    { user: "mitarbeiter@studio9.local", service: "management-statement", dur: "H1", day: 5, hour: 10, status: "REQUESTED", title: "Statement der Geschäftsführung zum Jahresstart" },
    { user: "markus.huber@studio9.local", service: "livestream", dur: "H2", day: 6, hour: 14, status: "IN_REVIEW", title: "Live-Q&A: Neues Lernportal" },
    { user: "mitarbeiter@studio9.local", service: "explainer-video", dur: "H2", day: 8, hour: 9, status: "CONFIRMED", title: "Erklärvideo: Neues CRM-Dashboard" },
  ] as const;
  for (const d of demo) {
    const u = byEmail[d.user];
    const starts = workdays[d.day].set({ hour: d.hour });
    const ends = starts.plus({ minutes: dur[d.dur].minutes });
    const pkg = resolvePackage(rules, { serviceId: svc[d.service].id, category: svc[d.service].category, durationOptionId: dur[d.dur].id });
    const id = uuid();
    s.seq++;
    s.bookings.push({
      id, bookingNumber: `S9-${starts.year}-${String(s.seq).padStart(6, "0")}`, serviceId: svc[d.service].id, durationOptionId: dur[d.dur].id,
      packageRuleId: pkg?.id ?? null, packageName: pkg?.name ?? null, statusCode: d.status, requesterId: u.id, requesterName: u.name, requesterEmail: u.email,
      title: d.title, description: null, costCenter: u.costCenter ?? "KST-0000", speakerCount: 2, technicalRequirements: null, microphones: null,
      additionalSupport: null, specialRequests: null, startsAt: starts.toUTC().toISO()!, endsAt: ends.toUTC().toISO()!, bufferMinutes: 30,
      blockedUntil: ends.plus({ minutes: 30 }).toUTC().toISO()!, holdsSlot: true,
      holdExpiresAt: d.status === "REQUESTED" ? DateTime.now().plus({ hours: 72 }).toUTC().toISO()! : null,
      cancellationReason: null, version: 1, createdAt: created, updatedAt: created,
    });
    s.history.push({ id: uuid(), bookingId: id, action: "CREATED", fromStatus: null, toStatus: "REQUESTED", actorId: u.id, comment: "Buchungsanfrage gesendet.", changes: null, createdAt: created });
    if (d.status !== "REQUESTED")
      s.history.push({ id: uuid(), bookingId: id, action: "STATUS_CHANGED", fromStatus: "REQUESTED", toStatus: d.status, actorId: studioTeam.id, comment: null, changes: null, createdAt: created });
    if (d.status === "OFFERED" || d.status === "CONFIRMED")
      s.offers.push({
        id: uuid(), bookingId: id, number: 1, status: d.status === "OFFERED" ? "SENT" : "ACCEPTED",
        items: [{ label: "Studio-Paket inkl. Crew", quantity: 1, unitPriceCents: 48000 }, { label: "Schnitt & Postproduktion", quantity: 2, unitPriceCents: 9500 }],
        totalCents: 67000, currency: "EUR", validUntil: DateTime.now().plus({ days: 10 }).toUTC().toISO()!, notes: null,
        confirmedCostCenter: d.status === "CONFIRMED" ? u.costCenter : null, respondedAt: null, createdAt: created,
      });
  }
  return s;
}

// ───────────────────────────── Hilfsfunktionen ─────────────────────────────

type SessionUser = Pick<DUser, "id" | "email" | "name" | "role" | "department" | "costCenter" | "authProvider">;
const sessionUser = (u: DUser): SessionUser => ({ id: u.id, email: u.email, name: u.name, role: u.role, department: u.department, costCenter: u.costCenter, authProvider: u.authProvider });
const isAdmin = (u: SessionUser) => hasPermission(u.role, PERMISSIONS.BOOKING_MANAGE_ALL);
const statusRow = (code: string) => {
  const i = STATUS_DEFINITIONS.findIndex((s) => s.code === code);
  return { ...STATUS_DEFINITIONS[i], sortOrder: i };
};

function hydrate(b: DBooking) {
  const s = db();
  return {
    ...b,
    service: s.services.find((x) => x.id === b.serviceId)!,
    durationOption: s.durations.find((x) => x.id === b.durationOptionId)!,
    status: statusRow(b.statusCode),
    packageRule: s.rules.find((r) => r.id === b.packageRuleId) ?? null,
  };
}

function audit(actorId: string | null, action: string, entityType: string, entityId: string | null = null) {
  db().audit.unshift({ id: uuid(), actorId, action, entityType, entityId, createdAt: nowIso() });
}

function history(bookingId: string, action: string, actorId: string | null, extra: Partial<DHistory> = {}) {
  db().history.push({ id: uuid(), bookingId, action, fromStatus: null, toStatus: null, actorId, comment: null, changes: null, createdAt: nowIso(), ...extra });
}

const formatRange = (start: Iso, end: Iso) => {
  const s = DateTime.fromISO(start, { zone: ZONE }).setLocale("de-AT");
  const e = DateTime.fromISO(end, { zone: ZONE }).setLocale("de-AT");
  return `${s.toFormat("cccc, dd.MM.yyyy")} · ${s.toFormat("HH:mm")}–${e.toFormat("HH:mm")} Uhr`;
};

/** Outbox wie im Backend: In-App-Benachrichtigung + (simulierte) E-Mail je Empfänger. */
function notify(type: TemplateKey, b: DBooking, extra: { audience?: "requester" | "admins" | "both"; message?: string; reason?: string; offerTotal?: string } = {}) {
  const s = db();
  const adminTypes: TemplateKey[] = ["BOOKING_REQUEST_RECEIVED_ADMIN", "RESCHEDULE_REQUESTED_ADMIN"];
  const audience = extra.audience ?? (adminTypes.includes(type) ? "admins" : "requester");
  const recipients: { userId: string; email: string; name: string; admin: boolean }[] = [];
  if (audience !== "admins") recipients.push({ userId: b.requesterId, email: b.requesterEmail, name: b.requesterName, admin: false });
  if (audience !== "requester")
    for (const a of s.users.filter((u) => u.isActive && u.role === "STUDIO_ADMIN" && u.id !== b.requesterId))
      recipients.push({ userId: a.id, email: a.email, name: a.name, admin: true });
  const disabled = (s.systemSettings["notifications.email.disabledTypes"] as string[] | undefined) ?? [];
  const service = s.services.find((x) => x.id === b.serviceId)!;
  for (const r of recipients) {
    const link = `${LINK_BASE}${r.admin ? "/admin/buchungen/" : "/buchungen/"}${b.id}`;
    const subject = subjectFor(type, {
      appUrl: LINK_BASE, recipientName: r.name, bookingNumber: b.bookingNumber, title: b.title, serviceName: service.name,
      when: formatRange(b.startsAt, b.endsAt), statusLabel: statusLabel(b.statusCode), requesterName: b.requesterName, link, ...extra,
    });
    const base = { type, userId: r.userId, bookingId: b.id, subject, link, attempts: 0, createdAt: nowIso() };
    s.notifications.unshift({ ...base, id: uuid(), channel: "IN_APP", recipient: null, status: "SENT", readAt: null, sentAt: nowIso() });
    const enabled = !disabled.includes(type);
    s.notifications.unshift({ ...base, id: uuid(), channel: "EMAIL", recipient: r.email, status: enabled ? "SENT" : "SKIPPED", attempts: enabled ? 1 : 0, readAt: null, sentAt: enabled ? nowIso() : null });
  }
}

function releaseExpiredHolds() {
  const s = db();
  const now = Date.now();
  for (const b of s.bookings) {
    if (b.statusCode === "REQUESTED" && b.holdsSlot && b.holdExpiresAt && ms(b.holdExpiresAt) <= now) {
      b.holdsSlot = false;
      history(b.id, "HOLD_EXPIRED", null, { comment: "Reservierungsfrist abgelaufen – Zeitslot freigegeben." });
    }
  }
}

// ───────────────────────────── Verfügbarkeit (portiert) ─────────────────────────────

interface Busy { id: string; kind: "booking" | "blocked"; start: number; end: number; blockedUntil: number; label: string; mine: boolean; statusCode?: string; blockedType?: string; bookingNumber?: string }
const overlaps = (aS: number, aE: number, bS: number, bE: number) => aS < bE && bS < aE;

function loadBusy(from: number, to: number, opts: { viewerId?: string; isAdmin?: boolean; excludeBookingId?: string } = {}): Busy[] {
  const s = db();
  const now = Date.now();
  const bookings = s.bookings
    .filter((b) => b.holdsSlot && (!b.holdExpiresAt || ms(b.holdExpiresAt) > now) && ms(b.startsAt) < to && ms(b.blockedUntil) > from && b.id !== opts.excludeBookingId)
    .sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
  return [
    ...bookings.map<Busy>((b) => {
      const mine = !!opts.viewerId && b.requesterId === opts.viewerId;
      const visible = mine || opts.isAdmin;
      return {
        id: b.id, kind: "booking", start: ms(b.startsAt), end: ms(b.endsAt), blockedUntil: ms(b.blockedUntil), label: visible ? b.title : "Belegt", mine,
        statusCode: visible ? b.statusCode : undefined, bookingNumber: visible ? b.bookingNumber : undefined,
      };
    }),
    ...s.blocked
      .filter((b) => ms(b.startsAt) < to && ms(b.endsAt) > from)
      .map<Busy>((b) => ({ id: b.id, kind: "blocked", start: ms(b.startsAt), end: ms(b.endsAt), blockedUntil: ms(b.endsAt), label: b.title, mine: false, blockedType: b.type })),
  ];
}

function isCandidateFree(start: number, end: number, bufferMinutes: number, busy: Busy[]) {
  const endWithBuffer = end + bufferMinutes * 60_000;
  for (const b of busy) {
    if (b.kind === "blocked" && overlaps(start, end, b.start, b.end)) return { free: false, reason: "blocked" as const };
    if (b.kind === "booking" && overlaps(start, endWithBuffer, b.start, b.blockedUntil)) return { free: false, reason: "booked" as const };
  }
  return { free: true as const };
}

function windowsForDay(day: DateTime) {
  const date = day.toISODate()!;
  return db()
    .windows.filter((r) => r.weekday === day.weekday)
    .filter((r) => (!r.validFrom || r.validFrom.slice(0, 10) <= date) && (!r.validUntil || r.validUntil.slice(0, 10) >= date))
    .sort((a, b) => a.startMinute - b.startMinute)
    .map((r) => ({ start: day.set({ hour: Math.floor(r.startMinute / 60), minute: r.startMinute % 60 }).toMillis(), end: day.startOf("day").plus({ minutes: r.endMinute }).toMillis() }));
}

const iso = (t: number) => new Date(t).toISOString();
const busyJson = (b: Busy) => ({ ...b, start: iso(b.start), end: iso(b.end), blockedUntil: iso(b.blockedUntil) });

function computeAvailability(params: { from: string; to: string; durationMinutes: number; viewerId?: string; isAdmin?: boolean; excludeBookingId?: string }) {
  const s = db().settings;
  const now = Date.now();
  const fromDay = DateTime.fromISO(params.from, { zone: ZONE }).startOf("day");
  const toDay = DateTime.fromISO(params.to, { zone: ZONE }).startOf("day");
  if (!fromDay.isValid || !toDay.isValid || toDay < fromDay) throw unprocessable("Ungültiger Zeitraum.");
  if (toDay.diff(fromDay, "days").days > 62) throw unprocessable("Der Zeitraum darf höchstens 62 Tage umfassen.");
  const busy = loadBusy(fromDay.toMillis() - 86400_000, toDay.plus({ days: 2 }).toMillis(), params);
  const earliest = now + s.minLeadHours * 3600_000;
  const todayLocal = DateTime.fromMillis(now, { zone: ZONE }).startOf("day");
  const latestDay = todayLocal.plus({ days: s.maxAdvanceDays });
  const days = [];
  for (let day = fromDay; day <= toDay; day = day.plus({ days: 1 })) {
    const dayStart = day.toMillis();
    const dayEnd = day.plus({ days: 1 }).toMillis();
    const dayBusy = busy.filter((b) => overlaps(b.start, b.end, dayStart, dayEnd)).map(busyJson);
    const base = { date: day.toISODate()!, weekday: day.weekday, isOpen: false, windows: [] as { start: string; end: string }[], slots: [] as unknown[], busy: dayBusy, freeSlotCount: 0 };
    if (day.weekday >= 6 && !s.allowWeekends) { days.push({ ...base, closedReason: "weekend" }); continue; }
    if (day < todayLocal) { days.push({ ...base, closedReason: "past" }); continue; }
    if (day > latestDay) { days.push({ ...base, closedReason: "too_far" }); continue; }
    const windows = windowsForDay(day);
    if (windows.length === 0) { days.push({ ...base, closedReason: "no_hours" }); continue; }
    const slots: { start: string; end: string; available: boolean; reason?: string; _available: boolean }[] = [];
    for (const w of windows) {
      for (let t = w.start; t + params.durationMinutes * 60_000 <= w.end; t += s.slotIntervalMinutes * 60_000) {
        const end = t + params.durationMinutes * 60_000;
        const slot = { start: iso(t), end: iso(end) };
        if (t < now) { slots.push({ ...slot, available: false, reason: "past", _available: false }); continue; }
        if (t < earliest) { slots.push({ ...slot, available: false, reason: "lead_time", _available: false }); continue; }
        const check = isCandidateFree(t, end, s.bufferMinutes, busy);
        slots.push(check.free ? { ...slot, available: true, _available: true } : { ...slot, available: false, reason: check.reason, _available: false });
      }
    }
    const fullyBlocked = windows.every((w) => busy.some((b) => b.kind === "blocked" && b.start <= w.start && b.end >= w.end));
    days.push({
      ...base,
      isOpen: !fullyBlocked,
      closedReason: fullyBlocked ? "blocked" : undefined,
      windows: windows.map((w) => ({ start: iso(w.start), end: iso(w.end) })),
      slots: slots.map(({ _available, ...x }) => x),
      freeSlotCount: slots.filter((x) => x._available).length,
    });
  }
  return days;
}

function assertSlotBookable(startIso: Iso, durationMinutes: number, opts: { excludeBookingId?: string; privileged?: boolean; now?: number } = {}) {
  const s = db().settings;
  const now = opts.now ?? Date.now();
  const start = ms(startIso);
  const end = start + durationMinutes * 60_000;
  const local = DateTime.fromMillis(start, { zone: ZONE });
  if (start < now) throw unprocessable("Der Termin liegt in der Vergangenheit.", "SLOT_IN_PAST");
  if (!opts.privileged) {
    if (start < now + s.minLeadHours * 3600_000) throw unprocessable(`Buchungen sind mindestens ${s.minLeadHours} Stunden im Voraus möglich.`, "SLOT_LEAD_TIME");
    if (local.startOf("day") > DateTime.fromMillis(now, { zone: ZONE }).startOf("day").plus({ days: s.maxAdvanceDays }))
      throw unprocessable(`Buchungen sind höchstens ${s.maxAdvanceDays} Tage im Voraus möglich.`, "SLOT_TOO_FAR");
    if (local.weekday >= 6 && !s.allowWeekends) throw unprocessable("Am Wochenende sind keine Buchungen möglich.", "SLOT_WEEKEND");
    if (!windowsForDay(local.startOf("day")).some((w) => w.start <= start && w.end >= end))
      throw unprocessable("Der Termin liegt außerhalb der Öffnungszeiten.", "SLOT_OUTSIDE_HOURS");
  }
  const check = isCandidateFree(start, end, s.bufferMinutes, loadBusy(start - 86400_000, end + 86400_000, { excludeBookingId: opts.excludeBookingId }));
  if (!check.free)
    throw check.reason === "blocked"
      ? unprocessable("In diesem Zeitraum ist das Studio gesperrt.", "SLOT_BLOCKED")
      : conflict("Dieser Zeitraum ist bereits belegt. Bitte wähle einen anderen Termin.", "SLOT_TAKEN");
  return { end: iso(end) };
}

// ───────────────────────────── Buchungslogik (portiert) ─────────────────────────────

function loadCatalog(serviceId: string, durationOptionId: string) {
  const s = db();
  const service = s.services.find((x) => x.id === serviceId);
  const duration = s.durations.find((x) => x.id === durationOptionId);
  if (!service || !service.isActive) throw unprocessable("Der gewählte Service ist nicht verfügbar.", "INVALID_SERVICE");
  if (!duration || !duration.isActive) throw unprocessable("Die gewählte Dauer ist nicht verfügbar.", "INVALID_DURATION");
  return { service, duration, pkg: resolvePackage(s.rules, { serviceId: service.id, category: service.category, durationOptionId: duration.id }) };
}

function loadOwned(user: SessionUser, id: string) {
  const b = db().bookings.find((x) => x.id === id);
  if (!b || (!isAdmin(user) && b.requesterId !== user.id)) throw notFound("Buchung nicht gefunden.");
  return b;
}

function createBooking(user: SessionUser, input: z.infer<typeof S.createBookingSchema>) {
  const s = db();
  releaseExpiredHolds();
  const { service, duration, pkg } = loadCatalog(input.serviceId, input.durationOptionId);
  const startsAt = new Date(input.startsAt).toISOString();
  const { end } = assertSlotBookable(startsAt, duration.minutes);
  const hold = s.settings.requestHoldHours;
  s.seq++;
  const b: DBooking = {
    id: uuid(), bookingNumber: `S9-${DateTime.fromISO(startsAt).year}-${String(s.seq).padStart(6, "0")}`, serviceId: service.id, durationOptionId: duration.id,
    packageRuleId: pkg?.id ?? null, packageName: pkg?.name ?? null, statusCode: "REQUESTED", requesterId: user.id, requesterName: input.requesterName,
    requesterEmail: input.requesterEmail, title: input.title, description: input.description ?? null, costCenter: input.costCenter,
    speakerCount: input.speakerCount ?? null, technicalRequirements: input.technicalRequirements ?? null, microphones: input.microphones ?? null,
    additionalSupport: input.additionalSupport ?? null, specialRequests: input.specialRequests ?? null, startsAt, endsAt: end,
    bufferMinutes: s.settings.bufferMinutes, blockedUntil: iso(ms(end) + s.settings.bufferMinutes * 60_000), holdsSlot: hold > 0,
    holdExpiresAt: hold > 0 ? iso(Date.now() + hold * 3600_000) : null, cancellationReason: null, version: 1, createdAt: nowIso(), updatedAt: nowIso(),
  };
  s.bookings.push(b);
  history(b.id, "CREATED", user.id, { toStatus: "REQUESTED", comment: "Buchungsanfrage gesendet." });
  notify("BOOKING_REQUESTED", b);
  notify("BOOKING_REQUEST_RECEIVED_ADMIN", b);
  audit(user.id, "booking.create", "booking", b.id);
  return hydrate(b);
}

function getBookingDetail(user: SessionUser, id: string) {
  const s = db();
  const admin = isAdmin(user);
  const b = s.bookings.find((x) => x.id === id);
  if (!b || (!admin && b.requesterId !== user.id)) throw notFound("Buchung nicht gefunden.");
  const own = b.requesterId === user.id;
  const actor: Actor = admin ? "admin" : "requester";
  const reschedules = s.reschedules.filter((r) => r.bookingId === id).sort((a, c) => ms(c.createdAt) - ms(a.createdAt));
  const pending = reschedules.find((r) => r.status === "PENDING");
  const userName = (uid: string | null) => s.users.find((u) => u.id === uid)?.name ?? "System";
  const h = hydrate(b);
  return {
    ...h,
    history: s.history.filter((x) => x.bookingId === id).map((x) => ({ ...x, actorName: x.actorId ? userName(x.actorId) : "System" })),
    offers: s.offers.filter((o) => o.bookingId === id).sort((a, c) => c.number - a.number),
    rescheduleRequests: reschedules,
    notes: admin
      ? s.notes.filter((n) => n.bookingId === id).sort((a, c) => ms(c.createdAt) - ms(a.createdAt)).map((n) => ({ ...n, author: { name: userName(n.authorId) } }))
      : undefined,
    allowedTransitions: admin ? allowedTargets(b.statusCode, "admin").filter((t) => t !== "OFFERED") : [],
    permissions: {
      canEdit: admin ? !h.status.isTerminal : own && EDITABLE_BY_REQUESTER.includes(b.statusCode),
      canCancel: canTransition(b.statusCode, "CANCELLED", actor) && (admin || own),
      canRequestReschedule: own && ["OFFERED", "APPROVAL_PENDING", "CONFIRMED"].includes(b.statusCode) && !pending && ms(b.startsAt) > Date.now(),
      canRespondOffer: own && b.statusCode === "OFFERED",
      canManage: admin,
      isActive: ACTIVE_STATUSES.includes(b.statusCode),
    },
  };
}

function listBookings(user: SessionUser, q: z.infer<typeof S.listQuerySchema>, all = false) {
  if (all && !isAdmin(user)) throw forbidden();
  const s = db();
  const now = Date.now();
  let items = s.bookings.filter((b) => all || b.requesterId === user.id);
  const inStatus = (b: DBooking, list: string[]) => list.includes(b.statusCode);
  if (q.scope === "upcoming") items = items.filter((b) => ms(b.startsAt) >= now && inStatus(b, ["CONFIRMED", "APPROVAL_PENDING", "OFFERED", "IN_REVIEW", "REQUESTED"]));
  if (q.scope === "past") items = items.filter((b) => ms(b.endsAt) < now && inStatus(b, ["CONFIRMED", "COMPLETED"]));
  if (q.scope === "open") items = items.filter((b) => inStatus(b, OPEN_STATUSES));
  if (q.scope === "cancelled") items = items.filter((b) => inStatus(b, ["CANCELLED", "REJECTED"]));
  if (q.status) items = items.filter((b) => inStatus(b, q.status!.split(",")));
  if (q.serviceId) items = items.filter((b) => b.serviceId === q.serviceId);
  if (q.from) items = items.filter((b) => ms(b.startsAt) >= DateTime.fromISO(q.from!, { zone: ZONE }).startOf("day").toMillis());
  if (q.to) items = items.filter((b) => ms(b.startsAt) < DateTime.fromISO(q.to!, { zone: ZONE }).plus({ days: 1 }).startOf("day").toMillis());
  if (q.q) {
    const needle = q.q.toLowerCase();
    const fields = (b: DBooking) => [b.title, b.bookingNumber, b.costCenter, ...(all ? [b.requesterName, b.requesterEmail] : [])];
    items = items.filter((b) => fields(b).some((f) => f.toLowerCase().includes(needle)));
  }
  const desc = q.scope === "past" || q.scope === "cancelled";
  items.sort((a, b) => (desc ? ms(b.startsAt) - ms(a.startsAt) : ms(a.startsAt) - ms(b.startsAt)));
  const total = items.length;
  const page = items.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
  return {
    items: page.map((b) => ({ ...hydrate(b), hasPendingReschedule: s.reschedules.some((r) => r.bookingId === b.id && r.status === "PENDING") })),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

function updateBooking(user: SessionUser, id: string, input: z.infer<typeof S.updateBookingSchema>) {
  const s = db();
  const admin = isAdmin(user);
  const current = loadOwned(user, id);
  if (current.version !== input.version) throw conflict("Die Buchung wurde zwischenzeitlich geändert. Bitte lade die Seite neu.", "VERSION_CONFLICT");
  if (statusRow(current.statusCode).isTerminal) throw unprocessable("Abgeschlossene, abgelehnte oder stornierte Buchungen können nicht bearbeitet werden.", "NOT_EDITABLE");
  if (!admin && !EDITABLE_BY_REQUESTER.includes(current.statusCode))
    throw unprocessable("Diese Buchung kann nicht mehr direkt bearbeitet werden. Bitte beantrage eine Terminänderung.", "NOT_EDITABLE");
  const { service, duration, pkg } = loadCatalog(input.serviceId ?? current.serviceId, input.durationOptionId ?? current.durationOptionId);
  const startsAt = input.startsAt ? new Date(input.startsAt).toISOString() : current.startsAt;
  const newEnd = iso(ms(startsAt) + duration.minutes * 60_000);
  const timeChanged = ms(startsAt) !== ms(current.startsAt) || ms(newEnd) !== ms(current.endsAt);
  if (timeChanged) assertSlotBookable(startsAt, duration.minutes, { excludeBookingId: id, privileged: admin });
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  const fields = ["requesterName", "requesterEmail", "title", "description", "costCenter", "speakerCount", "technicalRequirements", "microphones", "additionalSupport", "specialRequests"] as const;
  const rec = current as unknown as Record<string, unknown>;
  for (const f of fields) {
    if (f in input && input[f] !== rec[f]) {
      changes[f] = { from: rec[f], to: input[f] ?? null };
      rec[f] = input[f] ?? null;
    }
  }
  if (timeChanged) changes.termin = { from: current.startsAt, to: startsAt };
  if (service.id !== current.serviceId) changes.service = { from: s.services.find((x) => x.id === current.serviceId)?.name, to: service.name };
  if (duration.id !== current.durationOptionId) changes.dauer = { from: s.durations.find((x) => x.id === current.durationOptionId)?.label, to: duration.label };
  Object.assign(current, {
    serviceId: service.id, durationOptionId: duration.id, packageRuleId: pkg?.id ?? null, packageName: pkg?.name ?? null, startsAt, endsAt: newEnd,
    blockedUntil: iso(ms(newEnd) + current.bufferMinutes * 60_000), version: current.version + 1, updatedAt: nowIso(),
  });
  if (timeChanged && current.statusCode === "REQUESTED" && s.settings.requestHoldHours > 0) {
    current.holdsSlot = true;
    current.holdExpiresAt = iso(Date.now() + s.settings.requestHoldHours * 3600_000);
  }
  history(id, timeChanged ? "RESCHEDULED" : "UPDATED", user.id, { changes, comment: timeChanged ? "Termin geändert." : "Angaben aktualisiert." });
  if (timeChanged) notify("BOOKING_RESCHEDULED", current, { audience: admin && current.requesterId !== user.id ? "requester" : "admins" });
  audit(user.id, "booking.update", "booking", id);
  return hydrate(current);
}

const NOTIFY_ON_STATUS: Partial<Record<StatusCode, TemplateKey>> = {
  CONFIRMED: "BOOKING_CONFIRMED", REJECTED: "BOOKING_REJECTED", CANCELLED: "BOOKING_CANCELLED", IN_REVIEW: "STATUS_CHANGED", APPROVAL_PENDING: "STATUS_CHANGED", COMPLETED: "STATUS_CHANGED",
};

function ensureSlotHeld(b: DBooking) {
  const stillHeld = b.holdsSlot && (!b.holdExpiresAt || ms(b.holdExpiresAt) > Date.now());
  if (!stillHeld)
    assertSlotBookable(b.startsAt, (ms(b.endsAt) - ms(b.startsAt)) / 60_000, { excludeBookingId: b.id, privileged: true, now: Math.min(Date.now(), ms(b.startsAt)) });
  return { holdsSlot: true, holdExpiresAt: null };
}

function changeStatus(user: SessionUser, id: string, to: StatusCode, comment?: string) {
  const s = db();
  const admin = isAdmin(user);
  const current = loadOwned(user, id);
  const actor: Actor = admin ? "admin" : "requester";
  if (!canTransition(current.statusCode, to, actor))
    throw unprocessable(`Statuswechsel von „${statusLabel(current.statusCode)}“ zu „${statusLabel(to)}“ ist nicht erlaubt.`, "INVALID_TRANSITION");
  if (to === "COMPLETED" && ms(current.startsAt) > Date.now()) throw unprocessable("Eine Buchung kann erst nach Produktionsbeginn abgeschlossen werden.", "NOT_STARTED");
  if (to === "CONFIRMED" && ms(current.startsAt) < Date.now()) throw unprocessable("Termine in der Vergangenheit können nicht mehr bestätigt werden.", "SLOT_IN_PAST");
  const from = current.statusCode;
  if (to === "CANCELLED" || to === "REJECTED") Object.assign(current, { holdsSlot: false, holdExpiresAt: null, cancellationReason: comment ?? null });
  else if (to !== "COMPLETED" && to !== "REQUESTED") Object.assign(current, ensureSlotHeld(current));
  Object.assign(current, { statusCode: to, version: current.version + 1, updatedAt: nowIso() });
  history(id, "STATUS_CHANGED", user.id, { fromStatus: from, toStatus: to, comment: comment ?? null });
  const type = NOTIFY_ON_STATUS[to];
  if (type) notify(type, current, { audience: to === "CANCELLED" ? (admin && current.requesterId !== user.id ? "requester" : "both") : "requester", reason: comment, message: comment });
  if (to === "CANCELLED" || to === "REJECTED") {
    s.reschedules.filter((r) => r.bookingId === id && r.status === "PENDING").forEach((r) => (r.status = "WITHDRAWN"));
    s.offers.filter((o) => o.bookingId === id && o.status === "SENT").forEach((o) => (o.status = "SUPERSEDED"));
  }
  audit(user.id, `booking.status.${to.toLowerCase()}`, "booking", id);
  return hydrate(current);
}

function createOffer(user: SessionUser, id: string, input: z.infer<typeof S.createOfferSchema>) {
  if (!isAdmin(user)) throw forbidden();
  const s = db();
  const current = loadOwned(user, id);
  if (!OPEN_STATUSES.includes(current.statusCode)) throw unprocessable("Für diese Buchung kann kein Angebot mehr erstellt werden.", "INVALID_TRANSITION");
  const slot = ensureSlotHeld(current);
  const mine = s.offers.filter((o) => o.bookingId === id);
  mine.filter((o) => o.status === "SENT" || o.status === "ACCEPTED").forEach((o) => (o.status = "SUPERSEDED"));
  const totalCents = Math.round(input.items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0));
  const offer: DOffer = {
    id: uuid(), bookingId: id, number: Math.max(0, ...mine.map((o) => o.number)) + 1, status: "SENT", items: input.items, totalCents, currency: "EUR",
    validUntil: input.validUntil ? new Date(input.validUntil).toISOString() : null, notes: input.notes ?? null, confirmedCostCenter: null, respondedAt: null, createdAt: nowIso(),
  };
  s.offers.push(offer);
  const from = current.statusCode;
  Object.assign(current, { statusCode: "OFFERED", version: current.version + 1, updatedAt: nowIso(), ...slot });
  history(id, "OFFER_CREATED", user.id, { fromStatus: from, toStatus: "OFFERED", comment: `Angebot #${offer.number} erstellt.` });
  notify("OFFER_CREATED", current, { offerTotal: new Intl.NumberFormat("de-AT", { style: "currency", currency: "EUR" }).format(totalCents / 100), message: input.notes });
  audit(user.id, "offer.create", "booking", id);
  return offer;
}

function respondToOffer(user: SessionUser, id: string, offerId: string, input: z.infer<typeof S.respondOfferSchema>) {
  const s = db();
  const current = s.bookings.find((b) => b.id === id);
  if (!current || current.requesterId !== user.id) throw notFound("Buchung nicht gefunden.");
  if (current.statusCode !== "OFFERED") throw unprocessable("Für diese Buchung liegt kein offenes Angebot vor.", "NO_OPEN_OFFER");
  const offer = s.offers.find((o) => o.id === offerId && o.bookingId === id && o.status === "SENT");
  if (!offer) throw notFound("Angebot nicht gefunden oder nicht mehr gültig.");
  if (offer.validUntil && ms(offer.validUntil) < Date.now()) throw unprocessable("Das Angebot ist abgelaufen.", "OFFER_EXPIRED");
  if (input.accept) {
    Object.assign(offer, { status: "ACCEPTED", respondedAt: nowIso(), confirmedCostCenter: input.costCenter });
    Object.assign(current, { statusCode: "APPROVAL_PENDING", costCenter: input.costCenter, version: current.version + 1, updatedAt: nowIso() });
    history(id, "OFFER_ACCEPTED", user.id, { fromStatus: "OFFERED", toStatus: "APPROVAL_PENDING", comment: `Angebot #${offer.number} und Kostenstelle ${input.costCenter} bestätigt.` });
    notify("STATUS_CHANGED", current, { audience: "admins", message: `Angebot #${offer.number} wurde angenommen – finale Freigabe erforderlich.` });
    audit(user.id, "offer.accept", "booking", id);
  } else {
    Object.assign(offer, { status: "DECLINED", respondedAt: nowIso() });
    Object.assign(current, { statusCode: "IN_REVIEW", version: current.version + 1, updatedAt: nowIso() });
    history(id, "OFFER_DECLINED", user.id, { fromStatus: "OFFERED", toStatus: "IN_REVIEW", comment: input.reason ?? `Angebot #${offer.number} abgelehnt.` });
    notify("STATUS_CHANGED", current, { audience: "admins", message: `Angebot #${offer.number} wurde abgelehnt. ${input.reason ?? ""}`.trim() });
    audit(user.id, "offer.decline", "booking", id);
  }
  return hydrate(current);
}

function requestReschedule(user: SessionUser, id: string, input: z.infer<typeof S.rescheduleSchema>) {
  const s = db();
  const current = s.bookings.find((b) => b.id === id);
  if (!current || current.requesterId !== user.id) throw notFound("Buchung nicht gefunden.");
  if (!["OFFERED", "APPROVAL_PENDING", "CONFIRMED"].includes(current.statusCode))
    throw unprocessable("Für diese Buchung kann keine Terminänderung beantragt werden. Offene Anfragen kannst du direkt bearbeiten.", "INVALID_TRANSITION");
  if (s.reschedules.some((r) => r.bookingId === id && r.status === "PENDING")) throw conflict("Es gibt bereits einen offenen Antrag auf Terminänderung.", "RESCHEDULE_PENDING");
  const start = new Date(input.startsAt).toISOString();
  const minutes = s.durations.find((d) => d.id === current.durationOptionId)!.minutes;
  const { end } = assertSlotBookable(start, minutes, { excludeBookingId: id });
  const req: DReschedule = { id: uuid(), bookingId: id, proposedStart: start, proposedEnd: end, reason: input.reason ?? null, status: "PENDING", decisionNote: null, createdAt: nowIso() };
  s.reschedules.push(req);
  history(id, "RESCHEDULE_REQUESTED", user.id, { comment: input.reason ?? "Terminänderung beantragt.", changes: { proposedStart: start } });
  notify("RESCHEDULE_REQUESTED_ADMIN", current, { message: input.reason });
  audit(user.id, "booking.reschedule.request", "booking", id);
  return req;
}

function decideReschedule(user: SessionUser, id: string, requestId: string, input: z.infer<typeof S.decideRescheduleSchema>) {
  if (!isAdmin(user)) throw forbidden();
  const s = db();
  const req = s.reschedules.find((r) => r.id === requestId && r.bookingId === id && r.status === "PENDING");
  if (!req) throw notFound("Antrag nicht gefunden oder bereits entschieden.");
  const current = s.bookings.find((b) => b.id === id)!;
  if (!input.accept) {
    Object.assign(req, { status: "DECLINED", decisionNote: input.note ?? null });
    history(id, "RESCHEDULE_DECIDED", user.id, { comment: `Terminänderung abgelehnt. ${input.note ?? ""}`.trim() });
    notify("STATUS_CHANGED", current, { message: `Deine beantragte Terminänderung wurde abgelehnt. ${input.note ?? ""}`.trim() });
    return hydrate(current);
  }
  assertSlotBookable(req.proposedStart, (ms(req.proposedEnd) - ms(req.proposedStart)) / 60_000, { excludeBookingId: id, privileged: true });
  Object.assign(req, { status: "ACCEPTED", decisionNote: input.note ?? null });
  const from = current.startsAt;
  Object.assign(current, {
    startsAt: req.proposedStart, endsAt: req.proposedEnd, blockedUntil: iso(ms(req.proposedEnd) + current.bufferMinutes * 60_000), version: current.version + 1, updatedAt: nowIso(),
  });
  history(id, "RESCHEDULED", user.id, { comment: `Terminänderung angenommen. ${input.note ?? ""}`.trim(), changes: { termin: { from, to: req.proposedStart } } });
  notify("BOOKING_RESCHEDULED", current, { message: input.note });
  audit(user.id, "booking.reschedule.accept", "booking", id);
  return hydrate(current);
}

// ───────────────────────────── Dashboards ─────────────────────────────

function employeeDashboard(user: SessionUser) {
  const s = db();
  const now = Date.now();
  const mine = s.bookings.filter((b) => b.requesterId === user.id);
  const upcoming = mine.filter((b) => ms(b.startsAt) >= now && ACTIVE_STATUSES.includes(b.statusCode)).sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
  const open = mine.filter((b) => OPEN_STATUSES.includes(b.statusCode)).sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  const reference = s.durations.find((d) => d.key === "H2") ?? s.durations[0];
  const today = DateTime.fromMillis(now, { zone: ZONE });
  const days = computeAvailability({ from: today.toISODate()!, to: today.plus({ days: 21 }).toISODate()!, durationMinutes: reference.minutes, viewerId: user.id });
  const free = days.filter((d) => d.freeSlotCount > 0);
  return {
    upcoming: upcoming.slice(0, 4).map(hydrate),
    openRequests: open.slice(0, 5).map(hydrate),
    openCount: open.length,
    availability: {
      durationLabel: reference.label,
      durationOptionId: reference.id,
      days: free.slice(0, 5).map((d) => ({ date: d.date, freeSlots: d.freeSlotCount, firstSlot: (d.slots as { start: string; available: boolean }[]).find((x) => x.available)!.start })),
      freeDaysNext3Weeks: free.length,
    },
    studio: { ...s.studio, infoText: s.settings.infoText, contactEmail: s.settings.contactEmail },
  };
}

function utilization(weeksBack: number, weeksAhead: number) {
  const s = db();
  const nowLocal = DateTime.now().setZone(ZONE);
  const startWeek = nowLocal.startOf("week").minus({ weeks: weeksBack });
  const endWeek = startWeek.plus({ weeks: weeksBack + weeksAhead });
  const bookings = s.bookings.filter((b) => b.holdsSlot && b.statusCode !== "CANCELLED" && b.statusCode !== "REJECTED");
  const weeks = [];
  for (let w = startWeek; w < endWeek; w = w.plus({ weeks: 1 })) {
    let capacity = 0;
    for (let d = 0; d < 7; d++) {
      const day = w.plus({ days: d });
      if (day.weekday >= 6 && !s.settings.allowWeekends) continue;
      for (const win of s.windows.filter((x) => x.weekday === day.weekday)) {
        const ws = day.set({ hour: Math.floor(win.startMinute / 60), minute: win.startMinute % 60 }).toMillis();
        const we = day.startOf("day").plus({ minutes: win.endMinute }).toMillis();
        let mins = (we - ws) / 60_000;
        for (const b of s.blocked) {
          const os = Math.max(ws, ms(b.startsAt));
          const oe = Math.min(we, ms(b.endsAt));
          if (oe > os) mins -= (oe - os) / 60_000;
        }
        capacity += Math.max(0, mins);
      }
    }
    const wEnd = w.plus({ weeks: 1 });
    const inWeek = bookings.filter((b) => ms(b.startsAt) >= w.toMillis() && ms(b.startsAt) < wEnd.toMillis());
    const minutes = (list: DBooking[]) => list.reduce((sum, b) => sum + (ms(b.endsAt) - ms(b.startsAt)) / 60_000, 0);
    const isFinal = (b: DBooking) => b.statusCode === "CONFIRMED" || b.statusCode === "COMPLETED";
    const confirmed = minutes(inWeek.filter(isFinal));
    const tentative = minutes(inWeek.filter((b) => !isFinal(b)));
    weeks.push({
      weekStart: w.toISODate(), label: `KW ${w.weekNumber}`, capacityMinutes: capacity, confirmedMinutes: confirmed, tentativeMinutes: tentative,
      utilization: capacity > 0 ? Math.min(1, (confirmed + tentative) / capacity) : 0, isCurrent: w.hasSame(nowLocal, "week"),
    });
  }
  return weeks;
}

function adminDashboard() {
  const s = db();
  const now = Date.now();
  const in14 = DateTime.now().setZone(ZONE).plus({ days: 14 }).toMillis();
  const openList = s.bookings.filter((b) => ["REQUESTED", "IN_REVIEW", "APPROVAL_PENDING"].includes(b.statusCode)).sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
  const upcoming = s.bookings.filter((b) => b.statusCode === "CONFIRMED" && ms(b.startsAt) >= now && ms(b.startsAt) < in14).sort((a, b) => ms(a.startsAt) - ms(b.startsAt));
  const util = utilization(4, 8);
  const byStatus = new Map<string, number>();
  for (const b of s.bookings) byStatus.set(b.statusCode, (byStatus.get(b.statusCode) ?? 0) + 1);
  return {
    kpis: {
      openRequests: openList.length,
      confirmedUpcoming: s.bookings.filter((b) => b.statusCode === "CONFIRMED" && ms(b.startsAt) >= now).length,
      productionsNext14Days: Math.min(upcoming.length, 10),
      pendingReschedules: s.reschedules.filter((r) => r.status === "PENDING").length,
      utilizationThisWeek: util.find((w) => w.isCurrent)?.utilization ?? 0,
    },
    openRequests: openList.slice(0, 8).map(hydrate),
    upcoming: upcoming.slice(0, 10).map(hydrate),
    utilization: util,
    byStatus: [...byStatus].map(([statusCode, count]) => ({ statusCode, count })),
  };
}

// ───────────────────────────── Router ─────────────────────────────

const passwordSchema = z.string().min(12, "Mindestens 12 Zeichen.").max(200).regex(/[A-Za-z]/, "Mindestens ein Buchstabe.").regex(/[0-9]/, "Mindestens eine Ziffer.");
const userJson = (u: DUser) => {
  const role = ROLES.find((r) => r.code === u.role)!;
  return { id: u.id, email: u.email, name: u.name, department: u.department, costCenter: u.costCenter, isActive: u.isActive, authProvider: u.authProvider, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt, role: { code: role.code, name: role.name } };
};

type Handler = (ctx: { user: SessionUser | null; params: Record<string, string>; query: Record<string, string>; body: unknown }) => unknown;
interface Route { method: string; pattern: RegExp; keys: string[]; permission?: Permission | "auth"; handler: Handler; status?: number }
const routes: Route[] = [];
function route(method: string, path: string, permission: Route["permission"], handler: Handler, status = 200) {
  const keys: string[] = [];
  const pattern = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)"))}$`);
  routes.push({ method, pattern, keys, permission, handler, status });
}
const me = (u: SessionUser | null) => u!;

// Auth
route("GET", "/auth/providers", undefined, () => ({ local: true, entraId: false }));
route("POST", "/auth/login", undefined, ({ body }) => {
  const input = validate(z.object({ email: z.string().trim().toLowerCase().email("Bitte gib eine gültige E-Mail-Adresse an."), password: z.string().min(1, "Bitte gib dein Passwort ein.") }), body);
  const u = db().users.find((x) => x.email === input.email);
  if (!u || u.password !== input.password || !u.isActive) throw new DemoHttpError(401, "INVALID_CREDENTIALS", "E-Mail-Adresse oder Passwort ist falsch.");
  u.lastLoginAt = nowIso();
  db().sessionUserId = u.id;
  audit(u.id, "auth.login", "user", u.id);
  return { user: { id: u.id, email: u.email, name: u.name, role: u.role } };
});
route("POST", "/auth/logout", undefined, () => {
  db().sessionUserId = null;
  return undefined;
}, 204);
route("GET", "/auth/me", "auth", ({ user }) => ({ user, permissions: ROLE_PERMISSIONS[me(user).role] ?? [] }));

// Katalog & Kalender
route("GET", "/catalog", "auth", () => {
  const s = db();
  const ann = s.systemSettings["platform.announcement"];
  return {
    services: s.services.filter((x) => x.isActive).sort((a, b) => a.sortOrder - b.sortOrder),
    durations: s.durations.filter((x) => x.isActive).sort((a, b) => a.sortOrder - b.sortOrder),
    statuses: STATUS_DEFINITIONS.map((x, i) => ({ ...x, sortOrder: i })),
    announcement: typeof ann === "string" && ann.trim() ? ann : null,
    studio: { id: s.studio.id, name: s.studio.name, timezone: s.studio.timezone, location: s.studio.location, settings: s.settings },
  };
});
route("GET", "/catalog/package", "auth", ({ query }) => {
  const s = db();
  if (!query.serviceId || !query.durationOptionId) throw badRequest("serviceId und durationOptionId sind erforderlich.");
  const service = s.services.find((x) => x.id === query.serviceId);
  if (!service) throw badRequest("Unbekannter Service.");
  return { package: resolvePackage(s.rules, { serviceId: service.id, category: service.category, durationOptionId: query.durationOptionId }) };
});
route("GET", "/calendar", "auth", ({ user, query }) => {
  const s = db();
  const q = validate(z.object({ from: z.string().date(), to: z.string().date(), durationOptionId: z.string().optional(), excludeBookingId: z.string().optional() }), query);
  let minutes = 60;
  if (q.durationOptionId) {
    const d = s.durations.find((x) => x.id === q.durationOptionId);
    if (!d) throw unprocessable("Unbekannte Dauer.");
    minutes = d.minutes;
  }
  const u = me(user);
  let excludeBookingId: string | undefined;
  if (q.excludeBookingId) {
    const b = s.bookings.find((x) => x.id === q.excludeBookingId);
    if (b && (b.requesterId === u.id || isAdmin(u))) excludeBookingId = b.id;
  }
  const days = computeAvailability({ from: q.from, to: q.to, durationMinutes: minutes, viewerId: u.id, isAdmin: isAdmin(u), excludeBookingId });
  return { timezone: ZONE, durationMinutes: minutes, bufferMinutes: s.settings.bufferMinutes, days };
});

// Eigene Buchungen
route("GET", "/bookings", PERMISSIONS.BOOKING_READ_OWN, ({ user, query }) => listBookings(me(user), validate(S.listQuerySchema, query)));
route("POST", "/bookings", PERMISSIONS.BOOKING_CREATE, ({ user, body }) => ({ booking: createBooking(me(user), validate(S.createBookingSchema, body)) }), 201);
route("GET", "/bookings/:id", PERMISSIONS.BOOKING_READ_OWN, ({ user, params }) => ({ booking: getBookingDetail(me(user), params.id) }));
route("PATCH", "/bookings/:id", PERMISSIONS.BOOKING_MANAGE_OWN, ({ user, params, body }) => ({ booking: updateBooking(me(user), params.id, validate(S.updateBookingSchema, body)) }));
route("POST", "/bookings/:id/cancel", PERMISSIONS.BOOKING_MANAGE_OWN, ({ user, params, body }) => ({
  booking: changeStatus(me(user), params.id, "CANCELLED", validate(S.cancelSchema, body ?? {}).reason),
}));
route("POST", "/bookings/:id/offers/:offerId/respond", PERMISSIONS.BOOKING_MANAGE_OWN, ({ user, params, body }) => ({
  booking: respondToOffer(me(user), params.id, params.offerId, validate(S.respondOfferSchema, body)),
}));
route("POST", "/bookings/:id/reschedule", PERMISSIONS.BOOKING_MANAGE_OWN, ({ user, params, body }) => ({ request: requestReschedule(me(user), params.id, validate(S.rescheduleSchema, body)) }), 201);

// Ich
route("GET", "/me/dashboard", "auth", ({ user }) => employeeDashboard(me(user)));
route("GET", "/me/notifications", "auth", ({ user }) => {
  const mine = db().notifications.filter((n) => n.userId === me(user).id && n.channel === "IN_APP");
  return { items: mine.slice(0, 30), unread: mine.filter((n) => !n.readAt).length };
});
route("POST", "/me/notifications/read-all", "auth", ({ user }) => {
  db().notifications.filter((n) => n.userId === me(user).id && !n.readAt).forEach((n) => (n.readAt = nowIso()));
}, 204);
route("POST", "/me/notifications/:id/read", "auth", ({ user, params }) => {
  const n = db().notifications.find((x) => x.id === params.id && x.userId === me(user).id);
  if (n) n.readAt = nowIso();
}, 204);

// Administration – Buchungen
route("GET", "/admin/dashboard", PERMISSIONS.BOOKING_READ_ALL, () => adminDashboard());
route("GET", "/admin/utilization", PERMISSIONS.BOOKING_READ_ALL, () => ({ weeks: utilization(8, 12) }));
route("GET", "/admin/bookings", PERMISSIONS.BOOKING_READ_ALL, ({ user, query }) => listBookings(me(user), validate(S.listQuerySchema, query), true));
route("GET", "/admin/bookings/:id", PERMISSIONS.BOOKING_READ_ALL, ({ user, params }) => ({ booking: getBookingDetail(me(user), params.id) }));
route("PATCH", "/admin/bookings/:id", PERMISSIONS.BOOKING_MANAGE_ALL, ({ user, params, body }) => ({ booking: updateBooking(me(user), params.id, validate(S.updateBookingSchema, body)) }));
route("POST", "/admin/bookings/:id/status", PERMISSIONS.BOOKING_MANAGE_ALL, ({ user, params, body }) => {
  const { status, comment } = validate(S.statusChangeSchema, body);
  return { booking: changeStatus(me(user), params.id, status, comment) };
});
route("POST", "/admin/bookings/:id/offers", PERMISSIONS.OFFER_MANAGE, ({ user, params, body }) => ({ offer: createOffer(me(user), params.id, validate(S.createOfferSchema, body)) }), 201);
route("POST", "/admin/bookings/:id/notes", PERMISSIONS.BOOKING_MANAGE_ALL, ({ user, params, body }) => {
  const { body: text } = validate(S.noteSchema, body);
  const u = me(user);
  if (!db().bookings.some((b) => b.id === params.id)) throw notFound("Buchung nicht gefunden.");
  const note: DNote = { id: uuid(), bookingId: params.id, authorId: u.id, body: text, createdAt: nowIso() };
  db().notes.push(note);
  audit(u.id, "booking.note.add", "booking", params.id);
  return { note: { ...note, author: { name: u.name } } };
}, 201);
route("POST", "/admin/bookings/:id/reschedule/:requestId/decide", PERMISSIONS.BOOKING_MANAGE_ALL, ({ user, params, body }) => ({
  booking: decideReschedule(me(user), params.id, params.requestId, validate(S.decideRescheduleSchema, body)),
}));

// Administration – Kalender
const settingsSchema = z.object({
  bufferMinutes: z.coerce.number().int().min(0).max(240),
  slotIntervalMinutes: z.union([z.literal(15), z.literal(30), z.literal(60)]),
  minLeadHours: z.coerce.number().int().min(0).max(720),
  maxAdvanceDays: z.coerce.number().int().min(1).max(730),
  allowWeekends: z.boolean(),
  requestHoldHours: z.coerce.number().int().min(0).max(720),
  reminderHoursBefore: z.coerce.number().int().min(1).max(336),
  contactEmail: z.string().trim().email().max(200).nullable().optional(),
  infoText: z.string().trim().max(2000).nullable().optional(),
});
route("GET", "/admin/settings", PERMISSIONS.CALENDAR_CONFIGURE, () => ({ studio: { ...db().studio, settings: db().settings }, settings: db().settings }));
route("PUT", "/admin/settings", PERMISSIONS.CALENDAR_CONFIGURE, ({ user, body }) => {
  Object.assign(db().settings, validate(settingsSchema, body));
  audit(me(user).id, "studio.settings.update", "studio", db().studio.id);
  return { settings: db().settings };
});
const sortedWindows = () => [...db().windows].sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);
route("GET", "/admin/availability", PERMISSIONS.CALENDAR_CONFIGURE, () => ({ windows: sortedWindows() }));
route("PUT", "/admin/availability", PERMISSIONS.CALENDAR_CONFIGURE, ({ user, body }) => {
  const windowSchema = z
    .object({ weekday: z.number().int().min(1).max(7), startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(1).max(1440) })
    .refine((w) => w.endMinute > w.startMinute, "Ende muss nach Beginn liegen.");
  const { windows } = validate(z.object({ windows: z.array(windowSchema).max(50) }), body);
  for (const day of [1, 2, 3, 4, 5, 6, 7]) {
    const w = windows.filter((x) => x.weekday === day).sort((a, b) => a.startMinute - b.startMinute);
    for (let i = 1; i < w.length; i++) if (w[i].startMinute < w[i - 1].endMinute) throw unprocessable("Zeitfenster eines Tages dürfen sich nicht überschneiden.");
  }
  db().windows = windows.map((w) => ({ ...w, id: uuid(), validFrom: null, validUntil: null }));
  audit(me(user).id, "studio.availability.update", "studio", db().studio.id);
  return { windows: sortedWindows() };
});
route("GET", "/admin/blocked-times", PERMISSIONS.CALENDAR_CONFIGURE, ({ query }) => {
  const from = query.from ? Date.parse(query.from) : Date.now() - 30 * 86400_000;
  return { blockedTimes: db().blocked.filter((b) => ms(b.endsAt) >= from).sort((a, b) => ms(a.startsAt) - ms(b.startsAt)).slice(0, 500) };
});
route("POST", "/admin/blocked-times", PERMISSIONS.CALENDAR_CONFIGURE, ({ user, body }) => {
  const input = validate(
    z
      .object({
        type: z.enum(["MAINTENANCE", "HOLIDAY", "CLOSURE", "INTERNAL"]),
        title: z.string().trim().min(2).max(120),
        note: z.string().trim().max(1000).optional(),
        startsAt: z.string().datetime({ offset: true }),
        endsAt: z.string().datetime({ offset: true }),
        allDay: z.boolean().default(false),
      })
      .refine((b) => new Date(b.endsAt) > new Date(b.startsAt), { message: "Ende muss nach Beginn liegen.", path: ["endsAt"] }),
    body,
  );
  const startsAt = new Date(input.startsAt).toISOString();
  const endsAt = new Date(input.endsAt).toISOString();
  const conflicts = db()
    .bookings.filter((b) => b.holdsSlot && ms(b.startsAt) < ms(endsAt) && ms(b.endsAt) > ms(startsAt))
    .map((b) => ({ id: b.id, bookingNumber: b.bookingNumber, title: b.title, startsAt: b.startsAt }));
  const blocked: DBlocked = { id: uuid(), type: input.type, title: input.title, note: input.note ?? null, startsAt, endsAt, allDay: input.allDay, createdAt: nowIso() };
  db().blocked.push(blocked);
  audit(me(user).id, "blocked_time.create", "blocked_time", blocked.id);
  return { blockedTime: blocked, conflicts };
}, 201);
route("DELETE", "/admin/blocked-times/:id", PERMISSIONS.CALENDAR_CONFIGURE, ({ user, params }) => {
  const s = db();
  if (!s.blocked.some((b) => b.id === params.id)) throw notFound("Sperrzeit nicht gefunden.");
  s.blocked = s.blocked.filter((b) => b.id !== params.id);
  audit(me(user).id, "blocked_time.delete", "blocked_time", params.id);
}, 204);
route("POST", "/admin/blocked-times/holidays", PERMISSIONS.CALENDAR_CONFIGURE, ({ user, body }) => {
  const { year } = validate(z.object({ year: z.coerce.number().int().min(2020).max(2100) }), body);
  const s = db();
  const holidays = austrianHolidays(year);
  let created = 0;
  for (const h of holidays) {
    const start = DateTime.fromISO(h.date, { zone: ZONE }).startOf("day");
    if (s.blocked.some((b) => b.type === "HOLIDAY" && ms(b.startsAt) === start.toMillis())) continue;
    s.blocked.push({ id: uuid(), type: "HOLIDAY", title: h.name, note: null, startsAt: start.toUTC().toISO()!, endsAt: start.plus({ days: 1 }).toUTC().toISO()!, allDay: true, createdAt: nowIso() });
    created++;
  }
  audit(me(user).id, "blocked_time.import_holidays", "studio", s.studio.id);
  return { created, total: holidays.length };
});
const ruleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  serviceId: z.string().uuid().nullable().optional(),
  category: z.enum(["RECORDING", "LIVE"]).nullable().optional(),
  durationOptionId: z.string().uuid().nullable().optional(),
  includes: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  priceCents: z.coerce.number().int().min(0).nullable().optional(),
  priority: z.coerce.number().int().min(-100).max(100).default(0),
  isActive: z.boolean().default(true),
});
const ruleJson = (r: DRule) => ({ ...r, service: db().services.find((x) => x.id === r.serviceId) ?? null, durationOption: db().durations.find((x) => x.id === r.durationOptionId) ?? null });
const normalizeRule = (input: z.infer<typeof ruleSchema>) => ({
  ...input, description: input.description ?? null, serviceId: input.serviceId ?? null, category: input.category ?? null, durationOptionId: input.durationOptionId ?? null, priceCents: input.priceCents ?? null,
});
route("GET", "/admin/package-rules", PERMISSIONS.CALENDAR_CONFIGURE, () => ({
  rules: [...db().rules].sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name)).map(ruleJson),
}));
route("POST", "/admin/package-rules", PERMISSIONS.CALENDAR_CONFIGURE, ({ user, body }) => {
  const rule: DRule = { id: uuid(), ...normalizeRule(validate(ruleSchema, body)) };
  db().rules.push(rule);
  audit(me(user).id, "package_rule.create", "package_rule", rule.id);
  return { rule: ruleJson(rule) };
}, 201);
route("PUT", "/admin/package-rules/:id", PERMISSIONS.CALENDAR_CONFIGURE, ({ user, params, body }) => {
  const rule = db().rules.find((r) => r.id === params.id);
  if (!rule) throw notFound("Regel nicht gefunden.");
  Object.assign(rule, normalizeRule(validate(ruleSchema, body)));
  audit(me(user).id, "package_rule.update", "package_rule", rule.id);
  return { rule: ruleJson(rule) };
});
route("DELETE", "/admin/package-rules/:id", PERMISSIONS.CALENDAR_CONFIGURE, ({ user, params }) => {
  const s = db();
  if (!s.rules.some((r) => r.id === params.id)) throw notFound("Regel nicht gefunden.");
  s.rules = s.rules.filter((r) => r.id !== params.id);
  audit(me(user).id, "package_rule.delete", "package_rule", params.id);
}, 204);

// System
route("GET", "/system/users", PERMISSIONS.USER_MANAGE, ({ query }) => {
  const q = (query.q ?? "").trim().toLowerCase();
  const users = db().users.filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.includes(q)).sort((a, b) => a.name.localeCompare(b.name));
  return { users: users.map(userJson), roles: [...ROLES].sort((a, b) => a.name.localeCompare(b.name)) };
});
route("POST", "/system/users", PERMISSIONS.USER_MANAGE, ({ user, body }) => {
  const input = validate(
    z.object({
      email: z.string().trim().toLowerCase().email(),
      name: z.string().trim().min(2).max(120),
      role: z.enum(["EMPLOYEE", "STUDIO_ADMIN", "SYSTEM_ADMIN"]),
      department: z.string().trim().max(120).optional(),
      costCenter: z.string().trim().max(20).optional(),
      password: passwordSchema,
    }),
    body,
  );
  if (db().users.some((u) => u.email === input.email)) throw conflict("Ein Benutzer mit dieser E-Mail-Adresse existiert bereits.", "EMAIL_TAKEN");
  const u: DUser = {
    id: uuid(), email: input.email, name: input.name, role: input.role, department: input.department ?? null, costCenter: input.costCenter ?? null,
    isActive: true, authProvider: "LOCAL", password: input.password, lastLoginAt: null, createdAt: nowIso(),
  };
  db().users.push(u);
  audit(me(user).id, "user.create", "user", u.id);
  return { user: userJson(u) };
}, 201);
route("PATCH", "/system/users/:id", PERMISSIONS.USER_MANAGE, ({ user, params, body }) => {
  const input = validate(
    z.object({
      name: z.string().trim().min(2).max(120).optional(),
      role: z.enum(["EMPLOYEE", "STUDIO_ADMIN", "SYSTEM_ADMIN"]).optional(),
      isActive: z.boolean().optional(),
      department: z.string().trim().max(120).nullable().optional(),
      costCenter: z.string().trim().max(20).nullable().optional(),
      password: passwordSchema.optional(),
    }),
    body,
  );
  const existing = db().users.find((u) => u.id === params.id);
  if (!existing) throw notFound("Benutzer nicht gefunden.");
  if (existing.id === me(user).id && ((input.role && input.role !== existing.role) || input.isActive === false))
    throw unprocessable("Du kannst deine eigene Rolle bzw. deinen eigenen Zugang nicht ändern.", "SELF_LOCKOUT");
  for (const [k, v] of Object.entries(input)) if (v !== undefined) (existing as unknown as Record<string, unknown>)[k] = v;
  audit(me(user).id, "user.update", "user", existing.id);
  return { user: userJson(existing) };
});
const SETTING_KEYS = {
  "notifications.email.disabledTypes": z.array(z.string()).max(20),
  "platform.announcement": z.string().max(500),
  "privacy.retentionMonths": z.number().int().min(1).max(120),
} as const;
route("GET", "/system/settings", PERMISSIONS.SYSTEM_CONFIGURE, () => ({
  settings: db().systemSettings,
  integrations: { entraIdSso: false, graph: false, outlookCalendar: false, teams: false, sharepoint: false, sharepointEmbedding: false },
}));
route("PUT", "/system/settings", PERMISSIONS.SYSTEM_CONFIGURE, ({ user, body }) => {
  const input = validate(z.record(z.string(), z.unknown()), body);
  for (const [key, value] of Object.entries(input)) {
    const schema = SETTING_KEYS[key as keyof typeof SETTING_KEYS];
    if (!schema) throw unprocessable(`Unbekannte Einstellung: ${key}`);
    db().systemSettings[key] = validate(schema, value);
  }
  audit(me(user).id, "system.settings.update", "system");
  return { settings: db().systemSettings };
});
route("GET", "/system/audit-logs", PERMISSIONS.AUDIT_READ, ({ query }) => {
  const page = Math.max(1, Number(query.page) || 1);
  const all = db().audit;
  const users = db().users;
  return {
    items: all.slice((page - 1) * 50, page * 50).map((a) => {
      const actor = users.find((u) => u.id === a.actorId);
      return { ...a, ip: "Demo", actor: actor ? { name: actor.name, email: actor.email } : null };
    }),
    total: all.length,
    page,
    pageSize: 50,
  };
});
route("GET", "/system/notifications", PERMISSIONS.SYSTEM_CONFIGURE, () => {
  const mails = db().notifications.filter((n) => n.channel === "EMAIL");
  const stats = new Map<string, number>();
  for (const m of mails) stats.set(m.status, (stats.get(m.status) ?? 0) + 1);
  return {
    items: mails.slice(0, 50).map((m) => ({ ...m, lastError: null })),
    stats: [...stats].map(([status, count]) => ({ status, count })),
  };
});
route("POST", "/system/test-mail", PERMISSIONS.SYSTEM_CONFIGURE, ({ user }) => ({ ok: true, to: me(user).email }));

// ───────────────────────────── Einstieg ─────────────────────────────

/** Bearbeitet eine API-Anfrage wie der echte Server und liefert Status + JSON. */
export async function demoRequest(method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
  await new Promise((r) => setTimeout(r, 60 + Math.random() * 120)); // realistische Latenz
  const s = db();
  const url = new URL(path, LINK_BASE);
  const query = Object.fromEntries(url.searchParams);
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = url.pathname.match(r.pattern);
    if (!m) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    const current = s.users.find((u) => u.id === s.sessionUserId && u.isActive);
    const user = current ? sessionUser(current) : null;
    try {
      if (r.permission) {
        if (!user) throw unauthorized();
        if (r.permission !== "auth" && !hasPermission(user.role, r.permission)) throw forbidden();
      }
      releaseExpiredHolds();
      const snapshot = method === "GET" ? null : JSON.stringify(s);
      try {
        const data = r.handler({ user, params, query, body });
        if (method !== "GET") save();
        return { status: r.status ?? 200, data: r.status === 204 ? undefined : data };
      } catch (err) {
        // Wie eine Datenbank-Transaktion: bei Fehlern wird nichts übernommen.
        if (snapshot) state = JSON.parse(snapshot) as State;
        throw err;
      }
    } catch (err) {
      if (err instanceof DemoHttpError) return { status: err.status, data: { error: { code: err.code, message: err.message, details: err.details } } };
      console.error("[Studio 9 Demo]", err);
      return { status: 500, data: { error: { code: "INTERNAL", message: "Unerwarteter Fehler in der Demo." } } };
    }
  }
  return { status: 404, data: { error: { code: "NOT_FOUND", message: "Unbekannter Endpunkt." } } };
}
