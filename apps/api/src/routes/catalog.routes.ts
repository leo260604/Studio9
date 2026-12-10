import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../auth/middleware.js";
import { getStudio } from "../services/studio.service.js";
import { resolvePackage } from "../domain/packages.js";
import { badRequest } from "../lib/errors.js";

export const catalogRouter = Router();
catalogRouter.use(requireAuth);

catalogRouter.get("/", async (_req, res) => {
  const [services, durations, statuses, studio, announcement] = await Promise.all([
    prisma.bookingService.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
    prisma.durationOption.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } }),
    prisma.bookingStatus.findMany({ orderBy: { sortOrder: "asc" } }),
    getStudio(),
    prisma.systemSetting.findUnique({ where: { key: "platform.announcement" } }),
  ]);
  res.json({
    services,
    durations,
    statuses,
    announcement: typeof announcement?.value === "string" && announcement.value.trim() ? announcement.value : null,
    studio: {
      id: studio.id,
      name: studio.name,
      timezone: studio.timezone,
      location: studio.location,
      settings: {
        bufferMinutes: studio.settings.bufferMinutes,
        slotIntervalMinutes: studio.settings.slotIntervalMinutes,
        minLeadHours: studio.settings.minLeadHours,
        maxAdvanceDays: studio.settings.maxAdvanceDays,
        allowWeekends: studio.settings.allowWeekends,
        requestHoldHours: studio.settings.requestHoldHours,
      },
    },
  });
});

/** Liefert das Paket, das die konfigurierten Regeln für Service + Dauer ergeben. */
catalogRouter.get("/package", async (req, res) => {
  const { serviceId, durationOptionId } = req.query as Record<string, string | undefined>;
  if (!serviceId || !durationOptionId) throw badRequest("serviceId und durationOptionId sind erforderlich.");
  const [service, rules] = await Promise.all([
    prisma.bookingService.findUnique({ where: { id: serviceId } }),
    prisma.packageRule.findMany({ where: { isActive: true } }),
  ]);
  if (!service) throw badRequest("Unbekannter Service.");
  res.json({ package: resolvePackage(rules, { serviceId, category: service.category, durationOptionId }) });
});
