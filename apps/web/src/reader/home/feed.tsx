import { Link } from "@tanstack/react-router";
import { formatAgo } from "@world-ledger/reader/format";
import type {
  FeedGroup,
  FeedItem,
  UpcomingItem,
} from "@world-ledger/reader/views/story";
import { useState } from "react";

import { useNow } from "../data/now";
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
        <span className="text-st-disputed-text font-medium">{label} · </span>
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
  const now = useNow();
  const shown = group.items.slice(0, SHOWN_PER_MOMENT);
  const rest = group.items.slice(SHOWN_PER_MOMENT);
  return (
    <li className="border-rd-hair tablet:grid-cols-[4.5rem_1fr] tablet:gap-4 grid grid-cols-[4rem_1fr] gap-3 border-t py-5">
      <time
        className="rd-footnote text-rd-ink-3 rd-num pt-0.5"
        dateTime={new Date(group.at).toISOString()}
      >
        {formatAgo(group.at, now)}
      </time>
      <div className="min-w-0">
        <Link
          to="/stories/$id"
          params={{ id: group.storyId }}
          className="rd-label text-rd-ink-2 rd-focus rounded hover:underline"
        >
          {group.storyTitle}
        </Link>
        <ul className="mt-1.5 space-y-2">
          {shown.map((item) => (
            <FeedLine key={item.id} item={item} />
          ))}
        </ul>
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

/** The live feed in moments: twelve, then "Show earlier". */
export const Feed = ({ groups }: { groups: FeedGroup[] }) => {
  const [count, setCount] = useState(FEED_PAGE);
  if (groups.length === 0) {
    return <EmptyLine>No updates in the last three days.</EmptyLine>;
  }
  return (
    <>
      <ol className="border-rd-hair border-b">
        {groups.slice(0, count).map((g) => (
          <FeedMoment key={g.id} group={g} />
        ))}
      </ol>
      {count < groups.length && (
        <button
          type="button"
          onClick={() => setCount((n) => n + FEED_PAGE)}
          className="rd-press rd-focus bg-rd-tile hover:bg-rd-tile-hover rd-callout mt-6 rounded-full px-5 py-2 font-medium"
        >
          Show earlier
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
