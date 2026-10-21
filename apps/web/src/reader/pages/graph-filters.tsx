import { formatWhen, relationName } from "@world-ledger/reader/format";
import { standingNames, standings } from "@world-ledger/reader/standing";
import type { Standing } from "@world-ledger/reader/standing";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId } from "react";
import type { ReactNode } from "react";

import { StandingGlyph } from "../marks";

// The explorer's controls (AGENT-LOOP-PLAN.md §3.7): reach, standing, relation type and a time
// scrubber. Chips toggle; the segmented control and the slider choose.

const STEPS = [1, 2, 3] as const;
const DAY_MS = 86_400_000;

const CHIP =
  "rd-footnote rd-focus inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 transition-colors";
const CHIP_ON = "bg-rd-bg text-rd-ink shadow-[0_0_0_0.5px_var(--rd-hair-2)]";
const CHIP_OFF = "text-rd-ink-3 hover:text-rd-ink-2";

const Group = ({
  legend,
  children,
}: {
  legend: string;
  children: ReactNode;
}) => (
  <fieldset className="mt-5">
    <legend className="rd-label text-rd-ink-3 mb-2">{legend}</legend>
    {children}
  </fieldset>
);

export const ReachControl = ({
  depth,
  onDepth,
}: {
  depth: number;
  onDepth: (depth: number) => void;
}) => {
  const name = useId();
  return (
    <fieldset className="mt-5">
      <legend className="rd-label text-rd-ink-3 mb-2">Reach</legend>
      <div className="bg-rd-inset grid grid-cols-3 rounded-full p-0.5">
        {STEPS.map((d) => (
          <label
            key={d}
            className={cn(
              "rd-footnote cursor-pointer rounded-full py-1.5 text-center font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--rd-accent)]",
              depth === d ? "bg-rd-bg text-rd-ink shadow-sm" : "text-rd-ink-2"
            )}
          >
            <input
              type="radio"
              name={name}
              value={d}
              checked={depth === d}
              onChange={() => onDepth(d)}
              className="sr-only"
            />
            {d} {d === 1 ? "step" : "steps"}
          </label>
        ))}
      </div>
    </fieldset>
  );
};

export const StandingFilter = ({
  shown,
  onToggle,
}: {
  shown: ReadonlySet<Standing>;
  onToggle: (s: Standing) => void;
}) => (
  <Group legend="Standing">
    <div className="flex flex-wrap gap-1.5">
      {standings.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={shown.has(s)}
          onClick={() => onToggle(s)}
          className={cn(CHIP, shown.has(s) ? CHIP_ON : CHIP_OFF)}
        >
          <StandingGlyph standing={s} size={8} labelled={false} />
          {standingNames[s]}
        </button>
      ))}
    </div>
  </Group>
);

/** The relation types in the web, most common first; none chosen shows them all. */
export const TypeFilter = ({
  types,
  chosen,
  onToggle,
  onAll,
}: {
  types: { type: string; count: number }[];
  chosen: ReadonlySet<string> | null;
  onToggle: (type: string) => void;
  onAll: () => void;
}) => (
  <Group legend="Relation">
    <div className="flex flex-wrap gap-1.5">
      <button
        type="button"
        aria-pressed={chosen === null}
        onClick={onAll}
        className={cn(CHIP, chosen === null ? CHIP_ON : CHIP_OFF)}
      >
        All
      </button>
      {types.map(({ type, count }) => {
        const on = chosen?.has(type) ?? false;
        return (
          <button
            key={type}
            type="button"
            aria-pressed={on}
            onClick={() => onToggle(type)}
            className={cn(CHIP, on ? CHIP_ON : CHIP_OFF)}
          >
            {relationName(type)}
            <span className="rd-num text-rd-ink-3">{count}</span>
          </button>
        );
      })}
    </div>
  </Group>
);

/**
 * The relations in force on one date: dragging picks the date, "All dates" lets go of it.
 * Undated relations stay in view at every date.
 */
export const TimeScrubber = ({
  span,
  at,
  onAt,
}: {
  span: { start: number; end: number };
  at: number | null;
  onAt: (at: number | null) => void;
}) => {
  const id = useId();
  const days = Math.max(1, Math.round((span.end - span.start) / DAY_MS));
  const value = at === null ? days : Math.round((at - span.start) / DAY_MS);
  const label =
    at === null
      ? "All dates"
      : `In force on ${formatWhen({ at, precision: "day" }, span.end)}`;
  return (
    <div className="mt-5">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="rd-label text-rd-ink-3">
          Time
        </label>
        <button
          type="button"
          aria-pressed={at === null}
          onClick={() => onAt(null)}
          className={cn(CHIP, "py-0.5", at === null ? CHIP_ON : CHIP_OFF)}
        >
          All dates
        </button>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={days}
        step={1}
        value={value}
        aria-valuetext={label}
        onChange={(e) => onAt(span.start + Number(e.target.value) * DAY_MS)}
        className="accent-rd-accent rd-focus w-full"
      />
      <div className="rd-footnote text-rd-ink-3 mt-1 flex justify-between">
        <span>
          {formatWhen({ at: span.start, precision: "month" }, span.end)}
        </span>
        <span className="text-rd-ink-2 font-medium">{label}</span>
        <span>Today</span>
      </div>
    </div>
  );
};
