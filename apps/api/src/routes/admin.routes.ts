import { Router } from "express";
import { DateTime } from "luxon";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { requirePermission } from "../auth/middleware.js";
import { PERMISSIONS } from "../domain/roles.js";
import {
  createOfferSchema,
  decideRescheduleSchema,
  listQuerySchema,
  noteSchema,
  statusChangeSchema,
  updateBookingSchema,
} from "../domain/schemas.js";
import { audit } from "../lib/audit.js";
import { notFound, unprocessable } from "../lib/errors.js";
import { validate } from "../lib/validate.js";
import * as bookings from "../services/booking.service.js";
import { adminDashboard, utilization } from "../services/dashboard.service.js";
import { austrianHolidays } from "../services/holidays.js";
import { getStudio } from "../services/studio.service.js";

export const adminRouter = Router();
adminRouter.use(requirePermission(PERMISSIONS.BOOKING_READ_ALL));

adminRouter.param("id", (_req, _res, next, id) => {
  bookings.assertValidId(String(id));
  next();
});

// ── Dashboard ──
adminRouter.get("/dashboard", async (_req, res) => res.json(await adminDashboard()));
adminRouter.get("/utilization", async (_req, res) => res.json({ weeks: await utilization(8, 12) }));

// ── Buchungsverwaltung ──
adminRouter.get("/bookings", async (req, res) => {
  res.json(await bookings.listBookings(req.user!, validate(listQuerySchema, req.query), { all: true }));
});
adminRouter.get("/bookings/:id", async (req, res) => {
  res.json({ booking: await bookings.getBookingDetail(req.user!, req.params.id as string) });
});
adminRouter.patch("/bookings/:id", requirePermission(PERMISSIONS.BOOKING_MANAGE_ALL), async (req, res) => {
  const input = validate(updateBookingSchema, req.body);
  res.json({ booking: await bookings.updateBooking(req.user!, req.params.id as string, input, { ip: req.ip }) });
});
adminRouter.post("/bookings/:id/status", requirePermission(PERMISSIONS.BOOKING_MANAGE_ALL), async (req, res) => {
  const { status, comment } = validate(statusChangeSchema, req.body);
  res.json({ booking: await bookings.changeStatus(req.user!, req.params.id as string, status, { comment, ip: req.ip }) });
});
adminRouter.post("/bookings/:id/offers", requirePermission(PERMISSIONS.OFFER_MANAGE), async (req, res) => {
  const input = validate(createOfferSchema, req.body);
  res.status(201).json({ offer: await bookings.createOffer(req.user!, req.params.id as string, input, { ip: req.ip }) });
});
adminRouter.post("/bookings/:id/notes", requirePermission(PERMISSIONS.BOOKING_MANAGE_ALL), async (req, res) => {
  const { body } = validate(noteSchema, req.body);
  res.status(201).json({ note: await bookings.addNote(req.user!, req.params.id as string, body) });
});
adminRouter.post("/bookings/:id/reschedule/:requestId/decide", requirePermission(PERMISSIONS.BOOKING_MANAGE_ALL), async (req, res) => {
  const input = validate(decideRescheduleSchema, req.body);
  bookings.assertValidId(req.params.requestId as string);
  res.json({ booking: await bookings.decideReschedule(req.user!, req.params.id as string, req.params.requestId as string, input, { ip: req.ip }) });
});

// ── Kalenderverwaltung ──
const calendarAdmin = Router();
calendarAdmin.use(requirePermission(PERMISSIONS.CALENDAR_CONFIGURE));
adminRouter.use(calendarAdmin);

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

calendarAdmin.get("/settings", async (_req, res) => {
  const studio = await getStudio();
  res.json({ studio, settings: studio.settings });
});
calendarAdmin.put("/settings", async (req, res) => {
  const input = validate(settingsSchema, req.body);
  const studio = await getStudio();
  const settings = await prisma.studioSettings.update({ where: { studioId: studio.id }, data: input });
  await audit({ actorId: req.user!.id, action: "studio.settings.update", entityType: "studio", entityId: studio.id, ip: req.ip, metadata: input });
  res.json({ settings });
});

const windowSchema = z
  .object({ weekday: z.number().int().min(1).max(7), startMinute: z.number().int().min(0).max(1439), endMinute: z.number().int().min(1).max(1440) })
  .refine((w) => w.endMinute > w.startMinute, "Ende muss nach Beginn liegen.");
const availabilitySchema = z.object({ windows: z.array(windowSchema).max(50) });

calendarAdmin.get("/availability", async (_req, res) => {
  const studio = await getStudio();
  res.json({ windows: await prisma.availability.findMany({ where: { studioId: studio.id }, orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] }) });
});
calendarAdmin.put("/availability", async (req, res) => {
  const { windows } = validate(availabilitySchema, req.body);
  for (const day of [1, 2, 3, 4, 5, 6, 7]) {
    const w = windows.filter((x) => x.weekday === day).sort((a, b) => a.startMinute - b.startMinute);
    for (let i = 1; i < w.length; i++) if (w[i].startMinute < w[i - 1].endMinute) throw unprocessable("Zeitfenster eines Tages dürfen sich nicht überschneiden.");
  }
  const studio = await getStudio();
  const saved = await prisma.$transaction(async (tx) => {
    await tx.availability.deleteMany({ where: { studioId: studio.id } });
    await tx.availability.createMany({ data: windows.map((w) => ({ ...w, studioId: studio.id })) });
    return tx.availability.findMany({ where: { studioId: studio.id }, orderBy: [{ weekday: "asc" }, { startMinute: "asc" }] });
  });
  await audit({ actorId: req.user!.id, action: "studio.availability.update", entityType: "studio", entityId: studio.id, ip: req.ip, metadata: { count: windows.length } });
  res.json({ windows: saved });
});

