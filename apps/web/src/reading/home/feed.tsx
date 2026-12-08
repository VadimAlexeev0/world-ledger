import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { withOlderPages } from "@world-ledger/views/assemble/home";
import { sameHeadline } from "@world-ledger/views/format";
import type {
  FeedCursor,
  FeedGroup,
  FeedItem,
  UpcomingItem,
} from "@world-ledger/views/views/story";
import { useState } from "react";

import { orpc } from "@/utils/orpc";

import { Ago } from "../ago";
import type { FeedScope } from "../data/fresh";
import { Fold } from "../fold";
import { RefLink } from "../peek/ref-link";
import { EmptyLine } from "../states";
import { DateLeaf } from "../tiles/next";

const CHANGE_LABELS: Partial<Record<FeedItem["change"], string>> = {
  contested: "Contested",
  correction: "Correction",
};

const FeedLine = ({ item }: { item: FeedItem }) => {
  const label = CHANGE_LABELS[item.change];
  return (
    <li className="rd-callout text-rd-ink">
      {label && (
        <span
          className={
            item.change === "contested"
              ? "text-st-disputed-text font-medium"
              : "text-rd-ink font-medium"
          }
        >
          {label} ·{" "}
        </span>
      )}
      {item.eventId ? (
        <RefLink
          target={{ type: "event", id: item.eventId, storyId: item.storyId }}
          plain
          className="hover:underline"
        >
          {item.headline}
        </RefLink>
      ) : (
        item.headline
      )}
    </li>
  );
};

const SHOWN_PER_MOMENT = 2;

/** One moment in a story: its updates together, corroborations as a count. */
const FeedMoment = ({ group }: { group: FeedGroup }) => {
  // A story's first moment often repeats the title it was named from: the title says it once,
  // as the line itself (design.md §1: nothing is shown twice at the same level).
  const items = group.items.filter(
    (i) => !sameHeadline(i.headline, group.storyTitle)
  );
  const shown = items.slice(0, SHOWN_PER_MOMENT);
  const rest = items.slice(SHOWN_PER_MOMENT);
  return (
    <li className="border-rd-hair tablet:grid-cols-[4.5rem_1fr] tablet:gap-4 grid grid-cols-[4rem_1fr] gap-3 border-t py-5">
      <Ago at={group.at} className="rd-footnote text-rd-ink-3 rd-num pt-0.5" />
      <div className="min-w-0">
        <Link
          to="/stories/$id"
          params={{ id: group.storyId }}
          className={cn(
            "rd-focus rounded hover:underline",
            items.length === 0
              ? "rd-callout text-rd-ink"
              : "rd-label text-rd-ink-2"
          )}
        >
          {group.storyTitle}
        </Link>
        {shown.length > 0 && (
          <ul className="mt-1.5 space-y-2">
            {shown.map((item) => (
              <FeedLine key={item.id} item={item} />
            ))}
          </ul>
        )}
        {rest.length > 0 && (
          <Fold label={`${rest.length} more`} className="mt-2">
            <ul className="mt-2 space-y-2">
              {rest.map((item) => (
                <FeedLine key={item.id} item={item} />
              ))}
            </ul>
          </Fold>
        )}
        {group.corroborated > 0 && (
          <p className="rd-footnote text-rd-ink-3 mt-2">
            {group.corroborated} {group.corroborated === 1 ? "claim" : "claims"}{" "}
            newly corroborated
          </p>
        )}
      </div>
    </li>
  );
};

const FEED_PAGE = 12;

/** Older moments from the server, a page at a time, once the reader has seen what came with the page. */
const useEarlier = (scope: FeedScope, next: FeedCursor) => {
  const [asked, setAsked] = useState(false);
  const query = useInfiniteQuery({
    ...orpc.reader.feed.infiniteOptions({
      input: (before: FeedCursor) => ({ ...scope, before }),
      initialPageParam: next,
      getNextPageParam: (page) => page.next ?? undefined,
    }),
    enabled: asked,
    refetchOnWindowFocus: false,
  });
  const pages = query.data?.pages ?? [];
  return {
    pages,
    // Until asked, there may be more; once asked, the last page says.
    more: !asked || query.hasNextPage,
    loading: query.isFetching,
    failed: query.isError,
    load: () => {
      if (asked) {
        query.fetchNextPage();
      } else {
        setAsked(true);
      }
    },
  };
};

/** The live feed in moments: twelve, then "Show earlier", which goes on to the server's pages. */
export const Feed = ({
  groups,
  next,
  scope,
}: {
  groups: FeedGroup[];
  next: FeedCursor;
  scope: FeedScope;
}) => {
  const [count, setCount] = useState(FEED_PAGE);
  const earlier = useEarlier(scope, next);
  const all = withOlderPages(
    groups,
    earlier.pages.map((p) => p.groups)
  );
  const showEarlier = () => {
    setCount((n) => n + FEED_PAGE);
    if (count + FEED_PAGE > all.length && earlier.more) {
      earlier.load();
    }
  };
  return (
    <>
      {all.length === 0 ? (
        <EmptyLine>No updates in the last three days.</EmptyLine>
      ) : (
        <ol className="border-rd-hair border-b">
          {all.slice(0, count).map((g) => (
            <FeedMoment key={g.id} group={g} />
          ))}
        </ol>
      )}
      {earlier.failed && (
        <p className="rd-footnote text-rd-ink-3 mt-6">
          Earlier updates could not be loaded.
        </p>
      )}
      {(count < all.length || earlier.more) && (
        <button
          type="button"
          onClick={showEarlier}
          disabled={earlier.loading}
          className="rd-press rd-focus bg-rd-tile hover:bg-rd-tile-hover rd-callout mt-6 rounded-full px-5 py-2 font-medium disabled:opacity-60"
        >
          {earlier.loading ? "Loading earlier updates" : "Show earlier"}
        </button>
      )}
    </>
  );
};

/** Scheduled happenings by date, each linked to its story. */
export const ComingUp = ({ items }: { items: UpcomingItem[] }) =>
  items.length === 0 ? (
    <EmptyLine>No scheduled events yet.</EmptyLine>
  ) : (
    <ol className="border-rd-hair border-b">
      {items.map((item) => (
        <li
          key={`${item.storyId}${item.at}${item.label}`}
          className="border-rd-hair grid grid-cols-[3.25rem_1fr] gap-4 border-t py-5"
        >
          <DateLeaf at={item.at} precision={item.precision} />
          <div className="min-w-0">
            <p className="rd-callout text-rd-ink">{item.label}</p>
            <Link
              to="/stories/$id"
              params={{ id: item.storyId }}
              className="rd-footnote text-rd-ink-3 rd-focus mt-1 block rounded hover:underline"
            >
              {item.storyTitle}
            </Link>
          </div>
        </li>
      ))}
    </ol>
  );
