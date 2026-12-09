import { cn } from "@world-ledger/ui/lib/utils";
import { figureText } from "@world-ledger/views/format";
import { isAlarm } from "@world-ledger/views/standing";
import type { TileOf } from "@world-ledger/views/views/blocks";
import type { CSSProperties } from "react";

import { usePhone } from "../data/columns";
import { StandingGlyph } from "../marks";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

// A figure fits its tile's width on one line: "500k–600k" broke over two lines on a phone and
// pushed its label under the footer (9 Dec, design.md §6). A tabular digit is about 0.55em, so
// n of them fit in 100cqi at 180/n cqi; 165/n leaves a margin.
const FIT_WIDTH = 165;

const fittedSize = (text: string, compact: boolean): CSSProperties => ({
  fontSize: `min(var(${compact ? "--text-figure-s" : "--text-figure-l"}), ${(FIT_WIDTH / Math.max(1, text.length)).toFixed(1)}cqi)`,
});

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
      {/* A phone's grid draws figures compact, so the fit holds there too. */}
      <div className="@container">
        <div
          className="rd-figure text-rd-ink whitespace-nowrap"
          style={fittedSize(text, Boolean(compact))}
        >
          {text}
        </div>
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
