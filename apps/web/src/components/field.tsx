import { cn } from "@world-ledger/ui/lib/utils";
import type { ReactNode } from "react";

/** A labelled form control: small caps label above the input. */
const Field = ({
  label,
  htmlFor,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
  className?: string;
}) => (
  <div className={cn("flex flex-col gap-1", className)}>
    <label
      htmlFor={htmlFor}
      className="smallcaps text-muted-foreground text-[10px]"
    >
      {label}
    </label>
    {children}
  </div>
);

export default Field;
