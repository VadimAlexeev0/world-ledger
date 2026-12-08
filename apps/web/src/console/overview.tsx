import { Link } from "@tanstack/react-router";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { useConsoleOverview, useConsoleStatus } from "@/reading/data/console";
import type { ConsoleOverview, ConsoleStatus } from "@/reading/data/console";

import { SessionTable } from "./activity";
import { ColumnChart, Legend, Sparkline } from "./charts";
import type { Series } from "./charts";
import {
  AGENT_COLORS,
  AGENT_KEYS,
  AGENT_NAMES,
  compact,
  count,
  usd,
  usdTick,
} from "./format";
import { anthropicTone, budgetTone, captureTone, creditTone } from "./status";
import type { ConsoleTab } from "./tabs";
import { LINK, Meter, Nothing, Panel, Stat, ToneIcon } from "./ui";
import type { Tone } from "./ui";

// The Overview tab (design.md §13.3): the state in six figures, two weeks in two charts, what waits
// for the owner, the ledger's size and the latest sessions.

const AGENT_SERIES: Series[] = AGENT_KEYS.map((a) => ({
  key: a,
  label: AGENT_NAMES[a],
  color: AGENT_COLORS[a],
}));

// What became of each day's captures, in the validated order (§13.4). Documents filtered at capture
// (a listing's baseline, digests, relays, paywalls) are counted in the stat, not drawn.
const OUTCOME_SERIES: Series[] = [
  { key: "read", label: "Read", color: "var(--cs-read)" },
  { key: "turned_away", label: "Turned away", color: "var(--cs-turned)" },
  { key: "failed", label: "Failed", color: "var(--cs-critical)" },
  { key: "waiting", label: "Waiting", color: "var(--cs-waiting)" },
];

type DayValues = Record<string, Record<string, number>>;

const byDay = <T extends { day: string }>(
  rows: readonly T[],
  key: (row: T) => string,
  value: (row: T) => number
): DayValues => {
  const out: DayValues = {};
  for (const row of rows) {
    const day = out[row.day] ?? {};
    day[key(row)] = (day[key(row)] ?? 0) + value(row);
    out[row.day] = day;
  }
  return out;
};

const TabLink = ({
  tab,
  children,
}: {
  tab: ConsoleTab;
  children: ReactNode;
}) => (
  <Link to="/console" search={{ tab }} className={LINK}>
    {children}
  </Link>
);

const Stats = ({
  status,
  overview,
}: {
  status: ConsoleStatus;
  overview: ConsoleOverview;
}) => {
  const { budget, credit, waiting } = status;
  const { day, week } = overview;
  const daily = overview.days.map((d) =>
    overview.spend
      .filter((s) => s.day === d)
      .reduce((sum, s) => sum + s.costUsd, 0)
  );
  const perRead = week.read > 0 ? week.spent / week.read : null;
  const turnedAndFailed = [
    day.turnedAway > 0 ? `${count(day.turnedAway)} turned away` : null,
    day.failedReads > 0 ? `${count(day.failedReads)} failed` : null,
  ].filter(Boolean);
  return (
    <div className="tablet:grid-cols-3 desktop:grid-cols-6 grid grid-cols-2 gap-3">
      <Stat
        label="Spent today"
        value={usd(budget.spent)}
        tone={budgetTone(budget)}
      >
        {budget.cap === null ? (
          "The daily cap is unknown"
        ) : (
          <>
            <Meter
              value={budget.spent}
              max={budget.cap}
              tone={budgetTone(budget)}
            />
            <span className="mt-1 block">of the {usd(budget.cap)} cap</span>
          </>
        )}
        <Sparkline
          values={daily}
          label={`Spend over ${overview.days.length} days`}
        />
      </Stat>
      <Stat
        label="Credit left"
        value={credit ? usd(credit.left) : "—"}
        tone={creditTone(credit)}
      >
        at OpenRouter
        {status.anthropic && "left" in status.anthropic ? (
          <span className="mt-1 block">
            {usd(status.anthropic.left)} at Anthropic
          </span>
        ) : (
          <span className="mt-1 block">
            Anthropic: set its balance up in the header
          </span>
        )}
      </Stat>
      <Stat label="Captured, 24h" value={compact(day.captured)}>
        {count(day.filtered)} more filtered at capture
        {day.failed > 0 ? `, ${count(day.failed)} failed` : ""}
      </Stat>
      <Stat label="Read, 24h" value={compact(day.read)}>
        {turnedAndFailed.length > 0
          ? turnedAndFailed.join(" · ")
          : "None turned away or failed"}
      </Stat>
      <Stat label="Waiting to be read" value={compact(waiting)}>
        <TabLink tab="queue">Pick some to read now</TabLink>
      </Stat>
      <Stat
        label="Cost per read, 7d"
        value={perRead === null ? "—" : usd(perRead)}
      >
        {usd(week.spent)} over {count(week.read)}{" "}
        {week.read === 1 ? "document" : "documents"}, editors included
      </Stat>
    </div>
  );
};

