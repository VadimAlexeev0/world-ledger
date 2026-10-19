"use client";

import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import { cn } from "@world-ledger/ui/lib/utils";

const Switch = ({ className, ...props }: SwitchPrimitive.Root.Props) => (
  <SwitchPrimitive.Root
    data-slot="switch"
    className={cn(
      "peer focus-visible:border-ring focus-visible:ring-ring/50 data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-input/80 inline-flex h-4 w-7 shrink-0 items-center border border-transparent transition-colors outline-none focus-visible:ring-1 data-disabled:cursor-not-allowed data-disabled:opacity-50",
      className
    )}
    {...props}
  >
    <SwitchPrimitive.Thumb
      data-slot="switch-thumb"
      className="bg-background dark:data-checked:bg-primary-foreground dark:data-unchecked:bg-foreground pointer-events-none block size-3 transition-transform data-checked:translate-x-[13px] data-unchecked:translate-x-px"
    />
  </SwitchPrimitive.Root>
);

export { Switch };
