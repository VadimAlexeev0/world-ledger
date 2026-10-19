import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowUpIcon, SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";

import { ActiveFilter } from "@/components/chips";
import EmptyState from "@/components/empty-state";
import EventCard from "@/components/event-card";
import { Page, PageHeader } from "@/components/page";
import { ListSkeleton } from "@/components/skeletons";
import { TrustBadge, TrustDot, trustLabelText } from "@/components/trust-badge";
import type { StreamFilters, TrustLabel } from "@/lib/api-types";
import {
  countryName,
  formatClock,
  formatDayHeading,
  formatEventTime,
  oneOf,
  plural,
} from "@/lib/format";
import {
  blocName,
  blocOrder,
  trustLabelMeanings,
  trustLabelNames,
  trustLabelOrder,
} from "@/lib/labels";
import { groupStream, parseLabelChange } from "@/lib/stream";
import type { StreamEntry } from "@/lib/stream";
import { onLedgerChange } from "@/lib/use-feed";
import { useIsAdmin } from "@/lib/use-is-admin";
import { useLedgerStatus } from "@/lib/use-ledger-status";
import { useFamilyName, useMeta } from "@/lib/use-meta";
import { useToday } from "@/lib/use-today";
import { orpc } from "@/utils/orpc";

const SCROLLED_PX = 320;
const COUNTRY_LENGTH = 2;

const searchSchema = z.object({
  family: z.string().optional(),
  country: z.string().length(COUNTRY_LENGTH).optional(),
  label: z
    .enum(Object.keys(trustLabelNames) as [TrustLabel, ...TrustLabel[]])
    .optional(),
  topic: z.string().optional(),
  entity: z.string().optional(),
});

type StreamSearch = z.infer<typeof searchSchema>;

const MAX_DEVELOPMENTS = 2;
const MAX_LABEL_CHANGES = 1;

const LabelChange = ({ headline }: { headline: string }) => {
  const { label, text } = parseLabelChange(headline);
  return (
    <li className="text-muted-foreground flex items-baseline gap-1.5 text-xs leading-snug">
      {label ? (
        <span
          className={cn(
            "smallcaps inline-flex shrink-0 items-center gap-1 text-[10px]",
            trustLabelText[label]
          )}
        >
          <TrustDot label={label} className="self-center" />
          Now {trustLabelNames[label].toLowerCase()}
        </span>
      ) : null}
      <span className="min-w-0">{text}</span>
    </li>
  );
};

const More = ({ count, noun }: { count: number; noun: string }) =>
  count > 0 ? (
    <li className="text-muted-foreground text-xs">
      +{count} more {noun}
      {count === 1 ? "" : "s"}
    </li>
  ) : null;

const entryKind = (entry: StreamEntry): string => {
  if (entry.created) {
    return "New event";
  }
  return entry.developments.length > 0 ? "Update" : "Label change";
};

const StreamEntryItem = ({ entry }: { entry: StreamEntry }) => {
  const kind = entryKind(entry);
  // A new event's founding update restates its headline; only later developments say what changed.
  const developments = entry.developments.filter((d) => d.kind !== "created");
  return (
    <li className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 py-5 sm:grid-cols-[4rem_minmax(0,1fr)]">
      <div className="pt-0.5">
        <time
          dateTime={entry.latestAt.toISOString()}
          className="text-muted-foreground block font-mono text-[11px] tabular-nums"
        >
          {formatClock(entry.latestAt)}
        </time>
        <span
          className={cn(
            "smallcaps mt-1 block text-[9px] leading-tight",
            entry.created ? "text-press" : "text-muted-foreground"
          )}
        >
          {kind}
        </span>
      </div>
      <EventCard event={entry.event}>
        {developments.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {developments.slice(0, MAX_DEVELOPMENTS).map((d) => (
              <li
                key={d.id}
                className="border-foreground/25 border-l-2 pl-2.5 text-[15px] leading-snug text-pretty"
              >
                {d.headline}
              </li>
            ))}
            <More
              count={developments.length - MAX_DEVELOPMENTS}
              noun="development"
            />
          </ul>
        ) : null}
        {entry.labelChanges.length > 0 ? (
          <ul className="mt-2 space-y-1">
            {entry.labelChanges.slice(0, MAX_LABEL_CHANGES).map((c) => (
              <LabelChange key={c.id} headline={c.headline} />
            ))}
          </ul>
        ) : null}
      </EventCard>
    </li>
  );
};

