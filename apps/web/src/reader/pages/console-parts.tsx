import { formatAgo } from "@world-ledger/reader/format";
import type { ReactNode } from "react";

import { useCorrect, usePauseSource } from "../data/console";
import type { ConsoleData } from "../data/console";
import { useNow } from "../data/now";
import { Row, Rows } from "../detail";
import { EmptyLine } from "../states";
import {
  DiffView,
  QUIET_BUTTON,
  RefName,
  labelOf,
  reasonText,
} from "./console-audit";

// The console's sections, each a list of rows on the reader's two-column grid.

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

const ACTION: Record<string, string> = {
  hide: "Hidden",
  delete: "Deleted",
  undo: "Undone",
  audit_edit: "Audit edit",
  rename: "Renamed",
};

const actionOf = (c: ConsoleData["corrections"][number]) =>
  c.status === "rejected"
    ? "Rejected"
    : (ACTION[c.action] ?? labelOf(c.action));

/** Corrections newest first: the owner's, and the auditor's edits with what they changed. */
export const CorrectionRows = ({
  corrections,
}: {
  corrections: ConsoleData["corrections"];
}) => {
  const now = useNow();
  const correct = useCorrect();
  if (corrections.length === 0) {
    return <EmptyLine>Nothing hidden, deleted or edited yet.</EmptyLine>;
  }
  return (
    <Rows>
      {corrections.map((c) => {
        const { kind, id } = c.subject;
        return (
          <Row
            key={c.id}
            wide
            lead={
              <span className="rd-label">
                {actionOf(c)}
                <span className="text-rd-ink-3 block font-normal">
                  {c.agent ? `by the ${c.agent}` : "by the owner"}
                </span>
              </span>
            }
          >
            <p className="rd-callout text-rd-ink">
              <RefName subject={c.subject} />
            </p>
            {c.diff && c.diff.kind !== "hide" && (
              <DiffView diff={c.diff} applied />
            )}
            <Meta>
              {formatAgo(c.at, now)}
              {c.reason ? ` · ${reasonText(c.reason)}` : ""}
              {c.undone ? " · undone since" : ""}
            </Meta>
            {c.undoable && isCorrectable(kind) && (
              <button
                type="button"
                disabled={correct.isPending}
                onClick={() =>
                  correct.mutate({ kind, id, action: "undo", reason: null })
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
              {labelOf(m.kind)}
              <span className="text-rd-ink-3 block font-normal">
                {m.origin}, priority {m.priority}
              </span>
            </span>
          }
        >
          <p className="rd-callout text-rd-ink">{m.reason}</p>
          <Meta>
            <RefName subject={m.subject} /> · {formatAgo(m.at, now)}
          </Meta>
        </Row>
      ))}
    </Rows>
  );
};
