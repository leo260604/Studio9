import { Link } from "react-router";
import { ArrowUpRight, CalendarClock, Clock3, RefreshCcw } from "lucide-react";
import type { Booking } from "@/lib/types";
import { fmtDateShort, fmtRange } from "@/lib/time";
import { cn } from "@/lib/utils";
import { ServiceIcon, StatusBadge } from "./meta";

export function BookingCard({ booking, to, showRequester = false, compact = false }: { booking: Booking; to: string; showRequester?: boolean; compact?: boolean }) {
  return (
    <Link
      to={to}
      className={cn(
        "group flex items-start gap-4 rounded-2xl border border-silver/70 bg-white p-4 shadow-card transition-all hover:-translate-y-0.5 hover:border-accent/40 hover:shadow-pop focus-visible:outline-2 focus-visible:outline-accent",
        compact && "p-3.5",
      )}
    >
      <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-light text-brand">
        <ServiceIcon icon={booking.service.icon} className="size-5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="truncate font-semibold text-strong">{booking.title}</p>
          <StatusBadge status={booking.statusCode} />
          {booking.hasPendingReschedule && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-warning"><RefreshCcw className="size-3" /> Terminänderung beantragt</span>
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
          <span className="inline-flex items-center gap-1.5"><CalendarClock className="size-3.5" /> {fmtDateShort(booking.startsAt)}</span>
          <span className="inline-flex items-center gap-1.5"><Clock3 className="size-3.5" /> {fmtRange(booking.startsAt, booking.endsAt)}</span>
          <span>{booking.service.name}</span>
          {showRequester && <span>· {booking.requesterName}</span>}
          <span className="font-mono text-xs text-muted/80">{booking.bookingNumber}</span>
        </div>
      </div>
      <ArrowUpRight className="size-4 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
    </Link>
  );
}
