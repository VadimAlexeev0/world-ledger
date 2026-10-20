import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";

import {
  ComingUp,
  Feed,
  LeadStory,
  MoreStories,
  StoryCardView,
} from "@/reader/cards";
import { reader } from "@/reader/data";
import { useVisit } from "@/reader/trail";

const today = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

const Home = () => {
  const home = useMemo(() => reader.home(), []);
  useVisit("/next", "Today");
  const [lead, ...beside] = home.top;
  return (
    <div className="mx-auto max-w-[70rem] px-6">
      <header className="flex items-baseline justify-between pt-12 pb-8">
        <h1 className="rd-display">Today</h1>
        <p className="rd-title-3 text-rd-ink-3 font-medium">
          {today.format(new Date(home.now))}
        </p>
      </header>

      {lead && <LeadStory card={lead} />}

      <section className="mt-16 grid grid-cols-2 gap-x-4 gap-y-14">
        {beside.map((card) => (
          <StoryCardView key={card.id} card={card} />
        ))}
      </section>

      {home.more.length > 0 && (
        <section className="mt-20">
          <h2 className="rd-title-2 mb-4">More stories</h2>
          <MoreStories cards={home.more} />
        </section>
      )}

      <div className="mt-20 grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-16">
        <section>
          <h2 className="rd-title-2 mb-4">Latest</h2>
          <Feed groups={home.feed} />
        </section>
        {home.upcoming.length > 0 && (
          <section>
            <h2 className="rd-title-2 mb-4">Coming up</h2>
            <ComingUp items={home.upcoming} />
          </section>
        )}
      </div>
    </div>
  );
};

export const Route = createFileRoute("/_auth/next/")({
  component: Home,
});
