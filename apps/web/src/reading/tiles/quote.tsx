import { cn } from "@world-ledger/ui/lib/utils";
import { quotation } from "@world-ledger/views/format";
import type { TileOf } from "@world-ledger/views/views/blocks";
import { blocName } from "@world-ledger/views/vocabulary";

import { Avatar } from "../avatar";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

const QUOTE_LINES = {
  S: "line-clamp-3",
  M: "line-clamp-4",
  L: "line-clamp-[10]",
  W: "line-clamp-3",
  XL: "line-clamp-6",
} as const;

/** A party's own words, verbatim, with who said them and where they appeared. */
export const QuoteTile = ({
  content,
  size,
  compact,
}: TileProps<TileOf<"quote">>) => {
  const { quote } = content;
  const big = !compact && (size === "L" || size === "W" || size === "XL");
  return (
    <TileBody title={content.caption}>
      <blockquote
        dir="auto"
        lang={quote.translation ? "en" : (quote.language ?? undefined)}
        className={cn(
          "text-rd-ink",
          big ? "rd-title-2 font-semibold" : "rd-title-3 font-medium",
          compact ? "line-clamp-3" : QUOTE_LINES[size]
        )}
      >
        {quotation(quote.translation ?? quote.quote)}
      </blockquote>
      <div className="mt-auto flex items-center gap-2.5 pt-3">
        <Avatar name={quote.party.label} image={quote.party.image} size={28} />
        <div className="min-w-0">
          <div className="rd-label text-rd-ink line-clamp-1">
            {quote.party.label}
          </div>
          <div className="rd-footnote text-rd-ink-3 line-clamp-1">
            {/* Named once when the outlet is the speaker. */}
            {quote.party.label === quote.source.name
              ? blocName(quote.source.bloc)
              : `${quote.source.name}, ${blocName(quote.source.bloc)}`}
            {quote.translation ? " · translated" : ""}
          </div>
        </div>
      </div>
    </TileBody>
  );
};
