import { figureText } from "@world-ledger/reader/format";
import { isAlarm } from "@world-ledger/reader/standing";
import type { TileOf } from "@world-ledger/reader/views/blocks";

import { StandingGlyph } from "../marks";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

const whoGives = (claim: TileOf<"figure">["claim"]) =>
  claim.asserters[0]?.label ?? claim.sources[0]?.name ?? "";

/** One figure: the number large, what it counts, and who gives it. */
export const FigureTile = ({
  content,
  size,
  compact,
}: TileProps<TileOf<"figure">>) => {
  const { claim } = content;
  const by = whoGives(claim);
  const footer = (
    <span className="flex min-w-0 items-center gap-1.5">
      {isAlarm(claim.standing) && (
        <StandingGlyph standing={claim.standing} size={8} />
      )}
      {by && <span className="truncate">Per {by}</span>}
    </span>
  );
  if (size === "M" && !compact) {
    return (
      <TileBody footer={footer}>
        <div className="grid h-full grid-cols-[auto_1fr] items-start gap-8">
          <div className="rd-figure text-rd-ink text-figure-xl">
            {figureText(claim)}
          </div>
          <div>
            <p className="rd-headline text-rd-ink line-clamp-2">
              {content.label}
            </p>
            <p className="rd-footnote text-rd-ink-2 mt-2 line-clamp-4">
              {claim.proposition}
            </p>
          </div>
        </div>
      </TileBody>
    );
  }
  return (
    <TileBody footer={footer}>
      <div
        className={
          compact
            ? "rd-figure text-rd-ink text-figure-s"
            : "rd-figure text-rd-ink text-figure-l"
        }
      >
        {figureText(claim)}
      </div>
      <p
        className={
          compact
            ? "rd-callout text-rd-ink-2 mt-2 line-clamp-2"
            : "rd-callout text-rd-ink-2 mt-3 line-clamp-3"
        }
      >
        {content.label}
      </p>
    </TileBody>
  );
};
