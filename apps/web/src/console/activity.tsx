import { createColumnHelper, useTable } from "@tanstack/react-table";
import { useState } from "react";

import { Ago } from "@/reading/ago";
import { useActivity } from "@/reading/data/console";
import type { ActivityFilter, SessionRow } from "@/reading/data/console";
import { useNow } from "@/reading/data/now";

import { RefName } from "./audit";
import { DataTable, consoleFeatures } from "./data-table";
import { AGENT_COLORS, AGENT_KEYS, AGENT_NAMES, duration, usd } from "./format";
import { Nothing, Pager, Panel, Select, ToneIcon } from "./ui";
import type { Tone } from "./ui";

// The Activity tab (DESIGN.md §13.3): every agent session, newest first, 50 a page from the server,
// filtered by agent and by status. The Overview shows the first eight in the same table.

const PAGE_SIZE = 50;
// A session that has taken no turn in this long has stalled: its Workflow is not running it.
const STALLED_MS = 30 * 60_000;

const STATUS_WORD: Record<SessionRow["status"], string> = {
  running: "Running",
  done: "Done",
  skipped: "Turned away",
  failed: "Failed",
};

const STATUS_TONE: Record<SessionRow["status"], Tone> = {
  running: "neutral",
  done: "good",
  skipped: "neutral",
  failed: "critical",
};

const CLOCK = / at clock \d+$/u;

/** "filed at clock 12" → "Filed"; a reader's reason for turning a document away as it is. */
const outcomeText = (outcome: string | null): string | null => {
  if (!outcome) {
    return null;
  }
  const text = outcome.replace(CLOCK, "");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
};

const stalled = (s: SessionRow, now: number) =>
  s.status === "running" && s.turns === 0 && now - s.startedAt > STALLED_MS;

/** A stalled session warns; a failure that ran again since no longer alarms. */
const toneOf = (session: SessionRow, late: boolean): Tone => {
  if (late) {
    return "warning";
  }
  return session.ranAgain ? "neutral" : STATUS_TONE[session.status];
};

const StatusCell = ({ session }: { session: SessionRow }) => {
  const now = useNow();
  const late = stalled(session, now);
  const outcome = outcomeText(session.outcome);
  return (
    <div className="min-w-0">
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
        <ToneIcon tone={toneOf(session, late)} />
        {late ? "Stalled" : STATUS_WORD[session.status]}
      </span>
      {session.ranAgain && (
        <p className="text-rd-ink-2 text-[12px]">
          Ran again since and finished.
        </p>
      )}
      {outcome && session.status !== "done" && (
        <p className="text-rd-ink-3 line-clamp-1 text-[12px]" title={outcome}>
          {outcome}
        </p>
      )}
    </div>
  );
};

const AgentCell = ({ agent }: { agent: SessionRow["agent"] }) => (
  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
    <span
      aria-hidden="true"
      className="size-2 shrink-0 rounded-full"
      style={{ background: AGENT_COLORS[agent] }}
    />
    {AGENT_NAMES[agent]}
  </span>
);

const helper = createColumnHelper<typeof consoleFeatures, SessionRow>();

