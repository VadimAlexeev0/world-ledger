import { Link } from "@tanstack/react-router";
import type { StoryCard } from "@world-ledger/reader/views/story";
import { cn } from "@world-ledger/ui/lib/utils";

import { RefLink } from "../peek/ref-link";
import { plainText } from "../plain";
import { Prose } from "../prose";
import { StillTile } from "../tiles/tile";
import { StoryMeta, TopicLabel } from "./story-meta";

/** The lead: the day's most significant story, its picture large beside it. */
export const LeadStory = ({ card }: { card: StoryCard }) => (
  <section className="tablet:grid-cols-4 tablet:gap-4 grid gap-6">
    {/* Without a picture (no edition yet) the text takes three columns and still leads. */}
    <div
      className={cn(
        "tablet:py-6 tablet:pr-10 flex flex-col justify-center",
        card.cover ? "tablet:col-span-2" : "tablet:col-span-3"
      )}
    >
      <TopicLabel story={card} linked />
      <Link
        to="/stories/$id"
        params={{ id: card.id }}
        className="rd-focus mt-3 rounded"
      >
        <h2 className="rd-title-1 text-balance hover:underline hover:decoration-2 hover:underline-offset-4">
          {card.title}
        </h2>
      </Link>
      {card.lead && (
        <Prose
          sentences={[card.lead]}
          className="rd-lede text-rd-ink-2 mt-5 text-pretty"
        />
      )}
      {card.latest && (
        <div className="border-rd-hair mt-8 border-t pt-5">
          <div className="rd-label text-rd-ink-3">Latest</div>
          <RefLink
            target={{
              type: "event",
              id: card.latest.eventId,
              storyId: card.id,
            }}
            plain
            className="rd-headline mt-1 block hover:underline"
          >
            {card.latest.headline}
          </RefLink>
        </div>
      )}
      <StoryMeta story={card} className="mt-5" />
    </div>
    {card.cover && (
      <Link
        to="/stories/$id"
        params={{ id: card.id }}
        // The picture repeats the title's link for the pointer; keyboards and screen readers
        // take the title.
        tabIndex={-1}
        aria-hidden="true"
        className="rounded-rd-tile tablet:order-none tablet:col-span-2 tablet:h-[31rem] -order-1 block h-72"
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
    to="/stories/$id"
    params={{ id: card.id }}
    className="group rd-focus rounded-rd-tile block"
  >
    {card.cover && (
      <StillTile tile={card.cover} size="M" action="go" className="h-60" />
    )}
    <div className="px-1 pt-5">
      <TopicLabel story={card} />
      <h3 className="rd-title-3 mt-2 text-balance group-hover:underline">
        {card.title}
      </h3>
      {card.lead && (
        <p className="rd-callout text-rd-ink-2 mt-2 line-clamp-2">
          {plainText(card.lead)}
        </p>
      )}
      <StoryMeta story={card} className="mt-3" />
    </div>
  </Link>
);

/** Further stories, by headline: two columns from tablet width. */
export const MoreStories = ({ cards }: { cards: StoryCard[] }) => (
  <ul className="tablet:grid-cols-2 tablet:gap-x-12 grid">
    {cards.map((card) => (
      <li key={card.id} className="border-rd-hair border-t py-5">
        <Link
          to="/stories/$id"
          params={{ id: card.id }}
          className="group rd-focus block rounded"
        >
          <TopicLabel story={card} />
          <div className="rd-headline mt-1 group-hover:underline">
            {card.title}
          </div>
          <StoryMeta story={card} className="mt-1.5" />
        </Link>
      </li>
    ))}
  </ul>
);