const RAIL_TOPICS = 8;
const COMING_UP_SHOWN = 4;
const railHeading = "smallcaps border-rule mb-3 border-b pb-1 text-[10px]";

/** What is due: happenings reported as planned or expected and not yet under way, soonest first. */
const ComingUp = ({
  filters,
  className,
}: {
  filters: StreamFilters;
  className?: string;
}) => {
  const { data } = useQuery(
    orpc.ledger.comingUp.queryOptions({ input: filters })
  );
  const [all, setAll] = useState(false);
  if (!data || data.length === 0) {
    return null;
  }
  const shown = all ? data : data.slice(0, COMING_UP_SHOWN);
  return (
    <section aria-label="Coming up" className={className}>
      <h2 className={railHeading}>Coming up</h2>
      <ol className="space-y-2.5">
        {shown.map((event) => (
          <li key={event.id} className="leading-snug">
            <time
              dateTime={event.timeStart.toISOString()}
              className="text-muted-foreground block font-mono text-[11px]"
            >
              {formatEventTime(event.timeStart, event.timePrecision)}
            </time>
            <Link
              to="/events/$id"
              params={{ id: event.id }}
              className="font-display text-[15px] text-pretty hover:underline"
            >
              {event.title}
            </Link>
          </li>
        ))}
      </ol>
      {data.length > shown.length ? (
        <button
          type="button"
          onClick={() => setAll(true)}
          className="text-muted-foreground hover:text-foreground mt-3 text-xs underline underline-offset-2"
        >
          Show {data.length - shown.length} more
        </button>
      ) : null}
    </section>
  );
};

