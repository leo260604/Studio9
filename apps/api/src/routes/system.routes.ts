import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { requirePermission } from "../auth/middleware.js";
import { hashPassword } from "../auth/password.js";
import { revokeUserSessions } from "../auth/session.js";
import { PERMISSIONS } from "../domain/roles.js";
import { audit } from "../lib/audit.js";
import { conflict, notFound, unprocessable } from "../lib/errors.js";
import { validate } from "../lib/validate.js";
import { integrationStatus } from "../integrations/index.js";
import { smtpSender } from "../mail/transport.js";
import { renderTemplate } from "../mail/templates.js";
import { env } from "../config/env.js";
import { assertValidId } from "../services/booking.service.js";

export const systemRouter = Router();

const passwordSchema = z
  .string()
  .min(12, "Mindestens 12 Zeichen.")
  .max(200)
  .regex(/[A-Za-z]/, "Mindestens ein Buchstabe.")
  .regex(/[0-9]/, "Mindestens eine Ziffer.");

const userSelect = {
  id: true, email: true, name: true, department: true, costCenter: true, isActive: true, authProvider: true,
  lastLoginAt: true, createdAt: true, role: { select: { code: true, name: true } },
} as const;

// ── Benutzerverwaltung (nur Systemadministratoren) ──
const users = Router();
users.use(requirePermission(PERMISSIONS.USER_MANAGE));

users.get("/", async (req, res) => {
  const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
  res.json({
    users: await prisma.user.findMany({
      where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {},
      select: userSelect,
      orderBy: { name: "asc" },
      take: 200,
    }),
    roles: await prisma.role.findMany({ orderBy: { name: "asc" } }),
  });
});

users.post("/", async (req, res) => {
  const input = validate(
    z.object({
      email: z.string().trim().toLowerCase().email(),
      name: z.string().trim().min(2).max(120),
      role: z.enum(["EMPLOYEE", "STUDIO_ADMIN", "SYSTEM_ADMIN"]),
      department: z.string().trim().max(120).optional(),
      costCenter: z.string().trim().max(20).optional(),
      password: passwordSchema,
    }),
    req.body,
  );
  if (await prisma.user.findUnique({ where: { email: input.email } })) throw conflict("Ein Benutzer mit dieser E-Mail-Adresse existiert bereits.", "EMAIL_TAKEN");
  const role = await prisma.role.findUniqueOrThrow({ where: { code: input.role } });
  const user = await prisma.user.create({
    data: { email: input.email, name: input.name, department: input.department, costCenter: input.costCenter, roleId: role.id, passwordHash: await hashPassword(input.password) },
    select: userSelect,
  });
  await audit({ actorId: req.user!.id, action: "user.create", entityType: "user", entityId: user.id, ip: req.ip, metadata: { role: input.role } });
  res.status(201).json({ user });
});

users.patch("/:userId", async (req, res) => {
  const id = req.params.userId as string;
  assertValidId(id);
  const input = validate(
    z.object({
      name: z.string().trim().min(2).max(120).optional(),
      role: z.enum(["EMPLOYEE", "STUDIO_ADMIN", "SYSTEM_ADMIN"]).optional(),
      isActive: z.boolean().optional(),
      department: z.string().trim().max(120).nullable().optional(),
      costCenter: z.string().trim().max(20).nullable().optional(),
      password: passwordSchema.optional(),
    }),
    req.body,
  );
  const existing = await prisma.user.findUnique({ where: { id }, include: { role: true } });
  if (!existing) throw notFound("Benutzer nicht gefunden.");
  if (id === req.user!.id && (input.role && input.role !== existing.role.code || input.isActive === false)) {
    throw unprocessable("Du kannst deine eigene Rolle bzw. deinen eigenen Zugang nicht ändern.", "SELF_LOCKOUT");
  }
  const roleId = input.role ? (await prisma.role.findUniqueOrThrow({ where: { code: input.role } })).id : undefined;
  const user = await prisma.user.update({
    where: { id },
    data: {
      name: input.name,
      department: input.department,
      costCenter: input.costCenter,
      isActive: input.isActive,
      roleId,
      passwordHash: input.password ? await hashPassword(input.password) : undefined,
    },
    select: userSelect,
  });
  if (input.isActive === false || input.role || input.password) await revokeUserSessions(id);
  await audit({
    actorId: req.user!.id,
    action: "user.update",
    entityType: "user",
    entityId: id,
    ip: req.ip,
    metadata: { role: input.role, isActive: input.isActive, passwordReset: Boolean(input.password) },
  });
  res.json({ user });
});

systemRouter.use("/users", users);

// ── Systemeinstellungen ──
const system = Router();
system.use(requirePermission(PERMISSIONS.SYSTEM_CONFIGURE));

const SETTING_KEYS = {
  "notifications.email.disabledTypes": z.array(z.string()).max(20),
  "platform.announcement": z.string().max(500),
  "privacy.retentionMonths": z.number().int().min(1).max(120),
} as const;

system.get("/settings", async (_req, res) => {
  const rows = await prisma.systemSetting.findMany();
  res.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])), integrations: integrationStatus() });
});
system.put("/settings", async (req, res) => {
  const body = validate(z.record(z.string(), z.unknown()), req.body);
  for (const [key, value] of Object.entries(body)) {
    const schema = SETTING_KEYS[key as keyof typeof SETTING_KEYS];
    if (!schema) throw unprocessable(`Unbekannte Einstellung: ${key}`);
    const parsed = validate(schema, value);
    await prisma.systemSetting.upsert({ where: { key }, create: { key, value: parsed as never, updatedById: req.user!.id }, update: { value: parsed as never, updatedById: req.user!.id } });
  }
  await audit({ actorId: req.user!.id, action: "system.settings.update", entityType: "system", ip: req.ip, metadata: { keys: Object.keys(body) } });
  const rows = await prisma.systemSetting.findMany();
  res.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
});

system.get("/audit-logs", async (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, include: { actor: { select: { name: true, email: true } } }, skip: (page - 1) * 50, take: 50 }),
    prisma.auditLog.count(),
  ]);
  res.json({ items, total, page, pageSize: 50 });
});

system.get("/notifications", async (_req, res) => {
  const [items, stats] = await Promise.all([
    prisma.notification.findMany({ where: { channel: "EMAIL" }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, type: true, recipient: true, subject: true, status: true, attempts: true, lastError: true, sentAt: true, createdAt: true } }),
    prisma.notification.groupBy({ by: ["status"], where: { channel: "EMAIL" }, _count: { _all: true } }),
  ]);
  res.json({ items, stats: stats.map((s) => ({ status: s.status, count: s._count._all })) });
});

system.post("/test-mail", async (req, res) => {
  const mail = renderTemplate("STATUS_CHANGED", {
    appUrl: env.APP_URL,
    recipientName: req.user!.name,
    bookingNumber: "S9-TEST",
    title: "Testnachricht",
    statusLabel: "Test",
    message: "Wenn du diese E-Mail liest, funktioniert der Mailversand von Studio 9.",
    link: env.APP_URL,
  });
  try {
    await smtpSender.send({ to: req.user!.email, ...mail, subject: "Studio 9 – Test-E-Mail" });
    res.json({ ok: true, to: req.user!.email });
  } catch (err) {
    throw unprocessable(`Versand fehlgeschlagen: ${err instanceof Error ? err.message : "unbekannt"}`, "MAIL_FAILED");
  }
});

systemRouter.use(system);
