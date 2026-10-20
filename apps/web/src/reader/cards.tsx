import { Link } from "@tanstack/react-router";
import type {
  FeedGroup,
  FeedItem,
  StoryCard,
  UpcomingItem,
} from "@world-ledger/reader/views";
import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";
import { useState } from "react";

import { reader } from "./data";
import { formatAgo } from "./format";
import { coverageLine, disputedLine } from "./marks";
import { RefLink } from "./peek";
import { plainText } from "./plain";
import { Prose } from "./prose";
import { dateLeaf } from "./tiles/text-tiles";
import { StillTile } from "./tiles/tile";

const StoryMeta = ({
  card,
  className,
}: {
  card: StoryCard;
  className?: string;
}) => {
  const disputed = disputedLine(card.strip);
  return (
    <p
      className={cn(
        "rd-footnote text-rd-ink-3 flex flex-wrap gap-x-1.5",
        className
      )}
    >
      <span>{formatAgo(card.updatedAt, reader.now)}</span>
      <span aria-hidden="true">·</span>
      <span>{coverageLine(card.strip)}</span>
      {disputed && (
        <>
          <span aria-hidden="true">·</span>
          <span className="text-st-disputed-text">{disputed}</span>
        </>
      )}
    </p>
  );
};

const Topic = ({ card }: { card: StoryCard }) => (
  <div className="rd-label text-rd-accent">
    {card.topics[0]?.name ?? "World"}
  </div>
);

/** The lead: the day's most significant story, its picture large beside it. */
export const LeadStory = ({ card }: { card: StoryCard }) => (
  <section className="grid grid-cols-4 gap-4">
    <div className="col-span-2 flex flex-col justify-center py-6 pr-10">
      <Topic card={card} />
      <Link
        to="/next/stories/$id"
        params={{ id: card.id }}
        className="rd-focus mt-3 rounded"
      >
        <h2 className="rd-title-1 text-balance hover:underline hover:decoration-2 hover:underline-offset-4">
          {card.title}
        </h2>
      </Link>
      <Prose
        sentences={[card.lead]}
        className="rd-lede text-rd-ink-2 mt-5 text-pretty"
      />
      <div className="border-rd-hair mt-8 border-t pt-5">
        <div className="rd-label text-rd-ink-3">Latest</div>
        <RefLink
          target={{ type: "event", id: card.latest.eventId }}
          plain
          className="rd-headline mt-1 block hover:underline"
        >
          {card.latest.headline}
        </RefLink>
      </div>
      <StoryMeta card={card} className="mt-5" />
    </div>
    {card.cover && (
      <Link
        to="/next/stories/$id"
        params={{ id: card.id }}
        className="rd-focus col-span-2 row-span-1 block h-[31rem] rounded-[22px]"
        aria-label={card.title}
      >
        <StillTile
          tile={card.cover}
          size={card.cover.sizes.includes("L") ? "L" : "M"}
          action="go"
          className="h-full"
        />
      </Link>
    )}
  </section>
);

/** A story beside the lead: picture, headline, its first line. The whole card is one link. */
export const StoryCardView = ({ card }: { card: StoryCard }) => (
  <Link
    to="/next/stories/$id"
    params={{ id: card.id }}
    className="group rd-focus block rounded-[22px]"
  >
    {card.cover && (
      <StillTile tile={card.cover} size="M" action="go" className="h-60" />
    )}
    <div className="px-1 pt-5">
      <Topic card={card} />
      <h3 className="rd-title-3 mt-2 text-balance group-hover:underline">
        {card.title}
      </h3>
      <p className="rd-callout text-rd-ink-2 mt-2 line-clamp-2">
        {plainText(card.lead)}
      </p>
      <StoryMeta card={card} className="mt-3" />
    </div>
  </Link>
);

export const MoreStories = ({ cards }: { cards: StoryCard[] }) => (
  <ul className="grid grid-cols-2 gap-x-12">
    {cards.map((card) => (
      <li key={card.id} className="border-rd-hair border-t py-5">
        <Link
          to="/next/stories/$id"
          params={{ id: card.id }}
          className="group rd-focus block rounded"
        >
          <Topic card={card} />
          <div className="rd-headline mt-1 group-hover:underline">
            {card.title}
          </div>
          <StoryMeta card={card} className="mt-1.5" />
        </Link>
      </li>
    ))}
  </ul>
);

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
      <RefLink
        target={{ type: "event", id: item.eventId }}
        plain
        className="hover:underline"
      >
        {item.headline}
      </RefLink>
    </li>
  );
};

const SHOWN_PER_MOMENT = 2;

/** One moment in a story: its updates together, corroborations as a count. */
const FeedMoment = ({ group }: { group: FeedGroup }) => {
  const shown = group.items.slice(0, SHOWN_PER_MOMENT);
  const rest = group.items.slice(SHOWN_PER_MOMENT);
  return (
    <li className="border-rd-hair grid grid-cols-[4.5rem_1fr] gap-4 border-t py-5">
      <time
        className="rd-footnote text-rd-ink-3 rd-num pt-0.5"
        dateTime={new Date(group.at).toISOString()}
      >
        {formatAgo(group.at, reader.now)}
      </time>
      <div className="min-w-0">
        <Link
          to="/next/stories/$id"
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
          <details className="group mt-2">
            <summary className="rd-footnote text-rd-accent rd-focus inline-flex cursor-pointer list-none items-center gap-1 rounded hover:underline [&::-webkit-details-marker]:hidden">
              {rest.length} more
              <ChevronDownIcon
                className="size-3.5 transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <ul className="mt-2 space-y-2">
              {rest.map((item) => (
                <FeedLine key={item.id} item={item} />
              ))}
            </ul>
          </details>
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

export const Feed = ({ groups }: { groups: FeedGroup[] }) => {
  const [count, setCount] = useState(FEED_PAGE);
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

export const ComingUp = ({ items }: { items: UpcomingItem[] }) => (
  <ol className="border-rd-hair border-b">
    {items.map((item) => {
      const [big, small] = dateLeaf(item.at, item.precision);
      return (
        <li
          key={`${item.storyId}${item.at}${item.label}`}
          className="border-rd-hair grid grid-cols-[3.25rem_1fr] gap-4 border-t py-5"
        >
          <div className="leading-none">
            <div className="rd-figure text-[1.375rem]">{big}</div>
            <div className="rd-footnote text-rd-ink-3 mt-1">{small}</div>
          </div>
          <div className="min-w-0">
            <p className="rd-callout text-rd-ink">{item.label}</p>
            <Link
              to="/next/stories/$id"
              params={{ id: item.storyId }}
              className="rd-footnote text-rd-ink-3 rd-focus mt-1 block rounded hover:underline"
            >
              {item.storyTitle}
            </Link>
          </div>
        </li>
      );
    })}
  </ol>
);
