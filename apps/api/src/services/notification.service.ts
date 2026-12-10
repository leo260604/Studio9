import { env } from "../config/env.js";
import type { Db } from "../db/prisma.js";
import { prisma } from "../db/prisma.js";
import type { NotificationType } from "../generated/prisma/client.js";
import { logger } from "../lib/logger.js";
import { formatRange } from "../lib/time.js";
import { statusLabel } from "../domain/statuses.js";
import { buildIcs } from "../mail/ics.js";
import { renderTemplate, subjectFor, type MailContext } from "../mail/templates.js";
import { smtpSender, type MailSender } from "../mail/transport.js";

type BookingForNotification = {
  id: string;
  bookingNumber: string;
  title: string;
  startsAt: Date;
  endsAt: Date;
  statusCode: string;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  service: { name: string };
};

const ADMIN_TYPES: NotificationType[] = ["BOOKING_REQUEST_RECEIVED_ADMIN", "RESCHEDULE_REQUESTED_ADMIN"];

function contextFor(b: BookingForNotification, extra: Partial<MailContext>, forAdmin: boolean): MailContext {
  return {
    appUrl: env.APP_URL,
    bookingNumber: b.bookingNumber,
    title: b.title,
    serviceName: b.service.name,
    when: formatRange(b.startsAt, b.endsAt),
    statusLabel: statusLabel(b.statusCode),
    requesterName: b.requesterName,
    link: `${env.APP_URL}${forAdmin ? "/admin/buchungen/" : "/buchungen/"}${b.id}`,
    ...extra,
  };
}

/**
 * Legt Benachrichtigungen transaktional an (Outbox-Pattern): Wird die Buchung zurückgerollt,
 * entstehen auch keine Benachrichtigungen. Der Versand erfolgt asynchron durch den Job-Runner.
 */
export async function notifyBooking(
  db: Db,
  type: NotificationType,
  booking: BookingForNotification,
  extra: Partial<MailContext> & { audience?: "requester" | "admins" | "both" } = {},
) {
  const audience = extra.audience ?? (ADMIN_TYPES.includes(type) ? "admins" : "requester");
  const recipients: { userId: string | null; email: string; name: string; admin: boolean }[] = [];
  if (audience === "requester" || audience === "both") {
    recipients.push({ userId: booking.requesterId, email: booking.requesterEmail, name: booking.requesterName, admin: false });
  }
  if (audience === "admins" || audience === "both") {
    const admins = await db.user.findMany({
      where: { isActive: true, role: { code: { in: ["STUDIO_ADMIN"] } } },
      select: { id: true, email: true, name: true },
    });
    for (const a of admins) if (a.id !== booking.requesterId) recipients.push({ userId: a.id, email: a.email, name: a.name, admin: true });
  }
  const emailEnabled = await isEmailEnabledFor(db, type);
  for (const r of recipients) {
    const templateType = r.admin && type === "BOOKING_CANCELLED" ? "BOOKING_CANCELLED" : type;
    const ctx = contextFor(booking, { ...extra, recipientName: r.name }, r.admin);
    const subject = subjectFor(templateType, ctx);
    const payload = { ...ctx } as object;
    await db.notification.create({
      data: { type: templateType, channel: "IN_APP", userId: r.userId, bookingId: booking.id, subject, payload, status: "SENT", sentAt: new Date() },
    });
    await db.notification.create({
      data: {
        type: templateType,
        channel: "EMAIL",
        userId: r.userId,
        bookingId: booking.id,
        recipient: r.email,
        subject,
        payload,
        status: emailEnabled ? "PENDING" : "SKIPPED",
      },
    });
  }
}

async function isEmailEnabledFor(db: Db, type: NotificationType) {
  const row = await db.systemSetting.findUnique({ where: { key: "notifications.email.disabledTypes" } });
  const disabled = Array.isArray(row?.value) ? (row!.value as string[]) : [];
  return !disabled.includes(type);
}

/** Versendet ausstehende E-Mails. Fehlgeschlagene Versuche werden bis zu 5-mal wiederholt. */
export async function dispatchPendingEmails(sender: MailSender = smtpSender, limit = 25) {
  if (!env.MAIL_ENABLED) return { sent: 0, failed: 0 };
  const pending = await prisma.notification.findMany({
    where: { channel: "EMAIL", status: { in: ["PENDING", "FAILED"] }, attempts: { lt: 5 } },
    orderBy: { createdAt: "asc" },
    take: limit,
    include: { booking: { include: { service: true } } },
  });
  let sent = 0;
  let failed = 0;
  for (const n of pending) {
    // Optimistisches "Claimen", damit parallele Instanzen nicht doppelt senden
    const claimed = await prisma.notification.updateMany({
      where: { id: n.id, status: n.status, attempts: n.attempts },
      data: { attempts: { increment: 1 } },
    });
    if (claimed.count === 0 || !n.recipient) continue;
    try {
      const ctx = (n.payload ?? {}) as unknown as MailContext;
      const rendered = renderTemplate(n.type as never, ctx);
      const b = n.booking;
      let icalEvent;
      if (b && (n.type === "BOOKING_CONFIRMED" || n.type === "BOOKING_RESCHEDULED" || (n.type === "BOOKING_CANCELLED" && b.statusCode === "CANCELLED"))) {
        const method = n.type === "BOOKING_CANCELLED" ? "CANCEL" : "REQUEST";
        icalEvent = {
          filename: `${b.bookingNumber}.ics`,
          method,
          content: buildIcs({
            uid: `${b.id}@studio9`,
            sequence: b.version,
            start: b.startsAt,
            end: b.endsAt,
            summary: `Studio 9: ${b.title}`,
            description: `${b.service.name} · ${b.bookingNumber}`,
            location: "Studio 9, Porsche Informatik",
            method,
            organizerEmail: env.MAIL_FROM.match(/<(.+)>/)?.[1] ?? env.MAIL_FROM,
            attendeeEmail: n.recipient,
          }),
        } as const;
      }
      await sender.send({ to: n.recipient, subject: rendered.subject, html: rendered.html, text: rendered.text, icalEvent });
      await prisma.notification.update({ where: { id: n.id }, data: { status: "SENT", sentAt: new Date(), lastError: null } });
      sent++;
    } catch (err) {
      failed++;
      logger.warn({ err, notificationId: n.id }, "E-Mail-Versand fehlgeschlagen");
      await prisma.notification.update({
        where: { id: n.id },
        data: { status: "FAILED", lastError: err instanceof Error ? err.message.slice(0, 500) : "Unbekannter Fehler" },
      });
    }
  }
  return { sent, failed };
}
