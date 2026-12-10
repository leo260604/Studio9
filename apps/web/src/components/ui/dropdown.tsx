import * as React from "react";
import { DropdownMenu as M } from "radix-ui";
import { cn } from "@/lib/utils";

export const Dropdown = M.Root;
export const DropdownTrigger = M.Trigger;
export function DropdownContent({ className, ...props }: React.ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content sideOffset={8} align="end" className={cn("z-50 min-w-56 rounded-xl border border-silver/70 bg-white p-1.5 shadow-pop", className)} {...props} />
    </M.Portal>
  );
}
export function DropdownItem({ className, ...props }: React.ComponentProps<typeof M.Item>) {
  return <M.Item className={cn("flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-body outline-none data-[highlighted]:bg-neutral-soft data-[highlighted]:text-strong [&_svg]:size-4 [&_svg]:text-muted", className)} {...props} />;
}
export const DropdownSeparator = () => <M.Separator className="my-1 h-px bg-silver/60" />;
export const DropdownLabel = ({ className, ...props }: React.ComponentProps<typeof M.Label>) => <M.Label className={cn("px-2.5 py-1.5 text-xs text-muted", className)} {...props} />;
