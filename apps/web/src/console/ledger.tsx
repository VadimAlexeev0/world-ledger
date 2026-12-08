import { createColumnHelper, useTable } from "@tanstack/react-table";
import { createContext, use, useId, useState } from "react";

import { Ago } from "@/reading/ago";
import { useLedgerAction, useLedgers } from "@/reading/data/console";
import type { LedgersPage } from "@/reading/data/console";

import { DataTable, consoleFeatures } from "./data-table";
import { bytes, count } from "./format";
import {
  BUTTON,
  CONTROL,
  Meter,
  Nothing,
  Panel,
  PRIMARY,
  ToneIcon,
} from "./ui";
import type { Tone } from "./ui";
import { WhySheet } from "./why";

// The Ledger tab (design.md §13.7): the current ledger's size, the saved ledgers, and three actions
// that each ask once more and say what they do, so the owner can start a fresh ledger and switch
// back freely (owner, 8 Dec 2026). One job runs at a time; the others wait while it does.

type Job = NonNullable<LedgersPage["job"]>;
type Saved = LedgersPage["saved"][number];
type Kind = Job["kind"];

const RUNNING: ReadonlySet<Job["stage"]> = new Set([
  "saving",
  "emptying",
  "restoring",
]);
const isRunning = (job: Job | null | undefined): boolean =>
  job !== null && job !== undefined && RUNNING.has(job.stage);

const STAGE_WORD: Record<Job["stage"], string> = {
  saving: "Saving",
  emptying: "Emptying",
  restoring: "Restoring",
  done: "Done",
  failed: "Failed",
};

const STAGE_TONE: Record<Job["stage"], Tone> = {
  saving: "neutral",
  emptying: "neutral",
  restoring: "neutral",
  done: "good",
  failed: "critical",
};

const KIND_WORD: Record<Kind, string> = {
  save: "Save snapshot",
  fresh: "Start fresh",
  restore: "Restore",
};

const COUNTS = ["stories", "claims", "entities", "documents"] as const;
const COUNT_WORD: Record<(typeof COUNTS)[number], string> = {
  stories: "Stories",
  claims: "Claims",
  entities: "Entities",
  documents: "Documents",
};

// Whether a job runs, for the actions in the table's rows.
const BusyContext = createContext(false);

/** One action's sheet: the snapshot's name, then the reason (§15); a refusal shows its message. */
const ActionSheet = ({
  kind,
  restore,
  onDone,
}: {
  kind: Kind;
  restore?: Saved;
  onDone: () => void;
}) => {
  const action = useLedgerAction();
  const id = useId();
  const [name, setName] = useState(
    restore ? `Before restoring ${restore.name}` : ""
  );
  const notes: Record<Kind, string> = {
    save: "Saves a copy of the ledger as it stands. Nothing changes in the ledger.",
    fresh:
      "Saves the ledger under this name first, then empties the ledger and its documents. Restore the snapshot to go back.",
    restore: `Saves the current ledger under this name first, then replaces it with “${restore?.name ?? ""}”.`,
  };
  const label: Record<Kind, string> = {
    save: "Snapshot’s name",
    fresh: "Name for the snapshot saved first",
    restore: "Name for the current ledger’s snapshot",
  };
  return (
    <WhySheet
      title={restore ? `Restore “${restore.name}”` : KIND_WORD[kind]}
      note={notes[kind]}
      action={KIND_WORD[kind]}
      mode="decision"
      blocked={name.trim().length === 0}
      pending={action.isPending}
      error={action.error?.message ?? null}
      onSubmit={(why) =>
        action.mutate(
          {
            kind,
            name: name.trim(),
            ...(restore ? { restoreId: restore.id } : {}),
            why,
          },
          { onSuccess: onDone }
        )
      }
      onCancel={onDone}
    >
      <div>
        <label htmlFor={id} className="text-rd-ink-2 block text-[12px]">
          {label[kind]}
        </label>
        <input
          id={id}
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={200}
          required
          className={`${CONTROL} mt-1 w-full`}
        />
      </div>
    </WhySheet>
  );
};

const ActionButton = ({
  kind,
  restore,
  primary = false,
}: {
  kind: Kind;
  restore?: Saved;
  primary?: boolean;
}) => {
  const busy = use(BusyContext);
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={busy}
        onClick={() => setAsking(true)}
        className={primary ? PRIMARY : BUTTON}
      >
        {KIND_WORD[kind]}…
      </button>
      {asking && (
        <ActionSheet
          kind={kind}
          {...(restore ? { restore } : {})}
          onDone={() => setAsking(false)}
        />
      )}
    </>
  );
};

