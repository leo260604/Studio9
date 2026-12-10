import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { audit } from "../lib/audit.js";
import { logger } from "../lib/logger.js";
import { formatRange } from "../lib/time.js";
import { isGraphConfigured } from "./m365/graph-client.js";
import { OutlookCalendarProvider } from "./m365/outlook-calendar.js";
import { TeamsWebhookProvider } from "./m365/teams.js";
import type { BookingEvent, IntegrationProvider } from "./types.js";

/**
 * Integrations-Hub: Externe Systeme werden nach erfolgreichem Commit angestoßen.
 * Fehler externer Systeme beeinträchtigen nie die Buchung selbst, sie werden protokolliert.
 */
export const providers: IntegrationProvider[] = [new OutlookCalendarProvider(), new TeamsWebhookProvider()];

export async function emitBookingEvent(event: BookingEvent, bookingId: string) {
  const active = providers.filter((p) => p.isEnabled());
  if (active.length === 0) return;
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { service: true } });
  if (!b) return;
  const payload = {
    bookingId: b.id,
    bookingNumber: b.bookingNumber,
    title: b.title,
    serviceName: b.service.name,
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    when: formatRange(b.startsAt, b.endsAt),
    requesterName: b.requesterName,
    requesterEmail: b.requesterEmail,
    externalCalendarEventId: b.externalCalendarEventId,
    adminLink: `${env.APP_URL}/admin/buchungen/${b.id}`,
  };
  for (const p of active) {
    try {
      const result = await p.handle(event, payload);
      if (result.externalCalendarEventId !== undefined) {
        await prisma.booking.update({ where: { id: b.id }, data: { externalCalendarEventId: result.externalCalendarEventId } });
      }
    } catch (err) {
      logger.error({ err, provider: p.name, event }, "Integration fehlgeschlagen");
      await audit({ action: "integration.failed", entityType: "booking", entityId: b.id, metadata: { provider: p.name, event } });
    }
  }
}

export function integrationStatus() {
  return {
    entraIdSso: Boolean(env.ENTRA_TENANT_ID && env.ENTRA_CLIENT_ID && env.ENTRA_REDIRECT_URI),
    graph: isGraphConfigured(),
    outlookCalendar: providers[0].isEnabled(),
    teams: providers[1].isEnabled(),
    sharepoint: Boolean(env.SHAREPOINT_SITE_ID),
    sharepointEmbedding: env.FRAME_ANCESTORS !== "'none'",
  };
}

/** Fire-and-forget nach dem Commit. */
export function emitAfterCommit(event: BookingEvent, bookingId: string) {
  setImmediate(() => void emitBookingEvent(event, bookingId));
}
