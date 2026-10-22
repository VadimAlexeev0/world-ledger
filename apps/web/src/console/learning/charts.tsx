import { useRef, useState } from "react";

import { ColumnChart, Legend, useWidth } from "../charts";
import type { Series } from "../charts";
import type { Learning } from "./data";

// The Learning tab's charts (DESIGN.md §15.2): cases by kind of fault week by week, stacked in five
// stable families so a colour always means the same family; and faults per 100 outputs by agent,
// one 2px line each, marked where a lesson of that agent went live. Each has its numbers as a table.

type Fault = Learning["byFault"][number]["fault"];

const FAMILIES: (Series & { faults: readonly Fault[] })[] = [
  {
    key: "reading",
    label: "Reading: scope, attribution, faithfulness, missed",
    color: "var(--cs-reader)",
    faults: ["out_of_scope", "misattributed", "unfaithful", "missed"],
  },
  {
    key: "linking",
    label: "Linking: duplicates, links, names",
    color: "var(--cs-story)",
    faults: ["duplicate", "wrong_link", "wrong_name"],
  },
  {
    key: "judging",
    label: "Judging: standing",
    color: "var(--cs-entity)",
    faults: ["wrong_standing"],
  },
  {
    key: "writing",
    label: "Writing: prose",
    color: "var(--cs-auditor)",
    faults: ["prose"],
  },
  {
    key: "other",
    label: "Flags and other",
    color: "var(--series-c)",
    faults: ["flag_right", "flag_wrong", "operational", "other"],
  },
];

const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

const whole = (n: number) => n.toLocaleString("en-GB");

export const FaultChart = ({ learning }: { learning: Learning }) => {
  const days = learning.weekStarts.map(dayOf);
  const values: Record<string, Record<string, number>> = {};
  for (const [i, day] of days.entries()) {
    values[day] = Object.fromEntries(
      FAMILIES.map((family) => [
        family.key,
        learning.byFault
          .filter((f) => family.faults.includes(f.fault))
          .reduce((s, f) => s + (f.weeks[i] ?? 0), 0),
      ])
    );
  }
  return (
    <div className="space-y-2">
      <Legend series={FAMILIES} />
      <ColumnChart
        label="The owner's cases by kind of fault, week by week"
        days={days}
        series={FAMILIES}
        values={values}
        format={whole}
      />
    </div>
  );
};

const AGENTS: (Series & { agent: Learning["byAgent"][number]["agent"] })[] = [
  {
    key: "reader",
    agent: "reader",
    label: "Reader",
    color: "var(--cs-reader)",
  },
  {
    key: "story",
    agent: "story_editor",
    label: "Story editor",
    color: "var(--cs-story)",
  },
  {
    key: "entity",
    agent: "entity_editor",
    label: "Entity editor",
    color: "var(--cs-entity)",
  },
];

const HEIGHT = 140;
const PAD = { top: 8, right: 8, bottom: 20, left: 36 };
const STEPS = 4;
// Tops whose quarters read cleanly: 0.5, 1, 2, 2.5, 5, …
const TOPS = [2, 4, 8, 10];

/** The smallest clean top at or above the highest value. */
const niceTop = (max: number) => {
  if (!Number.isFinite(max) || max <= 0) {
    return TOPS[0] ?? 1;
  }
  for (let scale = 1; ; scale *= 10) {
    const top = TOPS.find((t) => t * scale >= max);
    if (top !== undefined) {
      return top * scale;
    }
  }
};

const tick = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1));

const week = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
});

/** A label at either end of the axis stays inside the chart. */
const edgeAnchor = (i: number, n: number) => {
  if (i === 0) {
    return "start";
  }
  return i === n - 1 ? "end" : "middle";
};

const RateTable = ({ learning }: { learning: Learning }) => (
  <table className="w-full text-[12px] tabular-nums">
    <caption className="sr-only">
      Faults per 100 outputs by agent and week
    </caption>
    <thead>
      <tr className="text-rd-ink-3">
        <th scope="col" className="py-1 text-left font-medium">
          Week of
        </th>
        {AGENTS.map((a) => (
          <th key={a.key} scope="col" className="py-1 text-right font-medium">
            {a.label}
          </th>
        ))}
      </tr>
    </thead>
    <tbody>
      {learning.weekStarts.map((at, i) => (
        <tr key={at} className="border-rd-hair border-t">
          <th scope="row" className="py-1 text-left font-normal">
            {week.format(at)}
          </th>
          {AGENTS.map((a) => {
            const v = learning.byAgent.find((b) => b.agent === a.agent)?.weeks[
              i
            ];
            return (
              <td key={a.key} className="py-1 text-right">
                {v === null || v === undefined ? "—" : v.toFixed(1)}
              </td>
            );
          })}
        </tr>
      ))}
    </tbody>
  </table>
);

