import { useState } from "react";
import { Link, useParams } from "react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, Check, FilePlus2, MessageSquarePlus, Pencil, Plus, Trash2, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/input";
import { Alert, Spinner } from "@/components/ui/misc";
import { ServiceIcon, STATUS_META, StatusBadge } from "@/components/booking/meta";
import { CancelDialog, HistoryTimeline, InfoGrid, OfferCard, PendingReschedule, useInvalidateBooking, WorkflowProgress } from "@/components/booking/DetailParts";
import { api, ApiError } from "@/lib/api";
import type { BookingDetail, StatusCode } from "@/lib/types";
import { fmtDate, fmtDateTime, fmtRange } from "@/lib/time";
import { formatCurrency } from "@/lib/utils";

const ACTION_COPY: Partial<Record<StatusCode, { label: string; variant: "default" | "secondary" | "primary" | "danger-outline" }>> = {
  IN_REVIEW: { label: "In Prüfung nehmen", variant: "secondary" },
  CONFIRMED: { label: "Verbindlich bestätigen", variant: "primary" },
  COMPLETED: { label: "Als abgeschlossen markieren", variant: "secondary" },
  REJECTED: { label: "Ablehnen", variant: "danger-outline" },
  REQUESTED: { label: "Zurück auf Angefragt", variant: "secondary" },
};

