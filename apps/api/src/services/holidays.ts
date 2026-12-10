import { DateTime } from "luxon";

/** Gesetzliche Feiertage in Österreich (bundesweit) – berechnet, nicht hart codiert. */
function easterSunday(year: number) {
  // Anonymer gregorianischer Algorithmus (Meeus/Jones/Butcher)
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return DateTime.fromObject({ year, month, day }, { zone: "Europe/Vienna" });
}

export function austrianHolidays(year: number): { date: string; name: string }[] {
  const easter = easterSunday(year);
  const fixed: [number, number, string][] = [
    [1, 1, "Neujahr"], [1, 6, "Heilige Drei Könige"], [5, 1, "Staatsfeiertag"], [8, 15, "Mariä Himmelfahrt"],
    [10, 26, "Nationalfeiertag"], [11, 1, "Allerheiligen"], [12, 8, "Mariä Empfängnis"], [12, 25, "Christtag"], [12, 26, "Stefanitag"],
  ];
  const movable: [number, string][] = [[1, "Ostermontag"], [39, "Christi Himmelfahrt"], [50, "Pfingstmontag"], [60, "Fronleichnam"]];
  return [
    ...fixed.map(([m, d, name]) => ({ date: DateTime.fromObject({ year, month: m, day: d }).toISODate()!, name })),
    ...movable.map(([offset, name]) => ({ date: easter.plus({ days: offset }).toISODate()!, name })),
  ].sort((a, b) => a.date.localeCompare(b.date));
}