const TableToggle = ({
  table,
  onToggle,
}: {
  table: boolean;
  onToggle: () => void;
}) => (
  <button
    type="button"
    aria-pressed={table}
    onClick={onToggle}
    className="rd-focus text-rd-ink-2 hover:text-rd-ink rounded text-[12px] font-medium"
  >
    {table ? "Chart" : "Table"}
  </button>
);

const ChartPanel = ({
  title,
  series,
  children,
}: {
  title: string;
  series: readonly Series[];
  children: (asTable: boolean) => ReactNode;
}) => {
  const [table, setTable] = useState(false);
  return (
    <Panel
      title={title}
      actions={
        <TableToggle table={table} onToggle={() => setTable((t) => !t)} />
      }
    >
      <div className="mb-3">
        <Legend series={series} />
      </div>
      {children(table)}
    </Panel>
  );
};

const Charts = ({
  status,
  overview,
}: {
  status: ConsoleStatus;
  overview: ConsoleOverview;
}) => {
  const spend = byDay(
    overview.spend,
    (r) => r.agent,
    (r) => r.costUsd
  );
  const captures = byDay(
    overview.captures,
    (r) => r.outcome,
    (r) => r.n
  );
  const { cap } = status.budget;
  return (
    <div className="desktop:grid-cols-2 grid gap-3">
      <ChartPanel
        title={`Spend by agent, ${overview.days.length} days`}
        series={AGENT_SERIES}
      >
        {(asTable) => (
          <ColumnChart
            label="Model spend by agent and day"
            days={overview.days}
            series={AGENT_SERIES}
            values={spend}
            format={usd}
            tick={usdTick}
            asTable={asTable}
            {...(cap === null
              ? {}
              : { limit: { value: cap, label: `Cap ${usd(cap)}` } })}
          />
        )}
      </ChartPanel>
      <ChartPanel
        title={`Captures by outcome, ${overview.days.length} days`}
        series={OUTCOME_SERIES}
      >
        {(asTable) => (
          <ColumnChart
            label="Captured documents by day and outcome"
            days={overview.days}
            series={OUTCOME_SERIES}
            values={captures}
            format={compact}
            asTable={asTable}
          />
        )}
      </ChartPanel>
    </div>
  );
};

interface Need {
  key: string;
  tone: Tone;
  text: string;
  // Where it is handled, when that is another tab.
  go?: { tab: ConsoleTab; label: string };
}

/** Anthropic's balance running low, or not yet known. */
const anthropicNeed = (balance: ConsoleStatus["anthropic"]): Need | null => {
  if (balance && "left" in balance) {
    const tone = anthropicTone(balance);
    return tone === "warning" || tone === "critical"
      ? {
          key: "anthropic",
          tone,
          text: `${usd(balance.left)} of credit left at Anthropic.`,
        }
      : null;
  }
  return balance?.missing === "key" || balance?.missing === "top-ups"
    ? {
        key: "anthropic",
        tone: "neutral",
        text:
          balance.missing === "key"
            ? "Anthropic's balance needs an Admin API key."
            : "Add your Anthropic top-ups from the header to see its balance.",
      }
    : null;
};

