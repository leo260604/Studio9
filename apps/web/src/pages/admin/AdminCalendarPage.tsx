import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarOff, CalendarRange, Clock, Package, Plus, Save, Settings2, Trash2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { DateTime } from "luxon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/input";
import { Alert, EmptyState, PageHeader, Spinner, Switch, Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { BookingCalendar } from "@/components/calendar/BookingCalendar";
import { useCatalog } from "@/hooks/queries";
import { api, ApiError } from "@/lib/api";
import type { PackageRule, Slot } from "@/lib/types";
import { STUDIO_TZ, toZoned } from "@/lib/time";
import { formatCurrency } from "@/lib/utils";

const err = (e: unknown) => toast.error(e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : "Fehler");

export default function AdminCalendarPage() {
  return (
    <div>
      <PageHeader eyebrow="Studio-9-Team" title="Kalender & Regeln" description="Öffnungszeiten, Sperrzeiten, Puffer, Reservierungs- und Paketregeln verwalten." />
      <Tabs defaultValue="overview">
        <TabsList className="mb-5">
          <TabsTrigger value="overview"><CalendarRange className="size-4" /> Belegung</TabsTrigger>
          <TabsTrigger value="hours"><Clock className="size-4" /> Öffnungszeiten</TabsTrigger>
          <TabsTrigger value="blocked"><CalendarOff className="size-4" /> Sperrzeiten</TabsTrigger>
          <TabsTrigger value="rules"><Settings2 className="size-4" /> Buchungsregeln</TabsTrigger>
          <TabsTrigger value="packages"><Package className="size-4" /> Pakete</TabsTrigger>
        </TabsList>
        <TabsContent value="overview"><OverviewTab /></TabsContent>
        <TabsContent value="hours"><HoursTab /></TabsContent>
        <TabsContent value="blocked"><BlockedTab /></TabsContent>
        <TabsContent value="rules"><RulesTab /></TabsContent>
        <TabsContent value="packages"><PackagesTab /></TabsContent>
      </Tabs>
    </div>
  );
}

function OverviewTab() {
  const catalog = useCatalog();
  const [prefill, setPrefill] = useState<Slot | null>(null);
  const h1 = catalog.data?.durations.find((d) => d.key === "H1");
  if (!h1) return <Spinner />;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Belegungsübersicht</CardTitle>
        <CardDescription>Alle Buchungen und Sperrzeiten. Ein Klick auf einen freien Zeitraum legt dort eine Sperrzeit an.</CardDescription>
      </CardHeader>
      <CardContent>
        <BookingCalendar durationOptionId={h1.id} onSelect={setPrefill} />
        {prefill && <BlockedDialog initialStart={prefill.start} initialEnd={prefill.end} onClose={() => setPrefill(null)} />}
      </CardContent>
    </Card>
  );
}

const WEEKDAYS = ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag", "Sonntag"];
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromHHMM = (s: string) => { const [h, m] = s.split(":").map(Number); return h * 60 + m; };

