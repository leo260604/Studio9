export type BookingEvent = "booking.requested" | "booking.confirmed" | "booking.rescheduled" | "booking.cancelled";

export interface BookingEventPayload {
  bookingId: string;
  bookingNumber: string;
  title: string;
  serviceName: string;
  startsAt: Date;
  endsAt: Date;
  when: string;
  requesterName: string;
  requesterEmail: string;
  externalCalendarEventId: string | null;
  adminLink: string;
}

export interface IntegrationProvider {
  readonly name: string;
  isEnabled(): boolean;
  /** Darf Felder zurückgeben, die an der Buchung gespeichert werden (z. B. externe Kalender-ID). */
  handle(event: BookingEvent | string, payload: BookingEventPayload): Promise<{ externalCalendarEventId?: string | null }>;
}
