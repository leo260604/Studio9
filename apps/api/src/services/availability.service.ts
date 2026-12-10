import { DateTime } from "luxon";
import type { Db } from "../db/prisma.js";
import { prisma } from "../db/prisma.js";
import { conflict, unprocessable } from "../lib/errors.js";
import { localMinuteToDate, overlaps } from "../lib/time.js";
import type { StudioWithSettings } from "./studio.service.js";

export interface BusyInterval {
  id: string;
  kind: "booking" | "blocked";
  start: Date;
  /** Ende inkl. Pufferzeit (relevant für Überschneidungen) */
  blockedUntil: Date;
  end: Date;
  label: string;
  mine: boolean;
  statusCode?: string;
  blockedType?: string;
  bookingNumber?: string;
}

export interface Slot {
  start: Date;
  end: Date;
  available: boolean;
  reason?: "past" | "lead_time" | "booked" | "blocked";
}

export interface DayAvailability {
  date: string; // yyyy-MM-dd (Ortszeit Studio)
  weekday: number;
  isOpen: boolean;
  closedReason?: "weekend" | "no_hours" | "past" | "too_far" | "blocked";
  windows: { start: Date; end: Date }[];
  slots: Slot[];
  busy: BusyInterval[];
  freeSlotCount: number;
}

/** Holt alle Zeiten, die einen Slot blockieren: aktive Buchungen (mit Puffer) und Sperrzeiten. */
export async function loadBusy(
  db: Db,
  studioId: string,
  from: Date,
  to: Date,
  opts: { viewerId?: string; isAdmin?: boolean; excludeBookingId?: string; now?: Date } = {},
): Promise<BusyInterval[]> {
  const now = opts.now ?? new Date();
  const bookings = await db.booking.findMany({
      where: {
        studioId,
        holdsSlot: true,
        OR: [{ holdExpiresAt: null }, { holdExpiresAt: { gt: now } }],
        startsAt: { lt: to },
        blockedUntil: { gt: from },
        ...(opts.excludeBookingId ? { id: { not: opts.excludeBookingId } } : {}),
      },
      select: { id: true, startsAt: true, endsAt: true, blockedUntil: true, requesterId: true, title: true, statusCode: true, bookingNumber: true },
      orderBy: { startsAt: "asc" },
    });
  const blocked = await db.blockedTime.findMany({
    where: { studioId, startsAt: { lt: to }, endsAt: { gt: from } },
    orderBy: { startsAt: "asc" },
  });
  return [
    ...bookings.map<BusyInterval>((b) => {
      const mine = !!opts.viewerId && b.requesterId === opts.viewerId;
      // Datenminimierung: Fremde Buchungen werden nur als "Belegt" angezeigt.
      const visible = mine || opts.isAdmin;
      return {
        id: b.id,
        kind: "booking",
        start: b.startsAt,
        end: b.endsAt,
        blockedUntil: b.blockedUntil,
        label: visible ? b.title : "Belegt",
        mine,
        statusCode: visible ? b.statusCode : undefined,
        bookingNumber: visible ? b.bookingNumber : undefined,
      };
    }),
    ...blocked.map<BusyInterval>((b) => ({
      id: b.id,
      kind: "blocked",
      start: b.startsAt,
      end: b.endsAt,
      blockedUntil: b.endsAt,
      label: b.title,
      mine: false,
      blockedType: b.type,
    })),
  ];
}

export function isCandidateFree(start: Date, end: Date, bufferMinutes: number, busy: BusyInterval[]) {
  const endWithBuffer = new Date(end.getTime() + bufferMinutes * 60_000);
  for (const b of busy) {
    if (b.kind === "blocked" && overlaps(start, end, b.start, b.end)) return { free: false, reason: "blocked" as const };
    // Puffer wirkt in beide Richtungen: [start, ende+puffer) darf [S, E+puffer) nicht schneiden.
    if (b.kind === "booking" && overlaps(start, endWithBuffer, b.start, b.blockedUntil)) return { free: false, reason: "booked" as const };
  }
  return { free: true as const };
}

async function loadWindows(db: Db, studioId: string) {
  return db.availability.findMany({ where: { studioId }, orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] });
}

type WindowRow = Awaited<ReturnType<typeof loadWindows>>[number];

function windowsForDay(rows: WindowRow[], day: DateTime) {
  const date = day.toISODate()!;
  return rows
    .filter((r) => r.weekday === day.weekday)
    .filter((r) => (!r.validFrom || r.validFrom.toISOString().slice(0, 10) <= date) && (!r.validUntil || r.validUntil.toISOString().slice(0, 10) >= date))
    .map((r) => ({ start: localMinuteToDate(date, r.startMinute, day.zoneName!), end: localMinuteToDate(date, r.endMinute, day.zoneName!) }));
}

/**
 * Berechnet die Verfügbarkeit für einen Zeitraum ausschließlich aus Öffnungszeiten, Sperrzeiten
 * und bestehenden Buchungen der Datenbank. Alle Tagesgrenzen werden in der Studio-Zeitzone
 * (Europe/Vienna) gebildet – Sommerzeitwechsel werden durch Luxon korrekt behandelt.
 */
