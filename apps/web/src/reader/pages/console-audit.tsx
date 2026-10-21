import { Link } from "@tanstack/react-router";
import { formatAgo } from "@world-ledger/reader/format";
import type { ReactNode } from "react";
import { useState } from "react";

import { useDecide, useStartAudit } from "../data/console";
import type { ConsoleData } from "../data/console";
import { useNow } from "../data/now";
import { Row, Rows } from "../detail";
import { EmptyLine } from "../states";

// The auditor in the console (UI milestone 7): what its edits changed and its proposals would
// change, drawn as diffs; the owner's approval or rejection of a proposal; and the audits the owner
// starts, with the last sample's score.

type Diff = NonNullable<ConsoleData["proposals"][number]["diff"]>;
type Ref = ConsoleData["proposals"][number]["subject"];

export const PILL =
  "rd-press rd-focus rd-callout rounded-full px-5 py-2 font-medium disabled:opacity-60";
export const QUIET_BUTTON =
  "rd-footnote rd-focus text-rd-accent rounded hover:underline disabled:opacity-60";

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
    <dt className="rd-footnote text-rd-ink-3 w-12 shrink-0 pt-0.5">{term}</dt>
    <dd className="rd-callout text-rd-ink min-w-0">{children}</dd>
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
        <dl className="bg-rd-tile mt-2 space-y-2 rounded-xl p-3">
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
        <dl className="bg-rd-tile mt-2 space-y-2 rounded-xl p-3">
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
        <dl className="bg-rd-tile mt-2 space-y-2 rounded-xl p-3">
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
        <dl className="bg-rd-tile mt-2 space-y-2 rounded-xl p-3">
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
        <dl className="bg-rd-tile mt-2 space-y-2 rounded-xl p-3">
          <Line term="Move">
            <RefName subject={diff.claim} />
          </Line>
          <Line term="To">
            <RefName subject={diff.event} />
          </Line>
        </dl>
      );
    }
    case "rename": {
      return (
        <dl className="bg-rd-tile mt-2 space-y-2 rounded-xl p-3">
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
        <dl className="bg-rd-tile mt-2 space-y-2 rounded-xl p-3">
          <Line term="Hide">
            <RefName subject={diff.subject} />
          </Line>
        </dl>
      );
    }
  }
};

/** A button that asks once more before it acts: for spend, and for what cannot be undone. */
export const ConfirmButton = ({
  label,
  question,
  confirm,
  pending,
  onConfirm,
}: {
  label: string;
  question: string;
  confirm: string;
  pending: boolean;
  onConfirm: () => void;
}) => {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        disabled={pending}
        onClick={() => setAsking(true)}
        className={`${PILL} bg-rd-tile hover:bg-rd-tile-hover`}
      >
        {label}
      </button>
    );
  }
  return (
    <div className="bg-rd-tile w-full rounded-2xl p-5">
      <p className="rd-callout text-rd-ink">{question}</p>
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            onConfirm();
            setAsking(false);
          }}
          className={`${PILL} bg-rd-ink text-rd-bg`}
        >
          {confirm}
        </button>
        <button
          type="button"
          onClick={() => setAsking(false)}
          className={`${PILL} bg-rd-bg`}
        >
          Cancel
        </button>
      </div>
    </div>
  );
};

const Decision = ({
  proposal,
}: {
  proposal: ConsoleData["proposals"][number];
}) => {
  const decide = useDecide();
  const final = FINAL.has(proposal.diff?.kind ?? "");
  const approve = () => decide.mutate({ id: proposal.id, decision: "approve" });
  return (
    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      {final ? (
        <ConfirmButton
          label="Approve…"
          question={`Approved, the ${proposal.diff?.kind} is written at once and cannot be undone. Approve it?`}
          confirm="Approve"
          pending={decide.isPending}
          onConfirm={approve}
        />
      ) : (
        <button
          type="button"
          disabled={decide.isPending}
          onClick={approve}
          className={`${PILL} bg-rd-tile hover:bg-rd-tile-hover`}
        >
          Approve
        </button>
      )}
      <button
        type="button"
        disabled={decide.isPending}
        onClick={() => decide.mutate({ id: proposal.id, decision: "reject" })}
        className={QUIET_BUTTON}
      >
        Reject
      </button>
    </div>
  );
};

const afterApproval = (diff: Diff | null) => {
  if (!diff) {
    return "Nothing to change: approving files it as seen.";
  }
  return FINAL.has(diff.kind)
    ? "Cannot be undone once approved."
    : "Can be undone from the corrections once approved.";
};

