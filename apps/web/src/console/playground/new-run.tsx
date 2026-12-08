import { cn } from "@world-ledger/ui/lib/utils";
import { PlusIcon, SearchIcon, XIcon } from "lucide-react";
import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { KeyboardEvent } from "react";

import { Ago } from "@/reading/ago";
import { useReadQueue } from "@/reading/data/console";

import { BUTTON, CONTROL, LINK, PRIMARY } from "../ui";
import { usePromptHistory, useStartRun, useSubjects } from "./data";
import type { ColumnConfig, Revision } from "./data";
import { AGENT_LABELS, AGENTS } from "./text";
import type { AgentKey } from "./text";

// A new playground run (design.md §14.2), one step at a time: what it runs on, then one to four
// columns, then Start. Each column shows a line per agent the subject runs, and an agent's model
// and prompts open only when asked for. "Add a column" copies the last, so a comparison changes
// one thing at a time.

const MAX_COLUMNS = 4;
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];
type Provider = "commandcode" | "openrouter" | "anthropic";
type SubjectKind = "document" | "story" | "entity";

// The models we use, picked by name; any other ID can be typed under "Another model…". Command Code
// first: every job runs on it by default, and Claude is reached on Anthropic only (owner, 8 Dec 2026).
const MODELS = [
  {
    id: "deepseek/deepseek-v4.1-flash",
    provider: "commandcode",
    name: "DeepSeek V4.1 Flash",
  },
  { id: "z-ai/glm-5.3-flash", provider: "commandcode", name: "GLM-5.3 Flash" },
  { id: "claude-haiku-5-5", provider: "anthropic", name: "Claude Haiku 5.5" },
  { id: "claude-sonnet-5-5", provider: "anthropic", name: "Claude Sonnet 5.5" },
  { id: "claude-opus-5-5", provider: "anthropic", name: "Claude Opus 5.5" },
  { id: "claude-fable-5-1", provider: "anthropic", name: "Claude Fable 5.1" },
  {
    id: "meta/muse-spark-1.3-contributor",
    provider: "openrouter",
    name: "Muse Spark 1.3",
  },
] as const satisfies readonly {
  id: string;
  provider: Provider;
  name: string;
}[];
const OTHER = "other";
const DEFAULT_EFFORT: Effort = "medium";

// Suggestions, before typing, of documents waiting for a reader; and results once typing.
const SUGGESTIONS = 5;
const RESULTS = 8;
const MIN_QUERY = 2;

interface Subject {
  kind: SubjectKind;
  id: string;
  name: string;
  note: string | null;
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
  document: "Find a document waiting for a reader",
  story: "Find a story by its title",
  entity: "Find an entity by its name",
};

const KIND_RUNS: Record<SubjectKind, string> = {
  document:
    "The whole chain runs: the reader files it, then the editors work on what it touched.",
  story: "The story editor alone runs, on the story as the ledger holds it.",
  entity: "The entity editor alone runs, on the entity as the ledger holds it.",
};

// The agents a subject runs.
const AGENTS_OF: Record<SubjectKind, readonly AgentKey[]> = {
  document: AGENTS,
  story: ["storyEditor"],
  entity: ["entityEditor"],
};

interface AgentChoice {
  run: boolean;
  // Null: as shipped.
  model: { provider: Provider; model: string; effort: Effort } | null;
  // Typing a model ID of its own, rather than one of MODELS.
  other: boolean;
  // A prompt revision's ID, or null for the live one.
  version: string | null;
  // The owner's precedents, as production shows them.
  precedents: boolean;
}

interface ColumnChoice {
  label: string;
  agents: Record<AgentKey, AgentChoice>;
}

const SHIPPED: AgentChoice = {
  run: true,
  model: null,
  other: false,
  version: null,
  precedents: true,
};

const freshColumn = (n: number): ColumnChoice => ({
  label: n === 1 ? "Shipped" : `Column ${n}`,
  agents: { reader: SHIPPED, storyEditor: SHIPPED, entityEditor: SHIPPED },
});

type Version = Revision;

/** The column as the API takes it: the revision each agent runs, the live one where none is picked. */
const configOf = (
  column: ColumnChoice,
  kind: SubjectKind,
  versions: readonly Version[]
): ColumnConfig => {
  const agent = (key: AgentKey) => {
    const choice = column.agents[key];
    const version = versions.find((v) => v.id === choice.version);
    return {
      run: choice.run && AGENTS_OF[kind].includes(key),
      ...(choice.model ? { model: choice.model } : {}),
      ...(version ? { revision: version.id } : {}),
      precedents: choice.precedents,
      phases: {},
      prompts: {},
    };
  };
  return {
    label: column.label.trim() || "Untitled",
    reader: agent("reader"),
    storyEditor: agent("storyEditor"),
    entityEditor: agent("entityEditor"),
  };
};

