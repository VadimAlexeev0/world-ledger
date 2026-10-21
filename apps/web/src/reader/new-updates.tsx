import { useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { plural } from "@world-ledger/reader/format";
import { ArrowUpIcon } from "lucide-react";

import { useNewUpdates } from "./data/fresh";
import type { FeedScope } from "./data/fresh";

const PILL =
  "rd-press rd-focus rd-callout bg-rd-ink text-rd-bg pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-full px-4 font-medium shadow-[var(--rd-shadow)]";

/**
 * New material for an open page (DESIGN.md §4.4): a pill below the bar, "3 new updates", that
 * redraws the page when pressed. It takes no room in the page, so nothing shifts when it appears,
 * and it is announced politely.
 */
export const NewUpdatesPill = ({
  count,
  onShow,
}: {
  count: number;
  onShow: () => void;
}) => (
  <output className="pointer-events-none sticky top-[calc(var(--rd-nav-height)+0.75rem)] z-30 block h-0">
    {count > 0 && (
      <div className="flex justify-center">
        <button type="button" onClick={onShow} className={PILL}>
          <ArrowUpIcon className="size-4" aria-hidden="true" />
          {plural(count, "new update", "new updates")}
        </button>
      </div>
    )}
  </output>
);

/** A page's pill: counts what has landed in its scope since it was drawn, and redraws it on press. */
export const PageUpdates = ({
  scope,
  since,
  queryKey,
}: {
  scope: FeedScope;
  since: number;
  queryKey: QueryKey;
}) => {
  const client = useQueryClient();
  const count = useNewUpdates(scope, since);
  return (
    <NewUpdatesPill
      count={count}
      onShow={() => {
        client.invalidateQueries({ queryKey });
        window.scrollTo({ top: 0 });
      }}
    />
  );
};
