import { Search, X } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import type { Catalog } from "@/lib/types";
import { STATUS_META } from "./meta";

export interface Filters { q: string; status: string; serviceId: string; from: string; to: string }
export const EMPTY_FILTERS: Filters = { q: "", status: "", serviceId: "", from: "", to: "" };

export function BookingFilters({ value, onChange, catalog, searchPlaceholder = "Titel, Buchungsnummer, Kostenstelle …" }: { value: Filters; onChange: (f: Filters) => void; catalog?: Catalog; searchPlaceholder?: string }) {
  const set = (k: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => onChange({ ...value, [k]: e.target.value });
  const active = Object.values(value).some(Boolean);
  return (
    <div className="grid gap-3 rounded-2xl border border-silver/70 bg-white p-3 shadow-card sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_0.9fr_0.9fr_auto]">
      <label className="relative">
        <span className="sr-only">Suche</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input className="pl-9" placeholder={searchPlaceholder} value={value.q} onChange={set("q")} />
      </label>
      <label>
        <span className="sr-only">Status</span>
        <Select value={value.status} onChange={set("status")}>
          <option value="">Alle Status</option>
          {Object.entries(STATUS_META).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
        </Select>
      </label>
      <label>
        <span className="sr-only">Service</span>
        <Select value={value.serviceId} onChange={set("serviceId")}>
          <option value="">Alle Services</option>
          {catalog?.services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </label>
      <label>
        <span className="sr-only">Von Datum</span>
        <Input type="date" value={value.from} onChange={set("from")} aria-label="Von" />
      </label>
      <label>
        <span className="sr-only">Bis Datum</span>
        <Input type="date" value={value.to} onChange={set("to")} aria-label="Bis" />
      </label>
      <Button variant="ghost" onClick={() => onChange(EMPTY_FILTERS)} disabled={!active} aria-label="Filter zurücksetzen">
        <X /> <span className="lg:sr-only">Zurücksetzen</span>
      </Button>
    </div>
  );
}
