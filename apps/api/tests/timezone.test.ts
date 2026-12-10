import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { prisma } from "../src/db/prisma.js";
import { computeAvailability } from "../src/services/availability.service.js";
import { getStudio } from "../src/services/studio.service.js";
import { austrianHolidays } from "../src/services/holidays.js";
import { createBooking } from "../src/services/booking.service.js";
import { catalog, futureWorkday, resetBookings } from "./helpers.js";

const zone = "Europe/Vienna";
const localTimes = (dates: Date[]) => dates.map((d) => DateTime.fromJSDate(d, { zone }).toFormat("HH:mm"));

describe("Zeitzonen & Sommerzeit (Europe/Vienna)", () => {
  beforeEach(resetBookings);
  afterAll(() => prisma.$disconnect());

  it("bildet Öffnungszeiten vor und nach der Umstellung auf Sommerzeit korrekt ab (28.03.2027)", async () => {
    const studio = await getStudio();
    const { d } = await catalog();
    const now = new Date("2027-03-01T10:00:00Z");
    const days = await computeAvailability(studio, { from: "2027-03-26", to: "2027-03-30", durationMinutes: d.H1.minutes, now });
    const fri = days.find((x) => x.date === "2027-03-26")!;
    const tue = days.find((x) => x.date === "2027-03-30")!;
    // Lokal immer 08:00 – in UTC 07:00 (MEZ) bzw. 06:00 (MESZ)
    expect(fri.slots[0].start.toISOString()).toBe("2027-03-26T07:00:00.000Z");
    expect(tue.slots[0].start.toISOString()).toBe("2027-03-30T06:00:00.000Z");
    expect(localTimes([fri.slots[0].start, tue.slots[0].start])).toEqual(["08:00", "08:00"]);
    expect(localTimes([fri.slots.at(-1)!.start, tue.slots.at(-1)!.start])).toEqual(["17:00", "17:00"]);
    expect(fri.slots).toHaveLength(tue.slots.length);
    // Sonntag der Umstellung ist Wochenende, Ostermontag (29.03.2027) ein Feiertag
    expect(days.find((x) => x.date === "2027-03-28")!.closedReason).toBe("weekend");
    expect(days.find((x) => x.date === "2027-03-29")!.closedReason).toBe("blocked");
  });

  it("bildet die Umstellung auf Winterzeit korrekt ab (31.10.2027)", async () => {
    const studio = await getStudio();
    const now = new Date("2027-10-01T10:00:00Z");
    const days = await computeAvailability(studio, { from: "2027-10-29", to: "2027-11-02", durationMinutes: 60, now });
    expect(days.find((x) => x.date === "2027-10-29")!.slots[0].start.toISOString()).toBe("2027-10-29T06:00:00.000Z");
    expect(days.find((x) => x.date === "2027-11-02")!.slots[0].start.toISOString()).toBe("2027-11-02T07:00:00.000Z");
    expect(days.find((x) => x.date === "2027-11-01")!.closedReason).toBe("blocked"); // Allerheiligen
  });

  it("speichert Termine in UTC und lädt sie in Wiener Ortszeit identisch wieder", async () => {
    const { service, d } = await catalog();
    const user = await prisma.user.findUniqueOrThrow({ where: { email: "mitarbeiter@studio9.local" }, include: { role: true } });
    const start = await futureWorkday(9, 30, 5);
    const booking = await createBooking(
      { id: user.id, email: user.email, name: user.name, role: user.role.code, department: null, costCenter: null, authProvider: "LOCAL" },
      { serviceId: service.id, durationOptionId: d.H1.id, startsAt: start.toISO()!, requesterName: user.name, requesterEmail: user.email, title: "Zeitzonentest", costCenter: "KST-1" + "00" },
    );
    const raw = await prisma.$queryRaw<{ utc: string }[]>`SELECT to_char(starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI') AS utc FROM bookings WHERE id = ${booking!.id}::uuid`;
    expect(raw[0].utc).toBe(start.toUTC().toFormat("yyyy-MM-dd'T'HH:mm"));
    const reloaded = await prisma.booking.findUniqueOrThrow({ where: { id: booking!.id } });
    expect(DateTime.fromJSDate(reloaded.startsAt, { zone }).toFormat("yyyy-MM-dd HH:mm")).toBe(start.toFormat("yyyy-MM-dd HH:mm"));
  });

  it("berechnet die österreichischen Feiertage korrekt (inkl. Ostern)", () => {
    const h = austrianHolidays(2027).map((x) => `${x.date} ${x.name}`);
    expect(h).toContain("2027-03-29 Ostermontag");
    expect(h).toContain("2027-05-06 Christi Himmelfahrt");
    expect(h).toContain("2027-05-17 Pfingstmontag");
    expect(h).toContain("2027-05-27 Fronleichnam");
    expect(h).toHaveLength(13);
  });
});