/** "Claude Haiku 5.5, medium · prompt r3", or "As shipped". */
const summaryOf = (choice: AgentChoice, versions: readonly Version[]) => {
  if (!choice.run) {
    return "Off";
  }
  const parts: string[] = [];
  if (choice.model) {
    const known = MODELS.find((m) => m.id === choice.model?.model);
    parts.push(`${known?.name ?? choice.model.model}, ${choice.model.effort}`);
  }
  const version = versions.find((v) => v.id === choice.version);
  if (version) {
    parts.push(`prompt r${version.n}`);
  }
  if (!choice.precedents) {
    parts.push("no precedents");
  }
  return parts.length === 0 ? "As shipped" : parts.join(" · ");
};

/** The value of the model menu: as shipped, one of MODELS, or another model typed in. */
const modelValue = (choice: AgentChoice) => {
  if (choice.other) {
    return OTHER;
  }
  return choice.model?.model ?? "";
};

const chooseModel = (choice: AgentChoice, value: string): AgentChoice => {
  if (value === "") {
    return { ...choice, model: null, other: false };
  }
  const effort = choice.model?.effort ?? DEFAULT_EFFORT;
  if (value === OTHER) {
    return {
      ...choice,
      other: true,
      model: { provider: "commandcode", model: "", effort },
    };
  }
  const known = MODELS.find((m) => m.id === value);
  return known
    ? {
        ...choice,
        other: false,
        model: { provider: known.provider, model: known.id, effort },
      }
    : choice;
};

const AgentSettings = ({
  agent,
  choice,
  versions,
  onChange,
}: {
  agent: AgentKey;
  choice: AgentChoice;
  versions: readonly Version[];
  onChange: (next: AgentChoice) => void;
}) => {
  const own = versions.filter((v) => v.agent === agent);
  const label = AGENT_LABELS[agent];
  return (
    <div className="space-y-1.5 pt-1.5 pb-1">
      <div className="flex flex-wrap gap-1.5">
        <select
          aria-label={`${label} model`}
          value={modelValue(choice)}
          onChange={(e) => onChange(chooseModel(choice, e.target.value))}
          className={cn(CONTROL, "bg-rd-tile min-w-0 flex-1")}
        >
          <option value="">Model as shipped</option>
          {MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
          <option value={OTHER}>Another model…</option>
        </select>
        {choice.model && (
          <select
            aria-label={`${label} effort`}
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
      {choice.other && choice.model && (
        <div className="flex gap-1.5">
          <select
            aria-label={`${label} provider`}
            value={choice.model.provider}
            onChange={(e) =>
              onChange({
                ...choice,
                model: choice.model && {
                  ...choice.model,
                  provider: e.target.value as Provider,
                },
              })
            }
            className={cn(CONTROL, "bg-rd-tile")}
          >
            <option value="commandcode">Command Code</option>
            <option value="openrouter">OpenRouter</option>
            <option value="anthropic">Anthropic</option>
          </select>
          <input
            aria-label={`${label} model ID`}
            placeholder="provider/model-id"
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
              "bg-rd-tile placeholder:text-rd-ink-3 min-w-0 flex-1 font-mono text-[12px]"
            )}
          />
        </div>
      )}
      {own.length > 1 && (
        <select
          aria-label={`${label} prompt`}
          value={choice.version ?? ""}
          onChange={(e) =>
            onChange({ ...choice, version: e.target.value || null })
          }
          className={cn(CONTROL, "bg-rd-tile w-full")}
        >
          {own.map((v) => (
            <option key={v.id} value={v.status === "live" ? "" : v.id}>
              r{v.n} · {v.title}
              {v.status === "live" ? " (live)" : ""}
              {v.judged && !v.judged.best
                ? " (the advisor did not keep it)"
                : ""}
            </option>
          ))}
        </select>
      )}
      <label className="text-rd-ink-2 flex items-center gap-2 text-[12px]">
        <input
          type="checkbox"
          checked={choice.precedents}
          onChange={(e) =>
            onChange({ ...choice, precedents: e.target.checked })
          }
        />
        The owner&rsquo;s precedents, as production shows them
      </label>
    </div>
  );
};

const AgentLine = ({
  agent,
  choice,
  versions,
  onChange,
}: {
  agent: AgentKey;
  choice: AgentChoice;
  versions: readonly Version[];
  onChange: (next: AgentChoice) => void;
}) => {
  const [open, setOpen] = useState(false);
  const label = AGENT_LABELS[agent];
  return (
    <div className="border-rd-hair border-t pt-2">
      <div className="flex items-start gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={choice.run}
          aria-label={`${label} runs`}
          onClick={() => onChange({ ...choice, run: !choice.run })}
          className={cn(
            "rd-focus mt-0.5 flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150",
            choice.run ? "bg-rd-ink" : "bg-rd-ink-3/40"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "bg-rd-bg size-3 rounded-full transition-transform duration-150",
              choice.run && "translate-x-3"
            )}
          />
        </button>
        <div className="min-w-0 flex-1">
          <p className="text-rd-ink text-[13px] font-medium">{label}</p>
          <p className="text-rd-ink-3 truncate text-[12px]">
            {summaryOf(choice, versions)}
          </p>
        </div>
        {choice.run && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className={cn(LINK, "shrink-0 text-[12px]")}
          >
            {open ? "Done" : "Change"}
          </button>
        )}
      </div>
      {open && choice.run && (
        <AgentSettings
          agent={agent}
          choice={choice}
          versions={versions}
          onChange={onChange}
        />
      )}
    </div>
  );
};