const columns = helper.columns([
  helper.accessor("startedAt", {
    header: "Started",
    enableSorting: false,
    cell: (c) => (
      <span className="whitespace-nowrap">
        <Ago at={c.getValue()} />
      </span>
    ),
  }),
  helper.accessor("agent", {
    header: "Agent",
    enableSorting: false,
    cell: (c) => <AgentCell agent={c.getValue()} />,
  }),
  helper.accessor("subject", {
    header: "Subject",
    enableSorting: false,
    meta: { width: "min-w-48" },
    cell: (c) => (
      <span className="line-clamp-2">
        <RefName subject={c.getValue()} />
      </span>
    ),
  }),
  helper.accessor("status", {
    header: "Status",
    enableSorting: false,
    meta: { width: "min-w-36 max-w-72" },
    cell: (c) => <StatusCell session={c.row.original} />,
  }),
  helper.accessor("turns", {
    header: "Turns",
    enableSorting: false,
    meta: { align: "right" },
  }),
  helper.accessor("costUsd", {
    header: "Cost",
    enableSorting: false,
    meta: { align: "right" },
    cell: (c) => usd(c.getValue()),
  }),
  helper.accessor(
    (s) => (s.endedAt === null ? null : s.endedAt - s.startedAt),
    {
      id: "took",
      header: "Took",
      enableSorting: false,
      meta: { align: "right" },
      cell: (c) => {
        const took = c.getValue();
        return took === null ? "—" : duration(took);
      },
    }
  ),
  helper.accessor("model", {
    header: "Model",
    enableSorting: false,
    cell: (c) => (
      <span className="text-rd-ink-2 text-[13px] whitespace-nowrap">
        {c.getValue() ?? "—"}
      </span>
    ),
  }),
]);

// The Overview's latest sessions sit in a narrower panel: when, who, what and how it ended.
const COMPACT = new Set(["startedAt", "agent", "subject", "status", "costUsd"]);
// Accessor columns carry their key; display and computed ones an id.
const compactColumns = columns.filter((c) =>
  COMPACT.has("accessorKey" in c ? String(c.accessorKey) : (c.id ?? ""))
);

/** Sessions as a table: the Activity tab's page, or the Overview's latest. */
export const SessionTable = ({
  rows,
  pending,
  compact = false,
}: {
  rows: SessionRow[];
  pending: boolean;
  compact?: boolean;
}) => {
  const table = useTable({
    features: consoleFeatures,
    columns: compact ? compactColumns : columns,
    data: rows,
  });
  return (
    <DataTable
      table={table}
      label="Agent sessions"
      empty={
        <Nothing>
          {pending ? "Loading sessions…" : "No session matches."}
        </Nothing>
      }
    />
  );
};

const NONE: SessionRow[] = [];

const AGENT_OPTIONS = [
  { value: "", label: "Every agent" },
  ...AGENT_KEYS.map((a) => ({ value: a, label: AGENT_NAMES[a] })),
];

const STATUS_OPTIONS = [
  { value: "", label: "Every status" },
  ...Object.entries(STATUS_WORD).map(([value, label]) => ({ value, label })),
];

const isAgent = (
  value: string
): value is NonNullable<ActivityFilter["agent"]> =>
  AGENT_KEYS.some((a) => a === value);
const isStatus = (
  value: string
): value is NonNullable<ActivityFilter["status"]> => value in STATUS_WORD;

export const ActivityTab = ({
  initialStatus,
}: {
  initialStatus?: ActivityFilter["status"];
}) => {
  const [page, setPage] = useState(0);
  const [agent, setAgent] = useState("");
  const [status, setStatus] = useState<string>(initialStatus ?? "");
  const query = useActivity({
    page,
    size: PAGE_SIZE,
    ...(isAgent(agent) ? { agent } : {}),
    ...(isStatus(status) ? { status } : {}),
  });
  const refilter = (set: (value: string) => void) => (value: string) => {
    set(value);
    setPage(0);
  };
  return (
    <Panel
      title="Agent sessions"
      flush
      actions={
        <>
          <Select
            label="Agent"
            value={agent}
            onChange={refilter(setAgent)}
            options={AGENT_OPTIONS}
          />
          <Select
            label="Status"
            value={status}
            onChange={refilter(setStatus)}
            options={STATUS_OPTIONS}
          />
          <Pager
            page={page}
            size={PAGE_SIZE}
            total={query.data?.total ?? 0}
            onPage={setPage}
          />
        </>
      }
    >
      <div className={query.isPlaceholderData ? "opacity-60" : undefined}>
        <SessionTable
          rows={query.data?.rows ?? NONE}
          pending={query.isPending}
        />
      </div>
    </Panel>
  );
};
