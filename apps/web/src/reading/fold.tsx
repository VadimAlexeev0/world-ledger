import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import type { ReactNode } from "react";

/** More of a list, folded under an action link that turns its chevron when open. */
export const Fold = ({
  label,
  children,
  className,
  large = false,
}: {
  label: ReactNode;
  children: ReactNode;
  className?: string;
  // The callout size, for a fold that heads a part of its own.
  large?: boolean;
}) => (
  <details className={cn("group", className)}>
    <summary
      className={cn(
        "text-rd-accent rd-focus inline-flex cursor-pointer list-none items-center gap-1 rounded hover:underline [&::-webkit-details-marker]:hidden",
        large ? "rd-callout" : "rd-footnote"
      )}
    >
      {label}
      <ChevronDownIcon
        className={cn(
          "transition-transform group-open:rotate-180",
          large ? "size-4" : "size-3.5"
        )}
        aria-hidden="true"
      />
    </summary>
    {children}
  </details>
);

/** A part of the reading: its name in a column beside it, or above it on a phone. */
export const Part = ({
  id,
  label,
  note,
  children,
}: {
  id?: string;
  label: string;
  note?: string;
  children: ReactNode;
}) => (
  <section id={id} className="rd-part scroll-mt-16">
    <div className="rd-part-label">
      <h2 className="rd-title-3">{label}</h2>
      {note && <p className="rd-footnote text-rd-ink-3 mt-2">{note}</p>}
    </div>
    <div className="rd-part-body">{children}</div>
  </section>
);