export async function computeAvailability(
  studio: StudioWithSettings,
  params: { from: string; to: string; durationMinutes: number; viewerId?: string; isAdmin?: boolean; excludeBookingId?: string; now?: Date },
  db: Db = prisma,
): Promise<DayAvailability[]> {
  const zone = studio.timezone;
  const s = studio.settings;
  const now = params.now ?? new Date();
  const fromDay = DateTime.fromISO(params.from, { zone }).startOf("day");
  const toDay = DateTime.fromISO(params.to, { zone }).startOf("day");
  if (!fromDay.isValid || !toDay.isValid || toDay < fromDay) throw unprocessable("Ungültiger Zeitraum.");
  if (toDay.diff(fromDay, "days").days > 62) throw unprocessable("Der Zeitraum darf höchstens 62 Tage umfassen.");

  const rangeStart = fromDay.toJSDate();
  const rangeEnd = toDay.plus({ days: 1 }).toJSDate();
  const windowsRows = await loadWindows(db, studio.id);
  const busy = await loadBusy(db, studio.id, new Date(rangeStart.getTime() - 86400_000), new Date(rangeEnd.getTime() + 86400_000), {
    viewerId: params.viewerId,
    isAdmin: params.isAdmin,
    excludeBookingId: params.excludeBookingId,
    now,
  });

  const earliest = new Date(now.getTime() + s.minLeadHours * 3600_000);
  const latestDay = DateTime.fromJSDate(now, { zone }).startOf("day").plus({ days: s.maxAdvanceDays });
  const todayLocal = DateTime.fromJSDate(now, { zone }).startOf("day");
  const days: DayAvailability[] = [];

  for (let day = fromDay; day <= toDay; day = day.plus({ days: 1 })) {
    const dayStart = day.toJSDate();
    const dayEnd = day.plus({ days: 1 }).toJSDate();
    const dayBusy = busy.filter((b) => overlaps(b.start, b.end, dayStart, dayEnd));
    const base: DayAvailability = { date: day.toISODate()!, weekday: day.weekday, isOpen: false, windows: [], slots: [], busy: dayBusy, freeSlotCount: 0 };

    if (day.weekday >= 6 && !s.allowWeekends) { days.push({ ...base, closedReason: "weekend" }); continue; }
    if (day < todayLocal) { days.push({ ...base, closedReason: "past" }); continue; }
    if (day > latestDay) { days.push({ ...base, closedReason: "too_far" }); continue; }
    const windows = windowsForDay(windowsRows, day);
    if (windows.length === 0) { days.push({ ...base, closedReason: "no_hours" }); continue; }

    const slots: Slot[] = [];
    for (const w of windows) {
      for (let t = w.start.getTime(); t + params.durationMinutes * 60_000 <= w.end.getTime(); t += s.slotIntervalMinutes * 60_000) {
        const start = new Date(t);
        const end = new Date(t + params.durationMinutes * 60_000);
        if (start < now) { slots.push({ start, end, available: false, reason: "past" }); continue; }
        if (start < earliest) { slots.push({ start, end, available: false, reason: "lead_time" }); continue; }
        const check = isCandidateFree(start, end, s.bufferMinutes, busy);
        slots.push(check.free ? { start, end, available: true } : { start, end, available: false, reason: check.reason });
      }
    }
    const fullyBlocked = windows.every((w) => busy.some((b) => b.kind === "blocked" && b.start <= w.start && b.end >= w.end));
    const freeSlotCount = slots.filter((x) => x.available).length;
    days.push({ ...base, isOpen: !fullyBlocked, closedReason: fullyBlocked ? "blocked" : undefined, windows, slots, freeSlotCount });
  }
  return days;
}

/**
 * Serverseitige Prüfung eines konkreten Termins vor dem Speichern (läuft innerhalb der Buchungstransaktion).
 * Die endgültige Garantie gegen Überschneidungen liefert zusätzlich der Exclusion-Constraint der Datenbank.
 */
export async function assertSlotBookable(
  db: Db,
  studio: StudioWithSettings,
  start: Date,
  durationMinutes: number,
  opts: { excludeBookingId?: string; privileged?: boolean; now?: Date } = {},
) {
  const zone = studio.timezone;
  const s = studio.settings;
  const now = opts.now ?? new Date();
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const local = DateTime.fromJSDate(start, { zone });

  if (start < now) throw unprocessable("Der Termin liegt in der Vergangenheit.", "SLOT_IN_PAST");
  if (!opts.privileged) {
    if (start.getTime() < now.getTime() + s.minLeadHours * 3600_000)
      throw unprocessable(`Buchungen sind mindestens ${s.minLeadHours} Stunden im Voraus möglich.`, "SLOT_LEAD_TIME");
    if (local.startOf("day") > DateTime.fromJSDate(now, { zone }).startOf("day").plus({ days: s.maxAdvanceDays }))
      throw unprocessable(`Buchungen sind höchstens ${s.maxAdvanceDays} Tage im Voraus möglich.`, "SLOT_TOO_FAR");
    if (local.weekday >= 6 && !s.allowWeekends) throw unprocessable("Am Wochenende sind keine Buchungen möglich.", "SLOT_WEEKEND");
    const windows = windowsForDay(await loadWindows(db, studio.id), local.startOf("day"));
    if (!windows.some((w) => w.start <= start && w.end >= end))
      throw unprocessable("Der Termin liegt außerhalb der Öffnungszeiten.", "SLOT_OUTSIDE_HOURS");
  }
  const busy = await loadBusy(db, studio.id, new Date(start.getTime() - 86400_000), new Date(end.getTime() + 86400_000), {
    excludeBookingId: opts.excludeBookingId,
    now,
  });
  const check = isCandidateFree(start, end, s.bufferMinutes, busy);
  if (!check.free) {
    throw check.reason === "blocked"
      ? unprocessable("In diesem Zeitraum ist das Studio gesperrt.", "SLOT_BLOCKED")
      : conflict("Dieser Zeitraum ist bereits belegt. Bitte wähle einen anderen Termin.", "SLOT_TAKEN");
  }
  return { end };
}
