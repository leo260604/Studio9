import { beforeEach, describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { DEMO_PASSWORD, demoRequest, resetDemo } from "./server";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function call(method: string, path: string, body?: unknown) {
  const res = await demoRequest(method, path, body);
  return res as { status: number; data: Any };
}
const login = (email: string) => call("POST", "/auth/login", { email, password: DEMO_PASSWORD });

/** Nächster freier Werktag-Slot laut Demo-Kalender. */
async function firstFreeSlot(durationOptionId: string) {
  const from = DateTime.now().setZone("Europe/Vienna").plus({ days: 7 });
  const res = await call("GET", `/calendar?from=${from.toISODate()}&to=${from.plus({ days: 14 }).toISODate()}&durationOptionId=${durationOptionId}`);
  for (const d of res.data.days) for (const s of d.slots) if (s.available) return s.start as string;
  throw new Error("kein freier Slot");
}

describe("Demo-Backend", () => {
  beforeEach(() => {
    localStorage.clear();
    resetDemo();
  });

  it("verlangt Anmeldung und prüft Passwörter", async () => {
    expect((await call("GET", "/auth/me")).status).toBe(401);
    expect((await call("POST", "/auth/login", { email: "admin@studio9.local", password: "falsch" })).status).toBe(401);
    expect((await login("mitarbeiter@studio9.local")).status).toBe(200);
    expect((await call("GET", "/auth/me")).data.user.role).toBe("EMPLOYEE");
    expect((await call("GET", "/admin/dashboard")).status).toBe(403);
  });

  it("bildet den kompletten Workflow ab und verhindert Doppelbuchungen", async () => {
    await login("mitarbeiter@studio9.local");
    const catalog = (await call("GET", "/catalog")).data;
    const service = catalog.services.find((s: Any) => s.key === "interview");
    const duration = catalog.durations.find((d: Any) => d.key === "H2");
    const startsAt = await firstFreeSlot(duration.id);
    const input = { serviceId: service.id, durationOptionId: duration.id, startsAt, title: "Demo-Interview", requesterName: "Anna Berger", requesterEmail: "mitarbeiter@studio9.local", costCenter: "KST-4711" };

    const created = await call("POST", "/bookings", input);
    expect(created.status).toBe(201);
    expect(created.data.booking.packageName).toBe("Studio Standard");
    const id = created.data.booking.id;

    // gleicher Slot, anderer Benutzer → Konflikt
    await login("markus.huber@studio9.local");
    const dup = await call("POST", "/bookings", { ...input, title: "Zweiter Versuch", requesterName: "Markus Huber", requesterEmail: "markus.huber@studio9.local" });
    expect(dup.status).toBe(409);
    expect(dup.data.error.code).toBe("SLOT_TAKEN");
    // Pufferzeit: direkt im Anschluss (ohne 30 min Puffer) ebenfalls belegt
    const after = DateTime.fromISO(startsAt).plus({ minutes: 120 }).toUTC().toISO();
    expect((await call("POST", "/bookings", { ...input, startsAt: after, requesterName: "Markus Huber", requesterEmail: "markus.huber@studio9.local" })).status).toBe(409);
    // fremde Buchung nicht einsehbar
    expect((await call("GET", `/bookings/${id}`)).status).toBe(404);

    // Studio-Team erstellt Angebot
    await login("studio@studio9.local");
    const offer = await call("POST", `/admin/bookings/${id}/offers`, { items: [{ label: "Studio-Paket", quantity: 1, unitPriceCents: 48000 }] });
    expect(offer.status).toBe(201);

    // Mitarbeiterin nimmt an
    await login("mitarbeiter@studio9.local");
    const accepted = await call("POST", `/bookings/${id}/offers/${offer.data.offer.id}/respond`, { accept: true, costCenter: "KST-4711" });
    expect(accepted.data.booking.statusCode).toBe("APPROVAL_PENDING");
    const notifications = (await call("GET", "/me/notifications")).data;
    expect(notifications.items.length).toBeGreaterThan(0);

    // Studio-Team bestätigt final
    await login("studio@studio9.local");
    const confirmed = await call("POST", `/admin/bookings/${id}/status`, { status: "CONFIRMED" });
    expect(confirmed.data.booking.statusCode).toBe("CONFIRMED");
    // unerlaubter Statuswechsel wird abgelehnt und ändert nichts
    const invalid = await call("POST", `/admin/bookings/${id}/status`, { status: "IN_REVIEW" });
    expect(invalid.status).toBe(422);
    expect((await call("GET", `/admin/bookings/${id}`)).data.booking.history.length).toBe(4);
  });

  it("liefert Validierungsfehler je Feld", async () => {
    await login("mitarbeiter@studio9.local");
    const res = await call("POST", "/bookings", { title: "x" });
    expect(res.status).toBe(400);
    expect(Object.keys(res.data.error.details.fieldErrors)).toContain("costCenter");
  });

  it("speichert Daten dauerhaft im Browser", async () => {
    await login("admin@studio9.local");
    await call("PUT", "/system/settings", { "platform.announcement": "Hallo" });
    expect(JSON.parse(localStorage.getItem("studio9-demo-v1")!).systemSettings["platform.announcement"]).toBe("Hallo");
  });
});
