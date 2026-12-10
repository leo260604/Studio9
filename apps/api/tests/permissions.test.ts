import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { prisma } from "../src/db/prisma.js";
import { app, bookingPayload, catalog, futureWorkday, login, resetBookings } from "./helpers.js";

describe("Authentifizierung & Berechtigungen", () => {
  beforeEach(resetBookings);
  afterAll(() => prisma.$disconnect());

  it("schützt alle Endpunkte vor nicht angemeldeten Zugriffen", async () => {
    for (const path of ["/api/bookings", "/api/calendar?from=2027-01-01&to=2027-01-07", "/api/admin/dashboard", "/api/system/users", "/api/me/dashboard"]) {
      expect((await request(app).get(path)).status).toBe(401);
    }
  });

  it("lehnt falsche Passwörter ab, ohne zu verraten, ob der Benutzer existiert", async () => {
    const a = await request(app).post("/api/auth/login").send({ email: "mitarbeiter@studio9.local", password: "falsch" });
    const b = await request(app).post("/api/auth/login").send({ email: "gibtsnicht@studio9.local", password: "falsch" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.error.message).toBe(b.body.error.message);
  });

  it("setzt ein HttpOnly-Session-Cookie und beendet die Session beim Logout", async () => {
    const agent = request.agent(app);
    const res = await agent.post("/api/auth/login").send({ email: "mitarbeiter@studio9.local", password: "Studio9-Demo!" });
    expect(res.headers["set-cookie"][0]).toMatch(/HttpOnly/);
    expect(res.headers["set-cookie"][0]).toMatch(/SameSite=Lax/);
    expect((await agent.get("/api/auth/me")).status).toBe(200);
    await agent.post("/api/auth/logout");
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("Mitarbeiter sehen nur eigene Buchungen und keine fremden Details im Kalender", async () => {
    const owner = await login("employee");
    const other = await login("employee2");
    const { service, d } = await catalog();
    const start = await futureWorkday(10);
    const created = await owner.post("/api/bookings").send(bookingPayload({ serviceId: service.id, durationOptionId: d.H1.id, startsAt: start.toISO(), title: "Vertrauliches Projekt" }));
    const id = created.body.booking.id;
    expect((await other.get(`/api/bookings/${id}`)).status).toBe(404);
    expect((await other.post(`/api/bookings/${id}/cancel`).send({})).status).toBe(404);
    expect((await other.get("/api/bookings")).body.total).toBe(0);
    const cal = await other.get(`/api/calendar?from=${start.toISODate()}&to=${start.toISODate()}&durationOptionId=${d.H1.id}`);
    const busy = cal.body.days[0].busy.find((x: { kind: string }) => x.kind === "booking");
    expect(busy.label).toBe("Belegt");
    expect(JSON.stringify(cal.body)).not.toContain("Vertrauliches Projekt");
  });

  it("Rollen: Studio-Admin verwaltet Buchungen, aber keine Benutzer; Systemadmin verwaltet Rollen", async () => {
    const employee = await login("employee");
    const studio = await login("studioAdmin");
    const sys = await login("sysAdmin");
    expect((await employee.get("/api/admin/bookings")).status).toBe(403);
    expect((await employee.put("/api/admin/settings").send({})).status).toBe(403);
    expect((await studio.get("/api/admin/bookings")).status).toBe(200);
    expect((await studio.get("/api/system/users")).status).toBe(403);
    expect((await studio.put("/api/system/settings").send({})).status).toBe(403);

    const users = await sys.get("/api/system/users");
    expect(users.status).toBe(200);
    const target = users.body.users.find((u: { email: string }) => u.email === "markus.huber@studio9.local");
    const promote = await sys.patch(`/api/system/users/${target.id}`).send({ role: "STUDIO_ADMIN" });
    expect(promote.body.user.role.code).toBe("STUDIO_ADMIN");
    await sys.patch(`/api/system/users/${target.id}`).send({ role: "EMPLOYEE" });
    // Selbst-Aussperren wird verhindert
    const me = users.body.users.find((u: { email: string }) => u.email === "admin@studio9.local");
    expect((await sys.patch(`/api/system/users/${me.id}`).send({ isActive: false })).body.error.code).toBe("SELF_LOCKOUT");
  });

  it("deaktivierte Benutzer verlieren sofort ihre Sessions", async () => {
    const victim = await login("employee2");
    const sys = await login("sysAdmin");
    const u = await prisma.user.findUniqueOrThrow({ where: { email: "markus.huber@studio9.local" } });
    await sys.patch(`/api/system/users/${u.id}`).send({ isActive: false });
    expect((await victim.get("/api/auth/me")).status).toBe(401);
    await sys.patch(`/api/system/users/${u.id}`).send({ isActive: true });
  });

  it("blockiert zustandsändernde Requests fremder Origins (CSRF)", async () => {
    const agent = await login("employee");
    const res = await agent.post("/api/bookings").set("Origin", "https://evil.example").send({});
    expect(res.status).toBe(403);
  });
});
