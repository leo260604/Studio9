import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { Inbox, RefreshCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { BookingFilters, EMPTY_FILTERS, type Filters } from "@/components/booking/BookingFilters";
import { ServiceIcon, StatusBadge } from "@/components/booking/meta";
import { useCatalog } from "@/hooks/queries";
import { useDebounced } from "@/hooks/useDebounced";
import { api, qs } from "@/lib/api";
import type { Booking, Paginated } from "@/lib/types";
import { toZoned } from "@/lib/time";

const SCOPES = [["open", "Offene Anfragen"], ["upcoming", "Kommend"], ["past", "Vergangen"], ["cancelled", "Storniert & abgelehnt"], ["all", "Alle"]] as const;

export default function AdminBookingsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const scope = params.get("ansicht") ?? (params.get("status") ? "all" : "open");
  const [filters, setFilters] = useState<Filters>({ ...EMPTY_FILTERS, status: params.get("status") ?? "" });
  const [page, setPage] = useState(1);
  const debounced = useDebounced(filters);
  const catalog = useCatalog();
  const { data, isLoading } = useQuery({
    queryKey: ["admin-bookings", scope, debounced, page],
    queryFn: () => api.get<Paginated<Booking>>(`/admin/bookings${qs({ scope, ...debounced, page, pageSize: 25 })}`),
    placeholderData: keepPreviousData,
  });
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div>
      <PageHeader eyebrow="Studio-9-Team" title="Buchungsverwaltung" description="Alle Anfragen und Buchungen prüfen, freigeben und bearbeiten." />
      <Tabs value={scope} onValueChange={(v) => { setParams({ ansicht: v }); setPage(1); }}>
        <TabsList className="mb-4">{SCOPES.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}</TabsList>
      </Tabs>
      <BookingFilters value={filters} onChange={(f) => { setFilters(f); setPage(1); }} catalog={catalog.data} searchPlaceholder="Titel, Nummer, Name, E-Mail, Kostenstelle …" />
      <div className="mt-5 overflow-hidden rounded-card border border-silver/70 bg-white shadow-card">
        {isLoading && <Skeleton className="m-4 h-40" />}
        {data && data.items.length === 0 && <EmptyState className="m-4 border-0" icon={Inbox} title="Keine Buchungen gefunden" />}
        {data && data.items.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-canvas text-left text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">Buchung</th>
                  <th className="px-4 py-3 font-semibold">Termin</th>
                  <th className="px-4 py-3 font-semibold">Antragsteller</th>
                  <th className="px-4 py-3 font-semibold">Kostenstelle</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-silver/60">
                {data.items.map((b) => (
                  <tr key={b.id} className="cursor-pointer hover:bg-light/40" onClick={() => navigate(`/admin/buchungen/${b.id}`)}>
                    <td className="px-4 py-3">
                      <Link to={`/admin/buchungen/${b.id}`} className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-light text-brand"><ServiceIcon icon={b.service.icon} className="size-4" /></span>
                        <span className="min-w-0">
                          <span className="block max-w-xs truncate font-medium text-strong">{b.title}</span>
                          <span className="font-mono text-xs text-muted">{b.bookingNumber} · {b.service.name}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 tabular-nums">
                      <span className="block text-strong">{toZoned(b.startsAt).toFormat("ccc dd.MM.yyyy")}</span>
                      <span className="text-xs text-muted">{toZoned(b.startsAt).toFormat("HH:mm")}–{toZoned(b.endsAt).toFormat("HH:mm")}</span>
                    </td>
                    <td className="px-4 py-3"><span className="block text-strong">{b.requesterName}</span><span className="text-xs text-muted">{b.requesterEmail}</span></td>
                    <td className="px-4 py-3 font-mono text-xs">{b.costCenter}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status={b.statusCode} />
                        {b.hasPendingReschedule && <span className="inline-flex items-center gap-1 text-xs text-warning"><RefreshCcw className="size-3" /> Terminänderung</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && (
        <div className="mt-4 flex items-center justify-between text-sm text-muted">
          <span>{data.total} Einträge</span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Zurück</Button>
            <span>Seite {page} / {pages}</span>
            <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Weiter</Button>
          </div>
        </div>
      )}
    </div>
  );
}
