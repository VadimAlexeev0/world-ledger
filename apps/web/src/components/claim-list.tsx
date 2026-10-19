import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronDownIcon, FlameIcon } from "lucide-react";

import type { AssertionRow, ClaimRelationRow, ClaimRow } from "@/lib/api-types";
import { dayKey, formatEventTime, humanize, plural } from "@/lib/format";
import { modalityNames, standingOf, standings } from "@/lib/labels";

import { AssertionItem } from "./assertion";
import { TrustBadge } from "./trust-badge";

export const claimAnchor = (id: string) => `claim-${id}`;

export const HighImpactFlag = ({ kind }: { kind: string }) => (
  <span className="smallcaps text-press inline-flex items-center gap-1 text-[10px]">
    <FlameIcon aria-hidden="true" className="size-3" />
    {humanize(kind)}
  </span>
);

/** What a claim is and how widely it is asserted, beside its label. */
const ClaimMeta = ({
  claim,
}: {
  claim: Pick<
    ClaimRow,
    "modality" | "highImpact" | "assertionCount" | "originGroupCount"
  >;
}) => (
  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
    {claim.modality === "fact" ? null : (
      <span className="smallcaps text-muted-foreground text-[10px]">
        {modalityNames[claim.modality]}
      </span>
    )}
    {claim.highImpact ? <HighImpactFlag kind={claim.highImpact} /> : null}
    <span className="text-muted-foreground text-[11px]">
      {plural(claim.assertionCount, "report")} ·{" "}
      {plural(claim.originGroupCount, "independent source")}
    </span>
  </div>
);

const MAX_NAMED = 3;

/** "A, B and 2 others". */
const nameList = (names: string[]): string => {
  if (names.length <= MAX_NAMED) {
    return names.length > 1
      ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
      : (names[0] ?? "");
  }
  const rest = names.length - MAX_NAMED;
  return `${names.slice(0, MAX_NAMED).join(", ")} and ${plural(rest, "other")}`;
};

/** The parties behind a claim and against it, from its assertions. */
const LEADING_ARTICLE = /^the\s+/iu;

export const claimParties = (assertions: AssertionRow[]) => {
  // "the Saudi-led coalition" and "Saudi-led coalition" are one party.
  const names = (stances: string[]) => [
    ...new Map(
      assertions
        .filter((a) => stances.includes(a.stance))
        .map((a) => {
          const name = a.actorLabel.trim();
          return [name.replace(LEADING_ARTICLE, "").toLowerCase(), name];
        })
    ).values(),
  ];
  return {
    asserters: names(["asserts", "supports"]),
    deniers: names(["denies"]),
  };
};

export const ClaimParties = ({
  assertions,
  className,
}: {
  assertions: AssertionRow[];
  className?: string;
}) => {
  const { asserters, deniers } = claimParties(assertions);
  if (asserters.length === 0 && deniers.length === 0) {
    return null;
  }
  return (
    <p className={cn("text-muted-foreground text-xs", className)}>
      {asserters.length > 0 ? (
        <>
          According to{" "}
          <span className="text-foreground">{nameList(asserters)}</span>
        </>
      ) : null}
      {asserters.length > 0 && deniers.length > 0 ? "; " : null}
      {deniers.length > 0 ? (
        <>
          denied by{" "}
          <span className="text-trust-doubtful">{nameList(deniers)}</span>
        </>
      ) : null}
    </p>
  );
};

interface ClaimListProps {
  claims: ClaimRow[];
  // Claims about another day than the event's show their own date.
  eventDay: string;
  assertions: Map<string, AssertionRow[]>;
  relations: ClaimRelationRow[];
  numbers: Map<string, number>;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  selection?: { selected: Set<string>; onToggle: (id: string) => void };
}

const opposing = new Set(["contradicts", "competes"]);

const ClaimItem = ({
  claim,
  eventDay,
  number,
  assertions,
  related,
  numbers,
  open,
  onToggle,
  selection,
}: {
  claim: ClaimRow;
  eventDay: string;
  number: number;
  assertions: AssertionRow[];
  related: { id: string; kind: string }[];
  numbers: Map<string, number>;
  open: boolean;
  onToggle: () => void;
  selection?: ClaimListProps["selection"];
}) => {
  const panelId = `${claimAnchor(claim.id)}-assertions`;
  return (
    <li
      id={claimAnchor(claim.id)}
      className="target:bg-muted/50 scroll-mt-20 py-3"
    >
      <div className="flex gap-3">
        {selection ? (
          <input
            type="checkbox"
            checked={selection.selected.has(claim.id)}
            onChange={() => selection.onToggle(claim.id)}
            aria-label={`Select claim ${number} for split`}
            className="accent-foreground mt-1.5 size-4 shrink-0"
          />
        ) : null}
        <span className="text-muted-foreground w-6 shrink-0 pt-0.5 text-right font-mono text-[11px] tabular-nums">
          {number}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-[16px] leading-snug text-pretty">
            <Link
              to="/claims/$id"
              params={{ id: claim.id }}
              className="underline-offset-[3px] hover:underline"
            >
              {claim.proposition}
            </Link>
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <TrustBadge label={claim.trustLabel} />
            {claim.timeStart && dayKey(claim.timeStart) !== eventDay ? (
              <time
                dateTime={claim.timeStart.toISOString()}
                className="text-muted-foreground font-mono text-[11px]"
              >
                {formatEventTime(claim.timeStart, claim.timePrecision ?? "day")}
              </time>
            ) : null}
            <ClaimParties assertions={assertions} />
          </div>
        </div>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={
            open
              ? `Hide quotes for claim ${number}`
              : `Show quotes for claim ${number}`
          }
          title={open ? "Hide quotes" : "Show quotes and sources"}
          className="hover:border-border flex size-7 shrink-0 items-center justify-center border border-transparent"
        >
          <ChevronDownIcon
            aria-hidden="true"
            className={cn("size-4 transition-transform", open && "rotate-180")}
          />
        </button>
      </div>
      {open ? (
        <div id={panelId} className="mt-3 ml-9 space-y-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <ClaimMeta claim={claim} />
            {related.map((r) => (
              <a
                key={`${r.kind}-${r.id}`}
                href={`#${claimAnchor(r.id)}`}
                className={cn(
                  "font-mono text-[11px] underline-offset-2 hover:underline",
                  opposing.has(r.kind)
                    ? "text-trust-contested"
                    : "text-muted-foreground"
                )}
              >
                {r.kind} {numbers.get(r.id) ?? ""}
              </a>
            ))}
          </div>
          <ol className="space-y-3">
            {assertions.map((a) => (
              <AssertionItem key={a.id} assertion={a} />
            ))}
          </ol>
        </div>
      ) : null}
    </li>
  );
};

