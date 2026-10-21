import { cn } from "@world-ledger/ui/lib/utils";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleXIcon,
  SearchIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { count } from "./format";

// The console's building blocks (DESIGN.md §13.1): panels on the tile surface, chips for state,
// meters, stat tiles, filters and a pager. Dense: 14px text, 12px labels, 36px rows.

export const Panel = ({
  title,
  actions,
  children,
  className,
  flush = false,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  // A table runs to the panel's edges; anything else sits inside its padding.
  flush?: boolean;
}) => (
  <section
    aria-label={title}
    className={cn("bg-rd-tile flex min-w-0 flex-col rounded-xl", className)}
  >
    <header className="flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pt-3">
      <h2 className="text-rd-ink text-[13px] font-semibold">{title}</h2>
      {actions && (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      )}
    </header>
    <div
      className={cn("min-w-0 flex-1", flush ? "pt-1 pb-1" : "px-4 pt-2 pb-4")}
    >
      {children}
    </div>
  </section>
);

export type Tone = "neutral" | "good" | "warning" | "critical";

const TONE_COLOR: Record<Tone, string> = {
  neutral: "var(--rd-ink-3)",
  good: "var(--cs-good)",
  warning: "var(--cs-warning)",
  critical: "var(--cs-critical)",
};

const TONE_ICON: Record<Exclude<Tone, "neutral">, typeof CircleCheckIcon> = {
  good: CircleCheckIcon,
  warning: CircleAlertIcon,
  critical: CircleXIcon,
};

/** A state in a word, its colour beside it as an icon, never alone (§13.1). */
export const ToneIcon = ({ tone }: { tone: Tone }) => {
  if (tone === "neutral") {
    return (
      <span
        aria-hidden="true"
        className="size-2 shrink-0 rounded-full"
        style={{ background: TONE_COLOR.neutral }}
      />
    );
  }
  const Icon = TONE_ICON[tone];
  return (
    <Icon
      aria-hidden="true"
      className="size-3.5 shrink-0"
      style={{ color: TONE_COLOR[tone] }}
    />
  );
};

/** A label and its value on one line, as the header's state reads. */
export const Chip = ({
  tone = "neutral",
  label,
  children,
}: {
  tone?: Tone;
  label: string;
  children: ReactNode;
}) => (
  <div className="bg-rd-tile text-rd-ink inline-flex h-8 items-center gap-2 rounded-full px-3 text-[13px] whitespace-nowrap">
    <ToneIcon tone={tone} />
    <span className="text-rd-ink-3">{label}</span>
    <span className="font-medium">{children}</span>
  </div>
);

/** How far along the way to a limit, the fill's tone saying how close; the figure beside it says it. */
export const Meter = ({
  value,
  max,
  tone,
}: {
  value: number;
  max: number;
  tone: Tone;
}) => {
  const share = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div
      aria-hidden="true"
      className="bg-rd-hair h-1.5 w-full overflow-hidden rounded-full"
    >
      <div
        className="h-full rounded-full"
        style={{
          width: `${share * 100}%`,
          background: tone === "neutral" ? "var(--rd-ink-2)" : TONE_COLOR[tone],
        }}
      />
    </div>
  );
};

/** A stat tile: what it is, the figure, and a line or a chart beneath (§13.3). */
export const Stat = ({
  label,
  value,
  tone = "neutral",
  children,
}: {
  label: string;
  value: ReactNode;
  tone?: Tone;
  children?: ReactNode;
}) => (
  <div className="bg-rd-tile flex min-w-0 flex-col gap-1 rounded-xl px-4 py-3">
    <div className="text-rd-ink-3 flex items-center gap-1.5 text-[12px] font-medium">
      {tone !== "neutral" && <ToneIcon tone={tone} />}
      {label}
    </div>
    <div className="text-rd-ink text-[26px] leading-tight font-semibold tracking-[-0.02em]">
      {value}
    </div>
    {children && (
      <div className="text-rd-ink-3 text-[12px] leading-snug">{children}</div>
    )}
  </div>
);

export const CONTROL =
  "rd-focus bg-rd-bg text-rd-ink h-8 rounded-lg px-2.5 text-[13px] outline-none";

/** A filter: a native select, labelled for screen readers. */
export const Select = ({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
}) => (
  <select
    aria-label={label}
    value={value}
    onChange={(e) => onChange(e.target.value)}
    className={cn(CONTROL, "max-w-56 pr-7")}
  >
    {options.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))}
  </select>
);

export const Search = ({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) => (
  <div className="relative">
    <SearchIcon
      aria-hidden="true"
      className="text-rd-ink-3 pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
    />
    <input
      type="search"
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn(CONTROL, "placeholder:text-rd-ink-3 w-56 pl-8")}
    />
  </div>
);

const PAGER_BUTTON =
  "rd-focus text-rd-ink hover:bg-rd-tile-hover flex size-8 items-center justify-center rounded-lg disabled:opacity-40 disabled:hover:bg-transparent";

/** "1–50 of 1,617", with the previous and next pages. */
export const Pager = ({
  page,
  size,
  total,
  onPage,
}: {
  page: number;
  size: number;
  total: number;
  onPage: (page: number) => void;
}) => {
  const first = total === 0 ? 0 : page * size + 1;
  const last = Math.min(total, (page + 1) * size);
  return (
    <div className="text-rd-ink-3 flex items-center gap-1 text-[12px]">
      <span className="tabular-nums">
        {count(first)}–{count(last)} of {count(total)}
      </span>
      <button
        type="button"
        aria-label="Previous page"
        disabled={page === 0}
        onClick={() => onPage(page - 1)}
        className={PAGER_BUTTON}
      >
        <ChevronLeftIcon className="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        aria-label="Next page"
        disabled={last >= total}
        onClick={() => onPage(page + 1)}
        className={PAGER_BUTTON}
      >
        <ChevronRightIcon className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
};

export const BUTTON =
  "rd-press rd-focus border-rd-ink-3/35 text-rd-ink hover:bg-rd-tile-hover inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[13px] font-medium disabled:opacity-50";
export const PRIMARY =
  "rd-press rd-focus bg-rd-ink text-rd-bg inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium disabled:opacity-50";
export const LINK =
  "rd-focus text-rd-accent rounded text-[13px] hover:underline";

/** One quiet line where a panel has nothing to show. */
export const Nothing = ({ children }: { children: ReactNode }) => (
  <p className="text-rd-ink-3 px-4 py-6 text-[13px]">{children}</p>
);
