import { describe, expect, it } from "vitest";
import { DateTime } from "luxon";
import { eachDay, minutesOfDay, rangeLabel, shiftAnchor, STUDIO_TZ, visibleRange } from "./time";

const d = (iso: string) => DateTime.fromISO(iso, { zone: STUDIO_TZ }).setLocale("de-AT");

describe("Kalendernavigation", () => {
  it("Wochenansicht beginnt am Montag und endet am Sonntag", () => {
    const { from, to } = visibleRange(d("2027-03-31"), "week"); // Mittwoch
    expect(from.toISODate()).toBe("2027-03-29");
    expect(to.toISODate()).toBe("2027-04-04");
    expect(eachDay(from, to)).toHaveLength(7);
  });

  it("Monatsansicht umfasst volle Wochen", () => {
    const { from, to } = visibleRange(d("2027-02-15"), "month");
    expect(from.toISODate()).toBe("2027-02-01"); // 1.2.2027 ist ein Montag
    expect(to.toISODate()).toBe("2027-02-28");
    const march = visibleRange(d("2027-03-10"), "month");
    expect(march.from.toISODate()).toBe("2027-03-01");
    expect(march.to.toISODate()).toBe("2027-04-04");
    expect(eachDay(march.from, march.to).length % 7).toBe(0);
  });

  it("blättert tage-, wochen- und monatsweise vor und zurück", () => {
    expect(shiftAnchor(d("2027-01-31"), "day", 1).toISODate()).toBe("2027-02-01");
    expect(shiftAnchor(d("2027-01-04"), "week", -1).toISODate()).toBe("2026-12-28");
    expect(shiftAnchor(d("2027-01-31"), "month", 1).toISODate()).toBe("2027-02-01");
    expect(shiftAnchor(d("2027-01-15"), "month", -1).toISODate()).toBe("2026-12-01");
  });

  it("erzeugt lesbare Beschriftungen inkl. Kalenderwoche über den Jahreswechsel", () => {
    expect(rangeLabel(d("2026-12-30"), "week")).toBe("KW 53 · 28. Dez – 3. Jän 2027");
    expect(rangeLabel(d("2027-03-10"), "month")).toBe("März 2027");
  });

  it("rechnet Uhrzeiten unabhängig von der Gerätezeitzone in Wiener Ortszeit (Sommerzeit)", () => {
    expect(minutesOfDay("2027-03-26T07:00:00.000Z")).toBe(8 * 60); // MEZ
    expect(minutesOfDay("2027-03-30T06:00:00.000Z")).toBe(8 * 60); // MESZ
    expect(minutesOfDay("2027-10-31T06:30:00.000Z")).toBe(7 * 60 + 30); // nach Rückstellung
  });
});
