import { cn } from "@world-ledger/ui/lib/utils";
import { PlusIcon, XIcon } from "lucide-react";
import { useDeferredValue, useId, useState } from "react";

import { useReadQueue } from "@/reader/data/console";

import { BUTTON, CONTROL, LINK, PRIMARY, Search } from "../ui";
import { usePrompts, useStartRun, useSubjects } from "./data";
import type { ColumnConfig, Prompts } from "./data";
import { AGENT_LABELS, AGENTS } from "./text";
import type { AgentKey } from "./text";

// A new playground run (DESIGN.md §14.2): what it runs on, then one to four columns, each a model
// and prompts for every agent, and whether it runs. "Add a column" copies the last, so a comparison
// changes one thing at a time.

const MAX_COLUMNS = 4;
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];

// Suggestions for the model field; any ID the provider serves can be typed.
const SUGGESTED = {
  anthropic: [
    "claude-fable-5-1",
    "claude-opus-5-5",
    "claude-sonnet-5-5",
    "claude-haiku-5-5",
  ],
  openrouter: ["meta/muse-spark-1.3-contributor"],
} as const;

type Provider = keyof typeof SUGGESTED;
type SubjectKind = "document" | "story" | "entity";

interface Subject {
  kind: SubjectKind;
  id: string;
  name: string;
}

const KIND_WORD: Record<SubjectKind, string> = {
  document: "Document",
  story: "Story",
  entity: "Entity",
};

const KIND_CHOICE: Record<SubjectKind, string> = {
  document: "A document",
  story: "A story",
  entity: "An entity",
};

const KIND_SEARCH: Record<SubjectKind, string> = {
  document: "Search waiting documents",
  story: "Find a story",
  entity: "Find an entity",
};

const KIND_HINT: Record<SubjectKind, string> = {
  document:
    "The whole chain runs from a document production has not read: the reader, then the editors on what it touched.",
  story: "The story editor alone runs on the story as the ledger holds it.",
  entity: "The entity editor alone runs on the entity as the ledger holds it.",
};

interface AgentChoice {
  run: boolean;
  // Null: as shipped.
  model: { provider: Provider; model: string; effort: Effort } | null;
  // A saved prompt version's ID, or null for the shipped prompts.
  version: string | null;
}

interface ColumnChoice {
  label: string;
  agents: Record<AgentKey, AgentChoice>;
}

const SHIPPED: AgentChoice = { run: true, model: null, version: null };

const freshColumn = (n: number): ColumnChoice => ({
  label: n === 1 ? "Shipped" : `Column ${n}`,
  agents: { reader: SHIPPED, storyEditor: SHIPPED, entityEditor: SHIPPED },
});

/** The column as the API takes it: a saved version's parts in place of the shipped ones. */
const configOf = (
  column: ColumnChoice,
  versions: Prompts["versions"]
): ColumnConfig => {
  const agent = (key: AgentKey) => {
    const choice = column.agents[key];
    const version = versions.find((v) => v.id === choice.version);
    return {
      run: choice.run,
      ...(choice.model ? { model: choice.model } : {}),
      phases: {},
      prompts: version?.parts ?? {},
    };
  };
  return {
    label: column.label.trim() || "Untitled",
    reader: agent("reader"),
    storyEditor: agent("storyEditor"),
    entityEditor: agent("entityEditor"),
  };
};

