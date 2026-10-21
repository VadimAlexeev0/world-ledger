import { standingMeanings, standingNames } from "@world-ledger/reader/standing";
import type { Standing } from "@world-ledger/reader/standing";
import { cn } from "@world-ledger/ui/lib/utils";

// The verification language (DESIGN.md §3). Shapes work without colour: solid, ringed, half,
// hollow, struck. Colour marks the exceptions; what is established reads as plain ink.

export const standingText: Record<Standing, string> = {
  established: "text-rd-ink",
  one_bloc: "text-rd-ink",
  disputed: "text-st-disputed-text",
  uncorroborated: "text-rd-ink-2",
  doubtful: "text-st-doubtful-text",
};

const glyphColour: Record<Standing, string> = {
  established: "text-st-established",
  one_bloc: "text-st-one-bloc",
  disputed: "text-st-disputed",
  uncorroborated: "text-st-uncorroborated",
  doubtful: "text-st-doubtful",
};

export const standingFill: Record<Standing, string> = {
  established: "var(--st-established)",
  one_bloc: "var(--st-one-bloc)",
  disputed: "var(--st-disputed)",
  uncorroborated: "var(--st-uncorroborated)",
  doubtful: "var(--st-doubtful)",
};

const STROKE = 1.3;

/** Standing as a shape, so it reads without colour. */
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
          strokeWidth={STROKE}
        />
      )}
      {standing === "one_bloc" && (
        <circle cx="5" cy="5" r="1.9" fill="currentColor" />
      )}
      {standing === "disputed" && (
        <path d="M5 1.1 A3.9 3.9 0 0 1 5 8.9 Z" fill="currentColor" />
      )}
      {standing === "doubtful" && (
        <path
          d="M2.3 7.7 L7.7 2.3"
          stroke="currentColor"
          strokeWidth={STROKE}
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
