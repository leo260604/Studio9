import { useState } from "react";
import { cn } from "@/lib/utils";

export interface UtilWeek { weekStart: string; label: string; capacityMinutes: number; confirmedMinutes: number; tentativeMinutes: number; utilization: number; isCurrent: boolean }

const pct = (v: number) => `${Math.round(v * 100)} %`;
const hours = (m: number) => `${Math.round((m / 60) * 10) / 10} h`;

/** Auslastung je Kalenderwoche: bestätigt (Vollfläche) und vorläufig (schraffiert) – mit Hover-Tooltip und Tabellenansicht. */
export function UtilizationChart({ weeks }: { weeks: UtilWeek[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const H = 180;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted">
        <ul className="flex gap-4" aria-label="Legende">
          <li className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-brand" /> Bestätigt</li>
          <li className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-[repeating-linear-gradient(135deg,#168db4_0_2px,#cfeaf3_2px_4px)]" /> Vorläufig (Anfrage/Angebot)</li>
        </ul>
        <button className="font-medium text-accent hover:underline" onClick={() => setTable((t) => !t)}>{table ? "Diagramm anzeigen" : "Als Tabelle anzeigen"}</button>
      </div>
      {table ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-silver text-left text-xs text-muted"><th className="py-2">Woche</th><th className="text-right">Kapazität</th><th className="text-right">Bestätigt</th><th className="text-right">Vorläufig</th><th className="text-right">Auslastung</th></tr></thead>
            <tbody>{weeks.map((w) => (
              <tr key={w.weekStart} className={cn("border-b border-silver/50", w.isCurrent && "font-semibold")}>
                <td className="py-1.5">{w.label}</td><td className="text-right tabular-nums">{hours(w.capacityMinutes)}</td><td className="text-right tabular-nums">{hours(w.confirmedMinutes)}</td><td className="text-right tabular-nums">{hours(w.tentativeMinutes)}</td><td className="text-right tabular-nums">{pct(w.utilization)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-col justify-between text-[10px] text-muted" style={{ height: H }}>
            {[1, 0.5, 0].map((g) => (
              <div key={g} className="flex items-center gap-2"><span className="w-8 text-right tabular-nums">{g * 100}%</span><span className="h-px flex-1 bg-silver/60" /></div>
            ))}
          </div>
          <div className="ml-10 flex items-end gap-[2px]" style={{ height: H }} role="img" aria-label="Auslastung je Kalenderwoche">
            {weeks.map((w, i) => {
              const cap = w.capacityMinutes || 1;
              const conf = Math.min(1, w.confirmedMinutes / cap);
              const tent = Math.min(1 - conf, w.tentativeMinutes / cap);
              return (
                <div key={w.weekStart} className="relative flex h-full flex-1 flex-col justify-end px-[2px]" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
                  {tent > 0 && <div className="rounded-t-[4px] bg-[repeating-linear-gradient(135deg,#168db4_0_2px,#cfeaf3_2px_4px)]" style={{ height: `${tent * 100}%`, marginBottom: conf > 0 ? 2 : 0 }} />}
                  {conf > 0 && <div className={cn("bg-brand", tent > 0 ? "" : "rounded-t-[4px]")} style={{ height: `${conf * 100}%` }} />}
                  {conf === 0 && tent === 0 && <div className="h-[2px] rounded bg-silver" />}
                  {hover === i && (
                    <div className="absolute bottom-full left-1/2 z-10 mb-2 w-44 -translate-x-1/2 rounded-xl border border-silver bg-white p-3 text-xs shadow-pop">
                      <p className="font-semibold text-strong">{w.label}</p>
                      <p className="mt-1 flex justify-between text-body"><span>Auslastung</span><span className="font-semibold tabular-nums">{pct(w.utilization)}</span></p>
                      <p className="flex justify-between text-muted"><span>Bestätigt</span><span className="tabular-nums">{hours(w.confirmedMinutes)}</span></p>
                      <p className="flex justify-between text-muted"><span>Vorläufig</span><span className="tabular-nums">{hours(w.tentativeMinutes)}</span></p>
                      <p className="flex justify-between text-muted"><span>Kapazität</span><span className="tabular-nums">{hours(w.capacityMinutes)}</span></p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="ml-10 mt-2 flex gap-[2px] text-[10px] text-muted">
            {weeks.map((w) => <span key={w.weekStart} className={cn("flex-1 text-center", w.isCurrent && "font-semibold text-navy")}>{w.label.replace("KW ", "")}</span>)}
          </div>
        </div>
      )}
    </div>
  );
}