const AgentRow = ({
  agent,
  choice,
  versions,
  onChange,
}: {
  agent: AgentKey;
  choice: AgentChoice;
  versions: Prompts["versions"];
  onChange: (next: AgentChoice) => void;
}) => {
  const listId = useId();
  const own = versions.filter((v) => v.agent === agent);
  return (
    <fieldset className="border-rd-hair space-y-1.5 border-t pt-2">
      <legend className="sr-only">{AGENT_LABELS[agent]}</legend>
      <label className="flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          checked={choice.run}
          onChange={(e) => onChange({ ...choice, run: e.target.checked })}
          className="accent-rd-ink size-3.5"
        />
        <span className="text-rd-ink font-medium">{AGENT_LABELS[agent]}</span>
      </label>
      {choice.run && (
        <div className="space-y-1.5 pl-5">
          <div className="flex flex-wrap gap-1.5">
            <select
              aria-label={`${AGENT_LABELS[agent]} model`}
              value={choice.model ? choice.model.provider : ""}
              onChange={(e) => {
                const provider = e.target.value as Provider | "";
                onChange({
                  ...choice,
                  model: provider
                    ? {
                        provider,
                        model: SUGGESTED[provider][0],
                        effort: "medium",
                      }
                    : null,
                });
              }}
              className={cn(CONTROL, "bg-rd-tile max-w-full")}
            >
              <option value="">Model as shipped</option>
              <option value="anthropic">Anthropic</option>
              <option value="openrouter">OpenRouter</option>
            </select>
            {choice.model && (
              <select
                aria-label={`${AGENT_LABELS[agent]} effort`}
                value={choice.model.effort}
                onChange={(e) =>
                  onChange({
                    ...choice,
                    model: choice.model && {
                      ...choice.model,
                      effort: e.target.value as Effort,
                    },
                  })
                }
                className={cn(CONTROL, "bg-rd-tile")}
              >
                {EFFORTS.map((effort) => (
                  <option key={effort} value={effort}>
                    {effort}
                  </option>
                ))}
              </select>
            )}
          </div>
          {choice.model && (
            <>
              <input
                aria-label={`${AGENT_LABELS[agent]} model ID`}
                list={listId}
                value={choice.model.model}
                onChange={(e) =>
                  onChange({
                    ...choice,
                    model: choice.model && {
                      ...choice.model,
                      model: e.target.value,
                    },
                  })
                }
                className={cn(
                  CONTROL,
                  "bg-rd-tile w-full font-mono text-[12px]"
                )}
              />
              <datalist id={listId}>
                {SUGGESTED[choice.model.provider].map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </datalist>
            </>
          )}
          <select
            aria-label={`${AGENT_LABELS[agent]} prompts`}
            value={choice.version ?? ""}
            onChange={(e) =>
              onChange({ ...choice, version: e.target.value || null })
            }
            className={cn(CONTROL, "bg-rd-tile w-full")}
          >
            <option value="">Prompts as shipped</option>
            {own.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name} (from {v.parent})
              </option>
            ))}
          </select>
        </div>
      )}
    </fieldset>
  );
};

