import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { useState } from "react";

import { Ago } from "@/reader/ago";

import { BUTTON, LINK, Nothing, PRIMARY, ToneIcon } from "../ui";
import { WhySheet } from "../why";
import type { Why } from "../why";
import {
  useMakeLive,
  usePromptHistory,
  useRejectRevision,
  useRevisionText,
  useRollBack,
} from "./data";
import type { PromptHistory, Revision } from "./data";
import { Compare } from "./prompt-compare";
import { PartsDifference } from "./prompt-diff";
import { PromptEditor } from "./prompt-editor";
import {
  AGENT_LABELS,
  AGENTS,
  authorWords,
  madeWords,
  partWords,
} from "./text";
import type { AgentKey } from "./text";

// The prompt history (DESIGN.md §14.4, LEARNING-PLAN.md §6.1): each agent's live revision first,
// then every revision newest first, each opening to why it was made, its difference from its
// parent and its decision. Moving the live revision always asks why (§15.1).

const firstLine = (text: string | null) => text?.split("\n")[0] ?? "";

const judgedWords = (r: Revision) => {
  if (!r.judged) {
    return null;
  }
  const score = r.judged.score === null ? "" : `, ${r.judged.score}/10`;
  if (r.judged.best) {
    return `the advisor's best${score}`;
  }
  return r.judged.verdict ? `judged ${r.judged.verdict}${score}` : "not judged";
};

/** The playground run a revision's replay ran in, where its evidence names one. */
const evidenceRun = (evidence: unknown): string | null => {
  if (evidence && typeof evidence === "object" && "runId" in evidence) {
    const { runId } = evidence as { runId: unknown };
    return typeof runId === "string" ? runId : null;
  }
  return null;
};

type Move = "live" | "reject" | "back";

const MOVE_ACTION: Record<Move, string> = {
  live: "Make live",
  reject: "Reject",
  back: "Roll back",
};

const moveTitle = (move: Move, agent: AgentKey, n: number) => {
  const name = `${AGENT_LABELS[agent]} r${n}`;
  if (move === "live") {
    return `Make ${name} live`;
  }
  if (move === "reject") {
    return `Reject ${name}`;
  }
  return `Roll the ${AGENT_LABELS[agent].toLowerCase()} back to r${n}`;
};

const Moves = ({ revision }: { revision: Revision }) => {
  const [move, setMove] = useState<Move | null>(null);
  const live = useMakeLive();
  const reject = useRejectRevision();
  const back = useRollBack();
  const pending = live.isPending || reject.isPending || back.isPending;
  const error = live.error ?? reject.error ?? back.error;
  const close = () => setMove(null);
  const submit = ({ reason }: Why) => {
    const options = {
      onSuccess: (outcome: { ok: boolean }) => outcome.ok && close(),
    };
    if (move === "live") {
      live.mutate({ id: revision.id, why: reason }, options);
    } else if (move === "reject") {
      reject.mutate({ id: revision.id, why: reason }, options);
    } else if (move === "back") {
      back.mutate({ to: revision.id, why: reason }, options);
    }
  };
  const open = revision.status === "draft" || revision.status === "proposed";
  if (!open && revision.status !== "retired") {
    return null;
  }
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      {open && (
        <>
          <button
            type="button"
            onClick={() => setMove("live")}
            className={PRIMARY}
          >
            Make live
          </button>
          <button
            type="button"
            onClick={() => setMove("reject")}
            className={BUTTON}
          >
            Reject
          </button>
        </>
      )}
      {revision.status === "retired" && (
        <button
          type="button"
          onClick={() => setMove("back")}
          className={BUTTON}
        >
          Roll back to this
        </button>
      )}
      {move && (
        <WhySheet
          title={moveTitle(move, revision.agent, revision.n)}
          action={MOVE_ACTION[move]}
          mode="decision"
          pending={pending}
          error={error?.message ?? null}
          onSubmit={submit}
          onCancel={close}
        />
      )}
    </div>
  );
};