interface Option {
  id: string;
  name: string;
  source: string | null;
  at: number | null;
}

/** What the picker lists: suggestions or results for documents, results for stories and entities. */
const useOptions = (kind: SubjectKind, q: string, open: boolean) => {
  const searching = q.length >= MIN_QUERY;
  const documents = useReadQueue({
    page: 0,
    size: searching ? RESULTS : SUGGESTIONS,
    ...(searching ? { q } : {}),
  });
  const named = useSubjects(kind === "entity" ? "entity" : "story", q);
  if (!open) {
    return { options: [], loading: false, searching };
  }
  if (kind === "document") {
    return {
      options: (documents.data?.rows ?? []).map((d): Option => ({
        id: d.id,
        name: d.title ?? d.url,
        source: d.source,
        at: d.publishedAt ?? d.discoveredAt,
      })),
      loading: documents.isFetching && !documents.data,
      searching,
    };
  }
  return {
    options: searching
      ? (named.data ?? []).slice(0, RESULTS).map((r): Option => ({
          id: r.id,
          name: r.name,
          source: null,
          at: null,
        }))
      : [],
    loading: searching && named.isFetching && !named.data,
    searching,
  };
};

const emptyLine = (kind: SubjectKind, searching: boolean, loading: boolean) => {
  if (loading) {
    return "Searching…";
  }
  if (searching) {
    return "Nothing matches.";
  }
  return kind === "document"
    ? "No document is waiting for a reader."
    : `Type at least ${MIN_QUERY} letters.`;
};

const SubjectPicker = ({ onPick }: { onPick: (subject: Subject) => void }) => {
  const listId = useId();
  const field = useRef<HTMLInputElement>(null);
  // Picking what to run on is the first and only thing to do, so the field takes the focus.
  useEffect(() => {
    field.current?.focus();
  }, []);
  const [kind, setKind] = useState<SubjectKind>("document");
  const [typed, setTyped] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const q = useDeferredValue(typed.trim());
  const { options, loading, searching } = useOptions(kind, q, open);
  const pick = (o: Option) =>
    onPick({
      kind,
      id: o.id,
      name: o.name,
      note: o.source,
    });
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, options.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      const o = options[active];
      if (o) {
        e.preventDefault();
        pick(o);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };
  const showList =
    open && (options.length > 0 || kind === "document" || searching);
  return (
    <div className="space-y-2">
      <fieldset className="bg-rd-bg inline-flex rounded-lg p-0.5">
        <legend className="sr-only">Run on</legend>
        {(["document", "story", "entity"] as const).map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            onClick={() => {
              setKind(k);
              setActive(0);
            }}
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
      <div className="relative max-w-2xl">
        <SearchIcon
          aria-hidden="true"
          className="text-rd-ink-3 pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2"
        />
        <input
          ref={field}
          type="search"
          role="combobox"
          aria-label={KIND_SEARCH[kind]}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            showList && options[active] ? `${listId}-${active}` : undefined
          }
          placeholder={KIND_SEARCH[kind]}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKey}
          className={cn(CONTROL, "placeholder:text-rd-ink-3 w-full pl-8")}
        />
        {showList && (
          // A combobox's popup is an ARIA listbox, as in the search palette: <select> and <datalist>
          // cannot hold these rows, and the field carries the keys (aria-activedescendant).
          <ul
            id={listId}
            // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/prefer-tag-over-role -- combobox popup
            role="listbox"
            aria-label={KIND_SEARCH[kind]}
            className="bg-rd-tile border-rd-hair absolute inset-x-0 top-full z-20 mt-1 max-h-80 overflow-auto rounded-lg border p-1 shadow-lg"
          >
            {!searching && kind === "document" && options.length > 0 && (
              <li
                role="presentation"
                className="text-rd-ink-3 px-2 pt-1 pb-0.5 text-[11px] font-medium"
              >
                Newest waiting
              </li>
            )}
            {options.map((o, i) => (
              // oxlint-disable-next-line jsx-a11y/click-events-have-key-events -- keys go through the combobox field
              <li
                key={o.id}
                id={`${listId}-${i}`}
                // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/prefer-tag-over-role -- combobox option
                role="option"
                aria-selected={i === active}
                // Keeps the field focused, so the click lands before the list closes.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  "flex cursor-pointer items-baseline gap-2 rounded-md px-2 py-1.5",
                  i === active && "bg-rd-tile-hover"
                )}
              >
                <span className="text-rd-ink min-w-0 flex-1 truncate text-[13px]">
                  {o.name}
                </span>
                {o.source && (
                  <span className="text-rd-ink-3 shrink-0 text-[11px]">
                    {o.source}
                    {o.at !== null && (
                      <>
                        {" · "}
                        <Ago at={o.at} />
                      </>
                    )}
                  </span>
                )}
              </li>
            ))}
            {options.length === 0 && (
              <li
                role="presentation"
                className="text-rd-ink-3 px-2 py-1.5 text-[12px]"
              >
                {emptyLine(kind, searching, loading)}
              </li>
            )}
          </ul>
        )}
      </div>
    </div>
  );
};

