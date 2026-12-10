import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../auth/middleware.js";
import { validate } from "../lib/validate.js";
import { unprocessable } from "../lib/errors.js";
import { computeAvailability } from "../services/availability.service.js";
import { getStudio } from "../services/studio.service.js";
import { isAdmin } from "../services/booking.service.js";

export const calendarRouter = Router();
calendarRouter.use(requireAuth);

const querySchema = z.object({
  from: z.string().date("from muss ein Datum (JJJJ-MM-TT) sein."),
  to: z.string().date("to muss ein Datum (JJJJ-MM-TT) sein."),
  durationOptionId: z.string().uuid().optional(),
  excludeBookingId: z.string().uuid().optional(),
});

calendarRouter.get("/", async (req, res) => {
  const q = validate(querySchema, req.query);
  const studio = await getStudio();
  let minutes = 60;
  if (q.durationOptionId) {
    const d = await prisma.durationOption.findUnique({ where: { id: q.durationOptionId } });
    if (!d) throw unprocessable("Unbekannte Dauer.");
    minutes = d.minutes;
  }
  // Eine Buchung darf beim Bearbeiten ihren eigenen Slot nicht blockieren – nur bei eigener Buchung bzw. als Admin.
  let excludeBookingId: string | undefined;
  if (q.excludeBookingId) {
    const b = await prisma.booking.findUnique({ where: { id: q.excludeBookingId }, select: { requesterId: true } });
    if (b && (b.requesterId === req.user!.id || isAdmin(req.user!))) excludeBookingId = q.excludeBookingId;
  }
  const days = await computeAvailability(studio, {
    from: q.from,
    to: q.to,
    durationMinutes: minutes,
    viewerId: req.user!.id,
    isAdmin: isAdmin(req.user!),
    excludeBookingId,
  });
  res.json({ timezone: studio.timezone, durationMinutes: minutes, bufferMinutes: studio.settings.bufferMinutes, days });
});