function HoursTab() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-availability"], queryFn: () => api.get<{ windows: { weekday: number; startMinute: number; endMinute: number }[] }>("/admin/availability") });
  const [rows, setRows] = useState<{ weekday: number; start: string; end: string }[]>([]);
  useEffect(() => { if (data) setRows(data.windows.map((w) => ({ weekday: w.weekday, start: toHHMM(w.startMinute), end: toHHMM(w.endMinute) }))); }, [data]);
  const save = useMutation({
    mutationFn: () => api.put("/admin/availability", { windows: rows.map((r) => ({ weekday: r.weekday, startMinute: fromHHMM(r.start), endMinute: r.end === "24:00" ? 1440 : fromHHMM(r.end) })) }),
    onSuccess: () => { toast.success("Öffnungszeiten gespeichert"); qc.invalidateQueries(); },
    onError: err,
  });
  if (!data) return <Spinner />;
  return (
    <Card>
      <CardHeader><CardTitle>Wöchentliche Öffnungszeiten</CardTitle><CardDescription>Buchbare Zeitfenster je Wochentag (Europe/Vienna). Mehrere Fenster pro Tag möglich, z. B. für eine Mittagspause.</CardDescription></CardHeader>
      <CardContent className="space-y-3">
        {WEEKDAYS.map((name, i) => {
          const wd = i + 1;
          const dayRows = rows.map((r, idx) => ({ ...r, idx })).filter((r) => r.weekday === wd);
          return (
            <div key={wd} className="flex flex-col gap-2 rounded-xl border border-silver/60 p-3 sm:flex-row sm:items-center">
              <div className="flex w-40 items-center gap-3">
                <Switch checked={dayRows.length > 0} aria-label={`${name} geöffnet`} onCheckedChange={(c) => setRows(c ? [...rows, { weekday: wd, start: "08:00", end: "18:00" }] : rows.filter((r) => r.weekday !== wd))} />
                <span className="text-sm font-medium text-strong">{name}</span>
              </div>
              <div className="flex flex-1 flex-wrap items-center gap-2">
                {dayRows.length === 0 && <span className="text-sm text-muted">Geschlossen</span>}
                {dayRows.map((r) => (
                  <div key={r.idx} className="flex items-center gap-1.5 rounded-lg bg-canvas p-1.5">
                    <Input type="time" step={900} className="h-8 w-28" aria-label={`${name} von`} value={r.start} onChange={(e) => setRows(rows.map((x, j) => (j === r.idx ? { ...x, start: e.target.value } : x)))} />
                    <span className="text-muted">–</span>
                    <Input type="time" step={900} className="h-8 w-28" aria-label={`${name} bis`} value={r.end} onChange={(e) => setRows(rows.map((x, j) => (j === r.idx ? { ...x, end: e.target.value } : x)))} />
                    <Button variant="ghost" size="icon-sm" aria-label="Zeitfenster entfernen" onClick={() => setRows(rows.filter((_, j) => j !== r.idx))}><Trash2 /></Button>
                  </div>
                ))}
                {dayRows.length > 0 && <Button variant="ghost" size="sm" onClick={() => setRows([...rows, { weekday: wd, start: "13:00", end: "17:00" }])}><Plus /> Fenster</Button>}
              </div>
            </div>
          );
        })}
        <Alert tone="info">Wochenenden sind nur buchbar, wenn sie hier geöffnet sind <em>und</em> in den Buchungsregeln „Wochenenden erlauben“ aktiv ist.</Alert>
        <Button onClick={() => save.mutate()} loading={save.isPending}><Save /> Öffnungszeiten speichern</Button>
      </CardContent>
    </Card>
  );
}

interface Blocked { id: string; type: string; title: string; note: string | null; startsAt: string; endsAt: string; allDay: boolean }
const TYPE_LABEL: Record<string, string> = { MAINTENANCE: "Wartung", HOLIDAY: "Feiertag", CLOSURE: "Schließung", INTERNAL: "Intern" };

