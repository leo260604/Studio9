import type { NextFunction, Request, Response } from "express";
import { corsOrigins } from "../config/env.js";
import { forbidden, unauthorized } from "../lib/errors.js";
import { hasPermission, type Permission } from "../domain/roles.js";
import { resolveSession, type SessionUser } from "./session.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: SessionUser;
    }
  }
}

export async function loadUser(req: Request, _res: Response, next: NextFunction) {
  try {
    const user = await resolveSession(req);
    if (user) req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  if (!req.user) return next(unauthorized());
  next();
}

/** Serverseitige Berechtigungsprüfung – das Frontend blendet nur aus, entscheidet aber nie. */
export function requirePermission(...permissions: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(unauthorized());
    if (!permissions.every((p) => hasPermission(req.user!.role, p))) return next(forbidden());
    next();
  };
}

/**
 * CSRF-Schutz für zustandsändernde Requests: Origin bzw. Referer muss eine erlaubte Origin sein.
 * Zusätzlich verlangt die API JSON-Bodies (kein einfaches Formular-POST möglich) und SameSite-Cookies.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.get("origin") ?? (req.get("referer") ? new URL(req.get("referer")!).origin : undefined);
  const self = `${req.protocol}://${req.get("host")}`;
  if (!origin) {
    // Nicht-Browser-Clients (z. B. Tests, Server-zu-Server) senden keinen Origin-Header;
    // ohne Cookie-Session ist dort kein CSRF möglich.
    return next();
  }
  if (origin === self || corsOrigins.includes(origin)) return next();
  next(forbidden("Ungültige Herkunft der Anfrage."));
}
