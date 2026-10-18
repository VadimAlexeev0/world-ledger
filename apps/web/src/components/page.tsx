import { cn } from "@world-ledger/ui/lib/utils";
import type { ReactNode } from "react";

const widths = {
  narrow: "max-w-3xl",
  default: "max-w-5xl",
  wide: "max-w-7xl",
} as const;

export const Page = ({
  children,
  width = "default",
  className,
}: {
  children: ReactNode;
  width?: keyof typeof widths;
  className?: string;
}) => (
  <main
    className={cn(
      "mx-auto w-full px-4 pt-6 pb-16 sm:px-6",
      widths[width],
      className
    )}
  >
    {children}
  </main>
);

/** Masthead-style page title: an optional kicker above a serif headline, closed by a heavy rule. */
export const PageHeader = ({
  kicker,
  title,
  meta,
  actions,
}: {
  kicker?: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
}) => (
  <header className="border-rule mb-6 border-b-2 pb-4">
    {kicker ? (
      <div className="smallcaps text-muted-foreground mb-2">{kicker}</div>
    ) : null}
    <div className="flex flex-wrap items-end justify-between gap-3">
      <h1 className="font-display text-3xl leading-tight font-semibold text-balance sm:text-4xl">
        {title}
      </h1>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
    {meta ? <div className="mt-3">{meta}</div> : null}
  </header>
);

/** A section opened by a serif heading on a hairline, so a long page reads as a few clear parts. */
export const Section = ({
  title,
  description,
  children,
  actions,
  className,
  id,
}: {
  title: ReactNode;
  /** One line under the heading saying what the section holds. */
  description?: ReactNode;
  children: ReactNode;
  actions?: ReactNode;
  className?: string;
  id?: string;
}) => (
  <section
    className={cn("mt-12", className)}
    aria-labelledby={id ? `${id}-title` : undefined}
    id={id}
  >
    <div className="border-foreground/15 mb-4 border-t pt-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2
          id={id ? `${id}-title` : undefined}
          className="font-display text-xl leading-tight font-semibold"
        >
          {title}
        </h2>
        {actions}
      </div>
      {description ? (
        <p className="text-muted-foreground mt-1 text-sm">{description}</p>
      ) : null}
    </div>
    {children}
  </section>
);

export const Mono = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <span
    className={cn(
      "text-muted-foreground font-mono text-[11px] tabular-nums",
      className
    )}
  >
    {children}
  </span>
);

/** A row of mono metadata separated by thin middots. */
export const MetaLine = ({
  items,
  className,
}: {
  items: ReactNode[];
  className?: string;
}) => {
  const present = items.filter(
    (item) =>
      item !== null && item !== undefined && item !== false && item !== ""
  );
  return (
    <p
      className={cn(
        "text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px]",
        className
      )}
    >
      {present.map((item, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- positional separators over static items
        <span key={index} className="inline-flex items-center gap-2">
          {index > 0 ? <span aria-hidden="true">·</span> : null}
          {item}
        </span>
      ))}
    </p>
  );
};

/** A figure in a stat strip: big tabular number over a small caps label. */
export const Figure = ({
  label,
  value,
  tone,
}: {
  label: string;
  value: ReactNode;
  tone?: "alert";
}) => (
  // No column rules: strips wrap differently per breakpoint.
  <div className="flex flex-col-reverse">
    <dt className="smallcaps text-muted-foreground mt-1">{label}</dt>
    <dd
      className={cn(
        "font-display text-3xl font-semibold tabular-nums",
        tone === "alert" && "text-press"
      )}
    >
      {value}
    </dd>
  </div>
);
