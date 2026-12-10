import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { CalendarPlus, ClipboardList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Skeleton, Tabs, TabsList, TabsTrigger } from "@/components/ui/misc";
import { BookingCard } from "@/components/booking/BookingCard";
import { BookingFilters, EMPTY_FILTERS, type Filters } from "@/components/booking/BookingFilters";
import { useCatalog } from "@/hooks/queries";
import { useDebounced } from "@/hooks/useDebounced";
import { api, qs } from "@/lib/api";
import type { Booking, Paginated } from "@/lib/types";

const SCOPES = [
  ["upcoming", "Kommende"],
  ["open", "Offene Anfragen"],
  ["past", "Vergangene"],
  ["cancelled", "Storniert & abgelehnt"],
  ["all", "Alle"],
] as const;

export default function MyBookingsPage() {
  const [params, setParams] = useSearchParams();
  const scope = params.get("ansicht") ?? "upcoming";
  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const debounced = useDebounced(filters);
  const catalog = useCatalog();
  const { data, isLoading } = useQuery({
    queryKey: ["my-bookings", scope, debounced, page],
    queryFn: () => api.get<Paginated<Booking>>(`/bookings${qs({ scope, ...debounced, page, pageSize: 20 })}`),
    placeholderData: keepPreviousData,
  });
  const pages = data ? Math.ceil(data.total / data.pageSize) : 1;

  return (
    <div>
      <PageHeader
        title="Meine Buchungen"
        description="Behalte den Status deiner Anfragen und Produktionen im Blick."
        actions={<Button asChild><Link to="/buchen"><CalendarPlus /> Neue Buchung</Link></Button>}
      />
      <Tabs value={scope} onValueChange={(v) => { setParams({ ansicht: v }); setPage(1); }}>
        <TabsList className="mb-4">
          {SCOPES.map(([k, l]) => <TabsTrigger key={k} value={k}>{l}</TabsTrigger>)}
        </TabsList>
      </Tabs>
      <BookingFilters value={filters} onChange={(f) => { setFilters(f); setPage(1); }} catalog={catalog.data} />
      <div className="mt-5 flex flex-col gap-3">
        {isLoading && [0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />)}
        {data && data.items.length === 0 && (
          <EmptyState icon={ClipboardList} title="Keine Buchungen gefunden" description="Passe die Filter an oder buche das Studio für deine nächste Produktion." action={<Button asChild size="sm"><Link to="/buchen">Studio buchen</Link></Button>} />
        )}
        {data?.items.map((b) => <BookingCard key={b.id} booking={b} to={`/buchungen/${b.id}`} />)}
      </div>
      {pages > 1 && (
        <div className="mt-6 flex items-center justify-center gap-3 text-sm">
          <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>Zurück</Button>
          <span className="text-muted">Seite {page} von {pages}</span>
          <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => setPage(page + 1)}>Weiter</Button>
        </div>
      )}
    </div>
  );
}
