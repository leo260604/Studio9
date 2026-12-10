import request from "supertest";
import { DateTime } from "luxon";
import { createApp } from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

export const app = createApp();
export const PASSWORD = "Studio9-Demo!";
export const USERS = {
  employee: "mitarbeiter@studio9.local",
  employee2: "markus.huber@studio9.local",
  studioAdmin: "studio@studio9.local",
  sysAdmin: "admin@studio9.local",
} as const;

export async function login(who: keyof typeof USERS) {
  const agent = request.agent(app);
  const res = await agent.post("/api/auth/login").send({ email: USERS[who], password: PASSWORD });
  if (res.status !== 200) throw new Error(`Login fehlgeschlagen: ${res.status} ${JSON.stringify(res.body)}`);
  return agent;
}

export async function catalog() {
  const services = await prisma.bookingService.findMany({ orderBy: { sortOrder: "asc" } });
  const durations = await prisma.durationOption.findMany();
  const d = Object.fromEntries(durations.map((x) => [x.key, x]));
  return { services, service: services[0], live: services.find((s) => s.category === "LIVE")!, d };
}

/** Entfernt alle Buchungen (inkl. abhängiger Datensätze), damit jeder Test bei null startet. */
export async function resetBookings() {
  await prisma.notification.deleteMany();
  await prisma.booking.deleteMany();
  await prisma.blockedTime.deleteMany({ where: { type: { not: "HOLIDAY" } } });
  const studio = await prisma.studio.findUniqueOrThrow({ where: { slug: "studio-9" } });
  await prisma.studioSettings.update({
    where: { studioId: studio.id },
    data: { bufferMinutes: 30, slotIntervalMinutes: 30, minLeadHours: 24, maxAdvanceDays: 180, allowWeekends: false, requestHoldHours: 72 },
  });
}

/** Ein garantiert buchbarer Werktag (kein Feiertag) in einigen Wochen, Uhrzeit in Wiener Ortszeit. */
export async function futureWorkday(hour: number, minute = 0, weeksAhead = 3) {
  const holidays = await prisma.blockedTime.findMany({ where: { type: "HOLIDAY" } });
  let day = DateTime.now().setZone("Europe/Vienna").startOf("week").plus({ weeks: weeksAhead, days: 1 }); // Dienstag
  while (day.weekday > 5 || holidays.some((h) => h.startsAt <= day.toJSDate() && h.endsAt > day.toJSDate())) day = day.plus({ days: 1 });
  return day.set({ hour, minute });
}

export function bookingPayload(overrides: Record<string, unknown> = {}) {
  return {
    requesterName: "Anna Berger",
    requesterEmail: "mitarbeiter@studio9.local",
    title: "Testproduktion",
    costCenter: "KST-4711",
    ...overrides,
  };
}
