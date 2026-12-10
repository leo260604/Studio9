import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { bookingPayload, catalog, futureWorkday, login, resetBookings } from "./helpers.js";

describe("Buchungsanfrage", () => {
  beforeEach(resetBookings);
  afterAll(() => prisma.$disconnect());

  it("legt eine Anfrage an: Status Angefragt, Buchungsnummer, Slot reserviert, Historie und Benachrichtigungen", async () => {
    const agent = await login("employee");
    const { service, d } = await catalog();
    const start = await futureWorkday(10);
    const res = await agent.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H2.id, startsAt: start.toISO() }));
    expect(res.status).toBe(201);
    const b = res.body.booking;
    expect(b.statusCode).toBe("REQUESTED");
    expect(b.bookingNumber).toMatch(/^S9-\d{4}-\d{6}$/);
    expect(b.holdsSlot).toBe(true);
    expect(new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()).toBe(120 * 60_000);
    expect(new Date(b.blockedUntil).getTime() - new Date(b.endsAt).getTime()).toBe(30 * 60_000);
    expect(b.packageName).toBe("Studio Standard"); // Paketregel: RECORDING + 2 Stunden

    const history = await prisma.bookingHistory.findMany({ where: { bookingId: b.id } });
    expect(history).toHaveLength(1);
    expect(history[0].action).toBe("CREATED");
    const mails = await prisma.notification.findMany({ where: { bookingId: b.id, channel: "EMAIL" } });
    expect(mails.map((m) => m.type).sort()).toEqual(["BOOKING_REQUESTED", "BOOKING_REQUEST_RECEIVED_ADMIN"]);
    expect(mails.find((m) => m.type === "BOOKING_REQUESTED")!.recipient).toBe("mitarbeiter@studio9.local");

    const detail = await agent.get(`/api/bookings/${b.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.booking.permissions.canEdit).toBe(true);
    expect(detail.body.booking.notes).toBeUndefined(); // interne Notizen sind für Mitarbeiter unsichtbar
  });

  it("verhindert eine zweite Buchung im selben Zeitraum (inkl. Pufferzeit)", async () => {
    const a = await login("employee");
    const b = await login("employee2");
    const { service, d } = await catalog();
    const start = await futureWorkday(10);
    expect((await a.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H2.id, startsAt: start.toISO() }))).status).toBe(201);

    const same = await b.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H1.id, startsAt: start.plus({ hours: 1 }).toISO() }));
    expect(same.status).toBe(409);
    expect(same.body.error.code).toBe("SLOT_TAKEN");

    // Direkt im Anschluss (12:00) kollidiert mit 30 Minuten Puffer …
    const inBuffer = await b.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H1.id, startsAt: start.plus({ hours: 2 }).toISO() }));
    expect(inBuffer.status).toBe(409);
    // … ab 12:30 ist der Slot frei
    const afterBuffer = await b.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H1.id, startsAt: start.plus({ hours: 2, minutes: 30 }).toISO() }));
    expect(afterBuffer.status).toBe(201);
  });

  it("lässt bei 12 gleichzeitigen Anfragen auf denselben Slot genau eine zu", async () => {
    const agents = await Promise.all(Array.from({ length: 12 }, (_, i) => login(i % 2 ? "employee" : "employee2")));
    const { service, d } = await catalog();
    const start = await futureWorkday(9);
    const results = await Promise.all(
      agents.map((agent, i) =>
        agent.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H4.id, startsAt: start.plus({ minutes: (i % 4) * 30 }).toISO(), title: `Parallel ${i}` })),
      ),
    );
    const statuses = results.map((r) => r.status);
    expect(statuses.filter((s) => s === 201)).toHaveLength(1);
    expect(statuses.filter((s) => s === 409)).toHaveLength(11);
    expect(await prisma.booking.count({ where: { holdsSlot: true } })).toBe(1);
  });

  it("Datenbank-Constraint greift auch ohne Anwendungslogik (direkter Insert)", async () => {
    const agent = await login("employee");
    const { service, d } = await catalog();
    const start = await futureWorkday(14);
    const res = await agent.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H2.id, startsAt: start.toISO() }));
    const existing = await prisma.booking.findUniqueOrThrow({ where: { id: res.body.booking.id } });
    const { id: _id, bookingNumber: _n, createdAt: _c, updatedAt: _u, ...rest } = existing;
    await expect(
      prisma.booking.create({ data: { ...rest, bookingNumber: "S9-TEST-1", startsAt: start.plus({ minutes: 30 }).toJSDate() } as never }),
    ).rejects.toThrow(/bookings_no_overlap|23P01|exclusion/i);
  });

  it("validiert Formulareingaben serverseitig mit feldgenauen Fehlermeldungen", async () => {
    const agent = await login("employee");
    const { service, d } = await catalog();
    const start = await futureWorkday(10);
    const res = await agent.post("/api/bookings").send({
      serviceId: service.id,
      durationOptionId: d.H1.id,
      startsAt: start.toISO(),
      requesterName: "A",
      requesterEmail: "keine-mail",
      title: "",
      costCenter: "x",
      speakerCount: 0,
      microphones: 99,
    });
    expect(res.status).toBe(400);
    const fe = res.body.error.details.fieldErrors;
    expect(Object.keys(fe).sort()).toEqual(["costCenter", "microphones", "requesterEmail", "requesterName", "speakerCount", "title"]);
    expect(await prisma.booking.count()).toBe(0);
  });

  it("lehnt Termine außerhalb der Regeln ab (Vergangenheit, Wochenende, Öffnungszeiten, Feiertag)", async () => {
    const agent = await login("employee");
    const { service, d } = await catalog();
    const base = bookingPayload({ serviceId: service.id, durationOptionId: d.H1.id });
    const past = await agent.post("/api/bookings").send({ ...base, startsAt: new Date(Date.now() - 3600_000).toISOString() });
    expect(past.body.error.code).toBe("SLOT_IN_PAST");
    const tue = await futureWorkday(10);
    const saturday = tue.plus({ days: 6 - tue.weekday });
    expect((await agent.post("/api/bookings").send({ ...base, startsAt: saturday.toISO() })).body.error.code).toBe("SLOT_WEEKEND");
    expect((await agent.post("/api/bookings").send({ ...base, startsAt: tue.set({ hour: 17, minute: 30 }).toISO() })).body.error.code).toBe("SLOT_OUTSIDE_HOURS");
    const holiday = await prisma.blockedTime.findFirstOrThrow({ where: { type: "HOLIDAY", startsAt: { gt: new Date(Date.now() + 3 * 86400_000) } }, orderBy: { startsAt: "asc" } });
    const { DateTime } = await import("luxon");
    let h = DateTime.fromJSDate(holiday.startsAt, { zone: "Europe/Vienna" }).set({ hour: 10 });
    if (h.weekday <= 5) {
      expect((await agent.post("/api/bookings").send({ ...base, startsAt: h.toISO() })).body.error.code).toBe("SLOT_BLOCKED");
    }
    h = tue.set({ hour: 10 });
    await prisma.blockedTime.create({ data: { studioId: (await prisma.studio.findFirstOrThrow()).id, type: "MAINTENANCE", title: "Wartung", startsAt: h.toJSDate(), endsAt: h.plus({ hours: 1 }).toJSDate() } });
    expect((await agent.post("/api/bookings").send({ ...base, startsAt: h.toISO() })).body.error.code).toBe("SLOT_BLOCKED");
  });
});