const standingNotes: Record<(typeof standings)[number]["id"], string> = {
  established: "Backed by independent sources.",
  disputed: "Disputed by a party in a position to know.",
  single: "Resting on a single source, or not yet assessed.",
  doubtful: "Weak or contradicted.",
};

/**
 * Numbered claims grouped by standing (established, disputed, single-source, doubtful); expanding
 * one reveals its quotes.
 */
const ClaimList = ({
  claims,
  eventDay,
  assertions,
  relations,
  numbers,
  expanded,
  onToggle,
  selection,
}: ClaimListProps) => (
  <div className="space-y-6">
    {standings.map((standing) => {
      const group = claims.filter(
        (c) => standingOf(c.trustLabel) === standing.id
      );
      if (group.length === 0) {
        return null;
      }
      return (
        <section key={standing.id} aria-label={standing.name}>
          <h3 className="flex flex-wrap items-baseline gap-x-2 border-b border-dashed pb-1">
            <span className="font-display text-base font-semibold">
              {standing.name}
            </span>
            <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
              {group.length}
            </span>
            <span className="text-muted-foreground text-xs">
              {standingNotes[standing.id]}
            </span>
          </h3>
          <ol className="divide-y">
            {group.map((claim) => {
              const related = relations.flatMap((r) => {
                if (r.claimId === claim.id) {
                  return [{ id: r.otherClaimId, kind: r.kind }];
                }
                if (r.otherClaimId === claim.id) {
                  return [{ id: r.claimId, kind: r.kind }];
                }
                return [];
              });
              return (
                <ClaimItem
                  key={claim.id}
                  claim={claim}
                  eventDay={eventDay}
                  number={numbers.get(claim.id) ?? 0}
                  assertions={assertions.get(claim.id) ?? []}
                  related={related}
                  numbers={numbers}
                  open={expanded.has(claim.id)}
                  onToggle={() => onToggle(claim.id)}
                  selection={selection}
                />
              );
            })}
          </ol>
        </section>
      );
    })}
  </div>
);

export default ClaimList;

const PairSide = ({
  claim,
  assertions,
  number,
}: {
  claim: ClaimRow;
  assertions: AssertionRow[];
  number: number | undefined;
}) => (
  <div className="p-3">
    <a
      href={`#${claimAnchor(claim.id)}`}
      className="text-muted-foreground font-mono text-[11px] hover:underline"
    >
      Claim {number}
    </a>
    <p className="font-display mt-1 text-[15px] leading-snug">
      {claim.proposition}
    </p>
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
      <TrustBadge label={claim.trustLabel} />
      <ClaimParties assertions={assertions} />
    </div>
  </div>
);

/** Contradicting and competing claims side by side, with who makes each and the relation's rationale. */
export const CompetingPairs = ({
  claims,
  assertions,
  relations,
  numbers,
}: {
  claims: ClaimRow[];
  assertions: Map<string, AssertionRow[]>;
  relations: ClaimRelationRow[];
  numbers: Map<string, number>;
}) => {
  const byId = new Map(claims.map((c) => [c.id, c]));
  const pairs = relations.filter(
    (r) =>
      opposing.has(r.kind) && byId.has(r.claimId) && byId.has(r.otherClaimId)
  );
  if (pairs.length === 0) {
    return null;
  }
  return (
    <ul className="space-y-4">
      {pairs.map((pair) => {
        const left = byId.get(pair.claimId);
        const right = byId.get(pair.otherClaimId);
        if (!(left && right)) {
          return null;
        }
        return (
          <li
            key={`${pair.claimId}-${pair.otherClaimId}-${pair.kind}`}
            className="border-trust-contested/30 border"
          >
            <div className="grid sm:grid-cols-[1fr_auto_1fr]">
              <PairSide
                claim={left}
                assertions={assertions.get(left.id) ?? []}
                number={numbers.get(left.id)}
              />
              <div className="smallcaps border-trust-contested/30 bg-trust-contested/5 text-trust-contested flex items-center justify-center border-y px-3 py-1 text-[10px] sm:border-x sm:border-y-0">
                {pair.kind === "contradicts" ? "contradicts" : "vs"}
              </div>
              <PairSide
                claim={right}
                assertions={assertions.get(right.id) ?? []}
                number={numbers.get(right.id)}
              />
            </div>
            <p className="border-trust-contested/30 text-muted-foreground border-t px-3 py-2 text-xs">
              {pair.rationale}
            </p>
          </li>
        );
      })}
    </ul>
  );
};
