import type { Db } from "../db/prisma.js";
import { prisma } from "../db/prisma.js";
import { notFound } from "../lib/errors.js";

export const DEFAULT_STUDIO_SLUG = "studio-9";

/**
 * Die Plattform ist mandantenfähig für mehrere Studios ausgelegt (studioId in allen Buchungen).
 * Aktuell gibt es ein Studio; weitere können per Datenbank angelegt werden.
 */
export async function getStudio(slug = DEFAULT_STUDIO_SLUG, db: Db = prisma) {
  const studio = await db.studio.findUnique({ where: { slug }, include: { settings: true } });
  if (!studio || !studio.settings) throw notFound("Studio nicht gefunden.");
  return { ...studio, settings: studio.settings };
}
export type StudioWithSettings = Awaited<ReturnType<typeof getStudio>>;
