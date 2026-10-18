import { cn } from "@world-ledger/ui/lib/utils";

import type { TrustLabel } from "@/lib/api-types";
import { trustLabelNames, trustLabelOrder } from "@/lib/labels";
import type { Standing } from "@/lib/labels";

// Full class names so Tailwind sees them; one hue per label, used everywhere.
const tone: Record<TrustLabel, { text: string; bg: string; dot: string }> = {
  confirmed: {
    text: "text-trust-confirmed",
    bg: "bg-trust-confirmed/10 border-trust-confirmed/35",
    dot: "bg-trust-confirmed",
  },
  corroborated: {
    text: "text-trust-corroborated",
    bg: "bg-trust-corroborated/10 border-trust-corroborated/35",
    dot: "bg-trust-corroborated",
  },
  contested: {
    text: "text-trust-contested",
    bg: "bg-trust-contested/10 border-trust-contested/35",
    dot: "bg-trust-contested",
  },
  unverified: {
    text: "text-trust-unverified",
    bg: "bg-trust-unverified/10 border-trust-unverified/35",
    dot: "bg-trust-unverified",
  },
  doubtful: {
    text: "text-trust-doubtful",
    bg: "bg-trust-doubtful/10 border-trust-doubtful/35",
    dot: "bg-trust-doubtful",
  },
};

export const trustLabelText: Record<TrustLabel, string> = {
  confirmed: tone.confirmed.text,
  corroborated: tone.corroborated.text,
  contested: tone.contested.text,
  unverified: tone.unverified.text,
  doubtful: tone.doubtful.text,
};

// Shape varies with the label too, so colour is never the only signal.
const dotShape: Record<TrustLabel, string> = {
  confirmed: "rounded-full",
  corroborated: "rounded-full opacity-80",
  contested: "rotate-45",
  unverified: "rounded-full bg-transparent! border border-current",
  doubtful: "",
};

export const TrustDot = ({
  label,
  className,
}: {
  label: TrustLabel;
  className?: string;
}) => (
  <span
    aria-hidden="true"
    className={cn(
      "inline-block size-1.5 shrink-0",
      tone[label].dot,
      tone[label].text,
      dotShape[label],
      className
    )}
  />
);

export const TrustBadge = ({
  label,
  size = "sm",
  className,
}: {
  label: TrustLabel | null | undefined;
  size?: "sm" | "lg";
  className?: string;
}) => {
  if (!label) {
    return (
      <span
        className={cn(
          "smallcaps text-muted-foreground inline-flex items-center border border-dashed px-1.5 py-0.5",
          className
        )}
      >
        Pending
      </span>
    );
  }
  return (
    <span
      className={cn(
        "smallcaps inline-flex items-center gap-1.5 border whitespace-nowrap",
        size === "lg" ? "px-2.5 py-1 text-xs" : "px-1.5 py-0.5",
        tone[label].bg,
        tone[label].text,
        className
      )}
    >
      <TrustDot label={label} />
      {trustLabelNames[label]}
    </span>
  );
};

/** Small label counts, e.g. for an event's key claims. */
export const TrustSummary = ({
  summary,
  className,
}: {
  summary: Partial<Record<TrustLabel, number>> | null | undefined;
  className?: string;
}) => {
  const entries = trustLabelOrder.filter(
    (label) => (summary?.[label] ?? 0) > 0
  );
  if (entries.length === 0) {
    return null;
  }
  return (
    <ul
      className={cn("flex flex-wrap items-center gap-x-3 gap-y-1", className)}
      aria-label="Claim labels"
    >
      {entries.map((label) => (
        <li
          key={label}
          className={cn(
            "inline-flex items-center gap-1 font-mono text-[11px]",
            tone[label].text
          )}
        >
          <TrustDot label={label} />
          <span className="tabular-nums">{summary?.[label]}</span>
          <span className="text-muted-foreground">
            {trustLabelNames[label].toLowerCase()}
          </span>
        </li>
      ))}
    </ul>
  );
};

/** A thin bar of an event's claims by label, so the balance of evidence reads before the numbers. */
export const ClaimBar = ({
  summary,
  className,
}: {
  summary: Partial<Record<TrustLabel, number>> | null | undefined;
  className?: string;
}) => {
  const entries = trustLabelOrder.filter(
    (label) => (summary?.[label] ?? 0) > 0
  );
  let total = 0;
  for (const label of entries) {
    total += summary?.[label] ?? 0;
  }
  if (total === 0) {
    return null;
  }
  return (
    <span
      aria-hidden="true"
      className={cn("bg-muted flex h-1 w-16 overflow-hidden", className)}
    >
      {entries.map((label) => (
        <span
          key={label}
          className={tone[label].dot}
          style={{ width: `${((summary?.[label] ?? 0) / total) * 100}%` }}
        />
      ))}
    </span>
  );
};

/** Bar and counts together. */
export const ClaimBalance = ({
  summary,
  className,
}: {
  summary: Partial<Record<TrustLabel, number>> | null | undefined;
  className?: string;
}) => (
  <span
    className={cn(
      "inline-flex flex-wrap items-center gap-x-2.5 gap-y-1",
      className
    )}
  >
    <ClaimBar summary={summary} />
    <TrustSummary summary={summary} />
  </span>
);

const standingMark: Record<Standing, string> = {
  established: "bg-trust-corroborated rounded-full",
  disputed: "bg-trust-contested rotate-45 scale-90",
  single: "border-trust-unverified rounded-full border-[1.5px]",
  doubtful: "bg-trust-doubtful",
};

/** A standing's mark in the margin, its shape echoing the label dots so colour is never the only signal. */
export const StandingMark = ({
  standing,
  className,
}: {
  standing: Standing;
  className?: string;
}) => (
  <span
    aria-hidden="true"
    className={cn(
      "inline-block size-2 shrink-0",
      standingMark[standing],
      className
    )}
  />
);
