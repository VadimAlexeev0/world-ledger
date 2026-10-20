import type { TileContent } from "@world-ledger/reader/tiles";
import type { TimelineEntry } from "@world-ledger/reader/views";
import { cn } from "@world-ledger/ui/lib/utils";

import { reader } from "../data";
import { formatWhen } from "../format";
import { StandingGlyph, isAlarm } from "../marks";
import { RefLink } from "../peek";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

type Content = Extract<TileContent, { kind: "timeline" }>;

const WIDE_STEPS = 5;
const TALL_STEPS = 6;
const MIN_FOREGROUND = 3;

/** The latest steps of a story, padded with background when little has happened yet. */
export const latestSteps = (
  entries: TimelineEntry[],
  count: number
): TimelineEntry[] => {
  const fresh = entries.filter((e) => !e.background);
  const pool = fresh.length >= MIN_FOREGROUND ? fresh : entries;
  return pool.slice(-count);
};

const Step = ({ entry, still }: { entry: TimelineEntry; still?: boolean }) => (
  <>
    <div className="rd-footnote text-rd-ink-3 flex items-center gap-1.5">
      {formatWhen(entry.when, reader.now)}
      {isAlarm(entry.standing) && (
        <StandingGlyph standing={entry.standing} size={8} />
      )}
    </div>
    <div className="rd-callout text-rd-ink mt-1 line-clamp-3 font-semibold tracking-[-0.01em]">
      {still ? (
        entry.headline
      ) : (
        <RefLink
          target={{ type: "event", id: entry.eventId }}
          plain
          className="hover:underline"
        >
          {entry.headline}
        </RefLink>
      )}
    </div>
  </>
);

export const TimelineTile = ({ content, size, still }: TileProps<Content>) => {
  if (size === "W" || size === "XL") {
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
                  "absolute top-0 left-0 size-[9px] rounded-full ring-4 ring-[var(--rd-tile)]",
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
  if (size === "M") {
    // One row tall: the latest three steps, a line each.
    return (
      <TileBody title={content.caption}>
        <ol className="flex flex-1 flex-col justify-around">
          {latestSteps(content.entries, 3)
            .toReversed()
            .map((entry) => (
              <li
                key={entry.eventId}
                className="grid grid-cols-[4rem_1fr] items-baseline gap-3"
              >
                <span className="rd-footnote text-rd-ink-3">
                  {formatWhen(entry.when, reader.now)}
                </span>
                <span className="rd-callout text-rd-ink line-clamp-1 font-semibold tracking-[-0.01em]">
                  {entry.headline}
                </span>
              </li>
            ))}
        </ol>
      </TileBody>
    );
  }
  const steps = latestSteps(content.entries, TALL_STEPS);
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
                "absolute top-[5px] left-0 size-[9px] rounded-full ring-4 ring-[var(--rd-tile)]",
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
