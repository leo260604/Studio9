import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { Activity, ArrowRight, CalendarCheck2, Clapperboard, Inbox, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader, Skeleton } from "@/components/ui/misc";
import { StatusBadge } from "@/components/booking/meta";
import { UtilizationChart, type UtilWeek } from "@/components/admin/UtilizationChart";
import { api } from "@/lib/api";
import type { Booking } from "@/lib/types";
import { fmtRelative, toZoned } from "@/lib/time";

interface AdminDash {
  kpis: { openRequests: number; confirmedUpcoming: number; productionsNext14Days: number; pendingReschedules: number; utilizationThisWeek: number };
  openRequests: Booking[];
  upcoming: Booking[];
  utilization: UtilWeek[];
}

export default function AdminDashboardPage() {
  const { data, isLoading } = useQuery({ queryKey: ["admin-dashboard"], queryFn: () => api.get<AdminDash>("/admin/dashboard"), refetchInterval: 60_000 });
  const k = data?.kpis;
  const tiles = [
    { label: "Offene Anfragen", value: k?.openRequests, icon: Inbox, to: "/admin/buchungen?ansicht=open" },
    { label: "Bestätigte Buchungen", value: k?.confirmedUpcoming, icon: CalendarCheck2, to: "/admin/buchungen?status=CONFIRMED" },
    { label: "Produktionen (14 Tage)", value: k?.productionsNext14Days, icon: Clapperboard, to: "/admin/buchungen?ansicht=upcoming" },
    { label: "Auslastung diese Woche", value: k ? `${Math.round(k.utilizationThisWeek * 100)} %` : undefined, icon: Activity, to: "/admin/kalender" },
  ];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Studio-9-Team" title="Übersicht" description="Anfragen, Produktionen und Auslastung auf einen Blick." />
      {k && k.pendingReschedules > 0 && (
        <Link to="/admin/buchungen?ansicht=open" className="flex items-center gap-3 rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-warning">
          <RefreshCcw className="size-4" /> {k.pendingReschedules} offene {k.pendingReschedules === 1 ? "Terminänderung wartet" : "Terminänderungen warten"} auf Entscheidung <ArrowRight className="ml-auto size-4" />
        </Link>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {tiles.map((t, i) => (
          <motion.div key={t.label} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
            <Link to={t.to} className="block rounded-card border border-silver/70 bg-white p-5 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-pop">
              <div className="flex items-center justify-between">
                <p className="text-sm text-muted">{t.label}</p>
                <t.icon className="size-4 text-accent" />
              </div>
              {t.value === undefined ? <Skeleton className="mt-3 h-8 w-16" /> : <p className="mt-2 text-3xl font-semibold tabular-nums text-navy">{t.value}</p>}
            </Link>
          </motion.div>
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Auslastung des Studios je Kalenderwoche</CardTitle>
            <CardDescription>Gebuchte Zeit im Verhältnis zur buchbaren Zeit (Öffnungszeiten abzüglich Sperrzeiten), 4 Wochen zurück bis 8 Wochen voraus</CardDescription>
          </CardHeader>
          <CardContent>{data ? <UtilizationChart weeks={data.utilization} /> : <Skeleton className="h-52" />}</CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div><CardTitle>Offene Buchungsanfragen</CardTitle><CardDescription>Älteste zuerst</CardDescription></div>
            <Button asChild variant="ghost" size="sm"><Link to="/admin/buchungen?ansicht=open">Alle <ArrowRight /></Link></Button>
          </CardHeader>
          <CardContent>
            {isLoading && <Skeleton className="h-40" />}
            {data?.openRequests.length === 0 && <EmptyState icon={Inbox} title="Alles erledigt" description="Keine offenen Anfragen." />}
            <ul className="divide-y divide-silver/60">
              {data?.openRequests.map((b) => (
                <li key={b.id}>
                  <Link to={`/admin/buchungen/${b.id}`} className="flex items-center justify-between gap-3 py-3 hover:bg-neutral-soft/50 sm:px-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-strong">{b.title}</p>
                      <p className="text-xs text-muted">{b.requesterName} · {toZoned(b.startsAt).toFormat("dd.MM., HH:mm")} · eingegangen {fmtRelative(b.createdAt)}</p>
                    </div>
                    <StatusBadge status={b.statusCode} />
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle>Anstehende Produktionen</CardTitle><CardDescription>Bestätigte Buchungen der nächsten 14 Tage</CardDescription></CardHeader>
        <CardContent>
          {data?.upcoming.length === 0 && <p className="text-sm text-muted">Keine bestätigten Produktionen in den nächsten 14 Tagen.</p>}
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data?.upcoming.map((b) => {
              const s = toZoned(b.startsAt);
              return (
                <Link key={b.id} to={`/admin/buchungen/${b.id}`} className="flex gap-4 rounded-xl border border-silver/70 p-3.5 hover:border-accent/40 hover:bg-light/40">
                  <div className="flex w-14 shrink-0 flex-col items-center justify-center rounded-lg bg-navy py-2 text-white">
                    <span className="text-[10px] uppercase tracking-wide text-white/70">{s.toFormat("ccc")}</span>
                    <span className="text-lg font-semibold leading-none">{s.toFormat("dd")}</span>
                    <span className="text-[10px] text-white/70">{s.toFormat("LLL")}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-strong">{b.title}</p>
                    <p className="text-xs text-muted">{s.toFormat("HH:mm")}–{toZoned(b.endsAt).toFormat("HH:mm")} · {b.service.name}</p>
                    <p className="text-xs text-muted">{b.requesterName}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