const Picked = ({
  subject,
  onChange,
}: {
  subject: Subject;
  onChange: () => void;
}) => (
  <div className="space-y-1">
    <p className="flex flex-wrap items-baseline gap-x-2 text-[14px]">
      <span className="text-rd-ink-3 text-[12px]">
        {KIND_WORD[subject.kind]}
      </span>
      <span className="text-rd-ink font-medium">{subject.name}</span>
      {subject.note && (
        <span className="text-rd-ink-3 text-[12px]">{subject.note}</span>
      )}
      <button
        type="button"
        onClick={onChange}
        className={cn(LINK, "text-[12px]")}
      >
        Change
      </button>
    </p>
    <p className="text-rd-ink-3 text-[12px]">{KIND_RUNS[subject.kind]}</p>
  </div>
);

const ColumnCard = ({
  column,
  n,
  kind,
  versions,
  onChange,
  onRemove,
}: {
  column: ColumnChoice;
  n: number;
  kind: SubjectKind;
  versions: readonly Version[];
  onChange: (next: ColumnChoice) => void;
  onRemove: (() => void) | null;
}) => (
  <div className="bg-rd-bg w-80 shrink-0 space-y-2 rounded-xl p-3">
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
    {AGENTS_OF[kind].map((agent) => (
      <AgentLine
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

/** A column that would run nothing, or a typed model with no ID, cannot start. */
const ready = (columns: readonly ColumnChoice[], kind: SubjectKind) =>
  columns.every((c) => {
    const agents = AGENTS_OF[kind].map((a) => c.agents[a]);
    return (
      agents.some((a) => a.run) &&
      agents.every((a) => !a.model || a.model.model.trim().length > 0)
    );
  });

export const NewRun = ({
  onStarted,
}: {
  onStarted: (runId: string) => void;
}) => {
  const prompts = usePromptHistory();
  const start = useStartRun();
  const noteId = useId();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [columns, setColumns] = useState<ColumnChoice[]>(() => [
    freshColumn(1),
  ]);
  const [note, setNote] = useState("");
  const versions = useMemo(
    () => prompts.data?.agents.flatMap((a) => a.revisions) ?? [],
    [prompts.data]
  );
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
        columns: columns.map((c) => configOf(c, subject.kind, versions)),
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
      <section aria-label="What it runs on" className="space-y-2">
        <h3 className="text-rd-ink-3 text-[12px] font-medium">Run on</h3>
        {subject ? (
          <Picked subject={subject} onChange={() => setSubject(null)} />
        ) : (
          <SubjectPicker onPick={setSubject} />
        )}
      </section>
      {subject && (
        <>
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
                  kind={subject.kind}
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
          <div className="border-rd-hair flex flex-wrap items-center gap-3 border-t pt-3">
            <label htmlFor={noteId} className="sr-only">
              Note: what this run tests
            </label>
            <input
              id={noteId}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Note: what this run tests (optional)"
              className={cn(
                CONTROL,
                "placeholder:text-rd-ink-3 min-w-0 flex-1 basis-64"
              )}
            />
            <p className="text-rd-ink-3 text-[12px]">
              Each column runs on its own copy of the ledger. No cap.
            </p>
            <button
              type="button"
              disabled={start.isPending || !ready(columns, subject.kind)}
              onClick={run}
              className={PRIMARY}
            >
              Start{" "}
              {columns.length === 1 ? "1 column" : `${columns.length} columns`}
            </button>
          </div>
        </>
      )}
    </div>
  );
};
