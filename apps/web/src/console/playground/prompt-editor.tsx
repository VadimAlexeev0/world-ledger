import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useState } from "react";

import { CONTROL, PRIMARY, Select } from "../ui";
import { WhySheet } from "../why";
import type { Why } from "../why";
import { useRevisionText, useSaveDraft } from "./data";
import type { Revision, RevisionText } from "./data";
import { Difference } from "./prompt-diff";
import { AGENT_LABELS, partWords } from "./text";
import type { AgentKey } from "./text";

// The prompt editor (DESIGN.md §14.4): starts from the live revision or any other, each part beside
// its starting text with the difference marked, saved as a draft with a title and a why. A draft
// never goes live by itself.

const Parts = ({
  start,
  edits,
  onEdit,
}: {
  start: RevisionText;
  edits: Record<string, string>;
  onEdit: (part: string, text: string) => void;
}) => {
  const textId = useId();
  const names = Object.keys(start.parts);
  const [part, setPart] = useState(names[0] ?? "system");
  const startText = (key: string) => start.parts[key] ?? "";
  const textOf = (key: string) => edits[key] ?? startText(key);
  return (
    <div className="grid gap-3 lg:grid-cols-[12rem_minmax(0,1fr)]">
      <nav aria-label="Prompt parts">
        <ul className="space-y-0.5">
          {names.map((key) => (
            <li key={key}>
              <button
                type="button"
                aria-current={part === key ? "true" : undefined}
                onClick={() => setPart(key)}
                className={cn(
                  "rd-focus flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[13px]",
                  part === key
                    ? "bg-rd-bg text-rd-ink font-medium"
                    : "text-rd-ink-2 hover:bg-rd-tile-hover"
                )}
              >
                {partWords(key)}
                {textOf(key) !== startText(key) && (
                  <span className="text-rd-ink-3 text-[11px]">edited</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="min-w-0 space-y-2">
        <label htmlFor={textId} className="text-rd-ink-3 block text-[12px]">
          {partWords(part)} ({textOf(part).length.toLocaleString("en-GB")}{" "}
          characters)
        </label>
        <textarea
          id={textId}
          value={textOf(part)}
          onChange={(e) => onEdit(part, e.target.value)}
          rows={16}
          className={cn(
            CONTROL,
            "h-auto w-full py-2 font-mono text-[12px] leading-relaxed"
          )}
        />
        <p className="text-rd-ink-3 text-[12px] font-medium">
          Difference from r{start.n}
        </p>
        <Difference
          before={startText(part)}
          after={textOf(part)}
          same={`As r${start.n} has it.`}
        />
      </div>
    </div>
  );
};

export const PromptEditor = ({
  agent,
  revisions,
  live,
  onSaved,
}: {
  agent: AgentKey;
  revisions: Revision[];
  live: Revision;
  onSaved: () => void;
}) => {
  const titleId = useId();
  const save = useSaveDraft();
  const [base, setBase] = useState(live.id);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [title, setTitle] = useState("");
  const [asking, setAsking] = useState(false);
  const start = useRevisionText(base, true);
  const changed = start.data
    ? Object.keys(edits).filter((k) => edits[k] !== start.data.parts[k])
    : [];
  const submit = ({ reason }: Why) => {
    if (!start.data) {
      return;
    }
    save.mutate(
      {
        agent,
        parentId: base,
        parts: { ...start.data.parts, ...edits },
        title: title.trim(),
        why: reason,
      },
      { onSuccess: onSaved }
    );
  };
  return (
    <div className="border-rd-hair space-y-3 border-t pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          label="Start from"
          value={base}
          onChange={(value) => {
            setBase(value);
            setEdits({});
          }}
          options={revisions.map((r) => ({
            value: r.id,
            label: `r${r.n}${r.id === live.id ? " (live)" : ""} · ${r.title}`,
          }))}
        />
        <p className="text-rd-ink-3 text-[12px]">
          {changed.length === 0
            ? "No part changed."
            : `Changed: ${changed.map(partWords).join(", ")}.`}
        </p>
      </div>
      {start.data ? (
        <Parts
          key={base}
          start={start.data}
          edits={edits}
          onEdit={(part, text) => setEdits((now) => ({ ...now, [part]: text }))}
        />
      ) : (
        <p className="text-rd-ink-3 text-[12px]">Loading the text…</p>
      )}
      <div className="border-rd-hair flex flex-wrap items-end gap-2 border-t pt-3">
        <div className="min-w-0 flex-1">
          <label htmlFor={titleId} className="text-rd-ink-3 block text-[12px]">
            Title
          </label>
          <input
            id={titleId}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className={cn(CONTROL, "mt-1 w-full")}
            placeholder="What it changes, in a few words"
          />
        </div>
        <button
          type="button"
          disabled={!title.trim() || changed.length === 0}
          onClick={() => setAsking(true)}
          className={PRIMARY}
        >
          Save as draft
        </button>
      </div>
      {asking && (
        <WhySheet
          title={`Save “${title.trim()}” as a draft of the ${AGENT_LABELS[agent].toLowerCase()}`}
          action="Save as draft"
          mode="decision"
          pending={save.isPending}
          error={save.error?.message ?? null}
          onSubmit={submit}
          onCancel={() => setAsking(false)}
        />
      )}
    </div>
  );
};