const Decided = ({ revision }: { revision: Revision }) => {
  if (!revision.decidedBy || revision.decidedAt === null) {
    return null;
  }
  const verb = revision.status === "rejected" ? "Rejected" : "Made live";
  return (
    <p className="text-rd-ink-2 text-[12px]">
      {verb} by {authorWords(revision.decidedBy)},{" "}
      <Ago at={revision.decidedAt} />
      {revision.decidedWhy && `: ${revision.decidedWhy}`}
    </p>
  );
};

const Conflicts = ({ revision }: { revision: Revision }) =>
  revision.conflicts && revision.conflicts.length > 0 ? (
    <div className="space-y-0.5">
      {revision.conflicts.map((c) => (
        <p
          key={c.part}
          className="text-rd-ink flex items-start gap-1.5 text-[12px]"
        >
          <span className="mt-0.5">
            <ToneIcon tone="warning" />
          </span>
          <span>
            {partWords(c.part)}: {c.reason}
          </span>
        </p>
      ))}
    </div>
  ) : null;

const Opened = ({ revision }: { revision: Revision }) => {
  const text = useRevisionText(revision.id, true);
  const run = evidenceRun(revision.evidence);
  return (
    <div className="space-y-2 pt-2 pb-1">
      {revision.why && (
        <p className="text-rd-ink-2 text-[13px] whitespace-pre-line">
          {revision.why}
        </p>
      )}
      <Decided revision={revision} />
      <Conflicts revision={revision} />
      {run && (
        <Link
          to="/console"
          search={{ tab: "playground", run }}
          className={cn(LINK, "text-[12px]")}
        >
          The replay that tested it
        </Link>
      )}
      {text.data?.cases && text.data.cases.length > 0 && (
        <p className="text-rd-ink-3 text-[12px]">
          Rests on {text.data.cases.join(", ")}
        </p>
      )}
      {text.data?.parent && (
        <PartsDifference
          before={text.data.parent.parts}
          after={text.data.parts}
        />
      )}
      {text.data && !text.data.parent && (
        <p className="text-rd-ink-3 text-[12px]">
          The first revision: the code&rsquo;s text as it shipped.
        </p>
      )}
      {text.isPending && (
        <p className="text-rd-ink-3 text-[12px]">Loading the text…</p>
      )}
      <Moves revision={revision} />
    </div>
  );
};

const STATUS_TONE = {
  live: "good",
  proposed: "warning",
  draft: "neutral",
  retired: "neutral",
  rejected: "neutral",
} as const;

const RevisionRow = ({ revision }: { revision: Revision }) => {
  const [open, setOpen] = useState(false);
  const judged = judgedWords(revision);
  const changed = revision.changed.map(partWords).join(", ");
  return (
    <li className="py-1.5">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rd-focus hover:bg-rd-tile-hover -mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1 text-left"
      >
        <span className="flex flex-wrap items-center gap-x-2 text-[13px]">
          <span className="text-rd-ink font-medium tabular-nums">
            r{revision.n}
          </span>
          <span className="text-rd-ink">{revision.title}</span>
          <span className="text-rd-ink-3 inline-flex items-center gap-1 text-[12px]">
            <ToneIcon tone={STATUS_TONE[revision.status]} />
            {revision.status}
          </span>
        </span>
        <span className="text-rd-ink-3 block text-[12px]">
          {madeWords(revision)}, <Ago at={revision.createdAt} />
          {changed && ` · changes ${changed}`}
          {revision.cases > 0 &&
            ` · ${revision.cases} ${revision.cases === 1 ? "case" : "cases"}`}
          {judged && ` · ${judged}`}
        </span>
        {!open && revision.why && (
          <span className="text-rd-ink-2 block truncate text-[12px]">
            {firstLine(revision.why)}
          </span>
        )}
      </button>
      {open && <Opened revision={revision} />}
    </li>
  );
};

/** A draft the advisor tried in a round and did not keep. */
const untried = (r: Revision) =>
  r.judged !== null && !r.judged.best && r.status === "draft";

