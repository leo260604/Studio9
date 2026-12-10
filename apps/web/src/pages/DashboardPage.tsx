import { Link } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowRight, CalendarDays, CalendarPlus, CalendarRange, ClipboardList, Hourglass, Info, MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, Skeleton } from "@/components/ui/misc";
import { Badge } from "@/components/ui/badge";
import { BookingCard } from "@/components/booking/BookingCard";
import { StatusBadge } from "@/components/booking/meta";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import type { Booking } from "@/lib/types";
import { fmtTime, toZoned } from "@/lib/time";

interface DashboardData {
  upcoming: Booking[];
  openRequests: Booking[];
  openCount: number;
  availability: { durationLabel: string; durationOptionId?: string; days: { date: string; freeSlots: number; firstSlot: string }[]; freeDaysNext3Weeks: number };
  studio: { name: string; location: string | null; description: string | null; capacity: number | null; equipment: string[]; infoText: string | null; contactEmail: string | null };
}

const fade = (i: number) => ({ initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { delay: 0.05 * i, duration: 0.25 } });

export default function DashboardPage() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<DashboardData>("/me/dashboard") });
  const firstName = user?.name.split(" ")[0];

  return (
    <div className="flex flex-col gap-6">
      {/* Willkommensbereich */}
      <motion.section {...fade(0)} className="relative overflow-hidden rounded-[22px] bg-navy px-6 py-9 text-white shadow-pop sm:px-10 sm:py-12">
        <div className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-accent/30 blur-3xl" />
        <div className="pointer-events-none absolute bottom-0 right-0 h-full w-1/2 bg-[radial-gradient(circle_at_80%_80%,rgba(79,195,220,0.18),transparent_60%)]" />
        <svg className="pointer-events-none absolute -bottom-6 right-6 hidden h-48 text-white/[0.06] md:block" viewBox="0 0 120 160" aria-hidden>
          <text x="0" y="140" fontSize="170" fontWeight="800" fill="currentColor" fontFamily="Inter Variable, sans-serif">9</text>
        </svg>
        <div className="relative max-w-2xl">
          <p className="text-sm font-medium text-highlight">Hallo {firstName} 👋</p>
          <h1 className="mt-2 text-3xl font-semibold leading-tight text-white sm:text-[40px]">Deine Story. Unser Studio.</h1>
          <p className="mt-3 text-base text-white/75 sm:text-lg">Plane deine nächste Videoaufnahme oder deinen Livestream im Studio 9.</p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button asChild variant="inverse" size="lg">
              <Link to="/buchen"><CalendarPlus /> Jetzt Studio buchen</Link>
            </Button>
            <Button asChild variant="inverse-outline" size="lg">
              <Link to="/buchungen"><ClipboardList /> Meine Buchungen</Link>
            </Button>
          </div>
        </div>
      </motion.section>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Meine nächsten Buchungen */}
        <motion.div {...fade(1)} className="lg:col-span-2">
          <Card className="h-full">
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2"><CalendarDays className="size-4 text-accent" /> Meine nächsten Buchungen</CardTitle>
                <CardDescription>Bestätigte und laufende Anfragen</CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm"><Link to="/buchungen">Alle <ArrowRight /></Link></Button>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {isLoading && [0, 1].map((i) => <Skeleton key={i} className="h-20" />)}
              {data && data.upcoming.length === 0 && (
                <EmptyState icon={CalendarPlus} title="Noch keine anstehenden Termine" description="Buche das Studio für deine nächste Produktion." action={<Button asChild size="sm"><Link to="/buchen">Studio buchen</Link></Button>} />
              )}
              {data?.upcoming.map((b) => <BookingCard key={b.id} booking={b} to={`/buchungen/${b.id}`} compact />)}
            </CardContent>
          </Card>
        </motion.div>

        {/* Offene Anfragen */}
        <motion.div {...fade(2)}>
          <Card className="h-full">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Hourglass className="size-4 text-accent" /> Meine offenen Anfragen</CardTitle>
              <CardDescription>{data ? `${data.openCount} ${data.openCount === 1 ? "Anfrage wartet" : "Anfragen warten"} auf den nächsten Schritt` : " "}</CardDescription>
            </CardHeader>
            <CardContent>
              {isLoading && <Skeleton className="h-32" />}
              {data && data.openRequests.length === 0 && <p className="rounded-xl bg-neutral-soft px-4 py-6 text-center text-sm text-muted">Keine offenen Anfragen.</p>}
              <ul className="flex flex-col divide-y divide-silver/60">
                {data?.openRequests.map((b) => (
                  <li key={b.id}>
                    <Link to={`/buchungen/${b.id}`} className="flex flex-col gap-1.5 rounded-lg py-3 hover:bg-neutral-soft/60 sm:px-2">
                      <span className="truncate text-sm font-medium text-strong">{b.title}</span>
                      <span className="flex items-center gap-2 text-xs text-muted">
                        <StatusBadge status={b.statusCode} /> {toZoned(b.startsAt).toFormat("dd.MM., HH:mm")}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </motion.div>

        {/* Verfügbare Termine */}
        <motion.div {...fade(3)} className="lg:col-span-2">
          <Card className="h-full">
            <CardHeader className="flex-row items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2"><CalendarRange className="size-4 text-accent" /> Verfügbare Termine</CardTitle>
                <CardDescription>
                  {data ? `Nächste freie Tage für ${data.availability.durationLabel} · ${data.availability.freeDaysNext3Weeks} Tage mit freien Slots in den nächsten 3 Wochen` : " "}
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              {isLoading && <Skeleton className="h-24" />}
              {data && data.availability.days.length === 0 && <p className="text-sm text-muted">In den nächsten drei Wochen sind keine freien Slots verfügbar.</p>}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                {data?.availability.days.map((d) => {
                  const day = toZoned(d.firstSlot);
                  return (
                    <Link
                      key={d.date}
                      to={`/buchen?datum=${d.date}`}
                      className="group rounded-xl border border-silver/70 bg-canvas/60 p-3 transition-colors hover:border-accent hover:bg-light"
                    >
                      <p className="text-xs font-medium uppercase tracking-wide text-muted">{day.toFormat("ccc")}</p>
                      <p className="text-lg font-semibold text-strong">{day.toFormat("dd.MM.")}</p>
                      <p className="mt-1 text-xs text-muted">ab {fmtTime(d.firstSlot)} Uhr</p>
                      <Badge tone="success" className="mt-2">{d.freeSlots} Slots frei</Badge>
                    </Link>
                  );
                })}
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* Studio-Infos */}
        <motion.div {...fade(4)}>
          <Card className="h-full">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Info className="size-4 text-accent" /> Informationen zum Studio</CardTitle>
              {data?.studio.description && <CardDescription>{data.studio.description}</CardDescription>}
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              {isLoading && <Skeleton className="h-32" />}
              {data && (
                <>
                  <div className="flex flex-col gap-2 text-body">
                    {data.studio.location && <p className="flex items-center gap-2"><MapPin className="size-4 text-muted" /> {data.studio.location}</p>}
                    {data.studio.capacity && <p className="flex items-center gap-2"><Users className="size-4 text-muted" /> bis zu {data.studio.capacity} Personen im Studio</p>}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {data.studio.equipment.map((e) => <Badge key={e} tone="outline">{e}</Badge>)}
                  </div>
                  {data.studio.infoText && <p className="rounded-xl bg-light px-3.5 py-3 text-[13px] leading-relaxed text-brand">{data.studio.infoText}</p>}
                  {data.studio.contactEmail && <p className="text-xs text-muted">Kontakt: <a className="text-accent hover:underline" href={`mailto:${data.studio.contactEmail}`}>{data.studio.contactEmail}</a></p>}
                </>
              )}
            </CardContent>
          </Card>
        </motion.div>
      </div>
    </div>
  );
}
