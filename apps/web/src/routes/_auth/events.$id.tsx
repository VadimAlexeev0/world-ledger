import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  Navigate,
  createFileRoute,
  useNavigate,
} from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { Textarea } from "@world-ledger/ui/components/textarea";
import { cn } from "@world-ledger/ui/lib/utils";
import { ScissorsIcon } from "lucide-react";
import { Fragment, useId, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { EntityChip, TopicChip } from "@/components/chips";
import ClaimList, {
  CompetingPairs,
  claimAnchor,
} from "@/components/claim-list";
import EmptyState, { ErrorState } from "@/components/empty-state";
import EventCard, { ImpactMark } from "@/components/event-card";
import Field from "@/components/field";
import MarkerNotices from "@/components/marker-notice";
import { MetaLine, Mono, Page, PageHeader, Section } from "@/components/page";
import { ArticleSkeleton } from "@/components/skeletons";
import type { AssertionRow, EventDetail } from "@/lib/api-types";
import {
  countryName,
  formatEventTime,
  formatStamp,
  humanize,
  isRecord,
} from "@/lib/format";
import {
  linkPhrase,
  roleNames,
  roleOrder,
  updateKindNames,
} from "@/lib/labels";
import { useIsAdmin } from "@/lib/use-is-admin";
import { useFamilyName } from "@/lib/use-meta";
import { orpc } from "@/utils/orpc";

const Understanding = ({
  detail,
  numbers,
  onRef,
}: {
  detail: EventDetail;
  numbers: Map<string, number>;
  onRef: (claimId: string) => void;
}) => {
  const { understanding } = detail.event;
  if (!understanding || understanding.statements.length === 0) {
    return <EmptyState title="No understanding yet" />;
  }
  return (
    <div className="space-y-6">
      <div className="font-display space-y-3 text-[17px] leading-relaxed">
        {understanding.statements.map((statement) => (
          <p key={statement.text}>
            {statement.text}
            {statement.claimIds.map((claimId) => (
              <sup key={claimId} className="ml-0.5 font-mono text-[10px]">
                <a
                  href={`#${claimAnchor(claimId)}`}
                  onClick={() => onRef(claimId)}
                  className="text-press underline-offset-2 hover:underline"
                  aria-label={`Claim ${numbers.get(claimId) ?? ""}`}
                >
                  [{numbers.get(claimId) ?? "?"}]
                </a>
              </sup>
            ))}
          </p>
        ))}
      </div>
      {understanding.openQuestions.length > 0 ? (
        <div>
          <h3 className="smallcaps text-muted-foreground mb-2 text-[10px]">
            Open questions
          </h3>
          <ul className="marker:text-press list-['?_'] space-y-1 pl-4 text-sm marker:font-mono">
            {understanding.openQuestions.map((q) => (
              <li key={q}>{q}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {understanding.analysis ? (
        <div className="border-press border-l-2 pl-4">
          <h3 className="smallcaps text-press mb-1 text-[10px]">Analysis</h3>
          <p className="font-display text-[15px] leading-relaxed italic">
            {understanding.analysis}
          </p>
        </div>
      ) : null}
    </div>
  );
};

const LinkedEvents = ({ detail }: { detail: EventDetail }) => {
  const own = new Set([detail.event.id, ...detail.merged.map((m) => m.id)]);
  const cards = new Map(detail.linkedEvents.map((e) => [e.id, e]));
  const rows = detail.links.flatMap((link) => {
    const outgoing = own.has(link.fromEventId);
    const other = cards.get(outgoing ? link.toEventId : link.fromEventId);
    return other ? [{ link, outgoing, other }] : [];
  });
  if (rows.length === 0) {
    return <EmptyState title="No linked events" />;
  }
  return (
    <ul className="divide-y">
      {rows.map(({ link, outgoing, other }) => (
        <li key={link.id} className="py-3">
          <p className="mb-1 flex flex-wrap items-baseline gap-x-2">
            <span className="smallcaps text-[10px]">
              {linkPhrase[link.type][outgoing ? "outgoing" : "incoming"]}
            </span>
            <Mono>{link.confidence} confidence</Mono>
          </p>
          <EventCard event={other} />
          <p className="text-muted-foreground mt-1.5 text-xs">
            {link.rationale}
          </p>
        </li>
      ))}
    </ul>
  );
};

const History = ({ updates }: { updates: EventDetail["updates"] }) => (
  <ol className="border-border relative space-y-3 border-l pl-4">
    {updates.map((update) => (
      <li key={update.id} className="relative">
        <span
          aria-hidden="true"
          className={cn(
            "border-background absolute top-1.5 -left-[1.3rem] size-2 border",
            update.material ? "bg-press" : "bg-muted-foreground/40"
          )}
        />
        <div className="flex flex-wrap items-baseline gap-x-2">
          <time
            dateTime={update.createdAt.toISOString()}
            className="text-muted-foreground font-mono text-[11px]"
          >
            {formatStamp(update.createdAt)}
          </time>
          <span className="smallcaps text-muted-foreground text-[10px]">
            {updateKindNames[update.kind]}
          </span>
        </div>
        <p
          className={cn("text-sm", !update.material && "text-muted-foreground")}
        >
          {update.headline}
        </p>
      </li>
    ))}
  </ol>
);

const FactRow = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <div className="flex items-baseline justify-between gap-3 border-b border-dashed py-1.5 last:border-0">
    <dt className="smallcaps text-muted-foreground text-[10px]">{label}</dt>
    <dd className="text-right font-mono text-[11px]">{children}</dd>
  </div>
);

const SplitPanel = ({
  eventId,
  selected,
  total,
  onCancel,
}: {
  eventId: string;
  selected: Set<string>;
  total: number;
  onCancel: () => void;
}) => {
  const id = useId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [note, setNote] = useState("");
  const split = useMutation(
    orpc.admin.corrections.splitEvent.mutationOptions({
      onSuccess: async (result) => {
        await queryClient.invalidateQueries({ queryKey: orpc.ledger.key() });
        toast.success("Event split");
        onCancel();
        if (isRecord(result) && typeof result.eventId === "string") {
          navigate({ to: "/events/$id", params: { id: result.eventId } });
        }
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const valid =
    selected.size > 0 &&
    selected.size < total &&
    title.trim() &&
    summary.trim();
  return (
    <form
      className="border-foreground/40 bg-muted/40 mb-4 space-y-3 border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (valid) {
          split.mutate({
            eventId,
            claimIds: [...selected],
            title: title.trim(),
            summary: summary.trim(),
            note: note.trim() || null,
          });
        }
      }}
    >
      <p className="smallcaps text-[10px]">
        Split · {selected.size} of {total} claims selected
      </p>
      <Field label="New title" htmlFor={`${id}-title`}>
        <Input
          id={`${id}-title`}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />
      </Field>
      <Field label="New summary" htmlFor={`${id}-summary`}>
        <Textarea
          id={`${id}-summary`}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          required
        />
      </Field>
      <Field label="Note" htmlFor={`${id}-note`}>
        <Input
          id={`${id}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!valid || split.isPending}>
          {split.isPending ? "Splitting" : "Split into new event"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
};

const toggle = (set: Set<string>, id: string) => {
  const next = new Set(set);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
};

const EventView = ({ detail }: { detail: EventDetail }) => {
  const { event } = detail;
  const isAdmin = useIsAdmin();
  const family = useFamilyName(event.family);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [splitting, setSplitting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const numbers = new Map(detail.claims.map((c, index) => [c.id, index + 1]));
  const assertions = new Map<string, AssertionRow[]>();
  for (const a of detail.assertions) {
    assertions.set(a.claimId, [...(assertions.get(a.claimId) ?? []), a]);
  }
  const place = [event.placeName, countryName(event.country)]
    .filter(Boolean)
    .join(", ");

  return (
    <Page width="wide">
      <PageHeader
        kicker={
          <span className="inline-flex flex-wrap gap-x-2">
            <Link
              to="/"
              search={{ family: event.family }}
              className="hover:text-foreground"
            >
              {family}
            </Link>
            <span aria-hidden="true">·</span>
            <span>{humanize(event.type.split(".").at(-1) ?? event.type)}</span>
          </span>
        }
        title={event.title}
        actions={
          isAdmin && detail.claims.length > 1 ? (
            <Button
              variant={splitting ? "secondary" : "outline"}
              size="sm"
              aria-pressed={splitting}
              onClick={() => {
                setSplitting((s) => !s);
                setSelected(new Set());
              }}
            >
              <ScissorsIcon aria-hidden="true" />
              Split
            </Button>
          ) : null
        }
        meta={
          <MetaLine
            items={[
              <time key="t" dateTime={event.timeStart.toISOString()}>
                {formatEventTime(event.timeStart, event.timePrecision)}
              </time>,
              place,
              <ImpactMark key="i" impact={event.impact} />,
            ]}
          />
        }
      />
      <MarkerNotices markers={detail.markers} claimNumbers={numbers} />
      <div className="mt-6 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          <p className="font-display text-muted-foreground text-xl leading-relaxed text-pretty">
            {event.summary}
          </p>
          <Section title="Current understanding">
            <Understanding
              detail={detail}
              numbers={numbers}
              onRef={(claimId) => setExpanded((s) => new Set(s).add(claimId))}
            />
          </Section>
          {detail.relations.some((r) => r.kind !== "refines") ? (
            <Section title="Competing claims">
              <CompetingPairs
                claims={detail.claims}
                relations={detail.relations}
                numbers={numbers}
              />
            </Section>
          ) : null}
          <Section title={`Claims · ${detail.claims.length}`} id="claims">
            {splitting ? (
              <SplitPanel
                eventId={event.id}
                selected={selected}
                total={detail.claims.length}
                onCancel={() => {
                  setSplitting(false);
                  setSelected(new Set());
                }}
              />
            ) : null}
            {detail.claims.length === 0 ? (
              <EmptyState title="No claims yet" />
            ) : (
              <ClaimList
                claims={detail.claims}
                assertions={assertions}
                relations={detail.relations}
                numbers={numbers}
                expanded={expanded}
                onToggle={(id) => setExpanded((s) => toggle(s, id))}
                selection={
                  splitting
                    ? {
                        selected,
                        onToggle: (id) => setSelected((s) => toggle(s, id)),
                      }
                    : undefined
                }
              />
            )}
          </Section>
          <Section title="Linked events">
            <LinkedEvents detail={detail} />
          </Section>
        </div>
        <aside
          className="space-y-8 lg:sticky lg:top-20 lg:self-start"
          aria-label="Event facts"
        >
          <dl>
            <FactRow label="Time">
              {formatEventTime(event.timeStart, event.timePrecision)}
            </FactRow>
            {event.timeEnd ? (
              <FactRow label="Until">
                {formatEventTime(event.timeEnd, event.timePrecision)}
              </FactRow>
            ) : null}
            <FactRow label="Precision">{event.timePrecision}</FactRow>
            {place ? <FactRow label="Place">{place}</FactRow> : null}
            {event.region ? (
              <FactRow label="Region">{event.region}</FactRow>
            ) : null}
            <FactRow label="Impact">{event.impact}</FactRow>
            <FactRow label="Boundary">
              {event.boundaryConfidence} confidence
            </FactRow>
            <FactRow label="Documents">{event.documentCount}</FactRow>
            <FactRow label="Origins">{event.originGroupCount}</FactRow>
            <FactRow label="ID">{event.id}</FactRow>
          </dl>
          {detail.topics.length > 0 ? (
            <div>
              <h2 className="smallcaps border-rule mb-2 border-b pb-1 text-[10px]">
                Topics
              </h2>
              <div className="flex flex-wrap gap-1.5">
                {detail.topics.map((t) => (
                  <TopicChip key={t.id} slug={t.slug} name={t.name} />
                ))}
              </div>
            </div>
          ) : null}
          {detail.entities.length > 0 ? (
            <div>
              <h2 className="smallcaps border-rule mb-2 border-b pb-1 text-[10px]">
                Entities
              </h2>
              <dl className="space-y-2">
                {roleOrder.map((role) => {
                  // Merged-in events can name the same entity in the same role.
                  const list = [
                    ...new Map(
                      detail.entities
                        .filter((e) => e.role === role)
                        .map((e) => [e.id, e])
                    ).values(),
                  ];
                  if (list.length === 0) {
                    return null;
                  }
                  return (
                    <Fragment key={role}>
                      <dt className="text-muted-foreground font-mono text-[10px]">
                        {roleNames[role]}
                      </dt>
                      <dd className="flex flex-wrap gap-1.5">
                        {list.map((e) => (
                          <EntityChip key={e.id} id={e.id} name={e.name} />
                        ))}
                      </dd>
                    </Fragment>
                  );
                })}
              </dl>
            </div>
          ) : null}
          {detail.merged.length > 0 ? (
            <div>
              <h2 className="smallcaps border-rule mb-2 border-b pb-1 text-[10px]">
                Merged in
              </h2>
              <ul className="text-muted-foreground space-y-1 text-xs">
                {detail.merged.map((m) => (
                  <li key={m.id}>{m.title}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div>
            <h2 className="smallcaps border-rule mb-3 border-b pb-1 text-[10px]">
              History
            </h2>
            <History updates={detail.updates} />
          </div>
        </aside>
      </div>
    </Page>
  );
};

const EventPage = () => {
  const { id } = Route.useParams();
  const query = useQuery(orpc.ledger.event.queryOptions({ input: { id } }));
  if (query.isPending) {
    return <ArticleSkeleton width="wide" />;
  }
  if (query.isError) {
    return (
      <Page>
        <ErrorState error={query.error} name="Event" />
      </Page>
    );
  }
  if (query.data.event.mergedInto) {
    return (
      <Navigate
        to="/events/$id"
        params={{ id: query.data.event.mergedInto }}
        replace
      />
    );
  }
  return <EventView key={id} detail={query.data} />;
};

export const Route = createFileRoute("/_auth/events/$id")({
  component: EventPage,
});
