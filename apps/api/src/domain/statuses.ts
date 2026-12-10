export const STATUS = {
  REQUESTED: "REQUESTED",
  IN_REVIEW: "IN_REVIEW",
  OFFERED: "OFFERED",
  APPROVAL_PENDING: "APPROVAL_PENDING",
  CONFIRMED: "CONFIRMED",
  COMPLETED: "COMPLETED",
  REJECTED: "REJECTED",
  CANCELLED: "CANCELLED",
} as const;
export type StatusCode = (typeof STATUS)[keyof typeof STATUS];

export const STATUS_DEFINITIONS: {
  code: StatusCode;
  label: string;
  description: string;
  holdsSlot: boolean;
  isTerminal: boolean;
}[] = [
  { code: "REQUESTED", label: "Angefragt", description: "Anfrage wurde gesendet und wartet auf Prüfung.", holdsSlot: true, isTerminal: false },
  { code: "IN_REVIEW", label: "In Prüfung", description: "Das Studio-9-Team prüft die Anfrage.", holdsSlot: true, isTerminal: false },
  { code: "OFFERED", label: "Angebot erstellt", description: "Ein Angebot liegt vor und wartet auf deine Bestätigung.", holdsSlot: true, isTerminal: false },
  { code: "APPROVAL_PENDING", label: "Freigabe ausstehend", description: "Angebot und Kostenstelle bestätigt – finale Freigabe durch das Studio-9-Team ausstehend.", holdsSlot: true, isTerminal: false },
  { code: "CONFIRMED", label: "Bestätigt", description: "Die Buchung ist verbindlich bestätigt.", holdsSlot: true, isTerminal: false },
  { code: "COMPLETED", label: "Abgeschlossen", description: "Die Produktion hat stattgefunden.", holdsSlot: true, isTerminal: true },
  { code: "REJECTED", label: "Abgelehnt", description: "Die Anfrage wurde abgelehnt.", holdsSlot: false, isTerminal: true },
  { code: "CANCELLED", label: "Storniert", description: "Die Buchung wurde storniert.", holdsSlot: false, isTerminal: true },
];

export type Actor = "requester" | "admin";

/**
 * Zulässige Statusübergänge je Akteur. Alles, was hier nicht steht, wird serverseitig abgelehnt.
 *
 *  Angefragt → In Prüfung → Angebot erstellt → Freigabe ausstehend → Bestätigt → Abgeschlossen
 *  (Abgelehnt / Storniert sind von allen offenen Status aus erreichbar)
 */
export const TRANSITIONS: Record<StatusCode, Partial<Record<StatusCode, Actor[]>>> = {
  REQUESTED: { IN_REVIEW: ["admin"], OFFERED: ["admin"], REJECTED: ["admin"], CANCELLED: ["requester", "admin"] },
  IN_REVIEW: { OFFERED: ["admin"], CONFIRMED: ["admin"], REJECTED: ["admin"], CANCELLED: ["requester", "admin"] },
  OFFERED: { APPROVAL_PENDING: ["requester"], IN_REVIEW: ["admin"], REJECTED: ["admin"], CANCELLED: ["requester", "admin"] },
  APPROVAL_PENDING: { CONFIRMED: ["admin"], OFFERED: ["admin"], REJECTED: ["admin"], CANCELLED: ["requester", "admin"] },
  CONFIRMED: { COMPLETED: ["admin"], CANCELLED: ["requester", "admin"] },
  COMPLETED: {},
  REJECTED: {},
  CANCELLED: {},
};

export function canTransition(from: string, to: string, actor: Actor) {
  const allowed = TRANSITIONS[from as StatusCode]?.[to as StatusCode];
  return !!allowed && allowed.includes(actor);
}

export function allowedTargets(from: string, actor: Actor): StatusCode[] {
  const t = TRANSITIONS[from as StatusCode] ?? {};
  return (Object.keys(t) as StatusCode[]).filter((k) => t[k]!.includes(actor));
}

export const OPEN_STATUSES: StatusCode[] = ["REQUESTED", "IN_REVIEW", "OFFERED", "APPROVAL_PENDING"];
export const ACTIVE_STATUSES: StatusCode[] = [...OPEN_STATUSES, "CONFIRMED"];
/** Anfragen dürfen vom Antragsteller direkt bearbeitet werden, solange noch kein Angebot vorliegt. */
export const EDITABLE_BY_REQUESTER: StatusCode[] = ["REQUESTED", "IN_REVIEW"];

export function statusLabel(code: string) {
  return STATUS_DEFINITIONS.find((s) => s.code === code)?.label ?? code;
}
