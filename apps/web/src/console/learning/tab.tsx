import { Ago } from "@/reading/ago";

import { Sparkline } from "../charts";
import { count, percent, usd } from "../format";
import { BUTTON, Nothing, Panel, Stat } from "../ui";
import type { Tone } from "../ui";
import { WhyButton } from "../why";
import { Cases } from "./cases";
import { FaultChart, RateChart } from "./charts";
import { useLearning, useTeach } from "./data";
import type { Learning } from "./data";
import { LiveLessons, Waiting } from "./lessons";
import { FlagPrecision, TeacherRuns } from "./teacher";

// The Learning tab (DESIGN.md §15.2, LEARNING-PLAN.md §9): what the owner's cases taught. The
// figures first, then what waits for the owner, the charts, the cases, the lessons made live, the
// flags and the teacher.

const per100 = (v: number | null) => (v === null ? "—" : v.toFixed(1));

const RunTheTeacher = () => {
  const teach = useTeach();
  return (
    <WhyButton
      label="Run the teacher…"
      className={BUTTON}
      title="Run the teacher"
      note="It reads the cases no teacher has read, proposes lessons as edits to the prompts, and replays each beside the live prompt. Nothing goes live until you approve it. A run costs about $1.50 a lesson, most of it the judge."
      action="Run"
      mode="operational"
      pending={teach.isPending}
      error={teach.error?.message ?? null}
      onSubmit={(why, done) => teach.mutate({ why }, { onSuccess: done })}
    />
  );
};

const recurrenceTone = (n: number): Tone => (n > 0 ? "warning" : "neutral");

const Tiles = ({ learning }: { learning: Learning }) => {
  const { tiles } = learning;
  const [last] = learning.runs;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      <Stat label="Cases this week" value={count(tiles.casesWeek)}>
        Corrections, verdicts and decisions with a why
      </Stat>
      <Stat label="Faults per 100 outputs" value={per100(tiles.rate)}>
        This week
        <Sparkline
          values={tiles.rateWeeks.map((v) => v ?? 0)}
          label={`Faults per 100 outputs over ${tiles.rateWeeks.length} weeks`}
        />
      </Stat>
      <Stat label="Lessons live" value={count(tiles.lessonsLive)}>
        {tiles.waiting > 0
          ? `${count(tiles.waiting)} waiting for you`
          : "None waiting"}
      </Stat>
      <Stat
        label="Recurrences"
        value={count(tiles.recurrences)}
        tone={recurrenceTone(tiles.recurrences)}
      >
        The same fault again after its lesson
      </Stat>
      <Stat
        label="Flag precision"
        value={
          tiles.flagPrecision === null ? "—" : percent(tiles.flagPrecision, 1)
        }
      >
        Of {count(tiles.flagDecisions)}{" "}
        {tiles.flagDecisions === 1 ? "verdict" : "verdicts"}
      </Stat>
      <Stat label="The teacher" value={last ? usd(last.costUsd) : "—"}>
        {last ? (
          <>
            Last run <Ago at={last.startedAt} />
          </>
        ) : (
          "Not run yet"
        )}
      </Stat>
    </div>
  );
};

export const LearningTab = () => {
  const learning = useLearning();
  if (!learning.data) {
    return (
      <Nothing>
        {learning.isError ? "The Learning tab did not load." : "Loading…"}
      </Nothing>
    );
  }
  const { data } = learning;
  return (
    <div className="space-y-4">
      <Tiles learning={data} />
      <Panel title="Waiting for you">
        <Waiting runs={data.runs} />
      </Panel>
      {data.byFault.length > 0 ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Cases by kind of fault">
            <FaultChart learning={data} />
          </Panel>
          <Panel title="Faults per 100 outputs">
            <RateChart learning={data} />
          </Panel>
        </div>
      ) : (
        <Panel title="Charts">
          <p className="text-rd-ink-3 py-2 text-[13px]">
            No case in the last twelve weeks. The charts of faults by kind and
            by agent start with your first correction.
          </p>
        </Panel>
      )}
      <Panel title="Cases" flush>
        <Cases />
      </Panel>
      <Panel title="Lessons made live" flush>
        <LiveLessons lessons={data.lessons} />
      </Panel>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Flags">
          <FlagPrecision flags={data.flags} />
        </Panel>
        <Panel title="The teacher" flush actions={<RunTheTeacher />}>
          <TeacherRuns runs={data.runs} />
        </Panel>
      </div>
    </div>
  );
};
