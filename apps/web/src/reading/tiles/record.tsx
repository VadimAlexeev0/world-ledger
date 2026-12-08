import { standingNames, standings } from "@world-ledger/views/standing";
import type { TileOf } from "@world-ledger/views/views/blocks";

import { StandingGlyph, standingFill } from "../marks";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

// Not yet corroborated is the common case for fresh claims: its share of the bar is drawn lighter.
const QUIET = 0.5;

/** How an entity's own claims have held up: one bar, the counts beside it. */
export const RecordTile = ({
  content,
  compact,
}: TileProps<TileOf<"record">>) => {
  const { record } = content;
  const present = standings.filter((s) => record.counts[s] > 0);
  return (
    <TileBody
      title={content.caption}
      footer={
        compact
          ? undefined
          : "Its own claims, by how independent reporting has since judged them"
      }
    >
      <div className="flex items-baseline gap-2">
        <span className="rd-figure text-figure-m">{record.total}</span>
        <span className="rd-callout text-rd-ink-2 line-clamp-1">
          {record.total === 1 ? "claim" : "claims"}
          {compact ? "" : ` made by ${content.name}`}
        </span>
      </div>
      <div
        aria-hidden="true"
        className="mt-auto flex h-2 gap-[2px] overflow-hidden rounded-full"
      >
        {present.map((s) => (
          <span
            key={s}
            className="h-full"
            style={{
              flexGrow: record.counts[s],
              background: standingFill[s],
              opacity: s === "uncorroborated" ? QUIET : 1,
            }}
          />
        ))}
      </div>
      <ul className="rd-footnote text-rd-ink-2 mt-3 flex flex-wrap gap-x-4 gap-y-1">
        {present.map((s) => (
          <li key={s} className="inline-flex items-center gap-1.5">
            <StandingGlyph standing={s} size={8} labelled={false} />
            <span className="rd-num text-rd-ink font-medium">
              {record.counts[s]}
            </span>{" "}
            {standingNames[s].toLowerCase()}
          </li>
        ))}
      </ul>
    </TileBody>
  );
};