const History = ({ revisions }: { revisions: Revision[] }) => {
  const [open, setOpen] = useState(false);
  const shown = revisions.filter((r) => !untried(r));
  const folded = revisions.filter(untried);
  return (
    <section aria-label="History" className="space-y-1">
      <h3 className="text-rd-ink-3 text-[12px] font-medium">History</h3>
      <ul className="divide-rd-hair divide-y">
        {shown.map((r) => (
          <RevisionRow key={r.id} revision={r} />
        ))}
      </ul>
      {folded.length > 0 && (
        <div>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className={cn(LINK, "text-[12px]")}
          >
            {open ? "Hide" : "Show"} {folded.length}{" "}
            {folded.length === 1 ? "draft" : "drafts"} the advisor tried and did
            not keep
          </button>
          {open && (
            <ul className="divide-rd-hair divide-y">
              {folded.map((r) => (
                <RevisionRow key={r.id} revision={r} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
};

const LiveCard = ({
  agent,
  live,
}: {
  agent: AgentKey;
  live: Revision | undefined;
}) => {
  if (!live) {
    return (
      <p className="text-rd-ink-3 text-[13px]">
        No history yet: it starts from the code on the next deploy.
      </p>
    );
  }
  const since = live.liveAt ?? live.createdAt;
  return (
    <div className="bg-rd-bg rounded-lg px-3 py-2.5">
      <p className="text-rd-ink text-[13px]">
        <span className="font-semibold">
          {AGENT_LABELS[agent]} r{live.n}
        </span>{" "}
        is live: {live.title}
      </p>
      <p className="text-rd-ink-3 text-[12px]">
        Live since <Ago at={since} />
        {live.decidedBy &&
          `, made live by ${authorWords(live.decidedBy)}${live.decidedWhy ? `: ${live.decidedWhy}` : ""}`}
        . Built on the code&rsquo;s {live.shipped}.
      </p>
    </div>
  );
};

type Opening = "draft" | "compare" | null;

const AgentHistory = ({
  agent,
  history,
}: {
  agent: AgentKey;
  history: PromptHistory["agents"][number];
}) => {
  const [opening, setOpening] = useState<Opening>(null);
  const live = history.revisions.find((r) => r.id === history.live);
  const toggle = (next: Opening) =>
    setOpening((now) => (now === next ? null : next));
  return (
    <div className="space-y-3">
      <LiveCard agent={agent} live={live} />
      {live && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            aria-expanded={opening === "draft"}
            onClick={() => toggle("draft")}
            className={BUTTON}
          >
            New draft
          </button>
          {history.revisions.length > 1 && (
            <button
              type="button"
              aria-expanded={opening === "compare"}
              onClick={() => toggle("compare")}
              className={BUTTON}
            >
              Compare two
            </button>
          )}
        </div>
      )}
      {opening === "draft" && live && (
        <PromptEditor
          agent={agent}
          revisions={history.revisions}
          live={live}
          onSaved={() => setOpening(null)}
        />
      )}
      {opening === "compare" && live && (
        <Compare revisions={history.revisions} live={live} />
      )}
      <History revisions={history.revisions} />
    </div>
  );
};

export const PromptsPanel = () => {
  const history = usePromptHistory();
  const [agent, setAgent] = useState<AgentKey>("reader");
  if (!history.data) {
    return (
      <Nothing>
        {history.isError ? "The prompts did not load." : "Loading prompts…"}
      </Nothing>
    );
  }
  const own = history.data.agents.find((a) => a.agent === agent);
  return (
    <div className="space-y-3">
      <fieldset className="bg-rd-bg inline-flex rounded-lg p-0.5">
        <legend className="sr-only">Agent</legend>
        {AGENTS.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={agent === key}
            onClick={() => setAgent(key)}
            className={cn(
              "rd-focus h-7 rounded-md px-3 text-[13px]",
              agent === key
                ? "bg-rd-tile text-rd-ink font-medium"
                : "text-rd-ink-2"
            )}
          >
            {AGENT_LABELS[key]}
          </button>
        ))}
      </fieldset>
      {own && <AgentHistory key={agent} agent={agent} history={own} />}
    </div>
  );
};
