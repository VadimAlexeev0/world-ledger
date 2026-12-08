import { Link } from "@tanstack/react-router";
import {
  dayWorkLine,
  formatToday,
  pausedNote,
} from "@world-ledger/views/format";
import type { DayWork, HomeView } from "@world-ledger/views/views/story";

import { orpc } from "@/utils/orpc";

import { useNow } from "../data/now";
import { useHomeView, useLedgerStatus } from "../data/views";
import {
  DisputeCard,
  LeadStory,
  MoreStories,
  StoryCardView,
} from "../home/cards";
import { ComingUp, Feed } from "../home/feed";
import { PageUpdates } from "../new-updates";
import { SkeletonLines, SkeletonTile, ViewState } from "../states";
import { useVisit } from "../trail";

const TodayHeader = ({ day }: { day: DayWork | null }) => {
  const now = useNow();
  const status = useLedgerStatus();
  // A paused ledger says so under the date (design.md §8): its newest story is not today's news.
  const paused = status.data ? pausedNote(status.data, now) : null;
  // Otherwise the date is followed by the ledger's own work, which sets it apart from a feed
  // (design.md §5.2), and how that work is done.
  const work = paused ? null : dayWorkLine(day);
  return (
    <header className="tablet:pt-10 pt-6 pb-6">
      <div className="tablet:flex-row tablet:items-baseline tablet:justify-between flex flex-col gap-1">
        <h1 className="rd-title-1">Today</h1>
        <p className="rd-headline text-rd-ink-3 font-medium">
          {formatToday(now)}
        </p>
      </div>
      {paused && <p className="rd-footnote text-rd-ink-2 mt-2">{paused}</p>}
      {work && (
        <p className="rd-footnote text-rd-ink-2 tablet:mt-1 mt-2 text-pretty">
          {work}{" "}
          <Link
            to="/method"
            // A link inside a sentence is underlined, not told apart by colour alone (axe).
            className="text-rd-accent rd-focus rounded whitespace-nowrap underline decoration-1 underline-offset-2"
          >
            How it checks them
          </Link>
        </p>
      )}
    </header>
  );
};

const HomeSkeleton = () => (
  <>
    <section className="tablet:grid-cols-5 tablet:gap-4 grid gap-6">
      <div className="tablet:col-span-3 tablet:pr-12 flex flex-col justify-center">
        <SkeletonLines lines={1} last="30%" className="rd-label" />
        <SkeletonLines lines={2} className="rd-sheet-title mt-3" />
        <SkeletonLines lines={3} className="rd-body mt-3" />
      </div>
      <SkeletonTile className="tablet:order-none tablet:col-span-2 tablet:h-72 desktop:h-[22rem] -order-1 h-56" />
    </section>
    <section className="tablet:grid-cols-2 mt-14 grid gap-x-4 gap-y-12">
      <SkeletonTile className="h-40" />
      <SkeletonTile className="h-40" />
    </section>
  </>
);

const HomeBody = ({ home }: { home: HomeView }) => {
  const [lead, ...beside] = home.top;
  if (!lead) {
    return (
      <p className="rd-body text-rd-ink-2 py-16">
        No stories yet. They appear here as the ledger records them.
      </p>
    );
  }
  return (
    <>
      <LeadStory card={lead} />
      {beside.length > 0 && (
        <section
          aria-label="Top stories"
          className="tablet:grid-cols-2 tablet:gap-x-6 mt-14 grid gap-y-10"
        >
          {beside.map((card) => (
            <StoryCardView key={card.id} card={card} />
          ))}
        </section>
      )}
      {home.disputes.length > 0 && (
        <section className="mt-20">
          <h2 className="rd-title-2 mb-4">Where accounts differ</h2>
          <div className="tablet:grid-cols-2 grid gap-x-4 gap-y-10">
            {home.disputes.map((item) => (
              <DisputeCard key={item.storyId} item={item} />
            ))}
          </div>
        </section>
      )}
      {home.more.length > 0 && (
        <section className="mt-20">
          <h2 className="rd-title-2 mb-4">More stories</h2>
          <MoreStories cards={home.more} />
        </section>
      )}
      <div className="desktop:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] mt-20 grid gap-16">
        <section>
          <h2 className="rd-title-2 mb-4">Latest</h2>
          <Feed
            // A fresh draw of the page starts its feed afresh.
            key={`${home.feedNext.at}${home.feedNext.id}`}
            groups={home.feed}
            next={home.feedNext}
            scope={{}}
          />
        </section>
        <section>
          <h2 className="rd-title-2 mb-4">Coming up</h2>
          <ComingUp items={home.upcoming} />
        </section>
      </div>
    </>
  );
};

/** Today (product.md §3.2): the lead, four cards, more stories, latest and coming up. */
export const HomePage = () => {
  useVisit("/", "Today");
  const query = useHomeView();
  return (
    <div className="rd-page pb-24">
      <TodayHeader day={query.data?.day ?? null} />
      <ViewState
        query={query}
        what="day’s stories"
        skeleton={<HomeSkeleton />}
        notFound={{ title: "Not found", sentence: "There is no page here." }}
      >
        {(home) => (
          <>
            <PageUpdates
              scope={{}}
              since={home.now}
              queryKey={orpc.reader.home.key()}
            />
            <HomeBody home={home} />
          </>
        )}
      </ViewState>
    </div>
  );
};
