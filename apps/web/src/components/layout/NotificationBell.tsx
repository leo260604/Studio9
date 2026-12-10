import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck } from "lucide-react";
import { useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { api } from "@/lib/api";
import { fmtRelative } from "@/lib/time";
import { cn } from "@/lib/utils";

interface Notif { id: string; subject: string; readAt: string | null; createdAt: string; link: string | null; bookingId: string | null }

export function NotificationBell({ dark = false }: { dark?: boolean }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data } = useQuery({
    queryKey: ["notifications"],
    queryFn: () => api.get<{ items: Notif[]; unread: number }>("/me/notifications"),
    refetchInterval: 60_000,
  });
  const readAll = useMutation({ mutationFn: () => api.post("/me/notifications/read-all"), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const readOne = useMutation({ mutationFn: (id: string) => api.post(`/me/notifications/${id}/read`), onSuccess: () => qc.invalidateQueries({ queryKey: ["notifications"] }) });
  const unread = data?.unread ?? 0;

  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <Button variant="ghost" size="icon" className={cn("relative", dark && "text-white hover:bg-white/10 hover:text-white")} aria-label={`Benachrichtigungen${unread ? `, ${unread} ungelesen` : ""}`}>
          <Bell className="size-5" />
          {unread > 0 && (
            <span className="absolute right-1.5 top-1.5 grid min-w-4 place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white ring-2 ring-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownTrigger>
      <DropdownContent className="w-[min(92vw,380px)] p-0">
        <div className="flex items-center justify-between border-b border-silver/60 px-4 py-3">
          <p className="text-sm font-semibold text-strong">Benachrichtigungen</p>
          <Button variant="link" size="sm" className="h-auto text-xs" disabled={!unread} onClick={() => readAll.mutate()}>
            <CheckCheck /> Alle gelesen
          </Button>
        </div>
        <div className="max-h-96 overflow-y-auto p-1.5">
          {!data?.items.length && <p className="px-3 py-8 text-center text-sm text-muted">Noch keine Benachrichtigungen.</p>}
          {data?.items.map((n) => (
            <DropdownItem
              key={n.id}
              className="items-start py-2.5"
              onSelect={() => {
                if (!n.readAt) readOne.mutate(n.id);
                if (n.link) navigate(new URL(n.link).pathname);
              }}
            >
              <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-accent")} aria-hidden />
              <span className="flex flex-col gap-0.5">
                <span className={cn("text-sm leading-snug", !n.readAt && "font-medium text-strong")}>{n.subject}</span>
                <span className="text-xs text-muted">{fmtRelative(n.createdAt)}</span>
              </span>
            </DropdownItem>
          ))}
        </div>
      </DropdownContent>
    </Dropdown>
  );
}