const blockedSchema = z
  .object({
    type: z.enum(["MAINTENANCE", "HOLIDAY", "CLOSURE", "INTERNAL"]),
    title: z.string().trim().min(2).max(120),
    note: z.string().trim().max(1000).optional(),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }),
    allDay: z.boolean().default(false),
  })
  .refine((b) => new Date(b.endsAt) > new Date(b.startsAt), { message: "Ende muss nach Beginn liegen.", path: ["endsAt"] });

calendarAdmin.get("/blocked-times", async (req, res) => {
  const studio = await getStudio();
  const from = typeof req.query.from === "string" ? new Date(req.query.from) : DateTime.now().minus({ days: 30 }).toJSDate();
  res.json({
    blockedTimes: await prisma.blockedTime.findMany({ where: { studioId: studio.id, endsAt: { gte: from } }, orderBy: { startsAt: "asc" }, take: 500 }),
  });
});
calendarAdmin.post("/blocked-times", async (req, res) => {
  const input = validate(blockedSchema, req.body);
  const studio = await getStudio();
  const startsAt = new Date(input.startsAt);
  const endsAt = new Date(input.endsAt);
  // Hinweis auf bereits bestehende Buchungen im Sperrzeitraum (werden nicht automatisch storniert)
  const conflicts = await prisma.booking.findMany({
    where: { studioId: studio.id, holdsSlot: true, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
    select: { id: true, bookingNumber: true, title: true, startsAt: true },
  });
  const blocked = await prisma.blockedTime.create({ data: { ...input, startsAt, endsAt, studioId: studio.id, createdById: req.user!.id } });
  await audit({ actorId: req.user!.id, action: "blocked_time.create", entityType: "blocked_time", entityId: blocked.id, ip: req.ip });
  res.status(201).json({ blockedTime: blocked, conflicts });
});
calendarAdmin.delete("/blocked-times/:blockedId", async (req, res) => {
  const id = req.params.blockedId as string;
  bookings.assertValidId(id);
  const existing = await prisma.blockedTime.findUnique({ where: { id } });
  if (!existing) throw notFound("Sperrzeit nicht gefunden.");
  await prisma.blockedTime.delete({ where: { id } });
  await audit({ actorId: req.user!.id, action: "blocked_time.delete", entityType: "blocked_time", entityId: id, ip: req.ip });
  res.status(204).end();
});
calendarAdmin.post("/blocked-times/holidays", async (req, res) => {
  const { year } = validate(z.object({ year: z.coerce.number().int().min(2020).max(2100) }), req.body);
  const studio = await getStudio();
  const holidays = austrianHolidays(year);
  let created = 0;
  for (const h of holidays) {
    const start = DateTime.fromISO(h.date, { zone: studio.timezone }).startOf("day");
    const exists = await prisma.blockedTime.findFirst({ where: { studioId: studio.id, type: "HOLIDAY", startsAt: start.toJSDate() } });
    if (exists) continue;
    await prisma.blockedTime.create({
      data: { studioId: studio.id, type: "HOLIDAY", title: h.name, startsAt: start.toJSDate(), endsAt: start.plus({ days: 1 }).toJSDate(), allDay: true, createdById: req.user!.id },
    });
    created++;
  }
  await audit({ actorId: req.user!.id, action: "blocked_time.import_holidays", entityType: "studio", entityId: studio.id, ip: req.ip, metadata: { year, created } });
  res.json({ created, total: holidays.length });
});

// ── Paketregeln (konfigurierbare Paketzuordnung) ──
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
calendarAdmin.get("/package-rules", async (_req, res) => {
  res.json({ rules: await prisma.packageRule.findMany({ include: { service: true, durationOption: true }, orderBy: [{ priority: "desc" }, { name: "asc" }] }) });
});
calendarAdmin.post("/package-rules", async (req, res) => {
  const rule = await prisma.packageRule.create({ data: validate(ruleSchema, req.body) });
  await audit({ actorId: req.user!.id, action: "package_rule.create", entityType: "package_rule", entityId: rule.id, ip: req.ip });
  res.status(201).json({ rule });
});
calendarAdmin.put("/package-rules/:ruleId", async (req, res) => {
  const id = req.params.ruleId as string;
  bookings.assertValidId(id);
  const rule = await prisma.packageRule.update({ where: { id }, data: validate(ruleSchema, req.body) }).catch(() => {
    throw notFound("Regel nicht gefunden.");
  });
  await audit({ actorId: req.user!.id, action: "package_rule.update", entityType: "package_rule", entityId: id, ip: req.ip });
  res.json({ rule });
});
calendarAdmin.delete("/package-rules/:ruleId", async (req, res) => {
  const id = req.params.ruleId as string;
  bookings.assertValidId(id);
  await prisma.packageRule.delete({ where: { id } }).catch(() => {
    throw notFound("Regel nicht gefunden.");
  });
  await audit({ actorId: req.user!.id, action: "package_rule.delete", entityType: "package_rule", entityId: id, ip: req.ip });
  res.status(204).end();
});
