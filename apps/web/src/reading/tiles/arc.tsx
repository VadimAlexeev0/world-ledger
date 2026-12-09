import { cn } from "@world-ledger/ui/lib/utils";
import { formatWhen } from "@world-ledger/views/format";
import { arcBars } from "@world-ledger/views/timeline";
import type { TileOf } from "@world-ledger/views/views/blocks";

import { useNow } from "../data/now";
import { RefLink } from "../peek/ref-link";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

// A wide tile holds four rows: with three, a four-story arc took the double-height tile and sat in its
// middle (9 Dec).
const SHOWN = { S: 2, M: 2, L: 6, W: 4, XL: 7 } as const;
const COMPACT_SHOWN = 2;

/**
 * A topic's stories on one time axis (product.md §3.5): each story's span from its first
 * reported happening to its latest; one still developing ends in the accent dot.
 */
export const ArcTile = ({
  content,
  size,
  still,
  compact,
}: TileProps<TileOf<"arc">>) => {
  const now = useNow();
  const recent = content.stories.toSorted((a, b) => b.end - a.end);
  const shown = new Set(
    recent.slice(0, compact ? COMPACT_SHOWN : SHOWN[size]).map((s) => s.id)
  );
  const { bars, from, to } = arcBars(
    content.stories.filter((s) => shown.has(s.id)),
    now
  );
  return (
    <TileBody
      title={content.caption}
      footer={
        bars.length > 0
          ? `${formatWhen({ at: from, precision: "day" }, now)} to now`
          : undefined
      }
    >
      <ol className="flex flex-1 flex-col justify-center gap-3">
        {bars.map(({ story, start, width }) => (
          <li
            key={story.id}
            className={cn(
              "grid items-center gap-x-4 gap-y-1",
              compact
                ? "grid-cols-1"
                : "grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
            )}
          >
            <div className="rd-footnote text-rd-ink line-clamp-1 font-medium">
              {still ? (
                story.title
              ) : (
                <RefLink
                  target={{ type: "story", id: story.id }}
                  plain
                  className="hover:underline"
                >
                  {story.title}
                </RefLink>
              )}
            </div>
            <div className="relative h-2" aria-hidden="true">
              <span className="bg-rd-hair absolute inset-x-0 top-1/2 h-px" />
              <span
                className={cn(
                  "absolute top-0 h-2 rounded-full",
                  story.status === "developing"
                    ? "bg-rd-ink-2"
                    : "bg-rd-ink-3/50"
                )}
                style={{ left: `${start * 100}%`, width: `${width * 100}%` }}
              />
              {story.status === "developing" && (
                <span
                  className="bg-rd-accent absolute top-1/2 size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--rd-tile)]"
                  style={{ left: `${(start + width) * 100}%` }}
                />
              )}
            </div>
          </li>
        ))}
      </ol>
      <span className="sr-only">
        From {formatWhen({ at: from, precision: "day" }, now)} to{" "}
        {formatWhen({ at: to, precision: "day" }, now)}
      </span>
    </TileBody>
  );
};
