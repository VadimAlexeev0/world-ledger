import { cn } from "@world-ledger/ui/lib/utils";
import { figureText } from "@world-ledger/views/format";
import { isAlarm } from "@world-ledger/views/standing";
import type { TileOf } from "@world-ledger/views/views/blocks";

import { usePhone } from "../data/columns";
import { StandingGlyph } from "../marks";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

// A long figure steps down a size rather than break: "500k–600k" split over two lines and pushed
// its label under the footer on a phone (9 Dec, design.md §6).
const LONG_FIGURE = 6;
const LONGER_FIGURE = 8;

const figureSize = (text: string): string => {
  if (text.length > LONGER_FIGURE) {
    return "text-figure-s";
  }
  return text.length > LONG_FIGURE ? "text-figure-m" : "text-figure-l";
};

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
  const text = figureText(claim);
  // A phone's small tile has room for one line of who gives it; the label already says whose
  // count it is (writing.md §2).
  const footerLines = usePhone() ? 1 : 2;
  // Who gives a figure is half of it, so its name may take two lines where there is room: every
  // count on the Ukraine losses page read "Per General …" (9 Dec, design.md §6).
  const footer = (
    <>
      {isAlarm(claim.standing) && (
        <StandingGlyph
          standing={claim.standing}
          size={8}
          className="mr-1.5 inline-block align-baseline"
        />
      )}
      {by && `Per ${by}`}
    </>
  );
  if (size === "M" && !compact) {
    // On a card the claim is the card's own text beside it, so the cover shows the number and
    // what it counts, centred in whatever height the card gives it (design.md §6).
    return (
      <TileBody footer={footer} footerLines={footerLines}>
        <div
          className={cn(
            "grid h-full grid-cols-[auto_1fr] gap-8",
            still ? "items-center" : "items-start"
          )}
        >
          <div className="rd-figure text-rd-ink text-figure-xl">{text}</div>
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
    <TileBody footer={footer} footerLines={footerLines}>
      <div
        className={cn(
          "rd-figure text-rd-ink",
          compact ? "text-figure-s" : figureSize(text)
        )}
      >
        {text}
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
