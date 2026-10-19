import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import type * as React from "react";

const NativeSelect = ({
  className,
  ...props
}: React.ComponentProps<"select">) => (
  <span className={cn("relative inline-flex", className)}>
    <select
      data-slot="native-select"
      className="border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 h-8 w-full min-w-0 appearance-none rounded-none border bg-transparent py-1 pr-7 pl-2.5 text-base transition-colors outline-none focus-visible:ring-1 disabled:cursor-not-allowed disabled:opacity-50 md:text-xs"
      {...props}
    />
    <ChevronDownIcon
      aria-hidden="true"
      className="text-muted-foreground pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2"
    />
  </span>
);

export { NativeSelect };
