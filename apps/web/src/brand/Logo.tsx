import { cn } from "@/lib/utils";

/**
 * Vorläufiger Schriftzug „STUDIO 9“ als skalierbare Vektorgrafik (SVG, keine Bilddatei).
 * Austausch gegen das offizielle Unternehmenslogo: nur diese Komponente ersetzen.
 */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  if (compact) {
    return (
      <svg viewBox="0 0 40 40" role="img" aria-label="Studio 9" className={cn("size-9", className)}>
        <rect width="40" height="40" rx="10" fill="var(--brand-navy)" />
        <text x="20" y="28.5" textAnchor="middle" fontFamily="Inter Variable, Segoe UI, sans-serif" fontWeight="700" fontSize="24" fill="var(--brand-highlight)">9</text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 168 28" preserveAspectRatio="xMinYMid meet" role="img" aria-label="Studio 9" style={{ aspectRatio: "168 / 28" }} className={cn("h-7 w-auto", className)}>
      <text x="0" y="21" fontFamily="Inter Variable, Segoe UI, sans-serif" fontWeight="700" fontSize="20" letterSpacing="4.2" fill="#FFFFFF">
        STUDIO<tspan dx="8" fill="var(--brand-highlight)">9</tspan>
      </text>
    </svg>
  );
}
