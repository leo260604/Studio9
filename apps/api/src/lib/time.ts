import { DateTime, Interval } from "luxon";

export const STUDIO_TZ = "Europe/Vienna";

/** Lokales Datum (yyyy-MM-dd) + Minuten ab Mitternacht → UTC-Date (DST-sicher über Luxon). */
export function localMinuteToDate(isoDate: string, minute: number, zone = STUDIO_TZ): Date {
  const day = DateTime.fromISO(isoDate, { zone }).startOf("day");
  return day.set({ hour: Math.floor(minute / 60), minute: minute % 60 }).toJSDate();
}

export function toLocal(date: Date, zone = STUDIO_TZ): DateTime {
  return DateTime.fromJSDate(date, { zone });
}

export function localDayRange(isoDate: string, zone = STUDIO_TZ) {
  const start = DateTime.fromISO(isoDate, { zone }).startOf("day");
  return { start: start.toJSDate(), end: start.plus({ days: 1 }).toJSDate() };
}

export function overlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date) {
  return aStart < bEnd && bStart < aEnd;
}

export function eachLocalDay(fromIso: string, toIso: string, zone = STUDIO_TZ): DateTime[] {
  const days: DateTime[] = [];
  let cursor = DateTime.fromISO(fromIso, { zone }).startOf("day");
  const end = DateTime.fromISO(toIso, { zone }).startOf("day");
  while (cursor <= end) {
    days.push(cursor);
    cursor = cursor.plus({ days: 1 });
  }
  return days;
}

export function formatLocal(date: Date, fmt = "dd.MM.yyyy, HH:mm", zone = STUDIO_TZ) {
  return DateTime.fromJSDate(date, { zone }).setLocale("de-AT").toFormat(fmt);
}

export function formatRange(start: Date, end: Date, zone = STUDIO_TZ) {
  const s = toLocal(start, zone).setLocale("de-AT");
  const e = toLocal(end, zone).setLocale("de-AT");
  return `${s.toFormat("cccc, dd.MM.yyyy")} · ${s.toFormat("HH:mm")}–${e.toFormat("HH:mm")} Uhr`;
}

export { DateTime, Interval };
