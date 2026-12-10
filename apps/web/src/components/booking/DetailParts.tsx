import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, Circle, FileText, History, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { BookingCalendar } from "@/components/calendar/BookingCalendar";
import { api, ApiError } from "@/lib/api";
import type { BookingDetail, Offer, Slot, StatusCode } from "@/lib/types";
import { fmtDate, fmtDateTime, fmtRange } from "@/lib/time";
import { cn, formatCurrency } from "@/lib/utils";
import { STATUS_META, STATUS_ORDER } from "./meta";

export function useInvalidateBooking() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
}

/** Fortschrittsanzeige entlang des Buchungsworkflows. */
export function WorkflowProgress({ status }: { status: StatusCode }) {
  const terminalNegative = status === "CANCELLED" || status === "REJECTED";
  const idx = STATUS_ORDER.indexOf(status);
  return (
    <div className="overflow-x-auto">
      <ol className="flex min-w-[560px] items-center">
        {STATUS_ORDER.map((s, i) => {
          const done = !terminalNegative && i <= idx;
          const current = !terminalNegative && i === idx;
          return (
            <li key={s} className="flex flex-1 items-center last:flex-none">
              <div className="flex flex-col items-center gap-1.5">
                <span className={cn("grid size-7 place-items-center rounded-full border-2 text-xs font-bold", done ? "border-accent bg-accent text-white" : "border-silver bg-white text-muted", current && "ring-4 ring-accent/20")}>
                  {done && !current ? <CheckCircle2 className="size-4" /> : i + 1}
                </span>
                <span className={cn("whitespace-nowrap text-[11px] font-medium", current ? "text-navy" : "text-muted")}>{STATUS_META[s].label}</span>
              </div>
              {i < STATUS_ORDER.length - 1 && <span className={cn("mx-1 mb-5 h-0.5 flex-1 rounded", !terminalNegative && i < idx ? "bg-accent" : "bg-silver")} />}
            </li>
          );
        })}
      </ol>
      {terminalNegative && (
        <Alert tone={status === "REJECTED" ? "danger" : "warning"} className="mt-4" title={STATUS_META[status].label}>
          {status === "REJECTED" ? "Diese Anfrage wurde abgelehnt." : "Diese Buchung wurde storniert. Der Zeitslot ist wieder freigegeben."}
        </Alert>
      )}
    </div>
  );
}

const ACTION_LABEL: Record<string, string> = {
  CREATED: "Anfrage erstellt", STATUS_CHANGED: "Status geändert", UPDATED: "Angaben geändert", RESCHEDULED: "Termin geändert",
  OFFER_CREATED: "Angebot erstellt", OFFER_ACCEPTED: "Angebot angenommen", OFFER_DECLINED: "Angebot abgelehnt",
  RESCHEDULE_REQUESTED: "Terminänderung beantragt", RESCHEDULE_DECIDED: "Terminänderung entschieden", HOLD_EXPIRED: "Reservierung abgelaufen", NOTE_ADDED: "Notiz",
};

