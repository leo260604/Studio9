import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { audit } from "../lib/audit.js";
import { forbidden, notFound, unauthorized } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { validate } from "../lib/validate.js";
import { ROLE_PERMISSIONS, type RoleCode } from "../domain/roles.js";
import { burnPasswordCheck, verifyPassword } from "../auth/password.js";
import { createSession, destroySession, revokeUserSessions } from "../auth/session.js";
import { buildLoginUrl, handleCallback, isEntraConfigured, mapEntraRole } from "../auth/entra.js";
import { requireAuth } from "../auth/middleware.js";

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: env.NODE_ENV === "test" ? 1000 : 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: { code: "RATE_LIMITED", message: "Zu viele Anmeldeversuche. Bitte warte einige Minuten." } },
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Bitte gib eine gültige E-Mail-Adresse an."),
  password: z.string().min(1, "Bitte gib dein Passwort ein.").max(200),
});

authRouter.get("/providers", (_req, res) => {
  res.json({ local: env.LOCAL_AUTH_ENABLED, entraId: isEntraConfigured() });
});

authRouter.post("/login", loginLimiter, async (req, res) => {
  if (!env.LOCAL_AUTH_ENABLED) throw forbidden("Die lokale Anmeldung ist deaktiviert. Bitte nutze Microsoft-Login.");
  const { email, password } = validate(loginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email }, include: { role: true } });
  if (!user || !user.passwordHash || !user.isActive) {
    await burnPasswordCheck(password);
    await audit({ action: "auth.login.failed", entityType: "user", ip: req.ip, metadata: { reason: "unknown_or_inactive" } });
    throw unauthorized("E-Mail-Adresse oder Passwort ist falsch.");
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    await audit({ actorId: user.id, action: "auth.login.failed", entityType: "user", entityId: user.id, ip: req.ip });
    throw unauthorized("E-Mail-Adresse oder Passwort ist falsch.");
  }
  await createSession(res, req, user.id);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await audit({ actorId: user.id, action: "auth.login", entityType: "user", entityId: user.id, ip: req.ip });
  res.json({ user: { id: user.id, email: user.email, name: user.name, role: user.role.code } });
});

authRouter.post("/logout", async (req, res) => {
  if (req.user) await audit({ actorId: req.user.id, action: "auth.logout", entityType: "user", entityId: req.user.id, ip: req.ip });
  await destroySession(req, res);
  res.status(204).end();
});

authRouter.post("/logout-all", requireAuth, async (req, res) => {
  await revokeUserSessions(req.user!.id);
  await destroySession(req, res);
  res.status(204).end();
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ user: req.user, permissions: ROLE_PERMISSIONS[req.user!.role as RoleCode] ?? [] });
});

// ── Microsoft Entra ID (OIDC) ──
const FLOW_COOKIE = "s9_oidc";

authRouter.get("/entra/login", async (_req, res) => {
  if (!isEntraConfigured()) throw notFound("Microsoft-Login ist nicht konfiguriert.");
  const { url, flow } = await buildLoginUrl();
  res.cookie(FLOW_COOKIE, JSON.stringify(flow), { httpOnly: true, secure: env.COOKIE_SECURE, sameSite: "lax", maxAge: 10 * 60_000, path: "/api/auth/entra" });
  res.redirect(url);
});

authRouter.get("/entra/callback", async (req, res) => {
  if (!isEntraConfigured()) throw notFound("Microsoft-Login ist nicht konfiguriert.");
  try {
    const flow = JSON.parse(req.cookies?.[FLOW_COOKIE] ?? "null");
    if (!flow) throw new Error("Login-Flow abgelaufen.");
    res.clearCookie(FLOW_COOKIE, { path: "/api/auth/entra" });
    const current = new URL(req.originalUrl, env.ENTRA_REDIRECT_URI);
    const identity = await handleCallback(current, flow);
    const roleCode = mapEntraRole(identity.appRoles);
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
    const user = await prisma.user.upsert({
      where: { externalId: identity.externalId },
      create: { externalId: identity.externalId, email: identity.email, name: identity.name, authProvider: "ENTRA_ID", roleId: role.id },
      // Rollen werden bei jedem Login aus Entra ID übernommen (Single Source of Truth)
      update: { email: identity.email, name: identity.name, roleId: role.id, lastLoginAt: new Date() },
    });
    if (!user.isActive) throw new Error("Benutzer deaktiviert.");
    await createSession(res, req, user.id);
    await audit({ actorId: user.id, action: "auth.login.entra", entityType: "user", entityId: user.id, ip: req.ip });
    res.redirect(env.APP_URL);
  } catch (err) {
    logger.warn({ err }, "Entra-ID-Login fehlgeschlagen");
    res.redirect(`${env.APP_URL}/login?error=sso`);
  }
});
