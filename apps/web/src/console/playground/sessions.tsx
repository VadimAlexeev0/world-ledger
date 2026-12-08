import { cn } from "@world-ledger/ui/lib/utils";
import { useState } from "react";

import { duration, usd } from "../format";
import { Nothing, ToneIcon } from "../ui";
import type { Tone } from "../ui";
import { useTranscript } from "./data";
import type { SessionView, Transcript } from "./data";
import { Fold } from "./folds";
import { SESSION_AGENTS, tookOf } from "./text";

// A column's agent sessions (design.md §14.3): one fold each, aligned with the same agent's session
// on the same subject in the other columns. Opened, a session shows its turns and then every
// message in order, long ones folded to their first lines.

const TONE: Record<SessionView["status"], Tone> = {
  waiting: "neutral",
  running: "neutral",
  done: "good",
  failed: "critical",
};

// Longer messages fold to this many characters.
const SHORT = 480;
const REJECTED = /^Rejected\./u;

const MessageText = ({
  text,
  mono = false,
  folded = false,
}: {
  text: string;
  mono?: boolean;
  folded?: boolean;
}) => {
  const long = text.length > SHORT;
  const [open, setOpen] = useState(!(folded || long));
  return (
    <div>
      <pre
        className={cn(
          "text-rd-ink text-[12px] leading-relaxed break-words whitespace-pre-wrap",
          mono ? "font-mono" : "font-sans"
        )}
      >
        {open ? text : `${text.slice(0, folded ? 160 : SHORT)}…`}
      </pre>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rd-focus text-rd-accent rounded text-[11px] hover:underline"
        >
          Show all {text.length.toLocaleString("en-GB")} characters
        </button>
      )}
    </div>
  );
};

const ROLE: Record<Transcript["messages"][number]["role"], string> = {
  system: "System",
  user: "Harness",
  assistant: "Model",
  tool: "Tool result",
};

export const Messages = ({ transcript }: { transcript: Transcript }) => (
  <ol className="space-y-2">
    {transcript.messages.map((m, i) => {
      const rejected = m.role === "user" && REJECTED.test(m.content ?? "");
      return (
        // oxlint-disable-next-line react/no-array-index-key -- messages are a sequence
        <li
          key={i}
          className={cn(
            "rounded-lg px-2.5 py-1.5",
            m.role === "assistant" ? "bg-rd-bg" : "",
            rejected && "ring-1 ring-[var(--cs-warning)]"
          )}
        >
          <p
            className={cn(
              "mb-0.5 text-[11px] font-medium",
              rejected ? "text-rd-ink" : "text-rd-ink-3"
            )}
          >
            {rejected ? "Harness: rejected" : ROLE[m.role]}
          </p>
          {m.content && (
            <MessageText
              text={m.content}
              folded={m.role === "system" || m.role === "tool"}
            />
          )}
          {(m.tool_calls ?? []).map((call, j) => (
            // oxlint-disable-next-line react/no-array-index-key -- calls are in the model's order
            <div key={j} className="mt-1">
              <p className="text-rd-accent font-mono text-[11px]">
                {call.function.name}
              </p>
              <MessageText text={call.function.arguments} mono />
            </div>
          ))}
        </li>
      );
    })}
  </ol>
);

const Turns = ({ transcript }: { transcript: Transcript }) => (
  <table className="mb-3 w-full text-[12px]">
    <caption className="sr-only">Turns</caption>
    <thead>
      <tr className="text-rd-ink-3 border-rd-hair border-b text-[11px]">
        <th scope="col" className="py-1 text-left font-medium">
          Turn
        </th>
        <th scope="col" className="py-1 text-left font-medium">
          Phase
        </th>
        <th scope="col" className="py-1 text-left font-medium">
          Outcome
        </th>
        <th scope="col" className="py-1 text-right font-medium">
          Tokens
        </th>
        <th scope="col" className="py-1 text-right font-medium">
          Cost
        </th>
        <th scope="col" className="py-1 text-right font-medium">
          Time
        </th>
      </tr>
    </thead>
    <tbody className="divide-rd-hair divide-y">
      {transcript.turns.map((t) => (
        <tr key={t.n} title={(t.errors ?? []).join("\n") || undefined}>
          <td className="py-1 tabular-nums">{t.n}</td>
          <td className="py-1">{t.phase}</td>
          <td
            className={cn(
              "py-1",
              t.outcome === "rejected" && "text-rd-ink font-medium"
            )}
          >
            {t.outcome}
          </td>
          <td className="py-1 text-right tabular-nums">
            {t.inputTokens.toLocaleString("en-GB")} /{" "}
            {t.outputTokens.toLocaleString("en-GB")}
          </td>
          <td className="py-1 text-right tabular-nums">{usd(t.costUsd)}</td>
          <td className="py-1 text-right tabular-nums">
            {duration(t.latencyMs)}
          </td>
        </tr>
      ))}
    </tbody>
  </table>
);

const SessionBody = ({ session }: { session: SessionView }) => {
  const query = useTranscript(session.id, session.hasTranscript);
  if (!session.hasTranscript) {
    return (
      <p className="text-rd-ink-3 text-[12px]">
        {session.status === "running"
          ? `Running: ${session.turns} turns so far.`
          : "No transcript was kept."}
      </p>
    );
  }
  if (!query.data) {
    return (
      <Nothing>
        {query.isError
          ? "The transcript did not load."
          : "Loading the transcript…"}
      </Nothing>
    );
  }
  return (
    <div>
      {session.outcome && (
        <p className="text-rd-ink-2 mb-2 text-[12px]">{session.outcome}</p>
      )}
      <Turns transcript={query.data} />
      <Messages transcript={query.data} />
    </div>
  );
};

export const SessionsView = ({ sessions }: { sessions: SessionView[] }) => {
  if (sessions.length === 0) {
    return <p className="text-rd-ink-3 text-[13px]">No session yet.</p>;
  }
  return (
    <div className="space-y-0.5">
      {sessions.map((s) => {
        const took = tookOf(s.startedAt, s.endedAt);
        return (
          <Fold
            key={s.id}
            foldKey={`session:${s.agent}:${s.subjectId}`}
            title={
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <ToneIcon tone={TONE[s.status]} />
                <span className="shrink-0">
                  {SESSION_AGENTS[s.agent] ?? s.agent}
                </span>
                {s.agent !== "reader" && (
                  <span className="text-rd-ink-2 truncate font-normal">
                    {s.subjectName ?? s.subjectId}
                  </span>
                )}
              </span>
            }
            aside={`${s.turns} turns · ${usd(s.costUsd)}${took === null ? "" : ` · ${duration(took)}`}`}
          >
            <p className="text-rd-ink-3 mb-2 font-mono text-[11px]">
              {s.id} · {s.model ?? "no model yet"}
            </p>
            <SessionBody session={s} />
          </Fold>
        );
      })}
    </div>
  );
};
