import { Link } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { useState } from "react";

import { Ago } from "@/reading/ago";

import {
  useMakeLive,
  usePromptHistory,
  useRejectRevision,
  useRevisionText,
} from "../playground/data";
import type { Revision } from "../playground/data";
import { PartsDifference } from "../playground/prompt-diff";
import { AGENT_LABELS, madeWords, partWords } from "../playground/text";
import type { AgentKey } from "../playground/text";
import { LINK, Nothing, PRIMARY, ToneIcon } from "../ui";
import { WhyButton } from "../why";
import type { Learning } from "./data";

// Lessons (DESIGN.md §15.2): the revisions waiting for the owner, as cards with the teacher's
// reasoning, the change, the cases and the replay's verdicts, each approved or rejected with a
// why; and the lessons made live, with their faults before and since.

interface Verdict {
  runId: string;
  caseId: string | null;
  faultInLive: boolean | null;
  faultInCandidate: boolean | null;
  worse: boolean;
  reasons: string;
}

interface Evidence {
  runs: Verdict[];
  fixed: number;
  judged: number;
  controlsWorse: number;
  controls: number;
  grown: string[];
}

const isEvidence = (value: unknown): value is Evidence =>
  typeof value === "object" &&
  value !== null &&
  "runs" in value &&
  Array.isArray((value as { runs: unknown }).runs);

type VerdictTone = "good" | "warning" | "critical" | "neutral";

/** What the replay found on a case: the fault fixed, still there, or never there. */
const caseWords = (v: Verdict): { word: string; tone: VerdictTone } => {
  if (v.faultInCandidate === null) {
    return { word: "not judged", tone: "neutral" };
  }
  if (v.faultInCandidate) {
    return { word: "still wrong", tone: "critical" };
  }
  return v.faultInLive
    ? { word: "fixed", tone: "good" }
    : { word: "unchanged: the live run got it right too", tone: "neutral" };
};

/** One run's verdict in a word or two; a case can be right and still worse elsewhere. */
const verdictWords = (v: Verdict): { word: string; tone: VerdictTone } => {
  if (v.caseId === null) {
    return v.worse
      ? { word: "control worse", tone: "critical" }
      : { word: "control no worse", tone: "good" };
  }
  const found = caseWords(v);
  if (!v.worse) {
    return found;
  }
  return {
    word: `${found.word}, but worse elsewhere`,
    tone: found.tone === "critical" ? "critical" : "warning",
  };
};

// Changes near these rules get a second look (LEARNING-PLAN.md §6.2, guard rails).
const CORE =
  /attribut|quot|verbatim|literal|neutral|take sides|side|place name|west bank|judea|occupied|recognis/iu;

const VerdictLine = ({ v, label }: { v: Verdict; label: string }) => {
  const [open, setOpen] = useState(false);
  const { word, tone } = verdictWords(v);
  return (
    <li className="flex items-start gap-1.5 text-[12px]">
      <span className="mt-0.5">
        <ToneIcon tone={tone} />
      </span>
      <div className="min-w-0">
        <p className="text-rd-ink">
          <span className="font-medium">{label}:</span> {word}.
        </p>
        <p className={cn("text-rd-ink-2", !open && "line-clamp-2")}>
          {v.reasons}
        </p>
        <span className="flex gap-3">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className={cn(LINK, "text-[12px]")}
          >
            {open ? "Less" : "The judge's reasons"}
          </button>
          <Link
            to="/console"
            search={{ tab: "playground", run: v.runId }}
            className={cn(LINK, "text-[12px]")}
          >
            The runs
          </Link>
        </span>
      </div>
    </li>
  );
};

const Verdicts = ({
  evidence,
  labels,
}: {
  evidence: Evidence;
  labels: Readonly<Record<string, string>>;
}) => (
  <ul className="space-y-2">
    {evidence.runs.map((v, i) => (
      <VerdictLine
        key={v.runId}
        v={v}
        label={
          v.caseId === null
            ? `Control ${evidence.runs.slice(0, i + 1).filter((r) => r.caseId === null).length}`
            : (labels[v.caseId] ?? v.caseId)
        }
      />
    ))}
  </ul>
);

