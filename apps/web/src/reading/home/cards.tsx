import { Link } from "@tanstack/react-router";
import { tileLabel } from "@world-ledger/views/tiles";
import type { HomeView, StoryCard } from "@world-ledger/views/views/story";
import { useState } from "react";

import { usePhone } from "../data/columns";
import { RefLink } from "../peek/ref-link";
import { plainText } from "../plain";
import { Prose } from "../prose";
import { TileFrame } from "../tiles/frame";
import { StillTile, TileContentView } from "../tiles/tile";
import { StoryMeta, TopicLabel } from "./story-meta";

/** The lead: the day's most significant story, its text first and its picture beside it. */
export const LeadStory = ({ card }: { card: StoryCard }) => {
  const phone = usePhone();
  // A phone's 14rem picture takes a card's cover, not the tall one: six steps spread down it were
  // cut mid-line and hid the newest, the news (9 Dec, design.md §6).
  const size = !phone && card.cover?.sizes.includes("L") ? "L" : "M";
  return (
    <section className="tablet:grid-cols-5 tablet:gap-4 grid gap-6">
      {/* Without a picture the text keeps its three parts and still leads. */}
      <div className="tablet:col-span-3 tablet:py-4 tablet:pr-12 flex flex-col justify-center">
        <TopicLabel story={card} linked />
        <Link
          to="/stories/$id"
          params={{ id: card.id }}
          className="rd-focus mt-3 rounded"
        >
          <h2 className="rd-sheet-title text-balance hover:underline hover:decoration-2 hover:underline-offset-4">
            {card.title}
          </h2>
        </Link>
        {card.lead && (
          <Prose
            sentences={[card.lead]}
            className="rd-body text-rd-ink-2 mt-3 text-pretty"
          />
        )}
        {card.latest && (
          <div className="border-rd-hair mt-6 border-t pt-4">
            <div className="rd-label text-rd-ink-3">Latest</div>
            <RefLink
              target={{
                type: "event",
                id: card.latest.eventId,
                storyId: card.id,
              }}
              plain
              className="rd-callout mt-1 block font-medium hover:underline"
            >
              {card.latest.headline}
            </RefLink>
          </div>
        )}
        <StoryMeta story={card} className="mt-4" />
      </div>
      {card.cover && (
        <Link
          to="/stories/$id"
          params={{ id: card.id }}
          // The picture repeats the title's link for the pointer; keyboards and screen readers
          // take the title.
          tabIndex={-1}
          aria-hidden="true"
          className="rounded-rd-tile tablet:order-none tablet:col-span-2 tablet:h-72 desktop:h-[22rem] -order-1 block h-56"
        >
          <StillTile
            tile={card.cover}
            size={size}
            action="go"
            className="h-full"
          />
        </Link>
      )}
    </section>
  );
};

/** A story under the lead: a small picture, headline, its first lines. The whole card is one link. */
export const StoryCardView = ({
  card,
  besidesTopic,
}: {
  card: StoryCard;
  // The topic whose page holds the card, which its label need not repeat.
  besidesTopic?: string;
}) => (
  <Link
    to="/stories/$id"
    params={{ id: card.id }}
    className="group rd-focus rounded-rd-tile block"
  >
    {card.smallCover && (
      <StillTile tile={card.smallCover} size="M" action="go" className="h-40" />
    )}
    <div className="px-1 pt-4">
      <TopicLabel story={card} besides={besidesTopic} />
      <h3 className="rd-headline mt-1 text-balance group-hover:underline">
        {card.title}
      </h3>
      {card.lead && (
        <p className="rd-callout text-rd-ink-2 mt-1.5 line-clamp-2">
          {plainText(card.lead)}
        </p>
      )}
      <StoryMeta story={card} className="mt-2" />
    </div>
  </Link>
);

/**
 * A dispute as its story's page draws it, each side in its own words, with the story's title
 * beneath (design.md §5.2). The whole card is one link to the story.
 */
export const DisputeCard = ({
  item,
}: {
  item: HomeView["disputes"][number];
}) => {
  // On a phone the sides stack, each in its own words; side by side they were cut to one line.
  const phone = usePhone();
  return (
    <Link
      to="/stories/$id"
      params={{ id: item.storyId }}
      className="group rd-focus rounded-rd-tile flex flex-col"
    >
      {/* Tall enough for its question and sides, never cut; a row's two cards share a height. */}
      <TileFrame
        label={tileLabel(item.tile)}
        action="go"
        className={phone ? undefined : "min-h-56 flex-1"}
      >
        {/* The section names what these are; a card's caption only repeated it or its question. */}
        <TileContentView
          tile={
            item.tile.content.kind === "dispute"
              ? { ...item.tile, content: { ...item.tile.content, caption: "" } }
              : item.tile
          }
          size={phone ? "L" : "M"}
        />
      </TileFrame>
      {/* The story the dispute is from, as a headline: in grey it read as a stray caption. */}
      <div className="rd-headline text-rd-ink mt-3 px-1 group-hover:underline">
        {item.storyTitle}
      </div>
    </Link>
  );
};

/** One further story: its topic, headline and line. */
const MoreStory = ({ card }: { card: StoryCard }) => (
  <li className="border-rd-hair border-t py-5">
    <Link
      to="/stories/$id"
      params={{ id: card.id }}
      className="group rd-focus block rounded"
    >
      <TopicLabel story={card} />
      <div className="rd-headline mt-1 group-hover:underline">{card.title}</div>
      <StoryMeta story={card} className="mt-1.5" />
    </Link>
  </li>
);

// Home is a front page, not an index (design.md §5.2): six further stories, then six at a time.
const MORE_SHOWN = 6;

/** Further stories, by headline: two columns from tablet width, six at a time. */
export const MoreStories = ({ cards }: { cards: StoryCard[] }) => {
  const [shown, setShown] = useState(MORE_SHOWN);
  const rest = cards.length - shown;
  return (
    <>
      <ul className="tablet:grid-cols-2 tablet:gap-x-12 grid">
        {cards.slice(0, shown).map((card) => (
          <MoreStory key={card.id} card={card} />
        ))}
      </ul>
      {rest > 0 && (
        <button
          type="button"
          onClick={() => setShown((n) => n + MORE_SHOWN)}
          className="rd-press rd-focus bg-rd-tile hover:bg-rd-tile-hover rd-callout mt-6 rounded-full px-5 py-2 font-medium"
        >
          Show {Math.min(rest, MORE_SHOWN)} more
        </button>
      )}
    </>
  );
};
