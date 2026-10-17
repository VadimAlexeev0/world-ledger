import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { cn } from "@world-ledger/ui/lib/utils";
import { ArrowUpIcon } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { z } from "zod";

import { ActiveFilter } from "@/components/chips";
import EmptyState from "@/components/empty-state";
import EventCard from "@/components/event-card";
import { Page, PageHeader } from "@/components/page";
import { ListSkeleton } from "@/components/skeletons";
import type { StreamItem, TrustLabel } from "@/lib/api-types";
import {
  countryName,
  dayKey,
  formatClock,
  formatDayHeading,
} from "@/lib/format";
import {
  trustLabelNames,
  trustLabelOrder,
  updateKindNames,
} from "@/lib/labels";
import { onLedgerChange } from "@/lib/use-feed";
import { useMeta } from "@/lib/use-meta";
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

const groupByDay = (items: StreamItem[]) => {
  const groups: { key: string; date: Date; items: StreamItem[] }[] = [];
  for (const item of items) {
    const key = dayKey(item.update.createdAt);
    const last = groups.at(-1);
    if (last?.key === key) {
      last.items.push(item);
    } else {
      groups.push({ key, date: item.update.createdAt, items: [item] });
    }
  }
  return groups;
};

const StreamEntry = ({ item }: { item: StreamItem }) => (
  <li className="grid grid-cols-[3.25rem_minmax(0,1fr)] gap-x-3 py-4 sm:grid-cols-[4rem_minmax(0,1fr)]">
    <time
      dateTime={item.update.createdAt.toISOString()}
      className="text-muted-foreground pt-0.5 font-mono text-[11px] tabular-nums"
    >
      {formatClock(item.update.createdAt)}
    </time>
    <div className="min-w-0">
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span
          className={cn(
            "smallcaps text-[10px]",
            item.update.kind === "created"
              ? "text-press"
              : "text-muted-foreground"
          )}
        >
          {updateKindNames[item.update.kind]}
        </span>
        <span className="text-sm text-pretty">{item.update.headline}</span>
      </p>
      <EventCard
        event={item.event}
        className="border-border mt-2 border-l pl-3"
      />
    </div>
  </li>
);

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
      placeholder="ISO"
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
      className="border-input placeholder:text-muted-foreground focus-visible:border-ring h-8 w-16 border bg-transparent px-2 font-mono text-xs uppercase outline-none"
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
      aria-label="Filters"
      className="mb-2 flex flex-wrap items-end gap-3 border-b pb-3"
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
            onChange({
              label: (event.target.value || undefined) as
                | TrustLabel
                | undefined,
            })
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
      {search.entity ? (
        <ActiveFilter
          label="Entity"
          value={<EntityFilterName id={search.entity} />}
          onRemove={() => onChange({ entity: undefined })}
        />
      ) : null}
      {search.country ? (
        <ActiveFilter
          label="Country"
          value={countryName(search.country)}
          onRemove={() => onChange({ country: undefined })}
        />
      ) : null}
    </form>
  );
};

const StreamPage = () => {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const today = useToday();
  const sentinel = useRef<HTMLDivElement>(null);

  const stream = useInfiniteQuery(
    orpc.ledger.stream.infiniteOptions({
      input: (cursor: string | null) => ({
        cursor,
        family: search.family,
        country: search.country,
        label: search.label,
        topicId: search.topic,
        entityId: search.entity,
      }),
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
  const groups = groupByDay(items);

  return (
    <Page width="narrow">
      <PageHeader kicker={formatDayHeading(today)} title="Stream" />
      <Filters
        search={search}
        onChange={(next) =>
          navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })
        }
      />
      {pending ? (
        <div className="pointer-events-none sticky top-16 z-30 flex justify-center">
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
        <EmptyState title="No updates" />
      ) : null}
      {groups.map((group) => (
        <section
          key={group.key}
          aria-label={formatDayHeading(group.date)}
          className="mt-4"
        >
          <h2 className="smallcaps border-rule bg-background/95 sticky top-[3.25rem] z-10 border-b py-1.5 text-[10px]">
            {formatDayHeading(group.date)}
          </h2>
          <ol className="divide-y">
            {group.items.map((item) => (
              <StreamEntry key={item.update.id} item={item} />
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
    </Page>
  );
};

export const Route = createFileRoute("/_auth/")({
  validateSearch: searchSchema,
  component: StreamPage,
});
