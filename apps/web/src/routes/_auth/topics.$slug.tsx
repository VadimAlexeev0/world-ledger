import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";

import { EntityChip } from "@/components/chips";
import EmptyState, { ErrorState } from "@/components/empty-state";
import EventCard from "@/components/event-card";
import { MetaLine, Page, PageHeader, Section } from "@/components/page";
import { ArticleSkeleton } from "@/components/skeletons";
import type { EventCardData, TopicDetail, TopicLink } from "@/lib/api-types";
import { formatEventTime, plural } from "@/lib/format";
import { blocName, blocOrder, linkPhrase } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const LATEST = 4;
const DISPUTED = 5;

const monthFmt = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const yearFmt = new Intl.DateTimeFormat("en-GB", {
  year: "numeric",
  timeZone: "UTC",
});

/** Events by the month they happened in; ones dated only to a year sit under the year. */
const byPeriod = (events: EventCardData[]) => {
  const groups: { label: string; events: EventCardData[] }[] = [];
  for (const event of events) {
    const label =
      event.timePrecision === "year"
        ? yearFmt.format(event.timeStart)
        : monthFmt.format(event.timeStart);
    const group = groups.find((g) => g.label === label);
    if (group) {
      group.events.push(event);
    } else {
      groups.push({ label, events: [event] });
    }
  }
  return groups;
};

const LINKS_SHOWN = 2;

interface Story {
  roots: EventCardData[];
  parts: Map<string, EventCardData[]>;
  answers: Map<string, { link: TopicLink; other: EventCardData }[]>;
}

/**
 * The topic's events as one story: each part nested under the happening it belongs to, in the
 * order it happened, and each event with the events it answers (a response, a retaliation).
 */
const storyOf = (events: EventCardData[], links: TopicLink[]): Story => {
  const byId = new Map(events.map((e) => [e.id, e]));
  const parentOf = new Map<string, string>();
  for (const l of links) {
    if (
      l.type === "part_of" &&
      l.fromEventId !== l.toEventId &&
      byId.has(l.toEventId) &&
      !parentOf.has(l.fromEventId)
    ) {
      parentOf.set(l.fromEventId, l.toEventId);
    }
  }
  // A cycle of parts would hide its events: the link that closes it is dropped.
  for (const id of parentOf.keys()) {
    const seen = new Set([id]);
    let up = parentOf.get(id);
    while (up && !seen.has(up)) {
      seen.add(up);
      up = parentOf.get(up);
    }
    if (up === id) {
      parentOf.delete(id);
    }
  }
  const parts = new Map<string, EventCardData[]>();
  for (const event of events.toReversed()) {
    const parent = parentOf.get(event.id);
    if (parent) {
      const list = parts.get(parent) ?? [];
      list.push(event);
      parts.set(parent, list);
    }
  }
  const answers = new Map<
    string,
    { link: TopicLink; other: EventCardData }[]
  >();
  for (const link of links) {
    const other = byId.get(link.toEventId);
    if (link.type !== "part_of" && other && link.fromEventId !== other.id) {
      const list = answers.get(link.fromEventId) ?? [];
      list.push({ link, other });
      answers.set(link.fromEventId, list);
    }
  }
  return {
    roots: events.filter((e) => !parentOf.has(e.id)),
    parts,
    answers,
  };
};

const marker =
  "bg-muted-foreground/50 border-background absolute top-4 -left-[1.2rem] size-2 border";