/** What waits for the owner, most pressing first, each with where it is handled. */
const needsOf = (status: ConsoleStatus, overview: ConsoleOverview): Need[] => {
  const needs: (Need | null)[] = [
    captureTone(status) === "critical"
      ? {
          key: "capture",
          tone: "critical",
          text: "No capture run has ended in 15 minutes.",
          go: { tab: "sources", label: "Sources" },
        }
      : null,
    budgetTone(status.budget) === "neutral"
      ? null
      : {
          key: "budget",
          tone: budgetTone(status.budget),
          text:
            budgetTone(status.budget) === "critical"
              ? "Today’s budget is spent: nothing more is read until midnight UTC."
              : "Today’s budget is nearly spent.",
        },
    creditTone(status.credit) === "neutral" ||
    creditTone(status.credit) === "good"
      ? null
      : {
          key: "credit",
          tone: creditTone(status.credit),
          text: `${usd(status.credit?.left ?? 0)} of credit left at OpenRouter.`,
        },
    anthropicNeed(status.anthropic),
    status.capture.failing > 0
      ? {
          key: "failing",
          tone: "warning",
          text: `${status.capture.failing} of ${status.capture.checked} sources failed in the last two runs.`,
          go: { tab: "sources", label: "Sources" },
        }
      : null,
    overview.day.unresolvedFailures > 0
      ? {
          key: "sessions",
          tone: "critical",
          text: `${overview.day.unresolvedFailures} agent ${overview.day.unresolvedFailures === 1 ? "session" : "sessions"} failed in the last day and ${overview.day.unresolvedFailures === 1 ? "has" : "have"} not run again.`,
          go: { tab: "activity", label: "Activity" },
        }
      : null,
    status.proposals > 0
      ? {
          key: "proposals",
          tone: "warning",
          text: `${status.proposals} of the auditor’s ${status.proposals === 1 ? "proposal waits" : "proposals wait"} for a decision.`,
          go: { tab: "quality", label: "Quality" },
        }
      : null,
  ];
  return needs.filter((n): n is Need => n !== null);
};

const NeedsYou = ({
  status,
  overview,
}: {
  status: ConsoleStatus;
  overview: ConsoleOverview;
}) => {
  const needs = needsOf(status, overview);
  return (
    <Panel title="Needs you">
      {needs.length === 0 ? (
        <p className="text-rd-ink-2 flex items-center gap-2 text-[14px]">
          <ToneIcon tone="good" />
          Nothing waits for you.
        </p>
      ) : (
        <ul className="divide-rd-hair -my-1 divide-y">
          {needs.map((n) => (
            <li key={n.key} className="flex items-start gap-2 py-2 text-[14px]">
              <span className="mt-[3px]">
                <ToneIcon tone={n.tone} />
              </span>
              <span className="text-rd-ink min-w-0 flex-1">{n.text}</span>
              {n.go && (
                <Link
                  to="/console"
                  search={{ tab: n.go.tab }}
                  className="rd-focus text-rd-accent inline-flex shrink-0 items-center rounded text-[13px] hover:underline"
                >
                  {n.go.label}
                  <ChevronRightIcon className="size-3.5" aria-hidden="true" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
};

const LEDGER_ROWS = [
  ["stories", "Stories"],
  ["events", "Events"],
  ["claims", "Claims"],
  ["entities", "Entities"],
  ["relations", "Relations"],
] as const;

const LedgerSize = ({ ledger }: { ledger: ConsoleOverview["ledger"] }) => (
  <Panel title="The ledger">
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3">
      {LEDGER_ROWS.map(([key, label]) => (
        <div key={key}>
          <dt className="text-rd-ink-3 text-[12px] font-medium">{label}</dt>
          <dd className="text-rd-ink text-[20px] font-semibold tracking-[-0.01em]">
            {compact(ledger[key])}
          </dd>
        </div>
      ))}
    </dl>
  </Panel>
);

const OverviewBody = ({
  status,
  overview,
}: {
  status: ConsoleStatus;
  overview: ConsoleOverview;
}) => (
  <div className="space-y-3">
    <Stats status={status} overview={overview} />
    <Charts status={status} overview={overview} />
    <div className="desktop:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)] grid gap-3">
      <NeedsYou status={status} overview={overview} />
      <LedgerSize ledger={overview.ledger} />
      <Panel
        title="Latest sessions"
        flush
        actions={<TabLink tab="activity">All activity</TabLink>}
      >
        <SessionTable rows={overview.recent} pending={false} compact />
      </Panel>
    </div>
  </div>
);

const OverviewSkeleton = () => (
  <div aria-busy="true" aria-label="Loading the overview" className="space-y-3">
    <div className="tablet:grid-cols-3 desktop:grid-cols-6 grid grid-cols-2 gap-3">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="bg-rd-tile h-28 animate-pulse rounded-xl" />
      ))}
    </div>
    <div className="desktop:grid-cols-2 grid gap-3">
      <div className="bg-rd-tile h-64 animate-pulse rounded-xl" />
      <div className="bg-rd-tile h-64 animate-pulse rounded-xl" />
    </div>
  </div>
);

export const OverviewTab = () => {
  const status = useConsoleStatus();
  const overview = useConsoleOverview();
  if (status.data && overview.data) {
    return <OverviewBody status={status.data} overview={overview.data} />;
  }
  if (status.isError || overview.isError) {
    return (
      <Panel title="Overview">
        <Nothing>
          The overview did not load. It is tried again every half minute.
        </Nothing>
      </Panel>
    );
  }
  return <OverviewSkeleton />;
};
