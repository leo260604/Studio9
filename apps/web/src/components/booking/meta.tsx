import { Cast, GraduationCap, Lightbulb, Mic, Presentation, Radio, Sparkles, Users, Video, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { StatusCode } from "@/lib/types";

const ICONS: Record<string, LucideIcon> = {
  video: Video, mic: Mic, presentation: Presentation, "graduation-cap": GraduationCap, lightbulb: Lightbulb,
  radio: Radio, users: Users, cast: Cast, sparkles: Sparkles,
};
export const ServiceIcon = ({ icon, className }: { icon: string; className?: string }) => {
  const Icon = ICONS[icon] ?? Video;
  return <Icon className={className} aria-hidden />;
};

export const STATUS_META: Record<StatusCode, { label: string; tone: "neutral" | "info" | "accent" | "navy" | "success" | "warning" | "danger" | "outline" }> = {
  REQUESTED: { label: "Angefragt", tone: "info" },
  IN_REVIEW: { label: "In Prüfung", tone: "accent" },
  OFFERED: { label: "Angebot erstellt", tone: "warning" },
  APPROVAL_PENDING: { label: "Freigabe ausstehend", tone: "warning" },
  CONFIRMED: { label: "Bestätigt", tone: "success" },
  COMPLETED: { label: "Abgeschlossen", tone: "navy" },
  REJECTED: { label: "Abgelehnt", tone: "danger" },
  CANCELLED: { label: "Storniert", tone: "neutral" },
};
export const STATUS_ORDER: StatusCode[] = ["REQUESTED", "IN_REVIEW", "OFFERED", "APPROVAL_PENDING", "CONFIRMED", "COMPLETED"];

export function StatusBadge({ status }: { status: StatusCode }) {
  const m = STATUS_META[status];
  return (
    <Badge tone={m.tone}>
      <span className="size-1.5 rounded-full bg-current opacity-80" aria-hidden />
      {m.label}
    </Badge>
  );
}
