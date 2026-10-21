import { dateLeaf } from "@world-ledger/reader/format";
import type { TileOf } from "@world-ledger/reader/views/blocks";
import { cn } from "@world-ledger/ui/lib/utils";

import { TileBody } from "./frame";
import type { TileProps } from "./frame";

const SHOWN = { S: 1, M: 3, L: 6, W: 3, XL: 6 } as const;

/** A date as a calendar leaf: the day large, the month beneath. */
export const DateLeaf = ({
  at,
  precision,
}: {
  at: string;
  precision: "day" | "week" | "month";
}) => {
  const [big, small] = dateLeaf(at, precision);
  return (
    <div className="leading-none">
      <div className="rd-figure text-rd-ink text-figure-xs">{big}</div>
      <div className="rd-footnote text-rd-ink-3 mt-1">{small}</div>
    </div>
  );
};

/** What is scheduled next: the next date large, or a short calendar list. */
export const NextTile = ({
  content,
  size,
  compact,
}: TileProps<TileOf<"whats_next">>) => {
  const [first] = content.items;
  if ((size === "S" || compact) && first) {
    const [big, small] = dateLeaf(first.at, first.precision);
    return (
      <TileBody title={content.caption}>
        <div className="flex items-baseline gap-1.5">
          <span className="rd-figure text-rd-ink text-figure-m">{big}</span>
          <span className="rd-headline text-rd-ink-2">{small}</span>
        </div>
        {/* A phone's square has room for two lines under the date. */}
        <p
          className={cn(
            "rd-callout text-rd-ink mt-3",
            compact ? "line-clamp-2" : "line-clamp-3"
          )}
        >
          {first.label}
        </p>
      </TileBody>
    );
  }
  return (
    <TileBody title={content.caption}>
      <ol className="flex flex-1 flex-col justify-around gap-2">
        {content.items.slice(0, SHOWN[size]).map((item) => (
          <li
            key={`${item.at}${item.label}`}
            className="grid grid-cols-[3.25rem_1fr] items-start gap-3"
          >
            <DateLeaf at={item.at} precision={item.precision} />
            <p className="rd-callout text-rd-ink line-clamp-2">{item.label}</p>
          </li>
        ))}
      </ol>
    </TileBody>
  );
};
