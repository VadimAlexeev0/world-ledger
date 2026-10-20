import { formatWhen } from "@world-ledger/reader/format";
import { isAlarm } from "@world-ledger/reader/standing";
import { latestSteps } from "@world-ledger/reader/timeline";
import type { TileOf, TimelineEntry } from "@world-ledger/reader/views/blocks";
import { cn } from "@world-ledger/ui/lib/utils";

import { useNow } from "../data/now";
import { StandingGlyph } from "../marks";
import { RefLink } from "../peek/ref-link";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

const WIDE_STEPS = 5;
const TALL_STEPS = 6;
const SHORT_STEPS = 3;

const Step = ({ entry, still }: { entry: TimelineEntry; still?: boolean }) => {
  const now = useNow();
  return (
    <>
      <div className="rd-footnote text-rd-ink-3 flex items-center gap-1.5">
        {formatWhen(entry.when, now)}
        {isAlarm(entry.standing) && (
          <StandingGlyph standing={entry.standing} size={8} />
        )}
      </div>
      <div className="rd-callout text-rd-ink mt-1 line-clamp-3 font-semibold tracking-[-0.01em]">
        {still ? (
          entry.headline
        ) : (
          <RefLink
            target={{
              type: "event",
              id: entry.eventId,
              storyId: entry.storyId,
            }}
            plain
            className="hover:underline"
          >
            {entry.headline}
          </RefLink>
        )}
      </div>
    </>
  );
};

// The rail's dots: the newest in accent, ringed in the tile's colour so the rail passes behind.
const DOT = "absolute size-[9px] rounded-full ring-4 ring-[var(--rd-tile)]";

/** Three steps, a line each, newest first: a timeline one row tall. */
const ShortTimeline = ({ entries }: { entries: TimelineEntry[] }) => {
  const now = useNow();
  return (
    <ol className="flex flex-1 flex-col justify-around">
      {latestSteps(entries, SHORT_STEPS)
        .toReversed()
        .map((entry) => (
          <li
            key={entry.eventId}
            className="grid grid-cols-[4rem_1fr] items-baseline gap-3"
          >
            <span className="rd-footnote text-rd-ink-3">
              {formatWhen(entry.when, now)}
            </span>
            <span className="rd-callout text-rd-ink line-clamp-1 font-semibold tracking-[-0.01em]">
              {entry.headline}
            </span>
          </li>
        ))}
    </ol>
  );
};

export const TimelineTile = ({
  content,
  size,
  still,
  compact,
}: TileProps<TileOf<"timeline">>) => {
  if ((size === "W" || size === "XL") && !compact) {
    const steps = latestSteps(content.entries, WIDE_STEPS);
    return (
      <TileBody title={content.caption}>
        <ol
          className="relative my-auto grid gap-5"
          style={{
            gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`,
          }}
        >
          <span
            aria-hidden="true"
            className="bg-rd-hair-2 absolute top-[4px] right-0 left-0 h-px"
          />
          {steps.map((entry, i) => (
            <li key={entry.eventId} className="relative pt-5">
              <span
                aria-hidden="true"
                className={cn(
                  DOT,
                  "top-0 left-0",
                  i === steps.length - 1 ? "bg-rd-accent" : "bg-rd-ink-3"
                )}
              />
              <Step entry={entry} still={still} />
            </li>
          ))}
        </ol>
      </TileBody>
    );
  }
  if (size === "M" || size === "W") {
    return (
      <TileBody title={content.caption}>
        <ShortTimeline entries={content.entries} />
      </TileBody>
    );
  }
  const steps = latestSteps(
    content.entries,
    compact ? SHORT_STEPS : TALL_STEPS
  );
  return (
    <TileBody title={content.caption}>
      <ol className="relative flex flex-1 flex-col justify-between">
        <span
          aria-hidden="true"
          className="bg-rd-hair-2 absolute top-2 bottom-2 left-[4px] w-px"
        />
        {steps.map((entry, i) => (
          <li key={entry.eventId} className="relative pl-6">
            <span
              aria-hidden="true"
              className={cn(
                DOT,
                "top-[5px] left-0",
                i === steps.length - 1 ? "bg-rd-accent" : "bg-rd-ink-3"
              )}
            />
            <Step entry={entry} still={still} />
          </li>
        ))}
      </ol>
    </TileBody>
  );
};
