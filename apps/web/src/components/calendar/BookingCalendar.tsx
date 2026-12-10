import { useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import { CalendarCheck, ChevronLeft, ChevronRight, Lock, Wrench } from "lucide-react";
import type { DateTime } from "luxon";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { api, qs } from "@/lib/api";
import type { CalendarDay, CalendarResponse, Slot } from "@/lib/types";
import {
  eachDay, minutesOfDay, rangeLabel, shiftAnchor, today, toZoned, visibleRange, weekdayNamesShort, type CalendarView,
} from "@/lib/time";
import { cn } from "@/lib/utils";

const HOUR_PX = 56;
function dayStatus(d: CalendarDay) {
  if (!d.isOpen) return CLOSED_LABEL[d.closedReason ?? "no_hours"];
  if (d.freeSlotCount > 0) return `${d.freeSlotCount} frei`;
  if (d.slots.length > 0 && d.slots.every((x) => x.reason === "past" || x.reason === "lead_time")) return "zu kurzfristig";
  return "ausgebucht";
}
const isAllDay = (start: string, end: string) => {
  const s = toZoned(start), e = toZoned(end);
  return s.hour === 0 && s.minute === 0 && e.hour === 0 && e.minute === 0;
};
const CLOSED_LABEL: Record<string, string> = { weekend: "Wochenende", no_hours: "Geschlossen", past: "Vergangen", too_far: "Noch nicht buchbar", blocked: "Gesperrt" };

interface Props {
  durationOptionId: string;
  selectedStart?: string | null;
  onSelect: (slot: Slot) => void;
  excludeBookingId?: string;
  initialDate?: string;
}

export function BookingCalendar({ durationOptionId, selectedStart, onSelect, excludeBookingId, initialDate }: Props) {
  const isMobile = useMediaQuery("(max-width: 767px)");
  const [view, setView] = useState<CalendarView>(() => (window.matchMedia?.("(max-width: 767px)").matches ? "day" : "week"));
  const [anchor, setAnchor] = useState<DateTime>(() => {
    if (selectedStart) return toZoned(selectedStart).startOf("day");
    if (initialDate) return toZoned(initialDate + "T12:00:00").startOf("day");
    return today();
  });
  // Tagesansicht lädt die ganze Woche, damit die Tagesleiste freie Slots der Nachbartage zeigen kann.
  const range = visibleRange(anchor, view === "day" ? "week" : view);
  const from = range.from.toISODate()!;
  const to = range.to.toISODate()!;

  const { data, isFetching, isError, refetch } = useQuery({
    queryKey: ["calendar", from, to, durationOptionId, excludeBookingId],
    queryFn: () => api.get<CalendarResponse>(`/calendar${qs({ from, to, durationOptionId, excludeBookingId })}`),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
  const days = data?.days ?? [];
  const isToday = anchor.hasSame(today(), view === "month" ? "month" : view === "week" ? "week" : "day");

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-xl border border-silver bg-white p-0.5 shadow-sm">
            <Button variant="ghost" size="icon-sm" onClick={() => setAnchor(shiftAnchor(anchor, view, -1))} aria-label={`Vorherige${view === "day" ? "r Tag" : view === "week" ? " Woche" : "r Monat"}`}>
              <ChevronLeft />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => setAnchor(shiftAnchor(anchor, view, 1))} aria-label={`Nächste${view === "day" ? "r Tag" : view === "week" ? " Woche" : "r Monat"}`}>
              <ChevronRight />
            </Button>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setAnchor(today())} disabled={isToday}>Heute</Button>
          <h3 className="ml-1 text-sm font-semibold text-strong sm:text-base" aria-live="polite">{rangeLabel(anchor, view)}</h3>
        </div>
        <div role="tablist" aria-label="Kalenderansicht" className="inline-flex rounded-xl bg-neutral-soft p-1">
          {(["day", "week", "month"] as const).map((v) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn("rounded-lg px-3 py-1.5 text-sm font-medium text-muted transition-colors", view === v && "bg-white text-navy shadow-sm")}
            >
              {v === "day" ? "Tag" : v === "week" ? "Woche" : "Monat"}
            </button>
          ))}
        </div>
      </div>

      <Legend />

      {isError && (
        <div className="rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger">
          Verfügbarkeit konnte nicht geladen werden. <button className="font-semibold underline" onClick={() => refetch()}>Erneut versuchen</button>
        </div>
      )}

      <div className={cn("relative transition-opacity", isFetching && "opacity-70")} aria-busy={isFetching}>
        {!data && <Skeleton className="h-[480px]" />}
        <AnimatePresence mode="wait" initial={false}>
          {data && (
            <motion.div key={view + from} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
              {view === "month" && (
                <MonthGrid anchor={anchor} days={days} onPickDay={(d) => { setAnchor(d); setView("day"); }} />
              )}
              {view === "week" && <TimeGrid days={isMobile ? days : days.filter((d) => d.weekday <= 5 || d.isOpen)} selectedStart={selectedStart} onSelect={onSelect} durationMinutes={data.durationMinutes} />}
              {view === "day" && (
                <div className="flex flex-col gap-4">
                  <DayStrip days={days} active={anchor.toISODate()!} onPick={(d) => setAnchor(toZoned(d + "T12:00:00").startOf("day"))} />
                  <div className="grid gap-4 md:grid-cols-[1fr_280px]">
                    {isMobile ? null : <TimeGrid days={days.filter((d) => d.date === anchor.toISODate())} selectedStart={selectedStart} onSelect={onSelect} durationMinutes={data.durationMinutes} />}
                    <SlotList day={days.find((d) => d.date === anchor.toISODate())} selectedStart={selectedStart} onSelect={onSelect} />
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

function DayStrip({ days, active, onPick }: { days: CalendarDay[]; active: string; onPick: (date: string) => void }) {
  return (
    <div className="grid grid-cols-7 gap-1.5" role="group" aria-label="Tag auswählen">
      {days.map((d) => {
        const dt = toZoned(d.date + "T12:00:00");
        const isActive = d.date === active;
        return (
          <button
            key={d.date}
            type="button"
            onClick={() => onPick(d.date)}
            disabled={d.closedReason === "past"}
            aria-pressed={isActive}
            aria-label={`${dt.toFormat("cccc, d. LLLL")}: ${d.isOpen ? `${d.freeSlotCount} freie Startzeiten` : CLOSED_LABEL[d.closedReason ?? "no_hours"]}`}
            className={cn(
              "flex flex-col items-center rounded-xl border px-1 py-2 transition-colors",
              isActive ? "border-navy bg-navy text-white" : "border-silver/70 bg-white hover:border-accent/50",
              !d.isOpen && !isActive && "opacity-55",
            )}
          >
            <span className={cn("text-[10px] font-semibold uppercase", isActive ? "text-white/70" : "text-muted")}>{dt.toFormat("ccc")}</span>
            <span className="text-base font-semibold">{dt.day}</span>
            <span className={cn("mt-0.5 size-1.5 rounded-full", d.freeSlotCount > 0 ? (isActive ? "bg-highlight" : "bg-success") : "bg-transparent")} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

function Legend() {
  const items = [
    ["bg-white border border-accent/50", "Frei"],
    ["bg-accent", "Ausgewählt"],
    ["bg-silver", "Belegt"],
    ["bg-light border border-accent/40", "Deine Buchung"],
    ["bg-[repeating-linear-gradient(135deg,#dce3e8_0_4px,#f5f7f9_4px_8px)]", "Gesperrt"],
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted" aria-label="Legende">
      {items.map(([cls, label]) => (
        <li key={label} className="flex items-center gap-1.5"><span className={cn("size-3 rounded", cls)} aria-hidden /> {label}</li>
      ))}
    </ul>
  );
}

function MonthGrid({ anchor, days, onPickDay }: { anchor: DateTime; days: CalendarDay[]; onPickDay: (d: DateTime) => void }) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const { from, to } = visibleRange(anchor, "month");
  const all = eachDay(from, to);
  return (
    <div className="overflow-hidden rounded-2xl border border-silver/70 bg-white">
      <div className="grid grid-cols-7 border-b border-silver/60 bg-canvas text-center text-xs font-semibold uppercase tracking-wide text-muted">
        {weekdayNamesShort().map((w) => <div key={w} className="py-2.5">{w}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {all.map((d) => {
          const info = byDate.get(d.toISODate()!);
          const inMonth = d.month === anchor.month;
          const free = info?.freeSlotCount ?? 0;
          const bookable = !!info?.isOpen && free > 0;
          const isToday = d.hasSame(today(), "day");
          return (
            <button
              key={d.toISODate()}
              disabled={!info?.isOpen && info?.closedReason !== "blocked"}
              onClick={() => onPickDay(d)}
              aria-label={`${d.toFormat("cccc, d. LLLL")}: ${info?.isOpen ? `${free} freie Slots` : CLOSED_LABEL[info?.closedReason ?? "no_hours"]}`}
              className={cn(
                "flex min-h-[74px] flex-col items-start gap-1 border-b border-r border-silver/50 p-2 text-left transition-colors sm:min-h-[96px] sm:p-2.5",
                !inMonth && "bg-canvas/60 text-muted/60",
                bookable && "hover:bg-light",
                !info?.isOpen && "cursor-not-allowed bg-canvas/70",
              )}
            >
              <span className={cn("grid size-7 place-items-center rounded-full text-sm font-semibold", isToday ? "bg-navy text-white" : "text-strong", !inMonth && "text-muted/60")}>
                {d.day}
              </span>
              {info?.isOpen && free > 0 && (
                <span className="rounded-md bg-success-soft px-1.5 py-0.5 text-[11px] font-semibold text-success">
                  {free}<span className="hidden sm:inline"> frei</span>
                </span>
              )}
              {info?.isOpen && free === 0 && <span className="rounded-md bg-neutral-soft px-1.5 py-0.5 text-[11px] font-medium text-muted">{dayStatus(info)}</span>}
              {!info?.isOpen && info?.closedReason && inMonth && (
                <span className="hidden text-[11px] text-muted sm:block">{info.busy.find((b) => b.kind === "blocked")?.label ?? CLOSED_LABEL[info.closedReason]}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TimeGrid({ days, selectedStart, onSelect, durationMinutes }: { days: CalendarDay[]; selectedStart?: string | null; onSelect: (s: Slot) => void; durationMinutes: number }) {
  const [hover, setHover] = useState<Slot | null>(null);
  const { startMin, endMin } = useMemo(() => {
    let s = 8 * 60, e = 18 * 60;
    const ws = days.flatMap((d) => d.windows);
    if (ws.length) {
      s = Math.min(...ws.map((w) => minutesOfDay(w.start)));
      e = Math.max(...ws.map((w) => minutesOfDay(w.end) || 1440));
    }
    return { startMin: Math.floor(s / 60) * 60, endMin: Math.ceil(e / 60) * 60 };
  }, [days]);
  const hours = Array.from({ length: (endMin - startMin) / 60 }, (_, i) => startMin / 60 + i);
  const top = (iso: string) => ((minutesOfDay(iso) - startMin) / 60) * HOUR_PX;
  const height = (s: string, e: string) => Math.max(18, ((new Date(e).getTime() - new Date(s).getTime()) / 3_600_000) * HOUR_PX);
  const selectedDay = selectedStart ? toZoned(selectedStart).toISODate() : null;

  return (
    <div className="overflow-x-auto rounded-2xl border border-silver/70 bg-white">
      <div className="min-w-[640px]" style={{ minWidth: days.length === 1 ? 0 : undefined }}>
        <div className="sticky top-0 z-10 grid border-b border-silver/60 bg-white" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))` }}>
          <div />
          {days.map((d) => {
            const dt = toZoned(d.date + "T12:00:00");
            const isToday = dt.hasSame(today(), "day");
            return (
              <div key={d.date} className="border-l border-silver/50 px-2 py-2.5 text-center">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">{dt.toFormat("ccc")}</p>
                <p className={cn("mx-auto mt-0.5 grid size-8 place-items-center rounded-full text-base font-semibold", isToday ? "bg-navy text-white" : "text-strong")}>{dt.day}</p>
                <p className="mt-0.5 h-4 text-[11px] text-muted">{dayStatus(d)}</p>
              </div>
            );
          })}
        </div>
        <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0,1fr))` }}>
          <div className="relative" style={{ height: hours.length * HOUR_PX }}>
            {hours.map((h, i) => (
              <span key={h} className={cn("absolute right-2 text-[11px] tabular-nums text-muted", i === 0 ? "translate-y-0.5" : "-translate-y-1/2")} style={{ top: i * HOUR_PX }}>
                {`${String(h).padStart(2, "0")}:00`}
              </span>
            ))}
          </div>
          {days.map((d) => (
            <div key={d.date} className={cn("relative border-l border-silver/50", !d.isOpen && "bg-[repeating-linear-gradient(135deg,#eef2f5_0_6px,#f8fafb_6px_12px)]")} style={{ height: hours.length * HOUR_PX }}>
              {hours.map((h, i) => <div key={h} className="absolute inset-x-0 border-t border-silver/40" style={{ top: i * HOUR_PX }} />)}
              {/* Belegte Zeiten & Sperrzeiten */}
              {d.busy.map((b) => {
                const t = Math.max(0, top(b.start));
                const h = Math.min(height(b.start, b.end), hours.length * HOUR_PX - t);
                if (h <= 0) return null;
                const isBlocked = b.kind === "blocked";
                return (
                  <div
                    key={b.id}
                    className={cn(
                      "absolute inset-x-1 overflow-hidden rounded-lg px-2 py-1 text-[11px] leading-tight",
                      isBlocked ? "border border-silver bg-[repeating-linear-gradient(135deg,#dce3e8_0_5px,#f5f7f9_5px_10px)] text-muted" : b.mine ? "border border-accent/40 bg-light text-brand" : "bg-silver/80 text-body",
                    )}
                    style={{ top: t + 1, height: h - 2 }}
                    title={b.label}
                  >
                    <span className="flex items-center gap-1 font-semibold">
                      {isBlocked ? (b.blockedType === "MAINTENANCE" ? <Wrench className="size-3" /> : <Lock className="size-3" />) : b.mine ? <CalendarCheck className="size-3" /> : null}
                      <span className="truncate">{b.label}</span>
                    </span>
                    {h > 34 && <span className="opacity-80">{isAllDay(b.start, b.end) ? "ganztägig" : `${toZoned(b.start).toFormat("HH:mm")}–${toZoned(b.end).toFormat("HH:mm")}`}</span>}
                  </div>
                );
              })}
              {/* Vorschau beim Überfahren */}
              {hover && toZoned(hover.start).toISODate() === d.date && hover.start !== selectedStart && (
                <div className="pointer-events-none absolute inset-x-1 rounded-lg border-2 border-dashed border-accent/60 bg-accent/8" style={{ top: top(hover.start) + 1, height: height(hover.start, hover.end) - 2 }} />
              )}
              {/* Ausgewählter Termin */}
              {selectedStart && selectedDay === d.date && (
                <motion.div
                  layoutId="selected-slot"
                  className="pointer-events-none absolute inset-x-1 z-[2] rounded-lg bg-accent px-2 py-1 text-[11px] font-semibold text-white shadow-pop"
                  style={{ top: top(selectedStart) + 1, height: (durationMinutes / 60) * HOUR_PX - 2 }}
                >
                  Dein Termin · {toZoned(selectedStart).toFormat("HH:mm")}–{toZoned(selectedStart).plus({ minutes: durationMinutes }).toFormat("HH:mm")}
                </motion.div>
              )}
              {/* Klickbare Startzeiten (freie Slots) */}
              {d.slots.filter((s) => s.available).map((s, idx, arr) => {
                const next = arr[idx + 1];
                const slotH = next ? Math.min(top(next.start) - top(s.start), HOUR_PX / 2) : HOUR_PX / 2;
                return (
                  <button
                    key={s.start}
                    type="button"
                    onClick={() => onSelect(s)}
                    onMouseEnter={() => setHover(s)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={() => setHover(s)}
                    onBlur={() => setHover(null)}
                    aria-label={`${toZoned(s.start).toFormat("cccc, d. LLLL, HH:mm")} bis ${toZoned(s.end).toFormat("HH:mm")} Uhr – frei`}
                    aria-pressed={s.start === selectedStart}
                    className="group absolute inset-x-1 z-[1] rounded-md text-left focus-visible:outline-2 focus-visible:outline-accent"
                    style={{ top: top(s.start), height: slotH }}
                  >
                    <span className="ml-1.5 hidden text-[10px] font-semibold text-accent group-hover:inline group-focus-visible:inline">{toZoned(s.start).toFormat("HH:mm")}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SlotList({ day, selectedStart, onSelect }: { day?: CalendarDay; selectedStart?: string | null; onSelect: (s: Slot) => void }) {
  if (!day) return null;
  const available = day.slots.filter((s) => s.available);
  const dt = toZoned(day.date + "T12:00:00");
  return (
    <div className="rounded-2xl border border-silver/70 bg-white p-4">
      <p className="text-sm font-semibold text-strong">{dt.toFormat("cccc, d. LLLL")}</p>
      <p className="mb-3 text-xs text-muted">{day.isOpen && available.length ? `${available.length} freie Startzeiten` : dayStatus(day)}</p>
      {day.isOpen && available.length === 0 && <p className="rounded-xl bg-neutral-soft px-3 py-4 text-center text-sm text-muted">An diesem Tag ist kein passender Slot frei.</p>}
      <div className="grid grid-cols-3 gap-2 md:grid-cols-2">
        {available.map((s) => {
          const active = s.start === selectedStart;
          return (
            <button
              key={s.start}
              type="button"
              onClick={() => onSelect(s)}
              aria-pressed={active}
              className={cn(
                "rounded-xl border px-2 py-2.5 text-sm font-semibold tabular-nums transition-all",
                active ? "border-accent bg-accent text-white shadow-sm" : "border-accent/35 bg-white text-brand hover:border-accent hover:bg-light",
              )}
            >
              {toZoned(s.start).toFormat("HH:mm")}
            </button>
          );
        })}
      </div>
      {day.busy.length > 0 && (
        <div className="mt-4 border-t border-silver/60 pt-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Belegt</p>
          <ul className="space-y-1.5 text-xs text-body">
            {day.busy.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-2">
                <span className="truncate">{b.label}</span>
                <span className="tabular-nums text-muted">{isAllDay(b.start, b.end) ? "ganztägig" : `${toZoned(b.start).toFormat("HH:mm")}–${toZoned(b.end).toFormat("HH:mm")}`}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
