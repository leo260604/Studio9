import { useState } from "react";
import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CalendarClock, Pencil, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, Spinner } from "@/components/ui/misc";
import { ServiceIcon, StatusBadge } from "@/components/booking/meta";
import { CancelDialog, HistoryTimeline, InfoGrid, OfferCard, PendingReschedule, RescheduleDialog, WorkflowProgress } from "@/components/booking/DetailParts";
import { api, ApiError } from "@/lib/api";
import type { BookingDetail } from "@/lib/types";
import { fmtDate, fmtRange } from "@/lib/time";

export default function BookingDetailPage() {
  const { id } = useParams();
  const { data, isLoading, error } = useQuery({ queryKey: ["booking", id], queryFn: () => api.get<{ booking: BookingDetail }>(`/bookings/${id}`) });
  const [cancelOpen, setCancelOpen] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);

  if (isLoading) return <Spinner />;
  if (error) return <Alert tone="danger">{error instanceof ApiError ? error.message : "Buchung konnte nicht geladen werden."}</Alert>;
  const b = data!.booking;
  const p = b.permissions;

  return (
    <div className="flex flex-col gap-6">
      <Link to="/buchungen" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-muted hover:text-strong"><ArrowLeft className="size-4" /> Meine Buchungen</Link>
      <Card>
        <CardContent className="flex flex-col gap-6 pt-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
            <div className="flex gap-4">
              <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-light text-brand"><ServiceIcon icon={b.service.icon} className="size-6" /></div>
              <div>
                <p className="font-mono text-xs text-muted">{b.bookingNumber}</p>
                <h1 className="text-xl font-semibold sm:text-2xl">{b.title}</h1>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
                  <CalendarClock className="size-4" /> {fmtDate(b.startsAt)} · {fmtRange(b.startsAt, b.endsAt)}
                </p>
              </div>
            </div>
            <StatusBadge status={b.statusCode} />
          </div>
          <WorkflowProgress status={b.statusCode} />
          <p className="text-sm text-muted">{b.status.description}</p>
          <div className="flex flex-wrap gap-2">
            {p.canEdit && <Button asChild variant="secondary"><Link to={`/buchungen/${b.id}/bearbeiten`}><Pencil /> Anfrage bearbeiten</Link></Button>}
            {p.canRequestReschedule && <Button variant="secondary" onClick={() => setRescheduleOpen(true)}><CalendarClock /> Terminänderung beantragen</Button>}
            {p.canCancel && <Button variant="danger-outline" onClick={() => setCancelOpen(true)}><XCircle /> Stornieren</Button>}
          </div>
          <PendingReschedule booking={b} />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="flex flex-col gap-6">
          {b.offers.filter((o) => o.status !== "SUPERSEDED").map((o) => <OfferCard key={o.id} offer={o} booking={b} canRespond={p.canRespondOffer} />)}
          <InfoGrid booking={b} />
        </div>
        <HistoryTimeline booking={b} />
      </div>
      <CancelDialog booking={b} open={cancelOpen} onOpenChange={setCancelOpen} endpoint="employee" />
      {rescheduleOpen && <RescheduleDialog booking={b} open={rescheduleOpen} onOpenChange={setRescheduleOpen} />}
    </div>
  );
}