export function HistoryTimeline({ booking }: { booking: BookingDetail }) {
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><History className="size-4 text-accent" /> Verlauf</CardTitle></CardHeader>
      <CardContent>
        <ol className="relative space-y-5 border-l border-silver pl-5">
          {[...booking.history].reverse().map((h) => (
            <li key={h.id} className="relative">
              <span className="absolute -left-[26px] top-1 grid size-3 place-items-center rounded-full bg-white ring-2 ring-accent" aria-hidden />
              <p className="text-sm font-medium text-strong">
                {ACTION_LABEL[h.action] ?? h.action}
                {h.toStatus && h.action !== "CREATED" && <> → <span className="text-accent">{STATUS_META[h.toStatus as StatusCode]?.label}</span></>}
              </p>
              <p className="text-xs text-muted">{fmtDateTime(h.createdAt)} · {h.actorName}</p>
              {h.comment && <p className="mt-1 text-sm text-body">{h.comment}</p>}
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

export function InfoGrid({ booking, admin = false }: { booking: BookingDetail; admin?: boolean }) {
  const rows: [string, React.ReactNode][] = [
    ["Service", booking.service.name],
    ["Datum", fmtDate(booking.startsAt)],
    ["Uhrzeit", fmtRange(booking.startsAt, booking.endsAt)],
    ["Dauer", booking.durationOption.label],
    ["Paket", booking.packageName ?? "Individuell"],
    ["Kostenstelle", booking.costCenter],
    ["Antragsteller", <>{booking.requesterName}<br /><a className="text-accent hover:underline" href={`mailto:${booking.requesterEmail}`}>{booking.requesterEmail}</a></>],
    ["Anzahl Sprecher", booking.speakerCount],
    ["Mikrofone", booking.microphones],
    ["Technische Anforderungen", booking.technicalRequirements],
    ["Zusätzliche Unterstützung", booking.additionalSupport],
    ["Besondere Wünsche", booking.specialRequests],
  ];
  return (
    <Card>
      <CardHeader><CardTitle>Details</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {booking.description && <p className="whitespace-pre-line rounded-xl bg-canvas p-4 text-sm leading-relaxed">{booking.description}</p>}
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {rows.filter(([, v]) => v !== null && v !== undefined && v !== "").map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted">{k}</dt>
              <dd className="text-sm font-medium text-strong">{v}</dd>
            </div>
          ))}
        </dl>
        {booking.holdExpiresAt && booking.statusCode === "REQUESTED" && (
          <p className="text-xs text-muted">{booking.holdsSlot && new Date(booking.holdExpiresAt) > new Date() ? `Slot reserviert bis ${fmtDateTime(booking.holdExpiresAt)}` : "Reservierung abgelaufen – der Slot wird bei Prüfung erneut geprüft."}</p>
        )}
        {booking.cancellationReason && <Alert tone="warning" title="Begründung">{booking.cancellationReason}</Alert>}
        {admin && <p className="text-xs text-muted">Version {booking.version} · erstellt {fmtDateTime(booking.createdAt)}</p>}
      </CardContent>
    </Card>
  );
}

export function OfferCard({ offer, booking, canRespond }: { offer: Offer; booking: BookingDetail; canRespond: boolean }) {
  const invalidate = useInvalidateBooking();
  const [costCenter, setCostCenter] = useState(booking.costCenter);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const respond = useMutation({
    mutationFn: (body: object) => api.post(`/bookings/${booking.id}/offers/${offer.id}/respond`, body),
    onSuccess: (_d, body) => {
      toast.success((body as { accept: boolean }).accept ? "Angebot bestätigt – das Studio-9-Team gibt die Buchung frei." : "Angebot abgelehnt");
      setDeclineOpen(false);
      invalidate();
    },
    onError: (e) => setError(e instanceof ApiError ? (e.fieldErrors.costCenter ?? e.message) : "Fehler"),
  });
  const tone = { SENT: "warning", ACCEPTED: "success", DECLINED: "danger", SUPERSEDED: "neutral" } as const;
  const label = { SENT: "Offen", ACCEPTED: "Angenommen", DECLINED: "Abgelehnt", SUPERSEDED: "Ersetzt" };
  return (
    <Card className={cn(offer.status === "SENT" && canRespond && "border-accent/50 ring-4 ring-accent/10")}>
      <CardHeader className="flex-row items-start justify-between">
        <div>
          <CardTitle className="flex items-center gap-2"><FileText className="size-4 text-accent" /> Angebot #{offer.number}</CardTitle>
          <CardDescription>Erstellt am {fmtDateTime(offer.createdAt)}{offer.validUntil && ` · gültig bis ${fmtDate(offer.validUntil)}`}</CardDescription>
        </div>
        <Badge tone={tone[offer.status]}>{label[offer.status]}</Badge>
      </CardHeader>
      <CardContent className="space-y-4">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-silver text-left text-xs text-muted"><th className="pb-2 font-medium">Position</th><th className="pb-2 text-right font-medium">Menge</th><th className="pb-2 text-right font-medium">Betrag</th></tr></thead>
          <tbody>
            {offer.items.map((it, i) => (
              <tr key={i} className="border-b border-silver/50">
                <td className="py-2">{it.label}</td>
                <td className="py-2 text-right tabular-nums">{it.quantity}</td>
                <td className="py-2 text-right tabular-nums">{formatCurrency(it.quantity * it.unitPriceCents, offer.currency)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr><td colSpan={2} className="pt-3 font-semibold text-strong">Gesamt</td><td className="pt-3 text-right text-base font-semibold text-navy tabular-nums">{formatCurrency(offer.totalCents, offer.currency)}</td></tr></tfoot>
        </table>
        {offer.notes && <p className="rounded-xl bg-canvas p-3 text-sm">{offer.notes}</p>}
        {offer.confirmedCostCenter && <p className="text-xs text-muted">Bestätigte Kostenstelle: {offer.confirmedCostCenter}</p>}
        {canRespond && offer.status === "SENT" && (
          <div className="space-y-3 rounded-xl border border-silver/70 bg-canvas/60 p-4">
            <Field id="offer-cc" label="Kostenstelle bestätigen" required error={error ?? undefined}>
              <Input value={costCenter} onChange={(e) => setCostCenter(e.target.value)} />
            </Field>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button className="flex-1" loading={respond.isPending} onClick={() => { setError(null); respond.mutate({ accept: true, costCenter }); }}>
                <CheckCircle2 /> Angebot & Kostenstelle bestätigen
              </Button>
              <Button variant="danger-outline" onClick={() => setDeclineOpen(true)}><XCircle /> Ablehnen</Button>
            </div>
          </div>
        )}
      </CardContent>
      <Dialog open={declineOpen} onOpenChange={setDeclineOpen}>
        <DialogContent title="Angebot ablehnen" description="Das Studio-9-Team wird informiert und kann ein überarbeitetes Angebot erstellen.">
          <Field id="decline-reason" label="Begründung">
            <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeclineOpen(false)}>Abbrechen</Button>
            <Button variant="danger" loading={respond.isPending} onClick={() => respond.mutate({ accept: false, reason })}>Angebot ablehnen</Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function CancelDialog({ booking, open, onOpenChange, endpoint }: { booking: BookingDetail; open: boolean; onOpenChange: (o: boolean) => void; endpoint: "employee" | "admin" }) {
  const invalidate = useInvalidateBooking();
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () =>
      endpoint === "admin"
        ? api.post(`/admin/bookings/${booking.id}/status`, { status: "CANCELLED", comment: reason })
        : api.post(`/bookings/${booking.id}/cancel`, { reason }),
    onSuccess: () => {
      toast.success("Buchung storniert");
      onOpenChange(false);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Stornierung fehlgeschlagen"),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Buchung stornieren?" description={`${booking.title} · ${fmtDate(booking.startsAt)}`}>
        <p className="mb-4 text-sm text-body">Der Zeitslot wird freigegeben und alle Beteiligten werden benachrichtigt. Dieser Schritt kann nicht rückgängig gemacht werden.</p>
        <Field id="cancel-reason" label="Grund der Stornierung">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Behalten</Button>
          <Button variant="danger" loading={m.isPending} onClick={() => m.mutate()}>Stornieren</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function RescheduleDialog({ booking, open, onOpenChange }: { booking: BookingDetail; open: boolean; onOpenChange: (o: boolean) => void }) {
  const invalidate = useInvalidateBooking();
  const [slot, setSlot] = useState<Slot | null>(null);
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () => api.post(`/bookings/${booking.id}/reschedule`, { startsAt: slot!.start, reason }),
    onSuccess: () => {
      toast.success("Terminänderung beantragt – das Studio-9-Team prüft deinen Wunsch.");
      onOpenChange(false);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Fehler"),
  });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent wide title="Terminänderung beantragen" description="Wähle einen neuen freien Termin. Dein bisheriger Termin bleibt bis zur Entscheidung bestehen.">
        <BookingCalendar durationOptionId={booking.durationOptionId} excludeBookingId={booking.id} selectedStart={slot?.start} onSelect={setSlot} initialDate={booking.startsAt.slice(0, 10)} />
        <Field id="resched-reason" label="Begründung" className="mt-4">
          <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="mt-5 flex flex-col-reverse items-stretch justify-between gap-3 sm:flex-row sm:items-center">
          <p className="flex items-center gap-2 text-sm text-muted">
            <CalendarClock className="size-4" /> {slot ? <span className="font-medium text-strong">{fmtDate(slot.start)}, {fmtRange(slot.start, slot.end)}</span> : "Noch kein Termin gewählt"}
          </p>
          <Button disabled={!slot} loading={m.isPending} onClick={() => m.mutate()}>Änderung beantragen</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function PendingReschedule({ booking, children }: { booking: BookingDetail; children?: React.ReactNode }) {
  const pending = booking.rescheduleRequests.find((r) => r.status === "PENDING");
  if (!pending) return null;
  return (
    <Alert tone="warning" title="Terminänderung beantragt">
      <p>Neuer Wunschtermin: <strong>{fmtDate(pending.proposedStart)}, {fmtRange(pending.proposedStart, pending.proposedEnd)}</strong></p>
      {pending.reason && <p className="mt-1">„{pending.reason}“</p>}
      {children}
    </Alert>
  );
}

export const StepIcon = Circle;
