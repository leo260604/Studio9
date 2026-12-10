import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma.js";
import { releaseExpiredHolds } from "../src/services/booking.service.js";
import { bookingPayload, catalog, futureWorkday, login, resetBookings } from "./helpers.js";

async function createRequest(hour = 10, who: "employee" | "employee2" = "employee") {
  const agent = await login(who);
  const { service, d } = await catalog();
  const start = await futureWorkday(hour);
  const res = await agent.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H2.id, startsAt: start.toISO() }));
  expect(res.status).toBe(201);
  return { agent, booking: res.body.booking, start };
}

describe("Buchungsworkflow & Statuswechsel", () => {
  beforeEach(resetBookings);
  afterAll(() => prisma.$disconnect());

  it("durchläuft Angefragt → In Prüfung → Angebot → Freigabe ausstehend → Bestätigt und protokolliert jeden Schritt", async () => {
    const { agent, booking } = await createRequest();
    const admin = await login("studioAdmin");

    expect((await admin.post(`/api/admin/bookings/${booking.id}/status`).send({ status: "IN_REVIEW" })).status).toBe(200);
    const offer = await admin.post(`/api/admin/bookings/${booking.id}/offers`).send({
      items: [{ label: "Studio Standard", quantity: 1, unitPriceCents: 48000 }, { label: "Schnitt", quantity: 2, unitPriceCents: 9500 }],
      notes: "Inkl. Teleprompter",
    });
    expect(offer.status).toBe(201);
    expect(offer.body.offer.totalCents).toBe(67000);

    const accept = await agent.post(`/api/bookings/${booking.id}/offers/${offer.body.offer.id}/respond`).send({ accept: true, costCenter: "KST-4711" });
    expect(accept.status).toBe(200);
    expect(accept.body.booking.statusCode).toBe("APPROVAL_PENDING");

    const confirm = await admin.post(`/api/admin/bookings/${booking.id}/status`).send({ status: "CONFIRMED" });
    expect(confirm.status).toBe(200);
    expect(confirm.body.booking.holdExpiresAt).toBeNull();

    const history = await prisma.bookingHistory.findMany({ where: { bookingId: booking.id }, orderBy: { createdAt: "asc" } });
    expect(history.map((h) => h.toStatus)).toEqual(["REQUESTED", "IN_REVIEW", "OFFERED", "APPROVAL_PENDING", "CONFIRMED"]);
    expect(await prisma.notification.count({ where: { bookingId: booking.id, type: "BOOKING_CONFIRMED", channel: "EMAIL" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { entityId: booking.id } })).toBeGreaterThanOrEqual(5);
  });

  it("verweigert unzulässige Statuswechsel", async () => {
    const { agent, booking } = await createRequest();
    const admin = await login("studioAdmin");
    const jump = await admin.post(`/api/admin/bookings/${booking.id}/status`).send({ status: "COMPLETED" });
    expect(jump.status).toBe(422);
    expect(jump.body.error.code).toBe("INVALID_TRANSITION");
    // Mitarbeiter dürfen keine Admin-Statuswechsel auslösen
    expect((await agent.post(`/api/admin/bookings/${booking.id}/status`).send({ status: "CONFIRMED" })).status).toBe(403);
    // Abgeschlossen erst nach Produktionsbeginn
    await admin.post(`/api/admin/bookings/${booking.id}/status`).send({ status: "IN_REVIEW" });
    await admin.post(`/api/admin/bookings/${booking.id}/status`).send({ status: "CONFIRMED" });
    const early = await admin.post(`/api/admin/bookings/${booking.id}/status`).send({ status: "COMPLETED" });
    expect(early.body.error.code).toBe("NOT_STARTED");
  });

  it("Stornierung gibt den Slot frei und benachrichtigt", async () => {
    const { agent, booking, start } = await createRequest();
    const cancel = await agent.post(`/api/bookings/${booking.id}/cancel`).send({ reason: "Termin entfällt" });
    expect(cancel.status).toBe(200);
    expect(cancel.body.booking.statusCode).toBe("CANCELLED");
    expect(cancel.body.booking.holdsSlot).toBe(false);
    expect(await prisma.notification.count({ where: { bookingId: booking.id, type: "BOOKING_CANCELLED", channel: "EMAIL" } })).toBeGreaterThanOrEqual(1);
    // Ein weiterer Mitarbeiter kann den Slot jetzt buchen
    const other = await login("employee2");
    const { service, d } = await catalog();
    expect((await other.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H2.id, startsAt: start.toISO() }))).status).toBe(201);
    // Erneutes Stornieren ist nicht möglich
    expect((await agent.post(`/api/bookings/${booking.id}/cancel`).send({})).status).toBe(422);
  });

  it("gibt Slots abgelaufener Anfragen frei (konfigurierbare Reservierungsdauer)", async () => {
    const { booking, start } = await createRequest();
    await prisma.booking.update({ where: { id: booking.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } });
    expect(await releaseExpiredHolds(prisma)).toBe(1);
    const other = await login("employee2");
    const { service, d } = await catalog();
    expect((await other.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H2.id, startsAt: start.toISO() }))).status).toBe(201);
    // Admin kann die alte Anfrage nicht mehr in Prüfung nehmen – der Slot ist inzwischen vergeben
    const admin = await login("studioAdmin");
    const review = await admin.post(`/api/admin/bookings/${booking.id}/status`).send({ status: "IN_REVIEW" });
    expect(review.status).toBe(409);
  });

  it("Bearbeiten: erlaubt bei offener Anfrage, Terminänderung über Antrag nach Angebot", async () => {
    const { agent, booking, start } = await createRequest();
    const edit = await agent.patch(`/api/bookings/${booking.id}`).send({ version: 1, title: "Neuer Titel", startsAt: start.plus({ hours: 3 }).toISO() });
    expect(edit.status).toBe(200);
    expect(edit.body.booking.title).toBe("Neuer Titel");
    // Veraltete Version → Konflikt (optimistisches Locking)
    expect((await agent.patch(`/api/bookings/${booking.id}`).send({ version: 1, title: "X-Titel" })).body.error.code).toBe("VERSION_CONFLICT");

    const admin = await login("studioAdmin");
    await admin.post(`/api/admin/bookings/${booking.id}/offers`).send({ items: [{ label: "Paket", quantity: 1, unitPriceCents: 10000 }] });
    expect((await agent.patch(`/api/bookings/${booking.id}`).send({ version: 3, title: "Zu spät" })).body.error.code).toBe("NOT_EDITABLE");

    const req = await agent.post(`/api/bookings/${booking.id}/reschedule`).send({ startsAt: start.plus({ days: 1 }).toISO(), reason: "Sprecher krank" });
    expect(req.status).toBe(201);
    expect((await agent.post(`/api/bookings/${booking.id}/reschedule`).send({ startsAt: start.plus({ days: 2 }).toISO() })).body.error.code).toBe("RESCHEDULE_PENDING");
    const decide = await admin.post(`/api/admin/bookings/${booking.id}/reschedule/${req.body.request.id}/decide`).send({ accept: true });
    expect(decide.status).toBe(200);
    expect(new Date(decide.body.booking.startsAt).toISOString()).toBe(start.plus({ days: 1 }).toUTC().toISO());
    expect(await prisma.notification.count({ where: { bookingId: booking.id, type: "BOOKING_RESCHEDULED", channel: "EMAIL", recipient: "mitarbeiter@studio9.local" } })).toBe(1);
  });
});
