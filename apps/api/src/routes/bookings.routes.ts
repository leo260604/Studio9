import { Router } from "express";
import { requireAuth, requirePermission } from "../auth/middleware.js";
import { PERMISSIONS } from "../domain/roles.js";
import {
  cancelSchema,
  createBookingSchema,
  listQuerySchema,
  respondOfferSchema,
  rescheduleSchema,
  updateBookingSchema,
} from "../domain/schemas.js";
import { validate } from "../lib/validate.js";
import * as bookings from "../services/booking.service.js";

export const bookingsRouter = Router();
bookingsRouter.use(requireAuth);

bookingsRouter.param("id", (_req, _res, next, id) => {
  bookings.assertValidId(String(id));
  next();
});

bookingsRouter.get("/", requirePermission(PERMISSIONS.BOOKING_READ_OWN), async (req, res) => {
  res.json(await bookings.listBookings(req.user!, validate(listQuerySchema, req.query)));
});

bookingsRouter.post("/", requirePermission(PERMISSIONS.BOOKING_CREATE), async (req, res) => {
  const input = validate(createBookingSchema, req.body);
  const booking = await bookings.createBooking(req.user!, input, { ip: req.ip });
  res.status(201).json({ booking });
});

bookingsRouter.get("/:id", requirePermission(PERMISSIONS.BOOKING_READ_OWN), async (req, res) => {
  res.json({ booking: await bookings.getBookingDetail(req.user!, req.params.id as string) });
});

bookingsRouter.patch("/:id", requirePermission(PERMISSIONS.BOOKING_MANAGE_OWN), async (req, res) => {
  const input = validate(updateBookingSchema, req.body);
  res.json({ booking: await bookings.updateBooking(req.user!, req.params.id as string, input, { ip: req.ip }) });
});

bookingsRouter.post("/:id/cancel", requirePermission(PERMISSIONS.BOOKING_MANAGE_OWN), async (req, res) => {
  const { reason } = validate(cancelSchema, req.body ?? {});
  res.json({ booking: await bookings.changeStatus(req.user!, req.params.id as string, "CANCELLED", { comment: reason, ip: req.ip }) });
});

bookingsRouter.post("/:id/offers/:offerId/respond", requirePermission(PERMISSIONS.BOOKING_MANAGE_OWN), async (req, res) => {
  const input = validate(respondOfferSchema, req.body);
  bookings.assertValidId(req.params.offerId as string);
  res.json({ booking: await bookings.respondToOffer(req.user!, req.params.id as string, req.params.offerId as string, input, { ip: req.ip }) });
});

bookingsRouter.post("/:id/reschedule", requirePermission(PERMISSIONS.BOOKING_MANAGE_OWN), async (req, res) => {
  const input = validate(rescheduleSchema, req.body);
  res.status(201).json({ request: await bookings.requestReschedule(req.user!, req.params.id as string, input, { ip: req.ip }) });
});