export default function AdminBookingDetailPage() {
  const { id } = useParams();
  const invalidate = useInvalidateBooking();
  const { data, isLoading, error } = useQuery({ queryKey: ["admin-booking", id], queryFn: () => api.get<{ booking: BookingDetail }>(`/admin/bookings/${id}`) });
  const [statusDialog, setStatusDialog] = useState<StatusCode | null>(null);
  const [comment, setComment] = useState("");
  const [offerOpen, setOfferOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [note, setNote] = useState("");

  const changeStatus = useMutation({
    mutationFn: (status: StatusCode) => api.post(`/admin/bookings/${id}/status`, { status, comment }),
    onSuccess: (_d, status) => { toast.success(`Status: ${STATUS_META[status].label}`); setStatusDialog(null); setComment(""); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Fehler"),
  });
  const addNote = useMutation({
    mutationFn: () => api.post(`/admin/bookings/${id}/notes`, { body: note }),
    onSuccess: () => { setNote(""); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Fehler"),
  });
  const decide = useMutation({
    mutationFn: ({ requestId, accept }: { requestId: string; accept: boolean }) => api.post(`/admin/bookings/${id}/reschedule/${requestId}/decide`, { accept }),
    onSuccess: (_d, v) => { toast.success(v.accept ? "Termin verschoben" : "Terminänderung abgelehnt"); invalidate(); },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : "Fehler"),
  });

  if (isLoading) return <Spinner />;
  if (error) return <Alert tone="danger">{error instanceof ApiError ? error.message : "Fehler beim Laden."}</Alert>;
  const b = data!.booking;
  const pending = b.rescheduleRequests.find((r) => r.status === "PENDING");
  const canOffer = ["REQUESTED", "IN_REVIEW", "OFFERED", "APPROVAL_PENDING"].includes(b.statusCode);
  const transitions = b.allowedTransitions.filter((t) => t !== "CANCELLED");

  return (
    <div className="flex flex-col gap-6">
      <Link to="/admin/buchungen" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted hover:text-strong"><ArrowLeft className="size-4" /> Buchungsverwaltung</Link>
      <Card>
        <CardContent className="flex flex-col gap-6 pt-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex gap-4">
              <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-light text-brand"><ServiceIcon icon={b.service.icon} className="size-6" /></div>
              <div>
                <p className="font-mono text-xs text-muted">{b.bookingNumber}</p>
                <h1 className="text-xl font-semibold sm:text-2xl">{b.title}</h1>
                <p className="mt-1 flex items-center gap-2 text-sm text-muted"><CalendarClock className="size-4" /> {fmtDate(b.startsAt)} · {fmtRange(b.startsAt, b.endsAt)}</p>
                <p className="text-sm text-muted">{b.requesterName} · {b.service.name} · {b.durationOption.label}</p>
              </div>
            </div>
            <StatusBadge status={b.statusCode} />
          </div>
          <WorkflowProgress status={b.statusCode} />
          <div className="flex flex-wrap gap-2">
            {canOffer && <Button onClick={() => setOfferOpen(true)}><FilePlus2 /> {b.offers.some((o) => o.status === "SENT" || o.status === "ACCEPTED") ? "Neues Angebot" : "Angebot erstellen"}</Button>}
            {transitions.map((t) => (
              <Button key={t} variant={ACTION_COPY[t]?.variant ?? "secondary"} onClick={() => setStatusDialog(t)}>
                {t === "CONFIRMED" && <Check />} {t === "REJECTED" && <X />} {ACTION_COPY[t]?.label ?? STATUS_META[t].label}
              </Button>
            ))}
            {b.permissions.canEdit && <Button asChild variant="secondary"><Link to={`/buchungen/${b.id}/bearbeiten`}><Pencil /> Bearbeiten</Link></Button>}
            {b.allowedTransitions.includes("CANCELLED") && <Button variant="danger-outline" onClick={() => setCancelOpen(true)}><XCircle /> Stornieren</Button>}
          </div>
          {b.statusCode === "APPROVAL_PENDING" && <Alert tone="info" title="Angebot vom Mitarbeiter bestätigt">Kostenstelle {b.costCenter} wurde bestätigt. Bitte die Buchung verbindlich freigeben.</Alert>}
          <PendingReschedule booking={b}>
            {pending && (
              <div className="mt-3 flex gap-2">
                <Button size="sm" loading={decide.isPending} onClick={() => decide.mutate({ requestId: pending.id, accept: true })}><Check /> Annehmen & verschieben</Button>
                <Button size="sm" variant="secondary" onClick={() => decide.mutate({ requestId: pending.id, accept: false })}>Ablehnen</Button>
              </div>
            )}
          </PendingReschedule>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          {b.offers.map((o) => <OfferCard key={o.id} offer={o} booking={b} canRespond={false} />)}
          <InfoGrid booking={b} admin />
        </div>
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader><CardTitle>Interne Notizen</CardTitle><CardDescription>Nur für das Studio-9-Team sichtbar</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) addNote.mutate(); }}>
                <label htmlFor="note" className="sr-only">Neue Notiz</label>
                <Textarea id="note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Kamera 3 reservieren, Moderator angefragt …" />
                <Button type="submit" size="sm" variant="secondary" disabled={!note.trim()} loading={addNote.isPending}><MessageSquarePlus /> Notiz speichern</Button>
              </form>
              <ul className="space-y-2">
                {b.notes?.map((n) => (
                  <li key={n.id} className="rounded-xl bg-canvas p-3">
                    <p className="whitespace-pre-line text-sm">{n.body}</p>
                    <p className="mt-1 text-xs text-muted">{n.author?.name ?? "Unbekannt"} · {fmtDateTime(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <HistoryTimeline booking={b} />
        </div>
      </div>

      <Dialog open={!!statusDialog} onOpenChange={(o) => !o && setStatusDialog(null)}>
        {statusDialog && (
          <DialogContent title={ACTION_COPY[statusDialog]?.label ?? STATUS_META[statusDialog].label} description={`Neuer Status: ${STATUS_META[statusDialog].label}. Der Antragsteller wird benachrichtigt.`}>
            <Field id="status-comment" label={statusDialog === "REJECTED" ? "Begründung für den Antragsteller" : "Kommentar"}>
              <Textarea value={comment} onChange={(e) => setComment(e.target.value)} />
            </Field>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setStatusDialog(null)}>Abbrechen</Button>
              <Button variant={statusDialog === "REJECTED" ? "danger" : "primary"} loading={changeStatus.isPending} onClick={() => changeStatus.mutate(statusDialog)}>Bestätigen</Button>
            </div>
          </DialogContent>
        )}
      </Dialog>
      {offerOpen && <OfferDialog booking={b} onClose={() => setOfferOpen(false)} />}
      <CancelDialog booking={b} open={cancelOpen} onOpenChange={setCancelOpen} endpoint="admin" />
    </div>
  );
}

function OfferDialog({ booking, onClose }: { booking: BookingDetail; onClose: () => void }) {
  const invalidate = useInvalidateBooking();
  const [items, setItems] = useState([{ label: booking.packageName ? `Paket „${booking.packageName}“` : "Studio-Produktion", quantity: 1, price: "" }]);
  const [validUntil, setValidUntil] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const total = items.reduce((s, i) => s + (Number(i.quantity) || 0) * Math.round((Number(i.price.replace(",", ".")) || 0) * 100), 0);
  const m = useMutation({
    mutationFn: () =>
      api.post(`/admin/bookings/${booking.id}/offers`, {
        items: items.map((i) => ({ label: i.label, quantity: Number(i.quantity), unitPriceCents: Math.round(Number(i.price.replace(",", ".")) * 100) })),
        validUntil: validUntil ? new Date(validUntil + "T23:59:00").toISOString() : undefined,
        notes,
      }),
    onSuccess: () => { toast.success("Angebot erstellt und an den Antragsteller gesendet"); invalidate(); onClose(); },
    onError: (e) => setError(e instanceof ApiError ? Object.values(e.fieldErrors)[0] ?? e.message : "Fehler"),
  });
  const update = (i: number, k: "label" | "quantity" | "price", v: string) => setItems(items.map((it, idx) => (idx === i ? { ...it, [k]: v } : it)));
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent wide title="Angebot erfassen" description={`${booking.bookingNumber} · ${booking.title}`}>
        <div className="space-y-3">
          <div className="hidden grid-cols-[1fr_80px_120px_36px] gap-2 text-xs font-medium text-muted sm:grid"><span>Position</span><span>Menge</span><span>Einzelpreis (€)</span><span /></div>
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-[1fr_70px] gap-2 sm:grid-cols-[1fr_80px_120px_36px]">
              <Input aria-label={`Position ${i + 1}`} value={it.label} onChange={(e) => update(i, "label", e.target.value)} />
              <Input aria-label="Menge" type="number" min={1} value={it.quantity} onChange={(e) => update(i, "quantity", e.target.value)} />
              <Input aria-label="Einzelpreis in Euro" inputMode="decimal" placeholder="0,00" value={it.price} onChange={(e) => update(i, "price", e.target.value)} />
              <Button variant="ghost" size="icon" aria-label="Position entfernen" disabled={items.length === 1} onClick={() => setItems(items.filter((_, idx) => idx !== i))}><Trash2 /></Button>
            </div>
          ))}
          <Button variant="soft" size="sm" onClick={() => setItems([...items, { label: "", quantity: 1, price: "" }])}><Plus /> Position hinzufügen</Button>
          <div className="flex items-center justify-between rounded-xl bg-light px-4 py-3">
            <span className="text-sm font-medium text-brand">Gesamtsumme</span>
            <span className="text-lg font-semibold text-navy tabular-nums">{formatCurrency(total)}</span>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="offer-valid" label="Gültig bis"><Input type="date" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} /></Field>
          </div>
          <Field id="offer-notes" label="Hinweise für den Antragsteller"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {error && <Alert tone="danger">{error}</Alert>}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Abbrechen</Button>
          <Button loading={m.isPending} onClick={() => { setError(null); m.mutate(); }}>Angebot senden</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
