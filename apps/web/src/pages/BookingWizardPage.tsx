import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams, Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, CalendarClock, Check, Clock3, Package, Pencil, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Alert, PageHeader, Spinner } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { BookingCalendar } from "@/components/calendar/BookingCalendar";
import { ServiceIcon } from "@/components/booking/meta";
import { Stepper } from "@/components/booking/Stepper";
import { useAuth } from "@/hooks/useAuth";
import { useCatalog } from "@/hooks/queries";
import { api, ApiError, qs } from "@/lib/api";
import { detailsSchema, type DetailsForm } from "@/lib/schemas";
import type { Booking, BookingDetail, PackageRule, Slot } from "@/lib/types";
import { fmtDate, fmtRange, toZoned } from "@/lib/time";
import { cn, formatCurrency } from "@/lib/utils";

const STEPS = ["Service", "Termin", "Details", "Übersicht"];
const DRAFT_KEY = "studio9.bookingDraft";

interface Draft {
  serviceId?: string;
  durationOptionId?: string;
  slot?: Slot | null;
  details?: Partial<DetailsForm>;
}

export default function BookingWizardPage() {
  const { id: editId } = useParams();
  const isEdit = Boolean(editId);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const catalog = useCatalog();
  const existing = useQuery({ queryKey: ["booking", editId], queryFn: () => api.get<{ booking: BookingDetail }>(`/bookings/${editId}`), enabled: isEdit });

  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(() => {
    if (isEdit) return {};
    try {
      return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}");
    } catch {
      return {};
    }
  });
  const [serverError, setServerError] = useState<string | null>(null);

  // Bearbeitungsmodus: bestehende Buchung übernehmen
  useEffect(() => {
    const b = existing.data?.booking;
    if (!b) return;
    setDraft({
      serviceId: b.serviceId,
      durationOptionId: b.durationOptionId,
      slot: { start: b.startsAt, end: b.endsAt, available: true },
      details: {
        requesterName: b.requesterName, requesterEmail: b.requesterEmail, title: b.title, costCenter: b.costCenter,
        description: b.description ?? "", speakerCount: b.speakerCount ?? "", technicalRequirements: b.technicalRequirements ?? "",
        microphones: b.microphones ?? "", additionalSupport: b.additionalSupport ?? "", specialRequests: b.specialRequests ?? "",
      },
    });
  }, [existing.data]);

  useEffect(() => {
    if (!isEdit) sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }, [draft, isEdit]);

  const form = useForm<DetailsForm>({
    resolver: zodResolver(detailsSchema),
    mode: "onBlur",
    values: {
      requesterName: draft.details?.requesterName ?? user?.name ?? "",
      requesterEmail: draft.details?.requesterEmail ?? user?.email ?? "",
      title: draft.details?.title ?? "",
      costCenter: draft.details?.costCenter ?? user?.costCenter ?? "",
      description: draft.details?.description ?? "",
      speakerCount: draft.details?.speakerCount ?? "",
      technicalRequirements: draft.details?.technicalRequirements ?? "",
      microphones: draft.details?.microphones ?? "",
      additionalSupport: draft.details?.additionalSupport ?? "",
      specialRequests: draft.details?.specialRequests ?? "",
    },
    resetOptions: { keepDirtyValues: true },
  });

  const service = catalog.data?.services.find((s) => s.id === draft.serviceId);
  const duration = catalog.data?.durations.find((d) => d.id === draft.durationOptionId);
  const pkg = useQuery({
    queryKey: ["package", draft.serviceId, draft.durationOptionId],
    queryFn: () => api.get<{ package: PackageRule | null }>(`/catalog/package${qs({ serviceId: draft.serviceId, durationOptionId: draft.durationOptionId })}`),
    enabled: Boolean(draft.serviceId && draft.durationOptionId),
  });

  const submit = useMutation({
    mutationFn: async () => {
      const d = detailsSchema.parse(form.getValues());
      const clean = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v === "" ? undefined : v]));
      const body = { ...clean, serviceId: draft.serviceId, durationOptionId: draft.durationOptionId, startsAt: draft.slot!.start };
      if (isEdit) return api.patch<{ booking: Booking }>(`/bookings/${editId}`, { ...body, version: existing.data!.booking.version });
      return api.post<{ booking: Booking }>("/bookings", body);
    },
    onSuccess: ({ booking }) => {
      sessionStorage.removeItem(DRAFT_KEY);
      qc.invalidateQueries();
      if (isEdit) {
        toast.success("Änderungen gespeichert");
        navigate(`/buchungen/${booking.id}`);
      } else navigate(`/buchen/bestaetigung/${booking.id}`, { replace: true });
    },
    onError: (err) => {
      if (err instanceof ApiError) {
        setServerError(err.message);
        for (const [k, v] of Object.entries(err.fieldErrors)) form.setError(k as keyof DetailsForm, { message: v });
        if (["SLOT_TAKEN", "SLOT_BLOCKED", "SLOT_LEAD_TIME", "SLOT_OUTSIDE_HOURS", "SLOT_IN_PAST"].includes(err.code)) {
          qc.invalidateQueries({ queryKey: ["calendar"] });
          setDraft((d) => ({ ...d, slot: null }));
          setStep(1);
          toast.error(err.message);
        } else if (Object.keys(err.fieldErrors).length) setStep(2);
      } else setServerError("Unbekannter Fehler.");
    },
  });

  const canNext = useMemo(() => {
    if (step === 0) return Boolean(draft.serviceId && draft.durationOptionId);
    if (step === 1) return Boolean(draft.slot);
    return true;
  }, [step, draft]);

  async function next() {
    setServerError(null);
    if (step === 2) {
      const ok = await form.trigger();
      if (!ok) return;
      setDraft((d) => ({ ...d, details: form.getValues() }));
    }
    setStep((s) => Math.min(s + 1, 3));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function back() {
    if (step === 2) setDraft((d) => ({ ...d, details: form.getValues() }));
    setStep((s) => Math.max(0, s - 1));
  }

  if (catalog.isLoading || (isEdit && existing.isLoading)) return <Spinner />;
  if (isEdit && existing.data && !existing.data.booking.permissions.canEdit) {
    return <Alert tone="warning" title="Diese Buchung kann nicht mehr bearbeitet werden.">Bitte beantrage stattdessen eine Terminänderung auf der <Link className="underline" to={`/buchungen/${editId}`}>Detailseite</Link>.</Alert>;
  }

  return (
    <div className="pb-28">
      <PageHeader
        eyebrow={isEdit ? existing.data?.booking.bookingNumber : "Neue Anfrage"}
        title={isEdit ? "Anfrage bearbeiten" : "Studio buchen"}
        description={isEdit ? "Passe Service, Termin oder Details deiner offenen Anfrage an." : "In vier Schritten zur Buchungsanfrage – das Studio-9-Team meldet sich anschließend mit einem Angebot."}
      />
      <div className="mb-6"><Stepper steps={STEPS} current={step} onStepClick={(i) => setStep(i)} /></div>

      <AnimatePresence mode="wait">
        <motion.div key={step} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.18 }}>
          {step === 0 && catalog.data && (
            <div className="flex flex-col gap-8">
              <section aria-labelledby="svc-h">
                <h2 id="svc-h" className="mb-1 text-lg font-semibold">Was möchtest du produzieren?</h2>
                <p className="mb-4 text-sm text-muted">Wähle den passenden Service.</p>
                {(["RECORDING", "LIVE"] as const).map((cat) => (
                  <div key={cat} className="mb-5">
                    <p className="mb-2.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted">{cat === "RECORDING" ? "Videoaufnahme" : "Live-Formate"}</p>
                    <div role="radiogroup" aria-label={cat === "RECORDING" ? "Videoaufnahmen" : "Live-Formate"} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {catalog.data.services.filter((s) => s.category === cat).map((s) => {
                        const active = draft.serviceId === s.id;
                        return (
                          <button
                            key={s.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => setDraft((d) => ({ ...d, serviceId: s.id }))}
                            className={cn(
                              "group relative flex items-start gap-3.5 rounded-2xl border bg-white p-4 text-left shadow-card transition-all hover:-translate-y-0.5",
                              active ? "border-accent ring-4 ring-accent/15" : "border-silver/70 hover:border-accent/40",
                            )}
                          >
                            <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl transition-colors", active ? "bg-accent text-white" : "bg-light text-brand")}>
                              <ServiceIcon icon={s.icon} className="size-5" />
                            </span>
                            <span>
                              <span className="block font-semibold text-strong">{s.name}</span>
                              <span className="mt-0.5 block text-[13px] leading-snug text-muted">{s.description}</span>
                            </span>
                            {active && <Check className="absolute right-3 top-3 size-4 text-accent" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </section>

              <section aria-labelledby="dur-h">
                <h2 id="dur-h" className="mb-1 text-lg font-semibold">Wie lange brauchst du das Studio?</h2>
                <p className="mb-4 text-sm text-muted">Inklusive Auf- und Abbau. Zwischen Buchungen plant das Studio automatisch {catalog.data.studio.settings.bufferMinutes} Minuten Puffer ein.</p>
                <div role="radiogroup" aria-label="Dauer" className="grid grid-cols-2 gap-3 md:grid-cols-4">
                  {catalog.data.durations.map((d) => {
                    const active = draft.durationOptionId === d.id;
                    return (
                      <button
                        key={d.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setDraft((x) => ({ ...x, durationOptionId: d.id, slot: x.durationOptionId === d.id ? x.slot : null }))}
                        className={cn("rounded-2xl border bg-white p-4 text-left shadow-card transition-all", active ? "border-accent ring-4 ring-accent/15" : "border-silver/70 hover:border-accent/40")}
                      >
                        <Clock3 className={cn("mb-2 size-5", active ? "text-accent" : "text-muted")} />
                        <span className="block font-semibold text-strong">{d.label}</span>
                        <span className="text-xs text-muted">{d.minutes >= 480 ? `${d.minutes / 60} Stunden Produktion` : `${d.minutes} Minuten`}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {pkg.data && (
                <PackagePreview rule={pkg.data.package} />
              )}
            </div>
          )}

          {step === 1 && draft.durationOptionId && (
            <Card>
              <CardContent className="pt-5 sm:pt-6">
                <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted">Wähle eine freie Startzeit für</span>
                  <Badge tone="info">{service?.name}</Badge>
                  <Badge tone="outline">{duration?.label}</Badge>
                </div>
                <BookingCalendar
                  durationOptionId={draft.durationOptionId}
                  selectedStart={draft.slot?.start}
                  excludeBookingId={editId}
                  initialDate={params.get("datum") ?? undefined}
                  onSelect={(slot) => setDraft((d) => ({ ...d, slot }))}
                />
                {draft.slot && (
                  <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-4 flex items-center gap-3 rounded-xl bg-light px-4 py-3 text-sm text-brand">
                    <CalendarClock className="size-4" />
                    <span><strong>{fmtDate(draft.slot.start)}</strong> · {fmtRange(draft.slot.start, draft.slot.end)}</span>
                  </motion.div>
                )}
              </CardContent>
            </Card>
          )}

          {step === 2 && (
            <Card>
              <CardContent className="pt-5 sm:pt-6">
                <form className="grid gap-5 md:grid-cols-2" noValidate onSubmit={(e) => { e.preventDefault(); void next(); }}>
                  <p className="text-sm text-muted md:col-span-2">Pflichtfelder sind mit <span className="text-accent">*</span> markiert.</p>
                  <Field id="requesterName" label="Name des Antragstellers" required error={form.formState.errors.requesterName?.message}>
                    <Input autoComplete="name" {...form.register("requesterName")} />
                  </Field>
                  <Field id="requesterEmail" label="E-Mail-Adresse" required error={form.formState.errors.requesterEmail?.message}>
                    <Input type="email" autoComplete="email" {...form.register("requesterEmail")} />
                  </Field>
                  <Field id="title" label="Titel des Beitrags" required className="md:col-span-2" error={form.formState.errors.title?.message} hint="Kurzer, aussagekräftiger Arbeitstitel, z. B. „Onboarding-Video Vertrieb“.">
                    <Input {...form.register("title")} />
                  </Field>
                  <Field id="costCenter" label="Kostenstelle" required error={form.formState.errors.costCenter?.message} hint="z. B. KST-4711">
                    <Input {...form.register("costCenter")} />
                  </Field>
                  <Field id="speakerCount" label="Anzahl der Sprecher" error={form.formState.errors.speakerCount?.message}>
                    <Input type="number" inputMode="numeric" min={1} max={50} {...form.register("speakerCount")} />
                  </Field>
                  <Field id="description" label="Beschreibung des Beitrags" className="md:col-span-2" error={form.formState.errors.description?.message}>
                    <Textarea rows={4} {...form.register("description")} placeholder="Worum geht es? Zielgruppe, Ablauf, Format …" />
                  </Field>
                  <Field id="microphones" label="Benötigte Mikrofone" error={form.formState.errors.microphones?.message}>
                    <Input type="number" inputMode="numeric" min={0} max={20} {...form.register("microphones")} />
                  </Field>
                  <Field id="technicalRequirements" label="Technische Anforderungen" error={form.formState.errors.technicalRequirements?.message}>
                    <Input {...form.register("technicalRequirements")} placeholder="z. B. Teleprompter, Greenscreen, Bildschirmaufnahme" />
                  </Field>
                  <Field id="additionalSupport" label="Zusätzliche Unterstützung" error={form.formState.errors.additionalSupport?.message}>
                    <Textarea rows={3} {...form.register("additionalSupport")} placeholder="z. B. Moderation, Make-up, Schnitt" />
                  </Field>
                  <Field id="specialRequests" label="Besondere Wünsche" error={form.formState.errors.specialRequests?.message}>
                    <Textarea rows={3} {...form.register("specialRequests")} />
                  </Field>
                  <button type="submit" className="hidden" />
                </form>
              </CardContent>
            </Card>
          )}

          {step === 3 && service && duration && draft.slot && (
            <Summary
              service={service.name}
              serviceIcon={service.icon}
              duration={duration.label}
              slot={draft.slot}
              details={form.getValues()}
              pkg={pkg.data?.package ?? null}
              onEdit={(s) => setStep(s)}
              holdHours={catalog.data?.studio.settings.requestHoldHours ?? 0}
            />
          )}
        </motion.div>
      </AnimatePresence>

      {serverError && <Alert tone="danger" className="mt-4">{serverError}</Alert>}

      {/* Aktionsleiste */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-silver/60 bg-white/90 backdrop-blur lg:left-[264px]">
        <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <Button variant="ghost" onClick={back} disabled={step === 0}>
            <ArrowLeft /> Zurück
          </Button>
          <div className="hidden min-w-0 flex-1 truncate text-center text-sm text-muted md:block">
            {service && <span className="font-medium text-strong">{service.name}</span>}
            {duration && <> · {duration.label}</>}
            {draft.slot && <> · {toZoned(draft.slot.start).toFormat("ccc dd.MM., HH:mm")} Uhr</>}
          </div>
          {step < 3 ? (
            <Button onClick={() => void next()} disabled={!canNext}>
              Weiter <ArrowRight />
            </Button>
          ) : (
            <Button onClick={() => submit.mutate()} loading={submit.isPending} variant="primary">
              <Send /> {isEdit ? "Änderungen speichern" : "Anfrage absenden"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

function PackagePreview({ rule }: { rule: PackageRule | null }) {
  if (!rule) return <Alert tone="info">Für diese Kombination ist kein Standardpaket hinterlegt – das Studio-9-Team erstellt ein individuelles Angebot.</Alert>;
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-accent/25 bg-gradient-to-br from-light to-white p-5 sm:flex-row sm:items-center">
      <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-accent text-white"><Package className="size-5" /></div>
      <div className="flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-accent">Empfohlenes Paket</p>
        <p className="text-lg font-semibold text-strong">{rule.name}</p>
        <p className="mt-1 text-sm text-muted">{rule.includes.join(" · ")}</p>
      </div>
      {rule.priceCents != null && (
        <div className="text-right">
          <p className="text-xs text-muted">Richtwert</p>
          <p className="text-lg font-semibold text-navy">ab {formatCurrency(rule.priceCents)}</p>
        </div>
      )}
    </div>
  );
}

function Summary({ service, serviceIcon, duration, slot, details, pkg, onEdit, holdHours }: {
  service: string; serviceIcon: string; duration: string; slot: Slot; details: DetailsForm; pkg: PackageRule | null; onEdit: (step: number) => void; holdHours: number;
}) {
  const extras: [string, unknown][] = [
    ["Anzahl der Sprecher", details.speakerCount],
    ["Benötigte Mikrofone", details.microphones],
    ["Technische Anforderungen", details.technicalRequirements],
    ["Zusätzliche Unterstützung", details.additionalSupport],
    ["Besondere Wünsche", details.specialRequests],
  ];
  const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
    <div className="flex flex-col gap-0.5 py-3 sm:flex-row sm:gap-4">
      <dt className="w-48 shrink-0 text-sm text-muted">{label}</dt>
      <dd className="text-sm font-medium text-strong">{value || <span className="font-normal text-muted">—</span>}</dd>
    </div>
  );
  const Section = ({ title, step, children }: { title: string; step: number; children: React.ReactNode }) => (
    <Card>
      <CardContent className="pt-5 sm:pt-6">
        <div className="mb-1 flex items-center justify-between">
          <h2 className="text-base font-semibold">{title}</h2>
          <Button variant="ghost" size="sm" onClick={() => onEdit(step)}><Pencil /> Bearbeiten</Button>
        </div>
        <dl className="divide-y divide-silver/60">{children}</dl>
      </CardContent>
    </Card>
  );
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
      <div className="flex flex-col gap-5">
        <Section title="Service & Termin" step={0}>
          <Row label="Gewählter Service" value={<span className="inline-flex items-center gap-2"><ServiceIcon icon={serviceIcon} className="size-4 text-accent" />{service}</span>} />
          <Row label="Datum" value={fmtDate(slot.start)} />
          <Row label="Uhrzeit" value={fmtRange(slot.start, slot.end)} />
          <Row label="Dauer" value={duration} />
          <Row label="Paket" value={pkg?.name ?? "Individuelles Angebot"} />
        </Section>
        <Section title="Beitrag & Antragsteller" step={2}>
          <Row label="Titel des Beitrags" value={details.title} />
          <Row label="Antragsteller" value={`${details.requesterName} · ${details.requesterEmail}`} />
          <Row label="Kostenstelle" value={details.costCenter} />
          <Row label="Beschreibung" value={details.description} />
        </Section>
        <Section title="Zusätzliche Anforderungen" step={2}>
          {extras.map(([l, v]) => <Row key={l} label={l} value={v === "" || v == null ? null : String(v)} />)}
        </Section>
      </div>
      <aside className="h-fit rounded-2xl bg-navy p-6 text-white lg:sticky lg:top-24">
        <Sparkles className="size-5 text-highlight" />
        <p className="mt-3 text-lg font-semibold text-white">Fast geschafft!</p>
        <p className="mt-2 text-sm leading-relaxed text-white/75">
          Mit dem Absenden stellst du eine <strong className="text-white">unverbindliche Buchungsanfrage</strong>. Das Studio-9-Team prüft sie und erstellt ein Angebot, das du anschließend bestätigst.
        </p>
        {holdHours > 0 && <p className="mt-3 rounded-xl bg-white/10 px-3 py-2.5 text-xs text-white/80">Der Zeitslot wird für {holdHours} Stunden für dich reserviert.</p>}
      </aside>
    </div>
  );
}
