import { Link, useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { CalendarPlus, CheckCircle2, ClipboardList, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/misc";
import { StatusBadge } from "@/components/booking/meta";
import { api } from "@/lib/api";
import type { BookingDetail } from "@/lib/types";
import { fmtDate, fmtRange } from "@/lib/time";

export default function BookingConfirmationPage() {
  const { id } = useParams();
  const { data } = useQuery({ queryKey: ["booking", id], queryFn: () => api.get<{ booking: BookingDetail }>(`/bookings/${id}`) });
  if (!data) return <Spinner />;
  const b = data.booking;
  return (
    <div className="mx-auto max-w-2xl py-6">
      <Card className="overflow-hidden">
        <div className="bg-navy px-6 py-10 text-center text-white sm:px-10">
          <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 18 }} className="mx-auto grid size-16 place-items-center rounded-full bg-highlight/20">
            <CheckCircle2 className="size-9 text-highlight" />
          </motion.div>
          <h1 className="mt-5 text-2xl font-semibold text-white">Deine Anfrage ist eingegangen</h1>
          <p className="mt-2 text-white/75">Buchungsnummer <span className="font-mono font-semibold text-white">{b.bookingNumber}</span></p>
        </div>
        <CardContent className="space-y-5 pt-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lg font-semibold text-strong">{b.title}</p>
            <StatusBadge status={b.statusCode} />
          </div>
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted">Service</dt><dd className="font-medium text-strong">{b.service.name}</dd></div>
            <div><dt className="text-muted">Dauer</dt><dd className="font-medium text-strong">{b.durationOption.label}</dd></div>
            <div><dt className="text-muted">Datum</dt><dd className="font-medium text-strong">{fmtDate(b.startsAt)}</dd></div>
            <div><dt className="text-muted">Uhrzeit</dt><dd className="font-medium text-strong">{fmtRange(b.startsAt, b.endsAt)}</dd></div>
          </dl>
          <div className="rounded-xl bg-light p-4 text-sm text-brand">
            <p className="flex items-center gap-2 font-semibold"><Mail className="size-4" /> Wie geht es weiter?</p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-body">
              <li>Du erhältst eine Bestätigungs-E-Mail an {b.requesterEmail}.</li>
              <li>Das Studio-9-Team prüft deine Anfrage und erstellt ein Angebot.</li>
              <li>Du bestätigst Angebot und Kostenstelle – danach wird die Buchung verbindlich.</li>
            </ol>
            {b.holdExpiresAt && <p className="mt-3 text-xs">Der Zeitslot ist bis {fmtDate(b.holdExpiresAt)} für dich reserviert.</p>}
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button asChild className="flex-1"><Link to={`/buchungen/${b.id}`}><ClipboardList /> Status verfolgen</Link></Button>
            <Button asChild variant="secondary" className="flex-1"><Link to="/buchen"><CalendarPlus /> Weitere Buchung</Link></Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