/** The auditor's findings it would not apply itself, each for the owner to approve or reject. */
export const ProposalRows = ({
  proposals,
}: {
  proposals: ConsoleData["proposals"];
}) => {
  const now = useNow();
  if (proposals.length === 0) {
    return <EmptyLine>No proposals waiting.</EmptyLine>;
  }
  return (
    <Rows>
      {proposals.map((p) => (
        <Row
          key={p.id}
          wide
          lead={<span className="rd-label">{labelOf(p.check)}</span>}
        >
          <p className="rd-callout text-rd-ink">{p.note}</p>
          {p.diff && <DiffView diff={p.diff} applied={false} />}
          <p className="rd-footnote text-rd-ink-3 mt-2">
            {namedIn(p.diff).includes(p.subject.id) ? null : (
              <>
                <RefName subject={p.subject} /> ·{" "}
              </>
            )}
            {formatAgo(p.at, now)} · {afterApproval(p.diff)}
          </p>
          <Decision proposal={p} />
        </Row>
      ))}
    </Rows>
  );
};

const percent = (rate: number) => `${Math.round(rate * 100)}%`;

const Sample = ({ sample }: { sample: ConsoleData["audit"]["sample"] }) => {
  const now = useNow();
  if (!sample) {
    return <EmptyLine>No sample scored yet.</EmptyLine>;
  }
  return (
    <div>
      <p className="rd-callout text-rd-ink rd-num">
        The last sample, {formatAgo(sample.at, now)}, agreed with the editor on{" "}
        {sample.agreed} of {sample.claims} claims ({percent(sample.rate)}), in{" "}
        <RefName subject={sample.story} />.
      </p>
      <p className="rd-footnote text-rd-ink-3 rd-num mt-1">
        {Object.entries(sample.byDimension)
          .map(([d, rate]) => `${words(d)} ${percent(rate)}`)
          .join(" · ")}
      </p>
    </div>
  );
};

const signed = (lean: number) =>
  `${lean < 0 ? "−" : "+"}${Math.abs(lean).toFixed(2)}`;

/** Every sample added up by bloc: whether the editor is harsher on one bloc's claims than another's. */
const Symmetry = ({
  symmetry,
}: {
  symmetry: ConsoleData["audit"]["symmetry"];
}) => {
  if (!symmetry || symmetry.blocs.length === 0) {
    return null;
  }
  return (
    <div>
      <p className="rd-callout text-rd-ink rd-num">
        {symmetry.spread === null
          ? "Symmetry is measured once two blocs each have eight sampled claims."
          : `Across every sample, the editor’s labels lean ${symmetry.spread.toFixed(2)} steps further from the blind auditor’s for one bloc than for another; 0 is even.`}
      </p>
      <p className="rd-footnote text-rd-ink-3 rd-num mt-1">
        {symmetry.blocs
          .map(
            (b) =>
              `${words(b.bloc)}: ${b.claims} claims, ${percent(b.rate)} agreed, lean ${signed(b.lean)}`
          )
          .join(" · ")}
      </p>
    </div>
  );
};

/** The audits the owner starts, each on tier 1 and confirmed first, and what the last ones found. */
export const AuditPanel = ({ audit }: { audit: ConsoleData["audit"] }) => {
  const now = useNow();
  const start = useStartAudit();
  return (
    <div className="space-y-5">
      <Sample sample={audit.sample} />
      <Symmetry symmetry={audit.symmetry} />
      <p className="rd-callout text-rd-ink-2">
        {audit.sinceAt
          ? `The last audit of recent edits read up to ${formatAgo(audit.sinceAt, now)}.`
          : "No audit of recent edits yet."}
      </p>
      <div className="flex flex-wrap gap-2">
        <ConfirmButton
          label="Audit recent edits…"
          question={`Audits up to eight stories edited since the last such audit, newest first, on tier 1: ${COST_PER_STORY}. Start it?`}
          confirm="Start"
          pending={start.isPending}
          onConfirm={() => start.mutate({ mode: "since" })}
        />
        <ConfirmButton
          label="Score a sample…"
          question={`Judges a story’s claims blind and scores the editor against it, on tier 1: ${COST_PER_STORY}. Start it?`}
          confirm="Start"
          pending={start.isPending}
          onConfirm={() => start.mutate({ mode: "sample" })}
        />
      </div>
    </div>
  );
};