/** Orientation beside the stream: what is due, the subjects moving now, and what the labels mean. */
const StreamRail = ({ filters }: { filters: StreamFilters }) => {
  const { data: topics } = useQuery(orpc.ledger.topics.queryOptions());
  const heading = railHeading;
  return (
    <aside
      aria-label="Orientation"
      className="hidden space-y-8 lg:sticky lg:top-20 lg:block lg:self-start"
    >
      <ComingUp filters={filters} />
      {topics && topics.length > 0 ? (
        <div>
          <h2 className={heading}>Topics in motion</h2>
          <ul className="space-y-2">
            {topics.slice(0, RAIL_TOPICS).map((topic) => (
              <li
                key={topic.id}
                className="flex items-baseline justify-between gap-3 leading-snug"
              >
                <Link
                  to="/topics/$slug"
                  params={{ slug: topic.slug }}
                  className="font-display text-[15px] hover:underline"
                >
                  {topic.name}
                </Link>
                <span
                  className="text-muted-foreground font-mono text-[11px] tabular-nums"
                  title={plural(topic.events, "event")}
                >
                  {topic.events}
                </span>
              </li>
            ))}
          </ul>
          <Link
            to="/topics"
            className="text-muted-foreground hover:text-foreground mt-3 inline-block text-xs underline underline-offset-2"
          >
            All topics
          </Link>
        </div>
      ) : null}
      <div>
        <h2 className={heading}>Reading the labels</h2>
        <dl className="space-y-2.5">
          {trustLabelOrder.map((label) => (
            <div key={label}>
              <dt>
                <TrustBadge label={label} />
              </dt>
              <dd className="text-muted-foreground mt-1 text-xs leading-snug">
                {trustLabelMeanings[label]}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-muted-foreground mt-3 text-xs leading-snug">
          The squares show which blocs have reported a story:{" "}
          {blocOrder.map(blocName).join(", ")}.
        </p>
      </div>
    </aside>
  );
};

/** The day's most significant developing events, ahead of the full chronology. */
const Briefing = () => {
  const { data } = useQuery(orpc.ledger.briefing.queryOptions());
  if (!data || data.length === 0) {
    return null;
  }
  const [lead, ...rest] = data;
  const leadLatest =
    lead?.latest && lead.latest.kind !== "created" ? lead.latest : null;
  return (
    <section aria-labelledby="briefing-title" className="mb-8">
      <h2
        id="briefing-title"
        className="smallcaps border-rule mb-4 border-b pb-1"
      >
        Top stories
      </h2>
      {lead ? (
        <EventCard
          event={lead.event}
          headingLevel="h3"
          size="lead"
          // The latest development says what is new; the summary only when there is none.
          showSummary={!leadLatest}
          className="border-b pb-5"
        >
          {leadLatest ? (
            <p className="border-press mt-2 border-l-2 pl-2.5 text-[15px] leading-snug">
              <span className="smallcaps text-press mr-1.5 text-[10px]">
                Latest
              </span>
              {leadLatest.kind === "assessment"
                ? parseLabelChange(leadLatest.headline).text
                : leadLatest.headline}
            </p>
          ) : null}
        </EventCard>
      ) : null}
      <ul className="grid gap-x-8 sm:grid-cols-2">
        {rest.map((item) => (
          <li key={item.event.id} className="border-b py-4">
            <EventCard event={item.event} size="compact">
              {item.latest && item.latest.kind !== "created" ? (
                <p className="text-muted-foreground mt-1 line-clamp-2 text-sm leading-snug">
                  {item.latest.kind === "assessment"
                    ? parseLabelChange(item.latest.headline).text
                    : item.latest.headline}
                </p>
              ) : null}
            </EventCard>
          </li>
        ))}
      </ul>
    </section>
  );
};

const EntityFilterName = ({ id }: { id: string }) => {
  const { data } = useQuery(orpc.ledger.entity.queryOptions({ input: { id } }));
  return <span>{data?.entity.name ?? "…"}</span>;
};

const NOT_LETTER = /[^A-Z]/gu;

/** Two-letter ISO input that applies once complete or cleared; remounted when the param changes. */
const CountryInput = ({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string | undefined;
  onChange: (country: string | undefined) => void;
}) => {
  const [draft, setDraft] = useState(value ?? "");
  return (
    <input
      id={id}
      value={draft}
      maxLength={COUNTRY_LENGTH}
      autoComplete="off"
      onChange={(event) => {
        const next = event.target.value
          .toUpperCase()
          .replaceAll(NOT_LETTER, "");
        setDraft(next);
        if (next.length === 0 || next.length === COUNTRY_LENGTH) {
          onChange(next || undefined);
        }
      }}
      className="border-input focus-visible:border-ring h-8 w-16 border bg-transparent px-2 font-mono text-xs uppercase outline-none"
    />
  );
};

const Filters = ({
  search,
  onChange,
}: {
  search: StreamSearch;
  onChange: (next: Partial<StreamSearch>) => void;
}) => {
  const id = useId();
  const { data: meta } = useMeta();
  const { data: topics } = useQuery(orpc.ledger.topics.queryOptions());

  const field = "flex flex-col gap-1";
  const label = "smallcaps text-[10px] text-muted-foreground";

  return (
    <form
      id={id}
      aria-label="Filters"
      className="bg-muted/40 mb-4 flex flex-wrap items-end gap-3 border p-3"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className={field}>
        <label htmlFor={`${id}-family`} className={label}>
          Family
        </label>
        <NativeSelect
          id={`${id}-family`}
          value={search.family ?? ""}
          onChange={(event) =>
            onChange({ family: event.target.value || undefined })
          }
          className="w-40"
        >
          <option value="">All</option>
          {meta?.families.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className={field}>
        <label htmlFor={`${id}-label`} className={label}>
          Trust
        </label>
        <NativeSelect
          id={`${id}-label`}
          value={search.label ?? ""}
          onChange={(event) =>
            onChange({ label: oneOf(trustLabelOrder, event.target.value) })
          }
          className="w-36"
        >
          <option value="">Any</option>
          {trustLabelOrder.map((l) => (
            <option key={l} value={l}>
              {trustLabelNames[l]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className={field}>
        <label htmlFor={`${id}-topic`} className={label}>
          Topic
        </label>
        <NativeSelect
          id={`${id}-topic`}
          value={search.topic ?? ""}
          onChange={(event) =>
            onChange({ topic: event.target.value || undefined })
          }
          className="w-44"
        >
          <option value="">All</option>
          {topics?.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className={field}>
        <label htmlFor={`${id}-country`} className={label}>
          Country
        </label>
        <CountryInput
          key={search.country ?? ""}
          id={`${id}-country`}
          value={search.country}
          onChange={(country) => onChange({ country })}
        />
      </div>
    </form>
  );
};

/** Active filters as removable chips, and the toggle that opens the full set. */
const FilterBar = ({
  search,
  onChange,
}: {
  search: StreamSearch;
  onChange: (next: Partial<StreamSearch>) => void;
}) => {
  const active = Object.values(search).some(Boolean);
  const [open, setOpen] = useState(false);
  const { data: topics } = useQuery(orpc.ledger.topics.queryOptions());
  const family = useFamilyName(search.family ?? "");
  const topicName = topics?.find((t) => t.id === search.topic)?.name;
  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant={open ? "secondary" : "outline"}
          size="sm"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <SlidersHorizontalIcon aria-hidden="true" />
          Filter
        </Button>
        {search.family ? (
          <ActiveFilter
            label="Family"
            value={family}
            onRemove={() => onChange({ family: undefined })}
          />
        ) : null}
        {search.label ? (
          <ActiveFilter
            label="Trust"
            value={trustLabelNames[search.label]}
            onRemove={() => onChange({ label: undefined })}
          />
        ) : null}
        {search.topic ? (
          <ActiveFilter
            label="Topic"
            value={topicName ?? "…"}
            onRemove={() => onChange({ topic: undefined })}
          />
        ) : null}
        {search.country ? (
          <ActiveFilter
            label="Country"
            value={countryName(search.country)}
            onRemove={() => onChange({ country: undefined })}
          />
        ) : null}
        {search.entity ? (
          <ActiveFilter
            label="Entity"
            value={<EntityFilterName id={search.entity} />}
            onRemove={() => onChange({ entity: undefined })}
          />
        ) : null}
        {active ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              onChange({
                family: undefined,
                label: undefined,
                topic: undefined,
                country: undefined,
                entity: undefined,
              })
            }
          >
            Clear
          </Button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-3">
          <Filters search={search} onChange={onChange} />
        </div>
      ) : null}
    </div>
  );
};

// Why the stream is empty, and what would fill it.
const EmptyStream = ({
  filtered,
  onClear,
}: {
  filtered: boolean;
  onClear: () => void;
}) => {
  const isAdmin = useIsAdmin();
  const status = useLedgerStatus();
  if (filtered) {
    return (
      <EmptyState
        title="No updates match these filters"
        action={
          <Button variant="outline" size="sm" onClick={onClear}>
            Clear filters
          </Button>
        }
      />
    );
  }
  if (status.data?.live === false) {
    return (
      <EmptyState
        title="Nothing has been processed yet"
        description={
          isAdmin ? (
            <>
              Live processing is off. Turn it on in{" "}
              <Link to="/admin">Admin · Overview</Link>; the first events appear
              within minutes.
            </>
          ) : (
            "Processing is paused. Events appear here once it resumes."
          )
        }
      />
    );
  }
  return (
    <EmptyState
      title="No updates yet"
      description="Reports are being read now; the first events appear within minutes."
    />
  );
};

const StreamPage = () => {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const today = useToday();
  const sentinel = useRef<HTMLDivElement>(null);

  const filters: StreamFilters = {
    family: search.family,
    country: search.country,
    label: search.label,
    topicId: search.topic,
    entityId: search.entity,
  };
  const stream = useInfiniteQuery(
    orpc.ledger.stream.infiniteOptions({
      input: (cursor: string | null) => ({ cursor, ...filters }),
      initialPageParam: null,
      getNextPageParam: (last) => last.nextCursor,
    })
  );

  useEffect(
    () =>
      onLedgerChange(() => {
        if (window.scrollY > SCROLLED_PX) {
          setPending(true);
        } else {
          queryClient.invalidateQueries({ queryKey: orpc.ledger.stream.key() });
        }
      }),
    [queryClient]
  );

  const { hasNextPage, isFetchingNextPage, fetchNextPage } = stream;
  useEffect(() => {
    const node = sentinel.current;
    if (!node) {
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (
        entries.some((e) => e.isIntersecting) &&
        hasNextPage &&
        !isFetchingNextPage
      ) {
        fetchNextPage();
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const showNew = () => {
    setPending(false);
    window.scrollTo({ top: 0, behavior: "smooth" });
    queryClient.invalidateQueries({ queryKey: orpc.ledger.stream.key() });
  };

  const items = stream.data?.pages.flatMap((page) => page.items) ?? [];
  const days = groupStream(items);
  const filtered = Object.values(search).some(Boolean);

  return (
    <Page>
      <PageHeader
        kicker={formatDayHeading(today)}
        title="Stream"
        actions={
          <Link
            to="/method"
            className="text-muted-foreground hover:text-foreground text-xs underline-offset-2 hover:underline"
          >
            How to read World Ledger
          </Link>
        }
      />
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_15rem]">
        <div className="min-w-0">
          {filtered ? null : <Briefing />}
          <ComingUp filters={filters} className="mb-8 lg:hidden" />
          <FilterBar
            search={search}
            onChange={(next) =>
              navigate({
                search: (prev) => ({ ...prev, ...next }),
                replace: true,
              })
            }
          />
          {pending ? (
            <div className="pointer-events-none sticky top-[calc(var(--header-h)+0.75rem)] z-30 flex justify-center">
              <Button
                size="sm"
                onClick={showNew}
                className="pointer-events-auto shadow-md"
              >
                <ArrowUpIcon aria-hidden="true" />
                New updates
              </Button>
            </div>
          ) : null}
          {stream.isPending ? <ListSkeleton rows={6} /> : null}
          {stream.isError ? <EmptyState title="Stream unavailable" /> : null}
          {stream.isSuccess && items.length === 0 ? (
            <EmptyStream
              filtered={filtered}
              onClear={() => navigate({ search: {}, replace: true })}
            />
          ) : null}
          {days.map((day) => (
            <section
              key={day.key}
              aria-label={formatDayHeading(day.date)}
              className="mt-4"
            >
              <h2 className="smallcaps border-rule bg-background/95 sticky top-(--header-h) z-10 border-b py-1.5 text-[10px]">
                {formatDayHeading(day.date)}
              </h2>
              <ol className="divide-y">
                {day.entries.map((entry) => (
                  <StreamEntryItem
                    key={`${day.key}-${entry.event.id}`}
                    entry={entry}
                  />
                ))}
              </ol>
            </section>
          ))}
          <div ref={sentinel} className="h-px" />
          {stream.hasNextPage ? (
            <div className="mt-6 flex justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => fetchNextPage()}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage ? "Loading" : "Older updates"}
              </Button>
            </div>
          ) : null}
        </div>
        <StreamRail filters={filters} />
      </div>
    </Page>
  );
};

export const Route = createFileRoute("/_auth/")({
  validateSearch: searchSchema,
  component: StreamPage,
});