export const Folded = ({ text }: { text: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <p
        className={cn(
          "text-rd-ink-2 text-[13px] whitespace-pre-line",
          !open && "line-clamp-2"
        )}
      >
        {text}
      </p>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(LINK, "text-[12px]")}
      >
        {open ? "Less" : "More"}
      </button>
    </div>
  );
};

/** The replay's verdicts, or why there are none yet. */
const Replay = ({
  revision,
  labels,
}: {
  revision: Revision;
  labels: Readonly<Record<string, string>>;
}) => {
  const evidence = isEvidence(revision.evidence) ? revision.evidence : null;
  if (!evidence) {
    return (
      <p className="text-rd-ink-3 text-[12px]">
        {revision.kind === "lesson"
          ? "Its replay is running; its verdicts come here when the judge has read them."
          : "No replay: it did not come from the teacher."}
      </p>
    );
  }
  return (
    <div className="space-y-1">
      <p className="text-rd-ink-3 text-[12px] font-medium">
        Replay: fixed {evidence.fixed} of {evidence.judged} cases judged;
        {` ${evidence.controlsWorse} of ${evidence.controls} controls worse`}
        {evidence.grown.length > 0 &&
          `; grows ${evidence.grown.map(partWords).join(", ")} by more than a tenth`}
      </p>
      <Verdicts evidence={evidence} labels={labels} />
    </div>
  );
};

const LessonCard = ({
  revision,
  trial,
}: {
  revision: Revision;
  // From a trial run of the teacher, on a development session's cases.
  trial: boolean;
}) => {
  const text = useRevisionText(revision.id, true);
  const live = useMakeLive();
  const reject = useRejectRevision();
  const [diff, setDiff] = useState(false);
  const touchesCore = (text.data?.edits ?? []).some(
    (e) => CORE.test(e.find) || CORE.test(e.replace)
  );
  const agent = AGENT_LABELS[revision.agent as AgentKey] ?? revision.agent;
  return (
    <article className="bg-rd-bg space-y-2 rounded-lg p-3">
      <header className="text-[13px]">
        <span className="text-rd-ink font-semibold">
          {agent} r{revision.n}
        </span>{" "}
        <span className="text-rd-ink-3">
          {madeWords(revision)}, <Ago at={revision.createdAt} />
        </span>
        <p className="text-rd-ink">{revision.title}</p>
        {trial && (
          <p className="text-rd-ink-2 mt-1 flex items-center gap-1.5 text-[12px]">
            <span className="bg-rd-tile text-rd-ink-2 rounded-full px-1.5 text-[11px] leading-[18px]">
              Trial
            </span>
            From a trial of the teacher on a development session&rsquo;s cases,
            not yours.
          </p>
        )}
      </header>
      {touchesCore && (
        <p className="text-rd-ink flex items-start gap-1.5 text-[12px]">
          <span className="mt-0.5">
            <ToneIcon tone="warning" />
          </span>
          It touches attribution, literalness, neutrality or place names: check
          that it never weakens them.
        </p>
      )}
      {revision.why && <Folded text={revision.why} />}
      <Replay revision={revision} labels={text.data?.caseLabels ?? {}} />
      {revision.cases > 0 && text.data && (
        <p className="text-rd-ink-3 text-[12px]">
          Rests on{" "}
          {text.data.cases.map((id, i) => (
            <span key={id}>
              {i > 0 && ", "}
              <a href={`#case-${id}`} className={cn(LINK, "text-[12px]")}>
                {text.data?.caseLabels[id] ?? id}
              </a>
            </span>
          ))}
        </p>
      )}
      <button
        type="button"
        aria-expanded={diff}
        onClick={() => setDiff((d) => !d)}
        className={cn(LINK, "text-[12px]")}
      >
        {diff ? "Hide the change" : "Show the change"}
      </button>
      {diff && text.data?.parent && (
        <PartsDifference
          before={text.data.parent.parts}
          after={text.data.parts}
        />
      )}
      <div className="flex flex-wrap gap-2 pt-1">
        <WhyButton
          label="Approve…"
          className={PRIMARY}
          title={`Make ${agent} r${revision.n} live`}
          note="Sessions that start from now run it. A rollback is one click in the prompt history."
          action="Make live"
          mode="decision"
          pending={live.isPending}
          error={live.error?.message ?? null}
          onSubmit={(why, done) =>
            live.mutate({ id: revision.id, why }, { onSuccess: done })
          }
        />
        <WhyButton
          label="Reject…"
          className={cn(LINK, "px-2")}
          title={`Reject ${agent} r${revision.n}`}
          note="It stays in the history as rejected, with your reason; the teacher reads it."
          action="Reject"
          mode="decision"
          pending={reject.isPending}
          error={reject.error?.message ?? null}
          onSubmit={(why, done) =>
            reject.mutate({ id: revision.id, why }, { onSuccess: done })
          }
        />
      </div>
    </article>
  );
};

