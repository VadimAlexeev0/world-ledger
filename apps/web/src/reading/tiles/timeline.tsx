import { cn } from "@world-ledger/ui/lib/utils";
import { formatWhen } from "@world-ledger/views/format";
import { isAlarm } from "@world-ledger/views/standing";
import { latestSteps } from "@world-ledger/views/timeline";
import type { TileOf, TimelineEntry } from "@world-ledger/views/views/blocks";

import { useNow } from "../data/now";
import { StandingGlyph } from "../marks";
import { RefLink } from "../peek/ref-link";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

const WIDE_STEPS = 5;
const TALL_STEPS = 6;
// Fewer steps than this read from the top of a tall tile instead of spreading down it: two steps
// at its top and bottom edges left an empty band on the home page's lead (9 Dec, design.md §6).
const SPREAD_STEPS = 4;
const SHORT_STEPS = 3;
// A card's 10rem cover (design.md §6): two steps told whole say more than three cut to a line
// ("US announces new phase of Ira…" above the headline it shortened, 9 Dec).
const COVER_STEPS = 2;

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
const ShortTimeline = ({
  entries,
  cover,
}: {
  entries: TimelineEntry[];
  cover: boolean;
}) => {
  const now = useNow();
  const steps = latestSteps(entries, cover ? COVER_STEPS : SHORT_STEPS);
  // Two steps or fewer have room for two lines each: on a phone a story's two steps were cut to
  // "Projectile reported to hit Kingdo…" in a tile with room to spare (9 Dec, design.md §6).
  const roomy = steps.length <= COVER_STEPS;
  return (
    // Second lines reach the corner, where a card's arrow or a tile's button sits.
    // One date column as wide as its widest date, shared by the rows: "Week of 9 Dec" broke over
    // two lines in a fixed 4rem (9 Dec).
    <ol
      className={cn(
        "grid flex-1 grid-cols-[minmax(3rem,max-content)_1fr] content-around gap-x-3",
        roomy && "pr-8"
      )}
    >
      {steps.toReversed().map((entry) => (
        <li
          key={entry.eventId}
          className="col-span-2 grid grid-cols-subgrid items-baseline"
        >
          <span className="rd-footnote text-rd-ink-3 whitespace-nowrap">
            {formatWhen(entry.when, now)}
          </span>
          <span
            className={cn(
              "rd-callout text-rd-ink font-semibold tracking-[-0.01em]",
              roomy ? "line-clamp-2" : "line-clamp-1"
            )}
          >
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
        <ShortTimeline
          entries={content.entries}
          cover={Boolean(still) && size === "M"}
        />
      </TileBody>
    );
  }
  const steps = latestSteps(
    content.entries,
    compact ? SHORT_STEPS : TALL_STEPS
  );
  return (
    <TileBody title={content.caption}>
      <ol
        className={cn(
          "relative flex flex-col",
          steps.length < SPREAD_STEPS ? "gap-6" : "flex-1 justify-between"
        )}
      >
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
