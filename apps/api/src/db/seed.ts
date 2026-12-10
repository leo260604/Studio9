/**
 * Seed-Daten: Stammdaten (Rollen, Status, Services, Dauern, Paketregeln, Studio, Öffnungszeiten,
 * Feiertage) sowie Demo-Benutzer und einige Beispielbuchungen für die lokale Entwicklung.
 * Idempotent – kann mehrfach ausgeführt werden.
 */
import { DateTime } from "luxon";
import { prisma } from "./prisma.js";
import { hashPassword } from "../auth/password.js";
import { STATUS_DEFINITIONS } from "../domain/statuses.js";
import { austrianHolidays } from "../services/holidays.js";
import { resolvePackage } from "../domain/packages.js";

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD ?? "Studio9-Demo!";
const withDemoData = process.env.SEED_DEMO_DATA !== "false";

async function main() {
  // Rollen
  const roles = [
    { code: "EMPLOYEE", name: "Mitarbeiter", description: "Eigene Buchungen erstellen, ansehen und verwalten" },
    { code: "STUDIO_ADMIN", name: "Studio-9-Administrator", description: "Alle Buchungen verwalten, Termine freigeben, Verfügbarkeiten und Angebote verwalten" },
    { code: "SYSTEM_ADMIN", name: "Systemadministrator", description: "Benutzerrollen und Systemeinstellungen verwalten" },
  ];
  for (const r of roles) await prisma.role.upsert({ where: { code: r.code }, create: r, update: { name: r.name, description: r.description } });

  // Status
  for (const [i, s] of STATUS_DEFINITIONS.entries()) {
    await prisma.bookingStatus.upsert({ where: { code: s.code }, create: { ...s, sortOrder: i }, update: { ...s, sortOrder: i } });
  }

  // Services
  const services = [
    { key: "video-recording", name: "Videoaufnahme", description: "Professionelle Videoproduktion mit Kamera-, Licht- und Tonsetup.", category: "RECORDING", icon: "video" },
    { key: "interview", name: "Interviews", description: "Ein- oder Mehrpersonen-Interviews mit mehreren Kameraperspektiven.", category: "RECORDING", icon: "mic" },
    { key: "management-statement", name: "Management-Statements", description: "Kurze Botschaften der Führungsebene, inkl. Teleprompter.", category: "RECORDING", icon: "presentation" },
    { key: "training-video", name: "Schulungsvideos", description: "Lern- und Schulungsinhalte mit Bildschirm- und Präsentationsaufnahme.", category: "RECORDING", icon: "graduation-cap" },
    { key: "explainer-video", name: "Erklärvideos", description: "Kompakte Erklärformate für Produkte, Prozesse und Tools.", category: "RECORDING", icon: "lightbulb" },
    { key: "livestream", name: "Livestream", description: "Live-Übertragung in Teams, Stream oder weitere Plattformen.", category: "LIVE", icon: "radio" },
    { key: "townhall", name: "Townhalls", description: "Unternehmensweite Veranstaltungen mit Live-Q&A.", category: "LIVE", icon: "users" },
    { key: "webcast", name: "Webcasts", description: "Moderierte Webcasts mit Präsentationen und Gästen.", category: "LIVE", icon: "cast" },
    { key: "live-event", name: "Live-Veranstaltungen", description: "Hybride Live-Formate mit Publikum vor Ort und online.", category: "LIVE", icon: "sparkles" },
  ] as const;
  for (const [i, s] of services.entries()) {
    await prisma.bookingService.upsert({ where: { key: s.key }, create: { ...s, sortOrder: i }, update: { ...s, sortOrder: i } });
  }

  // Dauern
  const durations = [
    { key: "H1", label: "1 Stunde", minutes: 60 },
    { key: "H2", label: "2 Stunden", minutes: 120 },
    { key: "H4", label: "4 Stunden", minutes: 240 },
    { key: "FULL_DAY", label: "Ganzer Produktionstag", minutes: 480 },
  ];
  for (const [i, d] of durations.entries()) {
    await prisma.durationOption.upsert({ where: { key: d.key }, create: { ...d, sortOrder: i }, update: { label: d.label, sortOrder: i } });
  }
  const dur = Object.fromEntries((await prisma.durationOption.findMany()).map((d) => [d.key, d]));
  const svc = Object.fromEntries((await prisma.bookingService.findMany()).map((s) => [s.key, s]));

  // Paketregeln (konfigurierbar im Admin-Bereich)
  if ((await prisma.packageRule.count()) === 0) {
    await prisma.packageRule.createMany({
      data: [
        { name: "Quick Shot", category: "RECORDING", durationOptionId: dur.H1.id, includes: ["1 Kamera", "Ansteckmikrofon", "Grundlicht", "Rohschnitt"], priceCents: 25000, description: "Kurze Aufnahme, ideal für Statements." },
        { name: "Studio Standard", category: "RECORDING", durationOptionId: dur.H2.id, includes: ["2 Kameras", "2 Mikrofone", "Lichtsetup", "Schnitt (1 Korrekturschleife)"], priceCents: 48000 },
        { name: "Studio Plus", category: "RECORDING", durationOptionId: dur.H4.id, includes: ["3 Kameras", "Teleprompter", "Lichtsetup", "Schnitt + Grafiken"], priceCents: 85000 },
        { name: "Production Day", category: "RECORDING", durationOptionId: dur.FULL_DAY.id, includes: ["Komplettes Studio", "Crew ganztägig", "Postproduktion nach Aufwand"], priceCents: 160000 },
        { name: "Live Basic", category: "LIVE", includes: ["Streaming-Setup", "1 Kamera", "Technik-Support während der Übertragung"], priceCents: 60000, description: "Gilt für Live-Formate bis 2 Stunden." },
        { name: "Live Professional", category: "LIVE", durationOptionId: dur.H4.id, includes: ["Multi-Kamera-Regie", "Bauchbinden & Grafiken", "Q&A-Moderation", "Aufzeichnung"], priceCents: 140000, priority: 1 },
        { name: "Live Event Day", category: "LIVE", durationOptionId: dur.FULL_DAY.id, includes: ["Vollständige Live-Regie", "Generalprobe", "Crew ganztägig", "Aufzeichnung & Highlights"], priceCents: 260000, priority: 1 },
        { name: "Management Express", serviceId: svc["management-statement"].id, durationOptionId: dur.H1.id, includes: ["Teleprompter", "Make-up-Ecke", "Schnitt am selben Tag"], priceCents: 30000, priority: 5 },
      ],
    });
  }

  // Studio
  const studio = await prisma.studio.upsert({
    where: { slug: "studio-9" },
    create: {
      slug: "studio-9",
      name: "Studio 9",
      location: "Porsche Informatik, Gebäude 9 · 1. OG",
      description: "Professionelles Aufnahme- und Livestream-Studio für interne Kommunikation, Schulungen und Events.",
      capacity: 8,
      equipment: ["3 × 4K-Kameras", "Funk- und Ansteckmikrofone", "Teleprompter", "LED-Lichtsetup", "Greenscreen", "Streaming-Regie (Teams, Stream)"],
      timezone: "Europe/Vienna",
    },
    update: {},
  });
  await prisma.studioSettings.upsert({
    where: { studioId: studio.id },
    create: {
      studioId: studio.id,
      contactEmail: "studio9@localhost",
      infoText: "Bitte plane 15 Minuten vor Beginn für Ankunft und Mikrofon-Check ein. Das Studio-9-Team berät dich gerne zu Format, Ablauf und Technik.",
    },
    update: {},
  });
  if ((await prisma.availability.count({ where: { studioId: studio.id } })) === 0) {
    await prisma.availability.createMany({
      data: [1, 2, 3, 4, 5].map((weekday) => ({ studioId: studio.id, weekday, startMinute: 8 * 60, endMinute: 18 * 60 })),
    });
  }
  const year = DateTime.now().setZone("Europe/Vienna").year;
  for (const y of [year, year + 1]) {
    for (const h of austrianHolidays(y)) {
      const start = DateTime.fromISO(h.date, { zone: "Europe/Vienna" }).startOf("day");
      const exists = await prisma.blockedTime.findFirst({ where: { studioId: studio.id, type: "HOLIDAY", startsAt: start.toJSDate() } });
      if (!exists) {
        await prisma.blockedTime.create({ data: { studioId: studio.id, type: "HOLIDAY", title: h.name, startsAt: start.toJSDate(), endsAt: start.plus({ days: 1 }).toJSDate(), allDay: true } });
      }
    }
  }

  await prisma.systemSetting.upsert({ where: { key: "privacy.retentionMonths" }, create: { key: "privacy.retentionMonths", value: 24 }, update: {} });

  if (!withDemoData) return;

  // Demo-Benutzer (nur für lokale Entwicklung!)
  const roleId = Object.fromEntries((await prisma.role.findMany()).map((r) => [r.code, r.id]));
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const demoUsers = [
    { email: "mitarbeiter@studio9.local", name: "Anna Berger", role: "EMPLOYEE", department: "Digital Sales", costCenter: "KST-4711" },
    { email: "markus.huber@studio9.local", name: "Markus Huber", role: "EMPLOYEE", department: "HR & Learning", costCenter: "KST-2210" },
    { email: "studio@studio9.local", name: "Lena Studio-Team", role: "STUDIO_ADMIN", department: "Corporate Communications", costCenter: "KST-1009" },
    { email: "admin@studio9.local", name: "Stefan System-Admin", role: "SYSTEM_ADMIN", department: "IT Operations", costCenter: "KST-9000" },
  ];
  const users: Record<string, { id: string; name: string; email: string; costCenter: string | null }> = {};
  for (const u of demoUsers) {
    users[u.email] = await prisma.user.upsert({
      where: { email: u.email },
      create: { email: u.email, name: u.name, department: u.department, costCenter: u.costCenter, roleId: roleId[u.role], passwordHash },
      update: {},
    });
  }

  if ((await prisma.booking.count()) > 0) return;

  const zone = "Europe/Vienna";
  let day = DateTime.now().setZone(zone).startOf("day").plus({ days: 2 });
  const workdays: DateTime[] = [];
  while (workdays.length < 15) {
    if (day.weekday <= 5) workdays.push(day);
    day = day.plus({ days: 1 });
  }
  const demo = [
    { user: "markus.huber@studio9.local", service: "training-video", dur: "H4", day: 0, hour: 9, status: "CONFIRMED", title: "Onboarding-Serie Teil 3: Tools & Prozesse" },
    { user: "mitarbeiter@studio9.local", service: "interview", dur: "H2", day: 1, hour: 13, status: "OFFERED", title: "Kundeninterview: Digitale Werkstatt" },
    { user: "markus.huber@studio9.local", service: "townhall", dur: "FULL_DAY", day: 3, hour: 9, status: "CONFIRMED", title: "Townhall Q1 – Strategie 2027" },
    { user: "mitarbeiter@studio9.local", service: "management-statement", dur: "H1", day: 5, hour: 10, status: "REQUESTED", title: "Statement der Geschäftsführung zum Jahresstart" },
    { user: "markus.huber@studio9.local", service: "livestream", dur: "H2", day: 6, hour: 14, status: "IN_REVIEW", title: "Live-Q&A: Neues Lernportal" },
    { user: "mitarbeiter@studio9.local", service: "explainer-video", dur: "H2", day: 8, hour: 9, status: "CONFIRMED", title: "Erklärvideo: Neues CRM-Dashboard" },
  ];
  const settings = await prisma.studioSettings.findUniqueOrThrow({ where: { studioId: studio.id } });
  const rules = await prisma.packageRule.findMany({ where: { isActive: true } });
  for (const d of demo) {
    const u = users[d.user];
    const starts = workdays[d.day].set({ hour: d.hour });
    const minutes = dur[d.dur].minutes;
    const ends = starts.plus({ minutes });
    const [{ n }] = await prisma.$queryRaw<{ n: bigint }[]>`SELECT nextval('booking_number_seq') AS n`;
    const pkg = resolvePackage(rules, { serviceId: svc[d.service].id, category: svc[d.service].category, durationOptionId: dur[d.dur].id });
    const booking = await prisma.booking.create({
      data: {
        packageRuleId: pkg?.id ?? null,
        packageName: pkg?.name ?? null,
        bookingNumber: `S9-${starts.year}-${String(n).padStart(6, "0")}`,
        studioId: studio.id,
        serviceId: svc[d.service].id,
        durationOptionId: dur[d.dur].id,
        statusCode: d.status,
        requesterId: u.id,
        requesterName: u.name,
        requesterEmail: u.email,
        title: d.title,
        costCenter: u.costCenter ?? "KST-0000",
        speakerCount: 2,
        startsAt: starts.toJSDate(),
        endsAt: ends.toJSDate(),
        bufferMinutes: settings.bufferMinutes,
        blockedUntil: ends.plus({ minutes: settings.bufferMinutes }).toJSDate(),
        holdsSlot: true,
        holdExpiresAt: d.status === "REQUESTED" ? DateTime.now().plus({ hours: settings.requestHoldHours }).toJSDate() : null,
        history: { create: [{ action: "CREATED", toStatus: "REQUESTED", actorId: u.id, comment: "Buchungsanfrage gesendet." }] },
      },
    });
    if (d.status !== "REQUESTED") {
      await prisma.bookingHistory.create({ data: { bookingId: booking.id, action: "STATUS_CHANGED", fromStatus: "REQUESTED", toStatus: d.status, actorId: users["studio@studio9.local"].id } });
    }
    if (d.status === "OFFERED" || d.status === "CONFIRMED") {
      await prisma.offer.create({
        data: {
          bookingId: booking.id,
          number: 1,
          status: d.status === "OFFERED" ? "SENT" : "ACCEPTED",
          items: [{ label: "Studio-Paket inkl. Crew", quantity: 1, unitPriceCents: 48000 }, { label: "Schnitt & Postproduktion", quantity: 2, unitPriceCents: 9500 }],
          totalCents: 67000,
          validUntil: DateTime.now().plus({ days: 10 }).toJSDate(),
          createdById: users["studio@studio9.local"].id,
        },
      });
    }
  }
}

main()
  .then(() => console.log("✔ Seed abgeschlossen"))
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
