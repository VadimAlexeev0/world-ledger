import { standingMeanings, standingNames } from "@world-ledger/reader/standing";
import type { Standing } from "@world-ledger/reader/standing";
import type {
  ClaimView,
  SourceChip,
  StandingStrip,
} from "@world-ledger/reader/views";
import { cn } from "@world-ledger/ui/lib/utils";

// Colour marks the exceptions: what is established reads as plain ink.
export const standingText: Record<Standing, string> = {
  established: "text-rd-ink",
  disputed: "text-st-disputed-text",
  uncorroborated: "text-rd-ink-2",
  doubtful: "text-st-doubtful-text",
};

const glyphColour: Record<Standing, string> = {
  established: "text-st-established",
  disputed: "text-st-disputed",
  uncorroborated: "text-st-uncorroborated",
  doubtful: "text-st-doubtful",
};

export const standingFill: Record<Standing, string> = {
  established: "var(--st-established)",
  disputed: "var(--st-disputed)",
  uncorroborated: "var(--st-uncorroborated)",
  doubtful: "var(--st-doubtful)",
};

export const isException = (standing: Standing) => standing !== "established";

// At a glance (tiles, timelines, cards) only conflict and doubt are flagged: most fresh news is
// not yet corroborated, and flagging all of it would flag nothing.
export const isAlarm = (standing: Standing) =>
  standing === "disputed" || standing === "doubtful";

/** Standing as a shape, so it reads without colour: solid, half, hollow, struck. */
export const StandingGlyph = ({
  standing,
  size = 10,
  className,
  labelled = true,
}: {
  standing: Standing;
  size?: number;
  className?: string;
  // Off where the standing is already written out beside it.
  labelled?: boolean;
}) => (
  <>
    <svg
      viewBox="0 0 10 10"
      width={size}
      height={size}
      className={cn("inline-block shrink-0", glyphColour[standing], className)}
      aria-hidden="true"
    >
      {standing === "established" ? (
        <circle cx="5" cy="5" r="4.5" fill="currentColor" />
      ) : (
        <circle
          cx="5"
          cy="5"
          r="3.9"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.3"
        />
      )}
      {standing === "disputed" && (
        <path d="M5 1.1 A3.9 3.9 0 0 1 5 8.9 Z" fill="currentColor" />
      )}
      {standing === "doubtful" && (
        <path
          d="M2.3 7.7 L7.7 2.3"
          stroke="currentColor"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      )}
    </svg>
    {labelled && <span className="sr-only">{standingNames[standing]}</span>}
  </>
);

export const StandingLabel = ({
  standing,
  className,
}: {
  standing: Standing;
  className?: string;
}) => (
  <span
    className={cn(
      "inline-flex items-center gap-1.5",
      standingText[standing],
      className
    )}
    title={standingMeanings[standing]}
  >
    <StandingGlyph standing={standing} size={9} labelled={false} />
    {standingNames[standing]}
  </span>
);

export const sourceNames = (sources: SourceChip[], max = 2): string => {
  const shown = sources.slice(0, max).map((s) => s.name);
  const more = sources.length - shown.length;
  return more > 0
    ? `${shown.join(", ")} and ${more} more`
    : shown.join(" and ");
};

/** Who asserts a claim and who reports it, without naming an outlet twice. */
export const claimByline = (claim: ClaimView): string => {
  const outletNames = new Set(claim.sources.map((s) => s.name));
  const parties = claim.asserters
    .map((p) => p.label)
    .filter((label) => !outletNames.has(label));
  const outlets = sourceNames(claim.sources, 2);
  return parties.length > 0
    ? `${parties.slice(0, 2).join(", ")} · ${outlets}`
    : outlets;
};

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

/** "10 outlets in 6 regions": the breadth of reporting in words. */
export const coverageLine = (strip: StandingStrip): string =>
  `${plural(strip.sources, "outlet", "outlets")} in ${plural(strip.blocs.length, "region", "regions")}`;

export const disputedLine = (strip: StandingStrip): string | null =>
  strip.counts.disputed > 0
    ? `${plural(strip.counts.disputed, "point", "points")} disputed`
    : null;
