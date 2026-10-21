import { Link } from "@tanstack/react-router";
import { formatAgo } from "@world-ledger/reader/format";
import type { ReactNode } from "react";

import { useCorrect, usePauseSource } from "../data/console";
import type { ConsoleData } from "../data/console";
import { useNow } from "../data/now";
import { Row, Rows } from "../detail";
import { EmptyLine } from "../states";

// The console's sections, each a list of rows on the reader's two-column grid.

const QUIET_BUTTON =
  "rd-footnote rd-focus text-rd-accent rounded hover:underline disabled:opacity-60";

const dollars = (n: number): string =>
  n < 1 ? `$${n.toFixed(3)}` : `$${n.toFixed(2)}`;

const Meta = ({ children }: { children: ReactNode }) => (
  <p className="rd-footnote text-rd-ink-3 mt-1">{children}</p>
);

/** Spend by day, agent and model, with each day's total. */
export const CostTable = ({ rows }: { rows: ConsoleData["cost"] }) => {
  if (rows.length === 0) {
    return <EmptyLine>No model calls in the last seven days.</EmptyLine>;
  }
  const days = [...new Set(rows.map((r) => r.day))];
  return (
    <Rows>
      {days.map((day) => {
        const ofDay = rows.filter((r) => r.day === day);
        const total = ofDay.reduce((sum, r) => sum + r.costUsd, 0);
        return (
          <Row key={day} lead={<span className="rd-label">{day}</span>}>
            <p className="rd-callout text-rd-ink rd-num">
              {dollars(total)} in all
            </p>
            <ul className="mt-2 space-y-1">
              {ofDay.map((r) => (
                <li
                  key={`${r.agent}${r.model}`}
                  className="rd-footnote text-rd-ink-2 rd-num"
                >
                  {r.agent} on {r.model}: {dollars(r.costUsd)}, {r.sessions}{" "}
                  {r.sessions === 1 ? "session" : "sessions"}, {r.turns} turns
                </li>
              ))}
            </ul>
          </Row>
        );
      })}
    </Rows>
  );
};

export const SourceRows = ({
  sources,
}: {
  sources: ConsoleData["sources"];
}) => {
  const now = useNow();
  const pause = usePauseSource();
  return (
    <Rows>
      {sources.map((s) => (
        <Row
          key={s.id}
          wide
          lead={
            <span className="rd-label">
              {s.name}
              <span className="text-rd-ink-3 block font-normal">
                {s.bloc} · {s.country}
              </span>
            </span>
          }
        >
          <p className="rd-callout text-rd-ink rd-num">
            {s.found} found, {s.processed} read
            {s.paused ? " · paused" : ""}
            {s.active ? "" : " · retired"}
          </p>
          <Meta>
            {s.lastRun
              ? `Checked ${formatAgo(s.lastRun, now)}`
              : "Not checked yet"}
            {s.lastError ? ` · ${s.lastError}` : ""}
          </Meta>
          {s.active && (
            <button
              type="button"
              disabled={pause.isPending}
              onClick={() => pause.mutate({ id: s.id, paused: !s.paused })}
              className={`${QUIET_BUTTON} mt-1`}
            >
              {s.paused ? "Resume" : "Pause"}
            </button>
          )}
        </Row>
      ))}
    </Rows>
  );
};

/** A link to a record where the console knows its page, else its ID. */
const Subject = ({ kind, id }: { kind: string; id: string }) => {
  if (kind === "story") {
    return (
      <Link
        to="/stories/$id"
        params={{ id }}
        className="rd-focus rounded hover:underline"
      >
        Story {id}
      </Link>
    );
  }
  if (kind === "entity") {
    return (
      <Link
        to="/entities/$id"
        params={{ id }}
        className="rd-focus rounded hover:underline"
      >
        Entity {id}
      </Link>
    );
  }
  return (
    <span>
      {kind} {id}
    </span>
  );
};

const CORRECTABLE = new Set([
  "story",
  "event",
  "claim",
  "assertion",
  "entity",
  "relation",
  "topic",
] as const);
type Correctable = typeof CORRECTABLE extends Set<infer K> ? K : never;
const isCorrectable = (kind: string): kind is Correctable =>
  [...CORRECTABLE].some((k) => k === kind);

export const CorrectionRows = ({
  corrections,
}: {
  corrections: ConsoleData["corrections"];
}) => {
  const now = useNow();
  const correct = useCorrect();
  if (corrections.length === 0) {
    return <EmptyLine>Nothing hidden or deleted yet.</EmptyLine>;
  }
  // Undo reverses a record's latest correction, so only the newest of each record offers it.
  const latest = new Set<string>();
  return (
    <Rows>
      {corrections.map((c) => {
        const key = `${c.kind}:${c.subjectId}`;
        const undoable =
          !latest.has(key) && c.action !== "undo" && c.status === "applied";
        latest.add(key);
        const { kind } = c;
        return (
          <Row
            key={c.id}
            wide
            lead={<span className="rd-label capitalize">{c.action}</span>}
          >
            <p className="rd-callout text-rd-ink">
              <Subject kind={c.kind} id={c.subjectId} />
            </p>
            <Meta>
              {formatAgo(c.at, now)}
              {c.reason ? ` · ${c.reason}` : ""}
            </Meta>
            {undoable && isCorrectable(kind) && (
              <button
                type="button"
                disabled={correct.isPending}
                onClick={() =>
                  correct.mutate({
                    kind,
                    id: c.subjectId,
                    action: "undo",
                    reason: null,
                  })
                }
                className={`${QUIET_BUTTON} mt-1`}
              >
                Undo
              </button>
            )}
          </Row>
        );
      })}
    </Rows>
  );
};

export const MarkerRows = ({
  markers,
}: {
  markers: ConsoleData["markers"];
}) => {
  const now = useNow();
  if (markers.length === 0) {
    return <EmptyLine>Nothing flagged.</EmptyLine>;
  }
  return (
    <Rows>
      {markers.map((m) => (
        <Row
          key={m.id}
          wide
          lead={
            <span className="rd-label">
              {m.kind.replaceAll("_", " ")}
              <span className="text-rd-ink-3 block font-normal">
                {m.origin}, priority {m.priority}
              </span>
            </span>
          }
        >
          <p className="rd-callout text-rd-ink">{m.reason}</p>
          <Meta>
            <Subject kind={m.subjectKind} id={m.subjectId} /> ·{" "}
            {formatAgo(m.at, now)}
          </Meta>
        </Row>
      ))}
    </Rows>
  );
};
