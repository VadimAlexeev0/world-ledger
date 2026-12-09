import { cn } from "@world-ledger/ui/lib/utils";
import type { TileOf } from "@world-ledger/views/views/blocks";

import { StandingLabel } from "../marks";
import { TileBody } from "./frame";
import type { TileProps } from "./frame";

const accountColumns = (stacked: boolean, count: number): string => {
  if (stacked) {
    return "grid-cols-1";
  }
  return count >= 3 ? "grid-cols-3" : "grid-cols-2";
};

const ACCOUNT_COLUMNS = { S: 2, M: 2, L: 2, W: 3, XL: 3 } as const;

/** Rival accounts of one happening: the question, and each side in its own words. */
export const DisputeTile = ({
  content,
  size,
  still,
  compact,
}: TileProps<TileOf<"dispute">>) => {
  if (still || compact) {
    // On a card or a phone: the question large, the sides named beneath it.
    return (
      <TileBody title={content.caption}>
        <p
          className={cn(
            "text-rd-ink line-clamp-3",
            still ? "rd-title-2" : "rd-headline"
          )}
        >
          {content.question}
        </p>
        <div className="mt-auto flex flex-wrap items-center gap-2">
          {content.accounts.slice(0, 3).map((a, i) => (
            <span
              key={a.claim.id}
              className="rd-footnote text-rd-ink-2 inline-flex items-center gap-2"
            >
              {i > 0 && <span className="text-rd-ink-3">vs</span>}
              <span className="bg-rd-bg rounded-full px-2.5 py-1 font-medium">
                {a.party}
              </span>
            </span>
          ))}
        </div>
      </TileBody>
    );
  }
  const stacked = size === "L";
  const accounts = content.accounts.slice(0, ACCOUNT_COLUMNS[size]);
  return (
    <TileBody title={content.caption}>
      {/* The question keeps its lines; on a tablet's shorter row each account keeps one. */}
      <p
        className={cn(
          "rd-title-3 text-rd-ink shrink-0",
          stacked ? "line-clamp-3" : "line-clamp-2"
        )}
      >
        {content.question}
      </p>
      <div
        className={cn(
          "mt-4 grid min-h-0 flex-1 gap-x-5 gap-y-4 overflow-hidden",
          accountColumns(stacked, accounts.length)
        )}
      >
        {accounts.map((account) => (
          <div
            key={account.claim.id}
            className="border-rd-hair-2 flex min-w-0 flex-col border-l pl-3"
          >
            {/* A party is named with its office: "Mike Waltz, US ambassador to the UN" cut at one line. */}
            <div className="rd-label text-rd-ink line-clamp-2">
              {account.party}
            </div>
            <p
              className={cn(
                "rd-footnote text-rd-ink-2 mt-1",
                stacked ? "line-clamp-4" : "desktop:line-clamp-3 line-clamp-1"
              )}
            >
              {account.claim.proposition}
            </p>
            {/* The mark belongs to its account's words: pinned to the tile's foot it sat apart. */}
            <StandingLabel
              standing={account.claim.standing}
              className="rd-footnote mt-2"
            />
          </div>
        ))}
      </div>
    </TileBody>
  );
};
