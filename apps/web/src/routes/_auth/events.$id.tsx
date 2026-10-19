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
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@world-ledger/ui/components/tooltip";
import { cn } from "@world-ledger/ui/lib/utils";
import { ScissorsIcon } from "lucide-react";
import { Fragment, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { EntityChip, TopicChip } from "@/components/chips";
import ClaimList, {
  ClaimParties,
  CompetingPairs,
  claimAnchor,
} from "@/components/claim-list";
import { BlocMap, WhoIsReporting } from "@/components/coverage";
import EmptyState, { ErrorState } from "@/components/empty-state";
import { ImpactMark } from "@/components/event-card";
import Field from "@/components/field";
import Figures from "@/components/figures";
import FoldedText from "@/components/folded-text";
import MarkerNotices from "@/components/marker-notice";
import { MetaLine, Page, PageHeader, Section } from "@/components/page";
import { ArticleSkeleton } from "@/components/skeletons";
import {
  ClaimBar,
  StandingMark,
  TrustBadge,
  TrustDot,
} from "@/components/trust-badge";
import type { AssertionRow, ClaimRow, EventDetail } from "@/lib/api-types";
import {
  countryName,
  dayKey,
  formatEventTime,
  formatRelative,
  formatStamp,
  isRecord,
  plural,
} from "@/lib/format";
import {
  blocName,
  linkPhrase,
  roleNames,
  roleOrder,
  sortBlocs,
  standingOf,
  standings,
  trustLabelNames,
  updateKindNames,
} from "@/lib/labels";
import type { Standing } from "@/lib/labels";
import { useIsAdmin } from "@/lib/use-is-admin";
import { useFamilyName, useTypeName } from "@/lib/use-meta";
import { orpc } from "@/utils/orpc";

/** A citation in the account: the claim's number and label, previewing the claim on hover or focus. */
const Citation = ({
  claim,
  number,
  assertions,
  onRef,
}: {
  claim: ClaimRow | undefined;
  number: number | undefined;
  assertions: AssertionRow[];
  onRef: () => void;
}) => {
  const label = claim?.trustLabel ?? null;
  const labelName = label ? trustLabelNames[label] : "not yet assessed";
  return (
    <sup className="ml-0.5 font-sans text-[10px]">
      <Tooltip>
        <TooltipTrigger
          render={
            <a
              href={claim ? `#${claimAnchor(claim.id)}` : undefined}
              onClick={onRef}
              aria-label={`Claim ${number ?? ""}, ${labelName}`}
              className="hover:bg-muted inline-flex items-center gap-0.5 px-0.5 tabular-nums"
            />
          }
        >
          {label ? <TrustDot label={label} /> : null}
          {number ?? "?"}
        </TooltipTrigger>
        {claim ? (
          <TooltipContent className="bg-popover text-popover-foreground block max-w-sm border p-3 text-left shadow-md [&>div:last-child]:hidden">
            <p className="font-display text-[15px] leading-snug">
              {claim.proposition}
            </p>
            <ClaimParties assertions={assertions} className="mt-1" />
            <div className="mt-2">
              <TrustBadge label={label} />
            </div>
          </TooltipContent>
        ) : null}
      </Tooltip>
    </sup>
  );
};

// Accounts are written for news, once its claims are assessed; the claims are the record meanwhile.
const noAccountNote = ({
  background,
  scheduled,
}: Pick<EventDetail["event"], "background" | "scheduled">) => {
  if (background) {
    return "No account is written for an event known only from later reports. The claims below are the record.";
  }
  if (scheduled) {
    return "No account is written for a planned event until reporting says it happened. The claims below are what is expected.";
  }
  return "The account is written once the claims are assessed, usually within minutes. The claims below are the record so far.";
};

const Understanding = ({
  detail,
  numbers,
  assertions,
  onRef,
}: {
  detail: EventDetail;
  numbers: Map<string, number>;
  assertions: Map<string, AssertionRow[]>;
  onRef: (claimId: string) => void;
}) => {
  const { understanding } = detail.event;
  const claims = new Map(detail.claims.map((c) => [c.id, c]));
  if (!understanding || understanding.statements.length === 0) {
    return (
      <p className="text-muted-foreground max-w-[44rem] text-sm">
        {noAccountNote(detail.event)}
      </p>
    );
  }
  return (
    <ul className="max-w-[44rem] space-y-3.5">
      {understanding.statements.map((statement) => (
        <li
          key={statement.text}
          className="grid grid-cols-[0.875rem_minmax(0,1fr)] gap-x-2.5"
        >
          <StandingMark
            standing={statementStanding(statement.claimIds, claims)}
            className="mt-[0.55rem]"
          />
          <p className="font-display text-[17px] leading-normal text-pretty">
            {statement.text}
            {statement.claimIds.map((claimId) => (
              <Citation
                key={claimId}
                claim={claims.get(claimId)}
                number={numbers.get(claimId)}
                assertions={assertions.get(claimId) ?? []}
                onRef={() => onRef(claimId)}
              />
            ))}
          </p>
        </li>
      ))}
    </ul>
  );
};

/** A statement holds as firmly as its claims together: disputed if any is, established only if all are. */
const statementStanding = (
  claimIds: string[],
  claims: Map<string, ClaimRow>
): Standing => {
  const cited = claimIds.map((id) =>
    standingOf(claims.get(id)?.trustLabel ?? null)
  );
  if (cited.includes("disputed")) {
    return "disputed";
  }
  if (cited.length > 0 && cited.every((s) => s === "established")) {
    return "established";
  }
  if (cited.length > 0 && cited.every((s) => s === "doubtful")) {
    return "doubtful";
  }
  return "single";
};

/** The marks used in "What we know", named once beside its heading. */
const StandingKey = () => (
  <span className="flex flex-wrap gap-x-3 gap-y-1">
    {standings.map((standing) => (
      <span key={standing.id} className="inline-flex items-center gap-1.5">
        <StandingMark standing={standing.id} />
        {standing.name}
      </span>
    ))}
  </span>
);

const OpenQuestions = ({ questions }: { questions: string[] }) => (
  <ul className="marker:text-press max-w-[44rem] list-['?_'] space-y-1.5 pl-4 text-[15px] marker:font-mono">
    {questions.map((q) => (
      <li key={q}>{q}</li>
    ))}
  </ul>
);

const Analysis = ({ text }: { text: string }) => (
  <aside
    aria-labelledby="analysis-title"
    className="border-press bg-muted/40 mt-12 border-l-2 px-5 py-4"
  >
    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
      <h2 id="analysis-title" className="smallcaps text-press">
        Analysis
      </h2>
      <Link
        to="/method"
        className="text-muted-foreground text-[11px] underline underline-offset-2"
      >
        How analysis works
      </Link>
    </div>
    <p className="text-muted-foreground text-xs">
      World Ledger&apos;s realist reading: interpretation, not part of the
      record.
    </p>
    <FoldedText
      text={text}
      more="Read the analysis"
      className="font-display mt-2 max-w-[44rem] text-[17px] leading-normal text-pretty"
      buttonClassName="text-press"
    />
  </aside>
);

const backgroundNote =
  "Known only from later reports that recall it, not from reporting at the time.";

const confidenceRank = { high: 3, medium: 2, low: 1 } as const;

/** Linked events, one row per other event, in time order with this event placed among them. */
const CONNECTIONS_SHOWN = 4;

const Connections = ({ detail }: { detail: EventDetail }) => {
  const [all, setAll] = useState(false);
  const own = new Set([detail.event.id, ...detail.merged.map((m) => m.id)]);
  const cards = new Map(detail.linkedEvents.map((e) => [e.id, e]));
  const best = new Map<
    string,
    { link: EventDetail["links"][number]; outgoing: boolean }
  >();
  for (const link of detail.links) {
    const outgoing = own.has(link.fromEventId);
    const otherId = outgoing ? link.toEventId : link.fromEventId;
    const current = best.get(otherId);
    if (
      cards.has(otherId) &&
      (!current ||
        confidenceRank[link.confidence] >
          confidenceRank[current.link.confidence])
    ) {
      best.set(otherId, { link, outgoing });
    }
  }
  const rows = [...best.entries()]
    .flatMap(([otherId, row]) => {
      const other = cards.get(otherId);
      return other ? [{ ...row, other }] : [];
    })
    .toSorted(
      (a, b) => a.other.timeStart.getTime() - b.other.timeStart.getTime()
    );
  // Most events stand alone; the section appears once one links to another.
  if (rows.length === 0) {
    return null;
  }
  const shown = all ? rows : rows.slice(-CONNECTIONS_SHOWN);
  const here = shown.findIndex(
    (r) => r.other.timeStart.getTime() > detail.event.timeStart.getTime()
  );
  const position = here === -1 ? shown.length : here;
  const thisEvent = (
    <li key="this" className="relative py-2">
      <span
        aria-hidden="true"
        className="bg-press border-background absolute top-3.5 -left-[1.3rem] size-2.5 border"
      />
      <p className="smallcaps text-press text-[10px]">This event</p>
      <p className="font-display text-[15px] leading-snug font-semibold">
        {detail.event.title}
      </p>
    </li>
  );
  const marker =
    "bg-muted-foreground/50 border-background absolute top-3.5 -left-[1.2rem] size-2 border";
  return (
    <Section title="How this connects">
      {rows.length > shown.length ? (
        <Button
          variant="ghost"
          size="sm"
          className="mb-2"
          onClick={() => setAll(true)}
        >
          Show {plural(rows.length - shown.length, "earlier connection")}
        </Button>
      ) : null}
      <ol className="border-border relative border-l pl-4">
        {shown.flatMap(({ link, outgoing, other }, index) => {
          const item = (
            <li key={link.id} className="relative py-2">
              <span aria-hidden="true" className={marker} />
              <p className="text-muted-foreground flex flex-wrap items-baseline gap-x-1.5 text-[11px]">
                <span className="smallcaps text-[10px]">
                  {linkPhrase[link.type][outgoing ? "outgoing" : "incoming"]}
                </span>
                <span aria-hidden="true">·</span>
                <time dateTime={other.timeStart.toISOString()}>
                  {formatEventTime(other.timeStart, other.timePrecision)}
                </time>
              </p>
              <Link
                to="/events/$id"
                params={{ id: other.id }}
                title={link.rationale}
                className="font-display text-[15px] leading-snug underline-offset-[3px] hover:underline"
              >
                {other.title}
              </Link>
            </li>
          );
          return index === position ? [thisEvent, item] : [item];
        })}
        {position === shown.length ? thisEvent : null}
      </ol>
    </Section>
  );
};

const HISTORY_SHOWN = 4;

const History = ({ updates }: { updates: EventDetail["updates"] }) => {
  const [all, setAll] = useState(false);
  const shown = all ? updates : updates.slice(0, HISTORY_SHOWN);
  return (
    <>
      <HistoryList updates={shown} />
      {updates.length > shown.length ? (
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 -ml-2"
          onClick={() => setAll(true)}
        >
          Show {plural(updates.length - shown.length, "earlier update")}
        </Button>
      ) : null}
    </>
  );
};

const HistoryList = ({ updates }: { updates: EventDetail["updates"] }) => (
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

/** Who reports, how firmly the claims stand, and how recent: the event before its detail. */
const AtAGlance = ({
  detail,
  ordered,
}: {
  detail: EventDetail;
  ordered: ClaimRow[];
}) => {
  const { event } = detail;
  const blocs = [...new Set(detail.reports.map((r) => r.bloc))];
  const counts = standings.flatMap((standing) => {
    const n = ordered.filter(
      (c) => standingOf(c.trustLabel) === standing.id
    ).length;
    return n > 0 ? [{ standing, n }] : [];
  });
  const updatedAt = event.lastMaterialAt ?? event.updatedAt;
  const cell = "space-y-1.5 px-2.5 py-3 first:pl-0 sm:px-4";
  const label = "smallcaps text-muted-foreground text-[10px]";
  return (
    <dl className="mt-6 grid grid-cols-3 divide-x border-y text-[13px] sm:text-sm">
      <div className={cell}>
        <dt className={label}>Reported by</dt>
        <dd className="space-y-1">
          <BlocMap blocs={blocs} />
          <p>
            {plural(event.originGroupCount, "independent source")} in{" "}
            {plural(blocs.length, "bloc")}
          </p>
          <p className="text-muted-foreground hidden text-xs sm:block">
            {sortBlocs(blocs).map(blocName).join(", ")}
          </p>
        </dd>
      </div>
      <div className={cell}>
        <dt className={label}>Claims</dt>
        <dd className="space-y-1">
          <ClaimBar summary={event.trustSummary} className="w-full max-w-40" />
          <ul>
            {counts.map(({ standing, n }) => (
              <li key={standing.id}>
                <span className="tabular-nums">{n}</span>{" "}
                <span className="text-muted-foreground">
                  {standing.name.toLowerCase()}
                </span>
              </li>
            ))}
          </ul>
        </dd>
      </div>
      <div className={cell}>
        <dt className={label}>Updated</dt>
        <dd className="space-y-1">
          <time dateTime={updatedAt.toISOString()}>
            {formatRelative(updatedAt)}
          </time>
          <p className="text-muted-foreground text-xs">
            {plural(
              detail.updates.filter((u) => u.material).length,
              "material update"
            )}
          </p>
        </dd>
      </div>
    </dl>
  );
};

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

/** Sources, context and the record's history, beside the account. */
const EventAside = ({
  detail,
  numbers,
}: {
  detail: EventDetail;
  numbers: Map<string, number>;
}) => {
  const { event } = detail;
  const isAdmin = useIsAdmin();
  const sideHeading = "smallcaps border-rule mb-3 border-b pb-1 text-[10px]";
  return (
    <aside
      className="space-y-8 lg:sticky lg:top-20 lg:max-h-[calc(100svh-6rem)] lg:self-start lg:overflow-y-auto lg:pr-1"
      aria-label="Event sources and context"
    >
      <div className="hidden lg:block">
        <h2 className={sideHeading}>Who&apos;s reporting</h2>
        <WhoIsReporting reports={detail.reports} />
      </div>
      {detail.topics.length > 0 ? (
        <div>
          <h2 className={sideHeading}>Topics</h2>
          <div className="flex flex-wrap gap-1.5">
            {detail.topics.map((t) => (
              <TopicChip key={t.id} slug={t.slug} name={t.name} />
            ))}
          </div>
        </div>
      ) : null}
      {detail.entities.length > 0 ? (
        <div>
          <h2 className={sideHeading}>People, groups and places</h2>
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
                  <dt className="text-muted-foreground text-[11px]">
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
      {detail.markers.length > 0 ? (
        <div>
          <h2 className={sideHeading}>Caveats</h2>
          <MarkerNotices markers={detail.markers} claimNumbers={numbers} />
        </div>
      ) : null}
      {detail.merged.length > 0 ? (
        <div>
          <h2 className={sideHeading}>Merged in</h2>
          <ul className="text-muted-foreground space-y-1 text-xs">
            {detail.merged.map((m) => (
              <li key={m.id}>{m.title}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <h2 className={sideHeading}>History</h2>
        <History updates={detail.updates} />
      </div>
      {isAdmin ? (
        <div>
          <h2 className={sideHeading}>Record</h2>
          <dl>
            <FactRow label="Precision">{event.timePrecision}</FactRow>
            {event.timeEnd ? (
              <FactRow label="Until">
                {formatEventTime(event.timeEnd, event.timePrecision)}
              </FactRow>
            ) : null}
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
        </div>
      ) : null}
    </aside>
  );
};

const byStanding = (claims: ClaimRow[]) =>
  standings.flatMap((standing) =>
    claims.filter((c) => standingOf(c.trustLabel) === standing.id)
  );

/** The broader happening this event is one part of, named above its title. */
const PartOf = ({ detail }: { detail: EventDetail }) => {
  const own = new Set([detail.event.id, ...detail.merged.map((m) => m.id)]);
  const link = detail.links.find(
    (l) => l.type === "part_of" && own.has(l.fromEventId)
  );
  const parent = link
    ? detail.linkedEvents.find((e) => e.id === link.toEventId)
    : undefined;
  if (!parent) {
    return null;
  }
  return (
    <>
      <span aria-hidden="true">·</span>
      <span>
        Part of{" "}
        <Link
          to="/events/$id"
          params={{ id: parent.id }}
          className="hover:text-foreground underline underline-offset-2"
        >
          {parent.title}
        </Link>
      </span>
    </>
  );
};

/** Family, type and the happening it is part of; then the title, when and where. */
const EventHeader = ({
  detail,
  splitting,
  onToggleSplit,
}: {
  detail: EventDetail;
  splitting: boolean;
  onToggleSplit: () => void;
}) => {
  const { event } = detail;
  const isAdmin = useIsAdmin();
  const family = useFamilyName(event.family);
  const typeName = useTypeName(event.type);
  const place = [event.placeName, countryName(event.country)]
    .filter(Boolean)
    .join(", ");
  return (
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
          <span>{typeName}</span>
          <PartOf detail={detail} />
        </span>
      }
      title={event.title}
      actions={
        isAdmin && detail.claims.length > 1 ? (
          <Button
            variant={splitting ? "secondary" : "outline"}
            size="sm"
            aria-pressed={splitting}
            onClick={onToggleSplit}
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
              {event.scheduled ? "Expected " : null}
              {formatEventTime(event.timeStart, event.timePrecision)}
            </time>,
            event.background ? (
              <span key="b" title={backgroundNote}>
                From later reports
              </span>
            ) : null,
            place,
            <ImpactMark key="i" impact={event.impact} />,
          ]}
        />
      }
    />
  );
};

interface ClaimOrder {
  keyClaims: ClaimRow[];
  detailClaims: ClaimRow[];
  numbers: Map<string, number>;
}

// The claims reports led with come first; the rest is detail, folded until asked for. Numbered in
// reading order: key claims, then detail, each by standing and then by how widely asserted.
const orderClaims = (claims: ClaimRow[]): ClaimOrder => {
  const central = claims.filter((c) => c.central);
  const folds = central.length > 0 && central.length < claims.length;
  const keyClaims = byStanding(folds ? central : claims);
  const detailClaims = folds
    ? byStanding(claims.filter((c) => !c.central))
    : [];
  const numbers = new Map(
    [...keyClaims, ...detailClaims].map((c, index) => [c.id, index + 1])
  );
  return { keyClaims, detailClaims, numbers };
};

/** Key claims, then the rest as detail on demand; the split tool selects among all of them. */
const ClaimsSection = ({
  detail,
  order: { keyClaims, detailClaims, numbers },
  assertions,
  expanded,
  onToggle,
  detailShown,
  onShowDetail,
  split,
}: {
  detail: EventDetail;
  order: ClaimOrder;
  assertions: Map<string, AssertionRow[]>;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  detailShown: boolean;
  onShowDetail: () => void;
  split: {
    selected: Set<string>;
    onSelect: (id: string) => void;
    onCancel: () => void;
  } | null;
}) => {
  const folds = detailClaims.length > 0;
  const list = (claims: ClaimRow[]) => (
    <ClaimList
      claims={claims}
      eventDay={dayKey(detail.event.timeStart)}
      assertions={assertions}
      relations={detail.relations}
      numbers={numbers}
      expanded={expanded}
      onToggle={onToggle}
      selection={
        split
          ? { selected: split.selected, onToggle: split.onSelect }
          : undefined
      }
    />
  );
  return (
    <Section
      title={
        folds
          ? `Key claims · ${keyClaims.length}`
          : `All claims · ${detail.claims.length}`
      }
      description={
        folds
          ? "What the reports lead with, who makes each claim and how far it holds up. Open one for its quotes."
          : "Each claim with who makes it and how far it holds up. Open one for its quotes."
      }
      id="claims"
    >
      {split ? (
        <SplitPanel
          eventId={detail.event.id}
          selected={split.selected}
          total={detail.claims.length}
          onCancel={() => split.onCancel()}
        />
      ) : null}
      {detail.claims.length === 0 ? (
        <EmptyState title="No claims yet" />
      ) : (
        list(keyClaims)
      )}
      {folds && detailShown ? (
        <div className="mt-8">
          <h3 className="smallcaps border-rule mb-3 border-b pb-1 text-[10px]">
            Further detail · {detailClaims.length}
          </h3>
          {list(detailClaims)}
        </div>
      ) : null}
      {folds && !detailShown ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-4"
          aria-expanded={false}
          onClick={onShowDetail}
        >
          Show {plural(detailClaims.length, "more claim")}
        </Button>
      ) : null}
    </Section>
  );
};

const EventView = ({ detail }: { detail: EventDetail }) => {
  const { event } = detail;
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [splitting, setSplitting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [showDetail, setShowDetail] = useState(false);

  const order = orderClaims(detail.claims);
  const { keyClaims, detailClaims, numbers } = order;
  const ordered = [...keyClaims, ...detailClaims];
  const detailShown = showDetail || splitting;
  const assertions = new Map<string, AssertionRow[]>();
  for (const a of detail.assertions) {
    assertions.set(a.claimId, [...(assertions.get(a.claimId) ?? []), a]);
  }
  const openClaim = (claimId: string) => {
    setExpanded((s) => new Set(s).add(claimId));
    if (!detailShown && detailClaims.some((c) => c.id === claimId)) {
      setShowDetail(true);
      // The claim renders once the detail opens; the citation's jump found nothing to scroll to.
      setTimeout(
        () =>
          document.querySelector(`#${claimAnchor(claimId)}`)?.scrollIntoView(),
        0
      );
    }
  };
  // Caveats, related claims and "Where accounts differ" link to claims by anchor; one in the
  // folded detail is not rendered yet, so every such link opens it first, as citations do.
  const openRef = useRef(openClaim);
  useEffect(() => {
    openRef.current = openClaim;
  });
  useEffect(() => {
    const prefix = `#${claimAnchor("")}`;
    const onClick = (click: MouseEvent) => {
      const href =
        click.target instanceof Element
          ? click.target.closest("a")?.getAttribute("href")
          : null;
      if (href?.startsWith(prefix)) {
        openRef.current(href.slice(prefix.length));
      }
    };
    document.addEventListener("click", onClick);
    if (window.location.hash.startsWith(prefix)) {
      openRef.current(window.location.hash.slice(prefix.length));
    }
    return () => document.removeEventListener("click", onClick);
  }, []);
  const endSplit = () => {
    setSplitting(false);
    setSelected(new Set());
  };
  const { understanding } = event;

  return (
    <Page width="wide">
      <EventHeader
        detail={detail}
        splitting={splitting}
        onToggleSplit={() => {
          setSplitting((s) => !s);
          setSelected(new Set());
        }}
      />
      <div className="grid gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          <p className="font-display text-foreground/85 max-w-[44rem] text-[17px] leading-normal text-pretty sm:text-[1.2rem] sm:leading-relaxed">
            {event.summary}
          </p>
          <AtAGlance detail={detail} ordered={ordered} />
          <Section title="What we know" description={<StandingKey />}>
            <Understanding
              detail={detail}
              numbers={numbers}
              assertions={assertions}
              onRef={openClaim}
            />
          </Section>
          {detail.relations.some(
            (r) => r.kind === "competes" || r.kind === "contradicts"
          ) ? (
            <Section
              title="Where accounts differ"
              description="Competing accounts side by side, each with who makes it."
            >
              <CompetingPairs
                claims={detail.claims}
                assertions={assertions}
                relations={detail.relations}
                numbers={numbers}
              />
            </Section>
          ) : null}
          {detail.claims.some((c) => c.quantity) ? (
            <Section
              title="Figures"
              description="What the reports count, and who gives each figure."
            >
              <Figures
                claims={ordered}
                assertions={assertions}
                numbers={numbers}
                onRef={openClaim}
              />
            </Section>
          ) : null}
          {/* On narrow screens the sources come before the detail, not after it. */}
          <Section title="Who's reporting" className="lg:hidden">
            <WhoIsReporting reports={detail.reports} />
          </Section>
          {understanding && understanding.openQuestions.length > 0 ? (
            <Section title="Open questions">
              <OpenQuestions questions={understanding.openQuestions} />
            </Section>
          ) : null}
          {understanding?.analysis ? (
            <Analysis text={understanding.analysis} />
          ) : null}
          <ClaimsSection
            detail={detail}
            order={order}
            assertions={assertions}
            expanded={expanded}
            onToggle={(id) => setExpanded((s) => toggle(s, id))}
            detailShown={detailShown}
            onShowDetail={() => setShowDetail(true)}
            split={
              splitting
                ? {
                    selected,
                    onSelect: (id) => setSelected((s) => toggle(s, id)),
                    onCancel: endSplit,
                  }
                : null
            }
          />
          <Connections detail={detail} />
        </div>
        <EventAside detail={detail} numbers={numbers} />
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