/** The proposed revisions, newest first, as cards. */
export const Waiting = ({ runs }: { runs: Learning["runs"] }) => {
  const trials = new Set(runs.filter((r) => r.trial).map((r) => r.id));
  const history = usePromptHistory();
  const proposed = (history.data?.agents ?? [])
    .flatMap((a) => a.revisions)
    .filter((r) => r.status === "proposed")
    .toSorted((a, b) => b.createdAt - a.createdAt);
  if (!history.data) {
    return <p className="text-rd-ink-3 py-2 text-[13px]">Loading…</p>;
  }
  if (proposed.length === 0) {
    return (
      <p className="text-rd-ink-3 py-2 text-[13px]">
        Nothing waits. The teacher&rsquo;s lessons come here with their replays.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {proposed.map((r) => (
        <LessonCard key={r.id} revision={r} trial={trials.has(r.author)} />
      ))}
    </div>
  );
};

const per100 = (v: number | null) => (v === null ? "—" : v.toFixed(1));

/** The lessons made live, with faults of their kind before and since. */
export const LiveLessons = ({ lessons }: { lessons: Learning["lessons"] }) => {
  if (lessons.length === 0) {
    return <Nothing>No lesson has gone live yet.</Nothing>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-rd-ink-3 text-left text-[12px]">
            <th scope="col" className="px-4 py-2 font-medium">
              Lesson
            </th>
            <th scope="col" className="px-4 py-2 font-medium">
              Live
            </th>
            <th scope="col" className="px-4 py-2 text-right font-medium">
              Its faults per 100, before
            </th>
            <th scope="col" className="px-4 py-2 text-right font-medium">
              Since
            </th>
            <th scope="col" className="px-4 py-2 text-right font-medium">
              Recurrences
            </th>
          </tr>
        </thead>
        <tbody>
          {lessons.map((l) => (
            <tr key={l.id} className="border-rd-hair border-t">
              <td className="px-4 py-2">
                <span className="font-medium">
                  {AGENT_LABELS[l.agent as AgentKey] ?? l.agent} r{l.n}
                </span>{" "}
                {l.title}
                {l.backWithTeacher && (
                  <span className="text-rd-ink ml-2 inline-flex items-center gap-1 text-[12px]">
                    <ToneIcon tone="warning" />
                    Back with the teacher
                  </span>
                )}
              </td>
              <td className="text-rd-ink-2 px-4 py-2 whitespace-nowrap">
                {l.status === "live" ? "Live" : "Retired"}
                {l.liveAt && (
                  <>
                    , from <Ago at={l.liveAt} />
                  </>
                )}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">
                {per100(l.before)}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">
                {per100(l.since)}
              </td>
              <td className="px-4 py-2 text-right tabular-nums">
                {l.recurrences}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
