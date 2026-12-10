import type { Db } from "../db/prisma.js";
import { prisma } from "../db/prisma.js";
import { logger } from "./logger.js";

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  ip?: string | null;
  metadata?: Record<string, unknown>;
}

/** Audit-Log: wer hat wann was an welchem Objekt geändert. Enthält bewusst keine Inhaltsdaten (Datenminimierung). */
export async function audit(entry: AuditEntry, db: Db = prisma) {
  try {
    await db.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        ip: entry.ip ?? null,
        metadata: (entry.metadata ?? undefined) as object | undefined,
      },
    });
  } catch (err) {
    logger.error({ err, action: entry.action }, "Audit-Log konnte nicht geschrieben werden");
    if (db !== prisma) throw err;
  }
}
