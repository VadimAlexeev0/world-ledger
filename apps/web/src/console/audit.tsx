import { Link } from "@tanstack/react-router";
import type { FaultKind } from "@world-ledger/domain/vocabulary";
import type { ReactNode } from "react";

import { Ago } from "@/reading/ago";
import { useDecide, useStartAudit } from "@/reading/data/console";
import type { QualityData } from "@/reading/data/console";

import { LINK, Nothing } from "./ui";
import { WhyButton } from "./why";

// The auditor in the console's Quality tab (design.md §13.3): what its edits changed and its
// proposals would change, drawn as diffs; the owner's approval or rejection of a proposal; and the
// audits the owner starts, with the last sample's score.

type Diff = NonNullable<QualityData["proposals"][number]["diff"]>;
type Ref = QualityData["proposals"][number]["subject"];

// Tier 1 per story, as the auditor's Workflow budgets it (apps/pipeline/src/auditor/audit.ts).
export const COST_PER_STORY = "about $0.10–0.40 a story";
// An approved merge or move cannot be undone.
const FINAL = new Set(["merge", "move"]);

export const words = (key: string) => key.replaceAll("_", " ");

/** A vocabulary key as a label: "misstated_standing" → "Misstated standing". */
export const labelOf = (key: string) => {
  const text = words(key);
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

const CHECK_PREFIX = /^(?<check>[a-z_]+): /u;

/** An auditor's reason reads "check: note"; the check as a label. */
export const reasonText = (reason: string) =>
  reason.replace(CHECK_PREFIX, (_, check: string) => `${labelOf(check)}: `);

/** The records a diff names, so a row does not name its subject twice. */
const namedIn = (diff: Diff | null): string[] => {
  switch (diff?.kind) {
    case "retype": {
      return [diff.entity.id];
    }
    case "relink": {
      return [diff.claim.id, diff.other.id];
    }
    case "merge": {
      return [diff.from.id, diff.into.id];
    }
    case "move": {
      return [diff.claim.id, diff.event.id];
    }
    case "regroup": {
      return [diff.event.id, diff.from.id, diff.to.id];
    }
    case "hide": {
      return [diff.subject.id];
    }
    default: {
      return [];
    }
  }
};

/** A record by its name, linked where it has a page. */
export const RefName = ({ subject }: { subject: Ref }) => {
  const name = subject.label ?? `${subject.kind} ${subject.id}`;
  const link = "rd-focus rounded hover:underline";
  if (subject.kind === "story") {
    return (
      <Link to="/stories/$id" params={{ id: subject.id }} className={link}>
        {name}
      </Link>
    );
  }
  if (subject.kind === "entity") {
    return (
      <Link to="/entities/$id" params={{ id: subject.id }} className={link}>
        {name}
      </Link>
    );
  }
  return subject.label ? <span>“{name}”</span> : <span>{name}</span>;
};

const Line = ({ term, children }: { term: string; children: ReactNode }) => (
  <div className="flex gap-3">
    <dt className="text-rd-ink-3 w-12 shrink-0 pt-px text-[12px]">{term}</dt>
    <dd className="text-rd-ink min-w-0 text-[14px]">{children}</dd>
  </div>
);

/** What an edit changed, or a proposal would change: before and after, or the records moved. */
export const DiffView = ({
  diff,
  applied,
}: {
  diff: Diff;
  applied: boolean;
}) => {
  const now = applied ? "Now" : "Would";
  switch (diff.kind) {
    case "prose": {
      return (
        <dl className="bg-rd-bg mt-2 space-y-1.5 rounded-lg p-3">
          <Line term="Was">
            <del className="text-rd-ink-2">{diff.before}</del>
          </Line>
          <Line term={applied ? "Now" : "Reads"}>
            <ins className="no-underline">{diff.after.join(" ")}</ins>
          </Line>
        </dl>
      );
    }
    case "retype": {
      return (
        <dl className="bg-rd-bg mt-2 space-y-1.5 rounded-lg p-3">
          <Line term="Entity">
            <RefName subject={diff.entity} />
          </Line>
          <Line term="Was">
            <del className="text-rd-ink-2">{diff.before}</del>
          </Line>
          <Line term={applied ? "Now" : "Becomes"}>
            <ins className="no-underline">{diff.after}</ins>
          </Line>
        </dl>
      );
    }
    case "relink": {
      return (
        <dl className="bg-rd-bg mt-2 space-y-1.5 rounded-lg p-3">
          <Line term="Claim">
            <RefName subject={diff.claim} />
          </Line>
          <Line term={now}>{words(diff.relation)}</Line>
          <Line term="Claim">
            <RefName subject={diff.other} />
          </Line>
        </dl>
      );
    }
    case "merge": {
      return (
        <dl className="bg-rd-bg mt-2 space-y-1.5 rounded-lg p-3">
          <Line term="Merge">
            <RefName subject={diff.from} />
          </Line>
          <Line term="Into">
            <RefName subject={diff.into} />
          </Line>
        </dl>
      );
    }
    case "move": {
      return (
        <dl className="bg-rd-bg mt-2 space-y-1.5 rounded-lg p-3">
          <Line term="Move">
            <RefName subject={diff.claim} />
          </Line>
          <Line term="To">
            <RefName subject={diff.event} />
          </Line>
        </dl>
      );
    }
    case "regroup": {
      return (
        <dl className="bg-rd-bg mt-2 space-y-1.5 rounded-lg p-3">
          <Line term="Move">
            <RefName subject={diff.event} />
          </Line>
          <Line term="From">
            <RefName subject={diff.from} />
          </Line>
          <Line term="To">
            <RefName subject={diff.to} />
          </Line>
        </dl>
      );
    }
    case "rename": {
      return (
        <dl className="bg-rd-bg mt-2 space-y-1.5 rounded-lg p-3">
          <Line term="Was">
            <del className="text-rd-ink-2">{diff.before}</del>
          </Line>
          <Line term="Now">
            <ins className="no-underline">{diff.after}</ins>
          </Line>
        </dl>
      );
    }
    default: {
      return (
        <dl className="bg-rd-bg mt-2 space-y-1.5 rounded-lg p-3">
          <Line term="Hide">
            <RefName subject={diff.subject} />
          </Line>
        </dl>
      );
    }
  }
};

const afterApproval = (diff: Diff | null) => {
  if (!diff) {
    return "Nothing to change: approving files it as seen.";
  }
  return FINAL.has(diff.kind)
    ? "Cannot be undone once approved."
    : "Can be undone from the corrections once approved.";
};

// The kind of fault an approved proposal fixes, as the owner's case records it.
const FAULT_OF: Record<string, FaultKind> = {
  prose: "prose",
  merge: "duplicate",
  move: "wrong_link",
  relink: "wrong_link",
  retype: "wrong_name",
  rename: "wrong_name",
};

const Decision = ({
  proposal,
}: {
  proposal: QualityData["proposals"][number];
}) => {
  const decide = useDecide();
  const kind = proposal.diff?.kind ?? "";
  const what = proposal.diff ? labelOf(kind).toLowerCase() : "proposal";
  const sheet = {
    pending: decide.isPending,
    error: decide.error?.message ?? null,
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <WhyButton
        label="Approve…"
        title={`Approve the auditor’s ${what}`}
        note={afterApproval(proposal.diff)}
        action="Approve"
        mode="fault"
        {...(FAULT_OF[kind] ? { initialKind: FAULT_OF[kind] } : {})}
        {...sheet}
        onSubmit={(why, done) =>
          decide.mutate(
            { id: proposal.id, decision: "approve", why },
            { onSuccess: done }
          )
        }
      />
      <WhyButton
        label="Reject…"
        className={`${LINK} px-2 text-[13px]`}
        title={`Reject the auditor’s ${what}`}
        note="Nothing changes. Say what the auditor got wrong."
        action="Reject"
        mode="fault"
        kinds={["flag_wrong", "other"]}
        initialKind="flag_wrong"
        {...sheet}
        onSubmit={(why, done) =>
          decide.mutate(
            { id: proposal.id, decision: "reject", why },
            { onSuccess: done }
          )
        }
      />
    </div>
  );
};

/** The auditor's findings it would not apply itself, each for the owner to approve or reject. */
export const ProposalRows = ({
  proposals,
}: {
  proposals: QualityData["proposals"];
}) => {
  if (proposals.length === 0) {
    return <Nothing>No proposals waiting.</Nothing>;
  }
  return (
    <ul className="divide-rd-hair divide-y">
      {proposals.map((p) => (
        <li key={p.id} className="px-4 py-3">
          <p className="text-rd-ink-3 text-[12px] font-medium">
            {labelOf(p.check)}
          </p>
          <p className="text-rd-ink mt-0.5 text-[14px]">{p.note}</p>
          {p.diff && <DiffView diff={p.diff} applied={false} />}
          <p className="text-rd-ink-3 mt-2 text-[12px]">
            {namedIn(p.diff).includes(p.subject.id) ? null : (
              <>
                <RefName subject={p.subject} /> ·{" "}
              </>
            )}
            <Ago at={p.at} /> · {afterApproval(p.diff)}
          </p>
          <Decision proposal={p} />
        </li>
      ))}
    </ul>
  );
};

const percent = (rate: number) => `${Math.round(rate * 100)}%`;

/** A share as a bar, beside the figure that says it. */
const Bar = ({ rate }: { rate: number }) => (
  <div
    aria-hidden="true"
    className="bg-rd-hair h-1.5 w-full overflow-hidden rounded-full"
  >
    <div
      className="bg-series-a h-full rounded-full"
      style={{ width: `${Math.min(1, Math.max(0, rate)) * 100}%` }}
    />
  </div>
);

const Sample = ({ sample }: { sample: QualityData["audit"]["sample"] }) => {
  if (!sample) {
    return <p className="text-rd-ink-3 text-[13px]">No sample scored yet.</p>;
  }
  return (
    <div>
      <p className="text-rd-ink-3 text-[12px] font-medium">
        The last sample’s agreement with the editor
      </p>
      <p className="text-rd-ink text-[26px] leading-tight font-semibold tracking-[-0.02em]">
        {percent(sample.rate)}
      </p>
      <p className="text-rd-ink-3 text-[12px]">
        {sample.agreed} of {sample.claims} claims in{" "}
        <RefName subject={sample.story} />, <Ago at={sample.at} />
      </p>
      <dl className="mt-3 space-y-2">
        {Object.entries(sample.byDimension).map(([d, rate]) => (
          <div
            key={d}
            className="grid grid-cols-[8rem_minmax(0,1fr)_3rem] items-center gap-3 text-[13px]"
          >
            <dt className="text-rd-ink-2 truncate">{labelOf(d)}</dt>
            <dd className="contents">
              <Bar rate={rate} />
              <span className="text-rd-ink text-right tabular-nums">
                {percent(rate)}
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
};

const signed = (lean: number) =>
  `${lean < 0 ? "−" : "+"}${Math.abs(lean).toFixed(2)}`;

/** Every sample added up by bloc: whether the editor is harsher on one bloc's claims than another's. */
const Symmetry = ({
  symmetry,
}: {
  symmetry: QualityData["audit"]["symmetry"];
}) => {
  if (!symmetry || symmetry.blocs.length === 0) {
    return null;
  }
  return (
    <div>
      <p className="text-rd-ink-3 text-[12px] font-medium">Symmetry by bloc</p>
      <p className="text-rd-ink-2 mt-0.5 text-[13px]">
        {symmetry.spread === null
          ? "Measured once two blocs each have eight sampled claims."
          : `The editor’s labels lean ${symmetry.spread.toFixed(2)} steps further from the blind auditor’s for one bloc than another; 0 is even.`}
      </p>
      <table className="mt-2 w-full text-[13px]">
        <caption className="sr-only">Agreement and lean by bloc</caption>
        <thead>
          <tr className="text-rd-ink-3 border-rd-hair border-b text-[12px]">
            <th scope="col" className="py-1.5 text-left font-medium">
              Bloc
            </th>
            <th scope="col" className="py-1.5 text-right font-medium">
              Claims
            </th>
            <th scope="col" className="py-1.5 text-right font-medium">
              Agreed
            </th>
            <th scope="col" className="py-1.5 text-right font-medium">
              Lean
            </th>
          </tr>
        </thead>
        <tbody className="divide-rd-hair divide-y">
          {symmetry.blocs.map((b) => (
            <tr key={b.bloc}>
              <th scope="row" className="py-1.5 text-left font-normal">
                {labelOf(b.bloc)}
              </th>
              <td className="py-1.5 text-right tabular-nums">{b.claims}</td>
              <td className="py-1.5 text-right tabular-nums">
                {percent(b.rate)}
              </td>
              <td className="py-1.5 text-right tabular-nums">
                {signed(b.lean)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** The audits the owner starts, each on tier 1 and confirmed first, and what the last ones found. */
export const AuditPanel = ({ audit }: { audit: QualityData["audit"] }) => {
  const start = useStartAudit();
  return (
    <div className="space-y-5">
      <div className="tablet:grid-cols-2 grid gap-6">
        <Sample sample={audit.sample} />
        <Symmetry symmetry={audit.symmetry} />
      </div>
      <div className="border-rd-hair space-y-2 border-t pt-4">
        <p className="text-rd-ink-2 text-[13px]">
          {audit.sinceAt ? (
            <>
              The last audit of recent edits read up to{" "}
              <Ago at={audit.sinceAt} />.
            </>
          ) : (
            "No audit of recent edits yet."
          )}{" "}
          Each runs on tier 1, {COST_PER_STORY}.
        </p>
        <div className="flex flex-wrap gap-2">
          <WhyButton
            label="Audit recent edits…"
            title="Audit recent edits"
            note={`Audits up to eight stories edited since the last such audit, newest first, on tier 1: ${COST_PER_STORY}.`}
            action="Start"
            mode="operational"
            pending={start.isPending}
            error={start.error?.message ?? null}
            onSubmit={(why, done) =>
              start.mutate({ mode: "since", why }, { onSuccess: done })
            }
          />
          <WhyButton
            label="Score a sample…"
            title="Score a sample"
            note={`Judges a story’s claims blind and scores the editor against it, on tier 1: ${COST_PER_STORY}.`}
            action="Start"
            mode="operational"
            pending={start.isPending}
            error={start.error?.message ?? null}
            onSubmit={(why, done) =>
              start.mutate({ mode: "sample", why }, { onSuccess: done })
            }
          />
        </div>
      </div>
    </div>
  );
};
