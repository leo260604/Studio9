import { createHash, randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  role: string;
  department: string | null;
  costCenter: string | null;
  authProvider: string;
}

export async function createSession(res: Response, req: Request, userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_HOURS * 3600_000);
  await prisma.session.create({
    data: {
      tokenHash: sha256(token),
      userId,
      expiresAt,
      ip: req.ip ?? null,
      userAgent: req.get("user-agent")?.slice(0, 200) ?? null,
    },
  });
  res.cookie(env.SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAMESITE,
    path: "/",
    expires: expiresAt,
  });
}

export async function destroySession(req: Request, res: Response) {
  const token = req.cookies?.[env.SESSION_COOKIE_NAME];
  if (token) await prisma.session.deleteMany({ where: { tokenHash: sha256(token) } });
  res.clearCookie(env.SESSION_COOKIE_NAME, { path: "/", httpOnly: true, secure: env.COOKIE_SECURE, sameSite: env.COOKIE_SAMESITE });
}

/** Lädt die Session, prüft absolute und Leerlauf-Ablaufzeit und aktualisiert lastSeenAt (gedrosselt). */
export async function resolveSession(req: Request): Promise<SessionUser | null> {
  const token = req.cookies?.[env.SESSION_COOKIE_NAME];
  if (!token || typeof token !== "string" || token.length > 100) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(token) },
    include: { user: { include: { role: true } } },
  });
  if (!session) return null;
  const now = Date.now();
  const idleLimit = session.lastSeenAt.getTime() + env.SESSION_IDLE_MINUTES * 60_000;
  if (session.expiresAt.getTime() < now || idleLimit < now || !session.user.isActive) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
    return null;
  }
  if (now - session.lastSeenAt.getTime() > 60_000) {
    await prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
  }
  const u = session.user;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role.code,
    department: u.department,
    costCenter: u.costCenter,
    authProvider: u.authProvider,
  };
}

export async function revokeUserSessions(userId: string) {
  await prisma.session.deleteMany({ where: { userId } });
}