/** Faults per 100 outputs, one line per agent; a short tick where a lesson went live. */
export const RateChart = ({ learning }: { learning: Learning }) => {
  const [table, setTable] = useState(false);
  const frame = useRef<HTMLElement>(null);
  const width = useWidth(frame);
  const all = learning.byAgent.flatMap((a) =>
    a.weeks.filter((v): v is number => v !== null)
  );
  const top = niceTop(Math.max(0, ...all));
  const n = learning.weekStarts.length;
  const x = (i: number) =>
    PAD.left + (i / Math.max(1, n - 1)) * (width - PAD.left - PAD.right);
  const y = (v: number) =>
    PAD.top + (1 - v / top) * (HEIGHT - PAD.top - PAD.bottom);
  const first = learning.weekStarts[0] ?? learning.now;
  const span = Math.max(1, (learning.weekStarts.at(-1) ?? first) - first);
  const xAt = (at: number) =>
    PAD.left + ((at - first) / span) * (width - PAD.left - PAD.right);
  return (
    <figure ref={frame} className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Legend series={AGENTS} />
        <button
          type="button"
          aria-pressed={table}
          onClick={() => setTable((t) => !t)}
          className="rd-focus text-rd-accent rounded text-[12px] hover:underline"
        >
          {table ? "Chart" : "Table"}
        </button>
      </div>
      {table ? (
        <RateTable learning={learning} />
      ) : (
        <div className="sr-only">
          <RateTable learning={learning} />
        </div>
      )}
      {!table && (
        <svg
          aria-hidden="true"
          viewBox={`0 0 ${width} ${HEIGHT}`}
          width={width}
          height={HEIGHT}
          className="block max-w-full"
        >
          {Array.from({ length: STEPS + 1 }, (_, i) => (top / STEPS) * i).map(
            (v) => (
              <g key={v}>
                <line
                  x1={PAD.left}
                  x2={width - PAD.right}
                  y1={y(v)}
                  y2={y(v)}
                  stroke="var(--rd-hair)"
                  vectorEffect="non-scaling-stroke"
                />
                <text
                  x={PAD.left - 6}
                  y={y(v) + 3}
                  textAnchor="end"
                  className="fill-[var(--rd-ink-3)] text-[10px]"
                >
                  {tick(v)}
                </text>
              </g>
            )
          )}
          {[0, Math.floor((n - 1) / 2), n - 1].map((i) => (
            <text
              key={i}
              x={x(i)}
              y={HEIGHT - 4}
              textAnchor={edgeAnchor(i, n)}
              className="fill-[var(--rd-ink-3)] text-[10px]"
            >
              {week.format(learning.weekStarts[i] ?? first)}
            </text>
          ))}
          {AGENTS.map((a) => {
            const line = learning.byAgent.find((b) => b.agent === a.agent);
            const points = (line?.weeks ?? []).flatMap((v, i) =>
              v === null ? [] : [{ x: x(i), y: y(v), v, i }]
            );
            return (
              <g key={a.key}>
                <polyline
                  points={points.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke={a.color}
                  strokeWidth={2}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
                {points.map((p) => (
                  <circle key={p.i} cx={p.x} cy={p.y} r={4} fill={a.color}>
                    <title>
                      {`${a.label}, week of ${week.format(learning.weekStarts[p.i] ?? 0)}: ${p.v.toFixed(1)} per 100`}
                    </title>
                  </circle>
                ))}
                {(line?.lessonsAt ?? []).map((at) => (
                  <line
                    key={at}
                    x1={xAt(at)}
                    x2={xAt(at)}
                    y1={PAD.top}
                    y2={HEIGHT - PAD.bottom}
                    stroke={a.color}
                    strokeDasharray="3 3"
                    vectorEffect="non-scaling-stroke"
                  >
                    <title>{`A ${a.label.toLowerCase()} lesson went live`}</title>
                  </line>
                ))}
              </g>
            );
          })}
        </svg>
      )}
      <figcaption className="text-rd-ink-3 text-[12px]">
        Cases per 100 finished sessions; a dashed line where a lesson went live.
      </figcaption>
    </figure>
  );
};
