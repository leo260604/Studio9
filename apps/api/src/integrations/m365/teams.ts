import { env } from "../../config/env.js";
import type { BookingEventPayload, IntegrationProvider } from "../types.js";

/**
 * Postet Statusmeldungen in einen Teams-Kanal des Studio-9-Teams über einen
 * Workflows-/Incoming-Webhook (TEAMS_WEBHOOK_URL). Für Graph-basierte Kanalnachrichten
 * siehe docs/microsoft-365.md (ChannelMessage.Send, delegiert).
 */
export class TeamsWebhookProvider implements IntegrationProvider {
  readonly name = "teams-webhook";
  isEnabled() {
    return Boolean(env.TEAMS_WEBHOOK_URL);
  }
  async handle(event: string, b: BookingEventPayload) {
    if (!["booking.requested", "booking.confirmed", "booking.cancelled"].includes(event)) return {};
    const titles: Record<string, string> = {
      "booking.requested": "Neue Buchungsanfrage",
      "booking.confirmed": "Buchung bestätigt",
      "booking.cancelled": "Buchung storniert",
    };
    const card = {
      type: "message",
      attachments: [
        {
          contentType: "application/vnd.microsoft.card.adaptive",
          content: {
            $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
            type: "AdaptiveCard",
            version: "1.4",
            body: [
              { type: "TextBlock", size: "Medium", weight: "Bolder", text: `${titles[event]}: ${b.bookingNumber}` },
              { type: "FactSet", facts: [
                { title: "Titel", value: b.title },
                { title: "Service", value: b.serviceName },
                { title: "Termin", value: b.when },
              ] },
            ],
            actions: [{ type: "Action.OpenUrl", title: "In Studio 9 öffnen", url: b.adminLink }],
          },
        },
      ],
    };
    const res = await fetch(env.TEAMS_WEBHOOK_URL!, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(card) });
    if (!res.ok) throw new Error(`Teams-Webhook antwortete mit ${res.status}`);
    return {};
  }
}
