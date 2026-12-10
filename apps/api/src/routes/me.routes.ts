import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { requireAuth } from "../auth/middleware.js";
import { employeeDashboard } from "../services/dashboard.service.js";
import { assertValidId } from "../services/booking.service.js";

export const meRouter = Router();
meRouter.use(requireAuth);

meRouter.get("/dashboard", async (req, res) => res.json(await employeeDashboard(req.user!)));

meRouter.get("/notifications", async (req, res) => {
  const [items, unread] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: req.user!.id, channel: "IN_APP" },
      orderBy: { createdAt: "desc" },
      take: 30,
      select: { id: true, type: true, subject: true, bookingId: true, readAt: true, createdAt: true, payload: true },
    }),
    prisma.notification.count({ where: { userId: req.user!.id, channel: "IN_APP", readAt: null } }),
  ]);
  res.json({
    items: items.map(({ payload, ...n }) => ({ ...n, link: (payload as { link?: string } | null)?.link ?? null })),
    unread,
  });
});

meRouter.post("/notifications/read-all", async (req, res) => {
  await prisma.notification.updateMany({ where: { userId: req.user!.id, channel: "IN_APP", readAt: null }, data: { readAt: new Date() } });
  res.status(204).end();
});

meRouter.post("/notifications/:id/read", async (req, res) => {
  assertValidId(req.params.id as string);
  await prisma.notification.updateMany({ where: { id: req.params.id as string, userId: req.user!.id }, data: { readAt: new Date() } });
  res.status(204).end();
});

/** Datenschutz: Auskunft über die eigenen gespeicherten Daten (Art. 15 DSGVO). */
meRouter.get("/data-export", async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { email: true, name: true, department: true, costCenter: true, createdAt: true, lastLoginAt: true, role: { select: { name: true } } },
  });
  const bookings = await prisma.booking.findMany({ where: { requesterId: req.user!.id }, include: { history: true, offers: true } });
  res.setHeader("content-disposition", 'attachment; filename="studio9-meine-daten.json"');
  res.json({ exportedAt: new Date().toISOString(), user, bookings });
});
