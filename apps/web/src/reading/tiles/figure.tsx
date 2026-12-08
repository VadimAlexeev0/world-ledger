import { cn } from "@world-ledger/ui/lib/utils";
import { figureText } from "@world-ledger/views/format";
import { isAlarm } from "@world-ledger/views/standing";
import type { TileOf } from "@world-ledger/views/views/blocks";

import { StandingGlyph } from "../marks";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

const whoGives = (claim: TileOf<"figure">["claim"]) =>
  claim.asserters[0]?.label ?? claim.sources[0]?.name ?? "";

/** One figure: the number large, what it counts, and who gives it. */
export const FigureTile = ({
  content,
  size,
  still,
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
    // On a card the claim is the card's own text beside it, so the cover shows the number and
    // what it counts, centred in whatever height the card gives it (design.md §6).
    return (
      <TileBody footer={footer}>
        <div
          className={cn(
            "grid h-full grid-cols-[auto_1fr] gap-8",
            still ? "items-center" : "items-start"
          )}
        >
          <div className="rd-figure text-rd-ink text-figure-xl">
            {figureText(claim)}
          </div>
          <div>
            <p className="rd-headline text-rd-ink line-clamp-2">
              {content.label}
            </p>
            {!still && (
              <p className="rd-footnote text-rd-ink-2 mt-2 line-clamp-4">
                {claim.proposition}
              </p>
            )}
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
            ? "rd-callout text-rd-ink-2 mt-2 line-clamp-3"
            : "rd-callout text-rd-ink-2 mt-3 line-clamp-3"
        }
      >
        {content.label}
      </p>
    </TileBody>
  );
};
