import { DateTime, Info } from "luxon";

/** Alle Termine werden in der Studio-Zeitzone dargestellt – unabhängig von der Zeitzone des Geräts. */
export const STUDIO_TZ = "Europe/Vienna";
const LOCALE = "de-AT";

export const toZoned = (iso: string | Date) =>
  (typeof iso === "string" ? DateTime.fromISO(iso) : DateTime.fromJSDate(iso)).setZone(STUDIO_TZ).setLocale(LOCALE);

export const today = (now: Date = new Date()) => DateTime.fromJSDate(now).setZone(STUDIO_TZ).setLocale(LOCALE).startOf("day");

export const fmtDate = (iso: string) => toZoned(iso).toFormat("cccc, d. LLLL yyyy");
export const fmtDateShort = (iso: string) => toZoned(iso).toFormat("ccc, dd.MM.yyyy");
export const fmtTime = (iso: string) => toZoned(iso).toFormat("HH:mm");
export const fmtDateTime = (iso: string) => toZoned(iso).toFormat("dd.MM.yyyy, HH:mm");
export const fmtRange = (start: string, end: string) => `${fmtTime(start)}–${fmtTime(end)} Uhr`;
export const fmtRelative = (iso: string) => toZoned(iso).toRelative({ locale: LOCALE }) ?? "";

export type CalendarView = "day" | "week" | "month";

/** Sichtbarer Zeitraum je Ansicht (Woche beginnt am Montag, Monatsraster mit vollen Wochen). */
export function visibleRange(anchor: DateTime, view: CalendarView) {
  if (view === "day") return { from: anchor.startOf("day"), to: anchor.startOf("day") };
  if (view === "week") return { from: anchor.startOf("week"), to: anchor.endOf("week").startOf("day") };
  const first = anchor.startOf("month");
  const last = anchor.endOf("month").startOf("day");
  return { from: first.startOf("week"), to: last.endOf("week").startOf("day") };
}

export function shiftAnchor(anchor: DateTime, view: CalendarView, direction: 1 | -1) {
  if (view === "day") return anchor.plus({ days: direction });
  if (view === "week") return anchor.plus({ weeks: direction });
  return anchor.plus({ months: direction }).startOf("month");
}

export function rangeLabel(anchor: DateTime, view: CalendarView) {
  if (view === "day") return anchor.toFormat("cccc, d. LLLL yyyy");
  if (view === "month") return anchor.toFormat("LLLL yyyy");
  const { from, to } = visibleRange(anchor, "week");
  const sameMonth = from.month === to.month;
  return `KW ${from.weekNumber} · ${from.toFormat(sameMonth ? "d." : "d. LLL")} – ${to.toFormat("d. LLL yyyy")}`;
}

export function eachDay(from: DateTime, to: DateTime) {
  const out: DateTime[] = [];
  for (let d = from; d <= to; d = d.plus({ days: 1 })) out.push(d);
  return out;
}

export const weekdayNamesShort = () => Info.weekdays("short", { locale: LOCALE });

/** Minuten seit lokaler Mitternacht – Grundlage für die Positionierung in der Tages-/Wochenansicht. */
export const minutesOfDay = (iso: string) => {
  const d = toZoned(iso);
  return d.hour * 60 + d.minute;
};