/** One event of the story, with how it answers others and the parts that make it up. */
const StoryItem = ({
  event,
  story,
}: {
  event: EventCardData;
  story: Story;
}) => {
  const parts = story.parts.get(event.id) ?? [];
  const answers = story.answers.get(event.id) ?? [];
  return (
    <li className="relative py-2.5">
      <span aria-hidden="true" className={marker} />
      <EventCard event={event} size="compact" />
      {answers.length > 0 ? (
        <ul className="text-muted-foreground mt-1 space-y-0.5 text-xs">
          {answers.slice(0, LINKS_SHOWN).map(({ link, other }) => (
            <li key={`${link.type}-${other.id}`}>
              <span className="smallcaps text-[10px]">
                {linkPhrase[link.type].outgoing}
              </span>{" "}
              <Link
                to="/events/$id"
                params={{ id: other.id }}
                className="underline-offset-2 hover:underline"
              >
                {other.title}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {parts.length > 0 ? (
        <ol
          aria-label={`Parts of ${event.title}`}
          className="border-border mt-1 ml-1 border-l border-dashed pl-4"
        >
          {parts.map((part) => (
            <StoryItem key={part.id} event={part} story={story} />
          ))}
        </ol>
      ) : null}
    </li>
  );
};

/** How many of the topic's events each bloc's outlets reported. */
const BlocCoverage = ({ events }: { events: EventCardData[] }) => {
  const counts = blocOrder.map((bloc) => ({
    bloc,
    n: events.filter((e) => e.blocs.includes(bloc)).length,
  }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  return (
    <ul className="space-y-1">
      {counts.map(({ bloc, n }) => (
        <li
          key={bloc}
          className="grid grid-cols-[7rem_minmax(0,1fr)_2rem] items-center gap-2 text-xs"
        >
          <span className={n === 0 ? "text-muted-foreground" : undefined}>
            {blocName(bloc)}
          </span>
          <span className="bg-muted h-1.5">
            <span
              className="bg-foreground/60 block h-full"
              style={{ width: `${(n / max) * 100}%` }}
            />
          </span>
          <span className="text-muted-foreground text-right font-mono tabular-nums">
            {n}
          </span>
        </li>
      ))}
    </ul>
  );
};

const TopicView = ({ detail }: { detail: TopicDetail }) => {
  const { events } = detail;
  const story = storyOf(events, detail.links);
  const latest = events
    .filter((e) => e.lastMaterialAt)
    .toSorted(
      (a, b) =>
        (b.lastMaterialAt?.getTime() ?? 0) - (a.lastMaterialAt?.getTime() ?? 0)
    )
    .slice(0, LATEST);
  const disputed = events
    .filter((e) => (e.trustSummary?.contested ?? 0) > 0)
    .toSorted(
      (a, b) =>
        (b.trustSummary?.contested ?? 0) - (a.trustSummary?.contested ?? 0)
    )
    .slice(0, DISPUTED);
  const blocs = new Set(events.flatMap((e) => e.blocs));
  const first = events.at(-1);
  const [last] = events;
  const sideHeading = "smallcaps border-rule mb-3 border-b pb-1 text-[10px]";
  return (
    <Page width="wide">
      <PageHeader
        kicker="Topic"
        title={detail.topic.name}
        actions={
          <Button
            variant="outline"
            size="sm"
            render={<Link to="/" search={{ topic: detail.topic.id }} />}
          >
            Follow in stream
          </Button>
        }
        meta={
          <MetaLine
            items={[
              plural(events.length, "event"),
              first && last
                ? `${formatEventTime(first.timeStart, first.timePrecision)} to ${formatEventTime(last.timeStart, last.timePrecision)}`
                : null,
              `reported from ${plural(blocs.size, "bloc")}`,
            ]}
          />
        }
      />
      {events.length === 0 ? <EmptyState title="No events yet" /> : null}
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          {latest.length > 0 ? (
            <Section title="Latest developments" className="mt-0">
              <ul className="divide-y">
                {latest.map((event, index) => (
                  <li key={event.id} className="py-4 first:pt-0">
                    <EventCard event={event} showSummary={index === 0} />
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}
          <Section
            title="Timeline"
            description="Each happening with the parts that make it up, and what it answers."
          >
            <ol className="space-y-6">
              {byPeriod(story.roots).map((period) => (
                <li key={period.label}>
                  <h3 className="font-display bg-background/95 sticky top-(--header-h) z-10 py-1 text-base font-semibold">
                    {period.label}
                  </h3>
                  <ol className="border-border ml-1 border-l pl-4">
                    {period.events.map((event) => (
                      <StoryItem key={event.id} event={event} story={story} />
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
          </Section>
        </div>
        <aside className="space-y-8" aria-label="Topic overview">
          {detail.entities.length > 0 ? (
            <div>
              <h2 className={sideHeading}>Key parties and places</h2>
              <div className="flex flex-wrap gap-1.5">
                {detail.entities.map((e) => (
                  <EntityChip key={e.id} id={e.id} name={e.name} />
                ))}
              </div>
            </div>
          ) : null}
          {events.length > 0 ? (
            <div>
              <h2 className={sideHeading}>Who covers it</h2>
              <p className="text-muted-foreground mb-2 text-xs">
                Events reported by each bloc&apos;s outlets.
              </p>
              <BlocCoverage events={events} />
            </div>
          ) : null}
          {disputed.length > 0 ? (
            <div>
              <h2 className={sideHeading}>Where accounts differ</h2>
              <ul className="divide-y">
                {disputed.map((event) => (
                  <li key={event.id} className="py-2.5 first:pt-0">
                    <Link
                      to="/events/$id"
                      params={{ id: event.id }}
                      className="font-display text-[15px] leading-snug hover:underline"
                    >
                      {event.title}
                    </Link>
                    <p className="text-trust-contested mt-0.5 text-xs">
                      {plural(
                        event.trustSummary?.contested ?? 0,
                        "disputed claim"
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </Page>
  );
};

const TopicPage = () => {
  const { slug } = Route.useParams();
  const query = useQuery(orpc.ledger.topic.queryOptions({ input: { slug } }));
  if (query.isError) {
    return (
      <Page>
        <ErrorState error={query.error} name="Topic" />
      </Page>
    );
  }
  if (query.isPending) {
    return <ArticleSkeleton width="wide" />;
  }
  return <TopicView key={slug} detail={query.data} />;
};

export const Route = createFileRoute("/_auth/topics/$slug")({
  component: TopicPage,
});
