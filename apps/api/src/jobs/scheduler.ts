import { DateTime } from "luxon";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { logger } from "../lib/logger.js";
import { releaseExpiredHolds } from "../services/booking.service.js";
import { dispatchPendingEmails, notifyBooking } from "../services/notification.service.js";
import { getStudio } from "../services/studio.service.js";

/** Erinnerungen vor bestätigten Terminen (Vorlaufzeit konfigurierbar in den Studio-Einstellungen). */
export async function queueReminders(now = new Date()) {
  const studio = await getStudio();
  const horizon = DateTime.fromJSDate(now).plus({ hours: studio.settings.reminderHoursBefore }).toJSDate();
  const due = await prisma.booking.findMany({
    where: { statusCode: "CONFIRMED", reminderSentAt: null, startsAt: { gt: now, lte: horizon } },
    include: { service: true },
  });
  for (const b of due) {
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.booking.updateMany({ where: { id: b.id, reminderSentAt: null }, data: { reminderSentAt: now } });
      if (claimed.count === 1) await notifyBooking(tx, "BOOKING_REMINDER", b);
    });
  }
  return due.length;
}

export async function cleanupSessions() {
  const { count } = await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return count;
}

/** Ein Durchlauf aller Hintergrundaufgaben; über einen Advisory-Lock läuft er clusterweit nur einmal gleichzeitig. */
export async function runJobsOnce() {
  const lock = await prisma.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_lock(424242) AS locked`;
  if (!lock[0]?.locked) return;
  try {
    const released = await releaseExpiredHolds(prisma);
    const reminders = await queueReminders();
    const mail = await dispatchPendingEmails();
    const sessions = await cleanupSessions();
    if (released || reminders || mail.sent || mail.failed || sessions) logger.info({ released, reminders, mail, sessions }, "Jobs ausgeführt");
  } finally {
    await prisma.$queryRaw`SELECT pg_advisory_unlock(424242)::text`;
  }
}

export function startScheduler() {
  if (!env.JOBS_ENABLED) return () => undefined;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runJobsOnce();
    } catch (err) {
      logger.error({ err }, "Job-Durchlauf fehlgeschlagen");
    } finally {
      running = false;
    }
  };
  const timer = setInterval(tick, env.JOB_INTERVAL_SECONDS * 1000);
  void tick();
  return () => clearInterval(timer);
}