function BlockedTab() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-blocked"], queryFn: () => api.get<{ blockedTimes: Blocked[] }>("/admin/blocked-times") });
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(String(DateTime.now().year + 1));
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/admin/blocked-times/${id}`), onSuccess: () => { toast.success("Sperrzeit entfernt"); qc.invalidateQueries(); }, onError: err });
  const holidays = useMutation({
    mutationFn: () => api.post<{ created: number; total: number }>("/admin/blocked-times/holidays", { year: Number(year) }),
    onSuccess: (r) => { toast.success(`${r.created} von ${r.total} Feiertagen übernommen`); qc.invalidateQueries(); },
    onError: err,
  });
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div><CardTitle>Sperr- und Wartungszeiten</CardTitle><CardDescription>Gesperrte Zeiträume sind nicht buchbar.</CardDescription></div>
          <Button onClick={() => setOpen(true)}><Plus /> Sperrzeit</Button>
        </CardHeader>
        <CardContent>
          {!data && <Spinner />}
          {data?.blockedTimes.length === 0 && <EmptyState icon={CalendarOff} title="Keine Sperrzeiten" />}
          <ul className="divide-y divide-silver/60">
            {data?.blockedTimes.map((b) => (
              <li key={b.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-sm font-medium text-strong">{b.title} <Badge tone={b.type === "HOLIDAY" ? "info" : b.type === "MAINTENANCE" ? "warning" : "neutral"}>{TYPE_LABEL[b.type]}</Badge></p>
                  <p className="text-xs text-muted">
                    {b.allDay ? toZoned(b.startsAt).toFormat("ccc dd.MM.yyyy") + (toZoned(b.endsAt).minus({ minutes: 1 }).hasSame(toZoned(b.startsAt), "day") ? "" : ` – ${toZoned(b.endsAt).minus({ minutes: 1 }).toFormat("dd.MM.yyyy")}`) + " · ganztägig"
                      : `${toZoned(b.startsAt).toFormat("ccc dd.MM.yyyy, HH:mm")} – ${toZoned(b.endsAt).toFormat("dd.MM., HH:mm")}`}
                  </p>
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`${b.title} löschen`} onClick={() => del.mutate(b.id)}><Trash2 /></Button>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Card className="h-fit">
        <CardHeader><CardTitle className="flex items-center gap-2"><Wand2 className="size-4 text-accent" /> Feiertage übernehmen</CardTitle><CardDescription>Gesetzliche Feiertage in Österreich automatisch berechnen und sperren.</CardDescription></CardHeader>
        <CardContent className="space-y-3">
          <Field id="hol-year" label="Jahr" required><Input type="number" value={year} onChange={(e) => setYear(e.target.value)} /></Field>
          <Button variant="secondary" className="w-full" loading={holidays.isPending} onClick={() => holidays.mutate()}>Feiertage {year} eintragen</Button>
        </CardContent>
      </Card>
      {open && <BlockedDialog onClose={() => setOpen(false)} />}
    </div>
  );
}

function BlockedDialog({ onClose, initialStart, initialEnd }: { onClose: () => void; initialStart?: string; initialEnd?: string }) {
  const qc = useQueryClient();
  const fmt = (iso?: string) => (iso ? toZoned(iso).toFormat("yyyy-MM-dd'T'HH:mm") : "");
  const [form, setForm] = useState({ type: "MAINTENANCE", title: "", note: "", start: fmt(initialStart), end: fmt(initialEnd), allDay: false });
  const m = useMutation({
    mutationFn: () => {
      const s = DateTime.fromISO(form.start, { zone: STUDIO_TZ });
      const e = DateTime.fromISO(form.end, { zone: STUDIO_TZ });
      const start = form.allDay ? s.startOf("day") : s;
      const end = form.allDay ? e.startOf("day").plus({ days: 1 }) : e;
      return api.post<{ conflicts: { bookingNumber: string; title: string }[] }>("/admin/blocked-times", { type: form.type, title: form.title, note: form.note || undefined, startsAt: start.toISO(), endsAt: end.toISO(), allDay: form.allDay });
    },
    onSuccess: (r) => {
      if (r.conflicts.length) toast.warning(`Achtung: ${r.conflicts.length} bestehende Buchung(en) im Zeitraum – bitte prüfen: ${r.conflicts.map((c) => c.bookingNumber).join(", ")}`, { duration: 10_000 });
      else toast.success("Sperrzeit eingetragen");
      qc.invalidateQueries();
      onClose();
    },
    onError: err,
  });
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Sperrzeit eintragen" description="Zeiten in Wiener Ortszeit">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="b-type" label="Art" required><Select value={form.type} onChange={set("type")}>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field id="b-title" label="Bezeichnung" required><Input value={form.title} onChange={set("title")} placeholder="z. B. Kamerawartung" /></Field>
          <div className="flex items-center gap-3 sm:col-span-2"><Switch id="b-allday" checked={form.allDay} onCheckedChange={(c) => setForm({ ...form, allDay: c })} /><label htmlFor="b-allday" className="text-sm">Ganztägig</label></div>
          <Field id="b-start" label="Beginn" required><Input type={form.allDay ? "date" : "datetime-local"} value={form.allDay ? form.start.slice(0, 10) : form.start} onChange={set("start")} /></Field>
          <Field id="b-end" label="Ende" required><Input type={form.allDay ? "date" : "datetime-local"} value={form.allDay ? form.end.slice(0, 10) : form.end} onChange={set("end")} /></Field>
          <Field id="b-note" label="Notiz" className="sm:col-span-2"><Textarea rows={2} value={form.note} onChange={set("note")} /></Field>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button loading={m.isPending} disabled={!form.title || !form.start || !form.end} onClick={() => m.mutate()}>Speichern</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

interface Settings { bufferMinutes: number; slotIntervalMinutes: number; minLeadHours: number; maxAdvanceDays: number; allowWeekends: boolean; requestHoldHours: number; reminderHoursBefore: number; contactEmail: string | null; infoText: string | null }

function RulesTab() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["admin-settings"], queryFn: () => api.get<{ settings: Settings }>("/admin/settings") });
  const [s, setS] = useState<Settings | null>(null);
  useEffect(() => { if (data) setS(data.settings); }, [data]);
  const save = useMutation({
    mutationFn: () => api.put("/admin/settings", { ...s, contactEmail: s!.contactEmail || null, infoText: s!.infoText || null }),
    onSuccess: () => { toast.success("Buchungsregeln gespeichert"); qc.invalidateQueries(); },
    onError: err,
  });
  if (!s) return <Spinner />;
  const num = (k: keyof Settings) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setS({ ...s, [k]: Number(e.target.value) });
  return (
    <Card>
      <CardHeader><CardTitle>Buchungsregeln</CardTitle><CardDescription>Wirken sofort auf Kalender und neue Anfragen.</CardDescription></CardHeader>
      <CardContent className="space-y-5">
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <Field id="r-buffer" label="Pufferzeit zwischen Buchungen (Min.)" required hint="Wirkt vor und nach jeder Buchung."><Input type="number" min={0} max={240} value={s.bufferMinutes} onChange={num("bufferMinutes")} /></Field>
          <Field id="r-interval" label="Raster der Startzeiten" required><Select value={s.slotIntervalMinutes} onChange={num("slotIntervalMinutes")}><option value={15}>15 Minuten</option><option value={30}>30 Minuten</option><option value={60}>60 Minuten</option></Select></Field>
          <Field id="r-lead" label="Mindestvorlauf (Stunden)" required><Input type="number" min={0} value={s.minLeadHours} onChange={num("minLeadHours")} /></Field>
          <Field id="r-adv" label="Maximal im Voraus buchbar (Tage)" required><Input type="number" min={1} value={s.maxAdvanceDays} onChange={num("maxAdvanceDays")} /></Field>
          <Field id="r-hold" label="Reservierung offener Anfragen (Stunden)" required hint="0 = Anfragen reservieren keinen Slot, erst die Prüfung blockiert ihn."><Input type="number" min={0} value={s.requestHoldHours} onChange={num("requestHoldHours")} /></Field>
          <Field id="r-remind" label="Erinnerung vor dem Termin (Stunden)" required><Input type="number" min={1} value={s.reminderHoursBefore} onChange={num("reminderHoursBefore")} /></Field>
        </div>
        <div className="flex items-center gap-3 rounded-xl border border-silver/60 p-4">
          <Switch id="r-weekend" checked={s.allowWeekends} onCheckedChange={(c) => setS({ ...s, allowWeekends: c })} />
          <label htmlFor="r-weekend" className="text-sm"><span className="font-medium text-strong">Wochenenden erlauben</span><br /><span className="text-muted">Samstag/Sonntag sind zusätzlich nur bei hinterlegten Öffnungszeiten buchbar.</span></label>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <Field id="r-mail" label="Kontakt-E-Mail des Studios"><Input type="email" value={s.contactEmail ?? ""} onChange={(e) => setS({ ...s, contactEmail: e.target.value })} /></Field>
          <Field id="r-info" label="Info-Text auf dem Dashboard"><Textarea rows={3} value={s.infoText ?? ""} onChange={(e) => setS({ ...s, infoText: e.target.value })} /></Field>
        </div>
        <Button onClick={() => save.mutate()} loading={save.isPending}><Save /> Regeln speichern</Button>
      </CardContent>
    </Card>
  );
}

function PackagesTab() {
  const qc = useQueryClient();
  const catalog = useCatalog();
  const { data } = useQuery({ queryKey: ["admin-rules"], queryFn: () => api.get<{ rules: PackageRule[] }>("/admin/package-rules") });
  const [edit, setEdit] = useState<Partial<PackageRule> | null>(null);
  const del = useMutation({ mutationFn: (id: string) => api.delete(`/admin/package-rules/${id}`), onSuccess: () => { toast.success("Regel gelöscht"); qc.invalidateQueries(); }, onError: err });
  const save = useMutation({
    mutationFn: (r: Partial<PackageRule>) => {
      const body = { name: r.name, description: r.description || null, serviceId: r.serviceId || null, category: r.category || null, durationOptionId: r.durationOptionId || null, includes: r.includes ?? [], priceCents: r.priceCents ?? null, priority: r.priority ?? 0, isActive: r.isActive ?? true };
      return r.id ? api.put(`/admin/package-rules/${r.id}`, body) : api.post("/admin/package-rules", body);
    },
    onSuccess: () => { toast.success("Paketregel gespeichert"); setEdit(null); qc.invalidateQueries(); },
    onError: err,
  });
  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div><CardTitle>Paketregeln</CardTitle><CardDescription>Bestimmen, welches Paket einer Kombination aus Service und Dauer zugeordnet wird. Spezifischere Regeln (Service &gt; Kategorie &gt; alle) gewinnen, danach die Priorität.</CardDescription></div>
        <Button onClick={() => setEdit({ includes: [], isActive: true, priority: 0 })}><Plus /> Regel</Button>
      </CardHeader>
      <CardContent>
        {!data && <Spinner />}
        <div className="grid gap-3 md:grid-cols-2">
          {data?.rules.map((r) => (
            <div key={r.id} className="rounded-xl border border-silver/70 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-strong">{r.name} {!r.isActive && <Badge>inaktiv</Badge>}</p>
                  <p className="text-xs text-muted">{r.service?.name ?? (r.category === "LIVE" ? "Alle Live-Formate" : r.category === "RECORDING" ? "Alle Aufnahmen" : "Alle Services")} · {r.durationOption?.label ?? "jede Dauer"} · Priorität {r.priority}</p>
                </div>
                {r.priceCents != null && <span className="text-sm font-semibold text-navy">{formatCurrency(r.priceCents)}</span>}
              </div>
              <p className="mt-2 text-sm text-body">{r.includes.join(" · ")}</p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEdit(r)}>Bearbeiten</Button>
                <Button size="sm" variant="ghost" onClick={() => del.mutate(r.id)}><Trash2 /> Löschen</Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
      {edit && (
        <Dialog open onOpenChange={(o) => !o && setEdit(null)}>
          <DialogContent title={edit.id ? "Paketregel bearbeiten" : "Neue Paketregel"}>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="p-name" label="Paketname" required className="sm:col-span-2"><Input value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
              <Field id="p-svc" label="Service"><Select value={edit.serviceId ?? ""} onChange={(e) => setEdit({ ...edit, serviceId: e.target.value || null })}><option value="">Alle</option>{catalog.data?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
              <Field id="p-cat" label="Kategorie"><Select value={edit.category ?? ""} onChange={(e) => setEdit({ ...edit, category: (e.target.value || null) as PackageRule["category"] })}><option value="">Alle</option><option value="RECORDING">Aufnahme</option><option value="LIVE">Live</option></Select></Field>
              <Field id="p-dur" label="Dauer"><Select value={edit.durationOptionId ?? ""} onChange={(e) => setEdit({ ...edit, durationOptionId: e.target.value || null })}><option value="">Jede</option>{catalog.data?.durations.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}</Select></Field>
              <Field id="p-prio" label="Priorität" required><Input type="number" value={edit.priority ?? 0} onChange={(e) => setEdit({ ...edit, priority: Number(e.target.value) })} /></Field>
              <Field id="p-price" label="Richtpreis (€)"><Input inputMode="decimal" value={edit.priceCents != null ? String(edit.priceCents / 100) : ""} onChange={(e) => setEdit({ ...edit, priceCents: e.target.value ? Math.round(Number(e.target.value.replace(",", ".")) * 100) : null })} /></Field>
              <Field id="p-inc" label="Leistungen (eine pro Zeile)" className="sm:col-span-2"><Textarea value={(edit.includes ?? []).join("\n")} onChange={(e) => setEdit({ ...edit, includes: e.target.value.split("\n").map((x) => x.trim()).filter(Boolean) })} /></Field>
              <div className="flex items-center gap-3"><Switch id="p-active" checked={edit.isActive ?? true} onCheckedChange={(c) => setEdit({ ...edit, isActive: c })} /><label htmlFor="p-active" className="text-sm">Aktiv</label></div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setEdit(null)}>Abbrechen</Button>
              <Button loading={save.isPending} onClick={() => save.mutate(edit)}>Speichern</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Card>
  );
}
