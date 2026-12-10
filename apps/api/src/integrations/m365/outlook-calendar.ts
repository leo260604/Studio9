import { env } from "../../config/env.js";
import { graphRequest, isGraphConfigured } from "./graph-client.js";
import type { BookingEventPayload, IntegrationProvider } from "../types.js";

/**
 * Spiegelt verbindlich bestätigte Buchungen in den Outlook-Kalender des Studio-Ressourcenpostfachs
 * (GRAPH_CALENDAR_MAILBOX). Benötigt die App-Berechtigung Calendars.ReadWrite, eingeschränkt per
 * Application Access Policy bzw. RBAC for Applications auf genau dieses Postfach.
 */
export class OutlookCalendarProvider implements IntegrationProvider {
  readonly name = "outlook-calendar";
  isEnabled() {
    return isGraphConfigured() && Boolean(env.GRAPH_CALENDAR_MAILBOX);
  }

  private body(b: BookingEventPayload) {
    return {
      subject: `Studio 9: ${b.title}`,
      body: { contentType: "text", content: `${b.serviceName} · ${b.bookingNumber}\nAntragsteller: ${b.requesterName}` },
      start: { dateTime: b.startsAt.toISOString().slice(0, 19), timeZone: "UTC" },
      end: { dateTime: b.endsAt.toISOString().slice(0, 19), timeZone: "UTC" },
      location: { displayName: "Studio 9" },
      attendees: [{ emailAddress: { address: b.requesterEmail, name: b.requesterName }, type: "required" }],
      showAs: "busy",
      transactionId: b.bookingId,
    };
  }

  async handle(event: string, b: BookingEventPayload) {
    const mailbox = encodeURIComponent(env.GRAPH_CALENDAR_MAILBOX!);
    if (event === "booking.confirmed" && !b.externalCalendarEventId) {
      const created = await graphRequest<{ id: string }>("POST", `/users/${mailbox}/events`, this.body(b));
      return { externalCalendarEventId: created.id };
    }
    if (event === "booking.rescheduled" && b.externalCalendarEventId) {
      await graphRequest("PATCH", `/users/${mailbox}/events/${encodeURIComponent(b.externalCalendarEventId)}`, this.body(b));
    }
    if (event === "booking.cancelled" && b.externalCalendarEventId) {
      await graphRequest("POST", `/users/${mailbox}/events/${encodeURIComponent(b.externalCalendarEventId)}/cancel`, {
        comment: "Die Studio-9-Buchung wurde storniert.",
      });
      return { externalCalendarEventId: null };
    }
    return {};
  }
}