const Current = ({ page }: { page: LedgersPage | undefined }) => (
  <Panel
    title="Current ledger"
    actions={
      <>
        <ActionButton kind="fresh" />
        <ActionButton kind="save" primary />
      </>
    }
  >
    {page?.current ? (
      <dl className="flex flex-wrap gap-x-10 gap-y-3">
        {COUNTS.map((k) => (
          <div key={k}>
            <dt className="text-rd-ink-3 text-[12px] font-medium">
              {COUNT_WORD[k]}
            </dt>
            <dd className="text-rd-ink text-[22px] leading-tight font-semibold">
              {count(page.current?.[k] ?? 0)}
            </dd>
          </div>
        ))}
      </dl>
    ) : (
      <p className="text-rd-ink-3 text-[13px]">
        {page ? "The ledger’s size is not known." : "Loading the ledger…"}
      </p>
    )}
  </Panel>
);

/** The running or last job: what it does, its stage, how far along, and why it failed. */
const JobPanel = ({ job }: { job: Job }) => {
  const running = isRunning(job);
  return (
    <Panel title={running ? "Running" : "Last action"}>
      <div className="space-y-2 text-[14px]">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-medium">
            {KIND_WORD[job.kind]} · {job.name}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <ToneIcon tone={STAGE_TONE[job.stage]} />
            {STAGE_WORD[job.stage]}
          </span>
          <span className="text-rd-ink-3 text-[13px]">
            started <Ago at={job.startedAt} />
            {job.endedAt !== undefined && (
              <>
                {" "}
                · ended <Ago at={job.endedAt} />
              </>
            )}
          </span>
        </p>
        {job.total > 0 && (
          <div className="flex items-center gap-3">
            <div className="max-w-80 flex-1">
              <Meter
                value={job.done}
                max={job.total}
                tone={job.stage === "failed" ? "critical" : "neutral"}
              />
            </div>
            <span className="text-rd-ink-2 text-[13px] tabular-nums">
              {count(job.done)} of {count(job.total)}
            </span>
          </div>
        )}
        {job.error && (
          <p className="text-rd-ink flex items-start gap-1.5 text-[13px]">
            <span className="mt-0.5">
              <ToneIcon tone="critical" />
            </span>
            <span>
              <span className="font-medium">Failed:</span> {job.error}
            </span>
          </p>
        )}
      </div>
    </Panel>
  );
};

const helper = createColumnHelper<typeof consoleFeatures, Saved>();
const columns = helper.columns([
  helper.accessor("name", {
    header: "Name",
    sortFn: "text",
    meta: { width: "min-w-56" },
    cell: (c) => <span className="font-medium">{c.getValue()}</span>,
  }),
  helper.accessor("at", {
    header: "Saved",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => <Ago at={c.getValue()} />,
  }),
  ...COUNTS.map((k) =>
    helper.accessor(k, {
      header: COUNT_WORD[k],
      sortFn: "basic",
      sortDescFirst: true,
      meta: { align: "right" },
      cell: (c) => count(c.getValue()),
    })
  ),
  helper.accessor("bytes", {
    header: "Size",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => bytes(c.getValue()),
  }),
  helper.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: (c) => <ActionButton kind="restore" restore={c.row.original} />,
  }),
]);

const NONE: Saved[] = [];

export const LedgerTab = () => {
  const query = useLedgers();
  const table = useTable({
    features: consoleFeatures,
    columns,
    data: query.data?.saved ?? NONE,
  });
  if (query.error) {
    return (
      <Panel title="Ledger">
        <p className="text-rd-ink-2 flex items-center gap-2 text-[13px]">
          <ToneIcon tone="critical" />
          Could not load the ledgers: {query.error.message}
        </p>
      </Panel>
    );
  }
  const job = query.data?.job ?? null;
  // Every action waits while one runs, and until the page knows whether one does.
  const busy = !query.data || isRunning(job);
  return (
    <BusyContext value={busy}>
      <div className="space-y-4">
        <Current page={query.data} />
        {job && <JobPanel job={job} />}
        <Panel
          title={`Saved ledgers · ${count(query.data?.saved.length ?? 0)}`}
          flush
        >
          <DataTable
            table={table}
            label="Saved ledgers"
            empty={
              <Nothing>
                {query.isPending
                  ? "Loading the saved ledgers…"
                  : "No ledger is saved yet."}
              </Nothing>
            }
          />
        </Panel>
      </div>
    </BusyContext>
  );
};
