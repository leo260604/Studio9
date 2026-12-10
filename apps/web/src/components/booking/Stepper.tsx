import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export function Stepper({ steps, current, onStepClick }: { steps: string[]; current: number; onStepClick?: (i: number) => void }) {
  return (
    <nav aria-label="Buchungsschritte">
      <ol className="flex items-center gap-2 overflow-x-auto pb-1">
        {steps.map((label, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={label} className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={!done || !onStepClick}
                onClick={() => onStepClick?.(i)}
                aria-current={active ? "step" : undefined}
                className={cn("flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm transition-colors", active ? "bg-navy text-white" : done ? "text-navy hover:bg-light" : "text-muted")}
              >
                <span className={cn("grid size-6 place-items-center rounded-full text-xs font-bold", active ? "bg-highlight text-navy" : done ? "bg-accent text-white" : "bg-silver/70 text-muted")}>
                  {done ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className={cn("font-medium", !active && "hidden sm:inline")}>{label}</span>
              </button>
              {i < steps.length - 1 && <span className="h-px w-4 bg-silver sm:w-8" aria-hidden />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