const SubjectPicker = ({
  subject,
  onPick,
}: {
  subject: Subject | null;
  onPick: (subject: Subject | null) => void;
}) => {
  const [kind, setKind] = useState<SubjectKind>("document");
  const [typed, setTyped] = useState("");
  const q = useDeferredValue(typed.trim());
  const documents = useReadQueue({
    page: 0,
    size: 8,
    ...(q ? { q } : {}),
  });
  const named = useSubjects(kind === "entity" ? "entity" : "story", q);
  if (subject) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-[14px]">
        <span className="text-rd-ink-3 text-[12px]">
          {KIND_WORD[subject.kind]}
        </span>
        <span className="text-rd-ink font-medium">{subject.name}</span>
        <button type="button" onClick={() => onPick(null)} className={LINK}>
          Change
        </button>
      </div>
    );
  }
  const options =
    kind === "document"
      ? (documents.data?.rows ?? []).map((d) => ({
          id: d.id,
          name: d.title ?? d.url,
          note: d.source,
        }))
      : (named.data ?? []).map((r) => ({ id: r.id, name: r.name, note: r.id }));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <fieldset className="bg-rd-bg inline-flex rounded-lg p-0.5">
          <legend className="sr-only">Run on</legend>
          {(["document", "story", "entity"] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                "rd-focus h-7 rounded-md px-3 text-[13px]",
                kind === k
                  ? "bg-rd-tile text-rd-ink font-medium"
                  : "text-rd-ink-2"
              )}
            >
              {KIND_CHOICE[k]}
            </button>
          ))}
        </fieldset>
        <Search label={KIND_SEARCH[kind]} value={typed} onChange={setTyped} />
      </div>
      <p className="text-rd-ink-3 text-[12px]">{KIND_HINT[kind]}</p>
      <ul className="divide-rd-hair divide-y">
        {options.map((o) => (
          <li key={o.id}>
            <button
              type="button"
              onClick={() => onPick({ kind, id: o.id, name: o.name })}
              className="rd-focus hover:bg-rd-tile-hover flex w-full items-baseline gap-2 rounded-md px-2 py-1.5 text-left"
            >
              <span className="text-rd-ink min-w-0 flex-1 truncate text-[13px]">
                {o.name}
              </span>
              <span className="text-rd-ink-3 shrink-0 text-[11px]">
                {o.note}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
};

const ColumnCard = ({
  column,
  n,
  versions,
  onChange,
  onRemove,
}: {
  column: ColumnChoice;
  n: number;
  versions: Prompts["versions"];
  onChange: (next: ColumnChoice) => void;
  onRemove: (() => void) | null;
}) => (
  <div className="bg-rd-bg w-72 shrink-0 space-y-2 rounded-xl p-3">
    <div className="flex items-center gap-2">
      <input
        aria-label={`Column ${n} label`}
        value={column.label}
        onChange={(e) => onChange({ ...column, label: e.target.value })}
        className={cn(CONTROL, "bg-rd-tile min-w-0 flex-1 font-medium")}
      />
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove column ${n}`}
          onClick={onRemove}
          className="rd-focus text-rd-ink-3 hover:text-rd-ink rounded p-1"
        >
          <XIcon aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
    {AGENTS.map((agent) => (
      <AgentRow
        key={agent}
        agent={agent}
        choice={column.agents[agent]}
        versions={versions}
        onChange={(next) =>
          onChange({ ...column, agents: { ...column.agents, [agent]: next } })
        }
      />
    ))}
  </div>
);

export const NewRun = ({
  onStarted,
}: {
  onStarted: (runId: string) => void;
}) => {
  const prompts = usePrompts();
  const start = useStartRun();
  const noteId = useId();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [columns, setColumns] = useState<ColumnChoice[]>(() => [
    freshColumn(1),
  ]);
  const [note, setNote] = useState("");
  const versions = prompts.data?.versions ?? [];
  const set = (i: number, next: ColumnChoice) =>
    setColumns((now) => now.map((c, j) => (j === i ? next : c)));
  const copyLast = () =>
    setColumns((now) => {
      const last = now.at(-1) ?? freshColumn(1);
      return [
        ...now,
        { ...structuredClone(last), label: `Column ${now.length + 1}` },
      ];
    });
  const run = () => {
    if (!subject) {
      return;
    }
    start.mutate(
      {
        subject: { kind: subject.kind, id: subject.id },
        columns: columns.map((c) => configOf(c, versions)),
        note: note.trim() || null,
      },
      {
        onSuccess: (outcome) => {
          if ("runId" in outcome) {
            onStarted(outcome.runId);
          }
        },
      }
    );
  };
  return (
    <div className="space-y-4">
      <section aria-label="Subject" className="space-y-2">
        <h3 className="text-rd-ink-3 text-[12px] font-medium">Run on</h3>
        <SubjectPicker subject={subject} onPick={setSubject} />
      </section>
      <section aria-label="Columns" className="space-y-2">
        <h3 className="text-rd-ink-3 text-[12px] font-medium">
          Columns · {columns.length} of {MAX_COLUMNS}
        </h3>
        <div className="flex items-start gap-3 overflow-x-auto pb-1">
          {columns.map((c, i) => (
            <ColumnCard
              // oxlint-disable-next-line react/no-array-index-key -- columns are edited in place by position
              key={i}
              n={i + 1}
              column={c}
              versions={versions}
              onChange={(next) => set(i, next)}
              onRemove={
                columns.length > 1
                  ? () => setColumns((now) => now.filter((_, j) => j !== i))
                  : null
              }
            />
          ))}
          {columns.length < MAX_COLUMNS && (
            <button
              type="button"
              onClick={copyLast}
              className={cn(BUTTON, "shrink-0")}
            >
              <PlusIcon aria-hidden="true" className="size-3.5" />
              Add a column
            </button>
          )}
        </div>
      </section>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={noteId} className="text-rd-ink-3 block text-[12px]">
            Note (what this run tests)
          </label>
          <input
            id={noteId}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className={cn(CONTROL, "mt-1 w-full")}
          />
        </div>
        <p className="text-rd-ink-3 max-w-xs text-[12px]">
          Each column runs on its own copy of the ledger and costs what its
          models charge; there is no cap.
        </p>
        <button
          type="button"
          disabled={!subject || start.isPending}
          onClick={run}
          className={PRIMARY}
        >
          Start{" "}
          {columns.length === 1 ? "1 column" : `${columns.length} columns`}
        </button>
      </div>
    </div>
  );
};
