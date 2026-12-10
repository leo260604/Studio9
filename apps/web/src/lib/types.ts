export type RoleCode = "EMPLOYEE" | "STUDIO_ADMIN" | "SYSTEM_ADMIN";
export type StatusCode = "REQUESTED" | "IN_REVIEW" | "OFFERED" | "APPROVAL_PENDING" | "CONFIRMED" | "COMPLETED" | "REJECTED" | "CANCELLED";

export interface User {
  id: string;
  email: string;
  name: string;
  role: RoleCode;
  department: string | null;
  costCenter: string | null;
  authProvider: string;
}

export interface Service {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: "RECORDING" | "LIVE";
  icon: string;
}
export interface DurationOption {
  id: string;
  key: string;
  label: string;
  minutes: number;
}
export interface BookingStatus {
  code: StatusCode;
  label: string;
  description: string | null;
  isTerminal: boolean;
}
export interface Catalog {
  services: Service[];
  durations: DurationOption[];
  statuses: BookingStatus[];
  announcement: string | null;
  studio: {
    id: string;
    name: string;
    timezone: string;
    location: string | null;
    settings: { bufferMinutes: number; slotIntervalMinutes: number; minLeadHours: number; maxAdvanceDays: number; allowWeekends: boolean; requestHoldHours: number };
  };
}
export interface PackageRule {
  id: string;
  name: string;
  description: string | null;
  serviceId: string | null;
  category: "RECORDING" | "LIVE" | null;
  durationOptionId: string | null;
  includes: string[];
  priceCents: number | null;
  priority: number;
  isActive: boolean;
  service?: Service | null;
  durationOption?: DurationOption | null;
}

export interface Booking {
  id: string;
  bookingNumber: string;
  title: string;
  description: string | null;
  statusCode: StatusCode;
  status: BookingStatus;
  service: Service;
  serviceId: string;
  durationOption: DurationOption;
  durationOptionId: string;
  packageName: string | null;
  requesterId: string;
  requesterName: string;
  requesterEmail: string;
  costCenter: string;
  speakerCount: number | null;
  technicalRequirements: string | null;
  microphones: number | null;
  additionalSupport: string | null;
  specialRequests: string | null;
  startsAt: string;
  endsAt: string;
  holdsSlot: boolean;
  holdExpiresAt: string | null;
  cancellationReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  hasPendingReschedule?: boolean;
}

export interface Offer {
  id: string;
  number: number;
  status: "SENT" | "ACCEPTED" | "DECLINED" | "SUPERSEDED";
  items: { label: string; quantity: number; unitPriceCents: number }[];
  totalCents: number;
  currency: string;
  validUntil: string | null;
  notes: string | null;
  confirmedCostCenter: string | null;
  createdAt: string;
}
export interface HistoryEntry {
  id: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  actorName: string;
  comment: string | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  createdAt: string;
}
export interface RescheduleRequest {
  id: string;
  proposedStart: string;
  proposedEnd: string;
  reason: string | null;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "WITHDRAWN";
  decisionNote: string | null;
  createdAt: string;
}
export interface BookingDetail extends Booking {
  history: HistoryEntry[];
  offers: Offer[];
  rescheduleRequests: RescheduleRequest[];
  notes?: { id: string; body: string; createdAt: string; author: { name: string } | null }[];
  allowedTransitions: StatusCode[];
  permissions: { canEdit: boolean; canCancel: boolean; canRequestReschedule: boolean; canRespondOffer: boolean; canManage: boolean; isActive: boolean };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Slot {
  start: string;
  end: string;
  available: boolean;
  reason?: "past" | "lead_time" | "booked" | "blocked";
}
export interface BusyInterval {
  id: string;
  kind: "booking" | "blocked";
  start: string;
  end: string;
  blockedUntil: string;
  label: string;
  mine: boolean;
  statusCode?: StatusCode;
  blockedType?: string;
  bookingNumber?: string;
}
export interface CalendarDay {
  date: string;
  weekday: number;
  isOpen: boolean;
  closedReason?: "weekend" | "no_hours" | "past" | "too_far" | "blocked";
  windows: { start: string; end: string }[];
  slots: Slot[];
  busy: BusyInterval[];
  freeSlotCount: number;
}
export interface CalendarResponse {
  timezone: string;
  durationMinutes: number;
  bufferMinutes: number;
  days: CalendarDay[];
}
