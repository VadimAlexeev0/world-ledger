import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useMemo, useState } from "react";

import { Ago } from "@/reader/ago";

import { CONTROL, LINK, Nothing, PRIMARY, Select } from "../ui";
import { usePrompts, useSavePrompt } from "./data";
import type { Prompts } from "./data";
import { diffLines } from "./diff";
import { AGENT_LABELS, AGENTS } from "./text";
import type { AgentKey } from "./text";

// The prompt editor (DESIGN.md §14.4): an agent's prompt parts, each beside the shipped text with
// the difference marked line by line, saved as a named version that never goes live by itself.

const words = (key: string) =>
  key
    .replaceAll(/(?<lower>[a-z])(?<upper>[A-Z])/gu, "$<lower> $<upper>")
    .toLowerCase();

const Difference = ({ before, after }: { before: string; after: string }) => {
  const lines = useMemo(() => diffLines(before, after), [before, after]);
  const changed = lines.filter((l) => l.kind !== "same").length;
  if (changed === 0) {
    return <p className="text-rd-ink-3 text-[12px]">As shipped.</p>;
  }
  return (
    <ol className="bg-rd-bg max-h-80 overflow-auto rounded-lg p-2 font-mono text-[11px] leading-relaxed">
      {lines.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- lines are a sequence
        <li
          key={i}
          className={cn(
            "break-words whitespace-pre-wrap",
            line.kind === "same" && "text-rd-ink-3",
            line.kind === "removed" && "text-rd-ink-2 line-through",
            line.kind === "added" &&
              "text-rd-ink underline decoration-[var(--cs-good)]"
          )}
        >
          {line.kind === "added" ? "+ " : ""}
          {line.kind === "removed" ? "− " : ""}
          {line.text || " "}
        </li>
      ))}
    </ol>
  );
};

/** Who made a version: the advisor saves under its session, a development session as "session". */
const authorOf = (author: string) => {
  if (author.startsWith("pgs_") || author.startsWith("adv_")) {
    return "the advisor";
  }
  return author === "session" ? "a development session" : "you";
};

type Version = Prompts["versions"][number];

const VERDICT_WORD = {
  better: "better",
  same: "no different",
  worse: "worse",
} as const;

/** "judged worse, 2/10" for the advisor's versions; its best one is "kept as its best". */
const judgedLine = (v: Version) => {
  if (!v.judged) {
    return null;
  }
  if (v.judged.best) {
    return `kept as its best${v.judged.score === null ? "" : `, ${v.judged.score}/10`}`;
  }
  if (!v.judged.verdict) {
    return "not judged";
  }
  return `judged ${VERDICT_WORD[v.judged.verdict]}${v.judged.score === null ? "" : `, ${v.judged.score}/10`}`;
};

const VersionRow = ({ v }: { v: Version }) => {
  const judged = judgedLine(v);
  return (
    <li className="py-1.5">
      <span className="text-rd-ink font-medium">{v.name}</span>{" "}
      <span className="text-rd-ink-3 text-[12px]">
        from {v.parent} ·{" "}
        {Object.keys(v.parts).map(words).join(", ") || "no change"} ·{" "}
        {authorOf(v.author)}, <Ago at={v.createdAt} />
        {judged && ` · ${judged}`}
      </span>
      {v.reason && <p className="text-rd-ink-2 text-[12px]">{v.reason}</p>}
    </li>
  );
};

/** A version the advisor tried in a round and did not keep. */
const tried = (v: Version) => v.judged !== null && !v.judged.best;

const Versions = ({ versions }: { versions: Version[] }) => {
  const [open, setOpen] = useState(false);
  const kept = versions.filter((v) => !tried(v));
  const rest = versions.filter(tried);
  if (versions.length === 0) {
    return <p className="text-rd-ink-3 text-[12px]">No saved version yet.</p>;
  }
  return (
    <div>
      {kept.length > 0 && (
        <ul className="divide-rd-hair divide-y text-[13px]">
          {kept.map((v) => (
            <VersionRow key={v.id} v={v} />
          ))}
        </ul>
      )}
      {rest.length > 0 && (
        <div className="pt-1">
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className={cn(LINK, "text-[12px]")}
          >
            {open ? "Hide" : "Show"} {rest.length}{" "}
            {rest.length === 1 ? "version" : "versions"} the advisor tried and
            did not keep
          </button>
          {open && (
            <ul className="divide-rd-hair divide-y text-[13px]">
              {rest.map((v) => (
                <VersionRow key={v.id} v={v} />
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

const Editor = ({ agent, prompts }: { agent: AgentKey; prompts: Prompts }) => {
  const save = useSavePrompt();
  const nameId = useId();
  const reasonId = useId();
  const textId = useId();
  const shipped = prompts.shipped[agent];
  const own = prompts.versions.filter((v) => v.agent === agent);
  const partNames = Object.keys(shipped.parts);
  const [base, setBase] = useState("");
  const [part, setPart] = useState(partNames[0] ?? "system");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [reason, setReason] = useState("");
  const baseVersion = own.find((v) => v.id === base);
  const shippedText = (key: string) =>
    (shipped.parts as Record<string, string>)[key] ?? "";
  const textOf = (key: string) =>
    edits[key] ?? baseVersion?.parts[key] ?? shippedText(key);
  const changed = partNames.filter((key) => textOf(key) !== shippedText(key));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          label="Start from"
          value={base}
          onChange={(value) => {
            setBase(value);
            setEdits({});
          }}
          options={[
            { value: "", label: `Shipped (${shipped.version})` },
            ...own.map((v) => ({ value: v.id, label: v.name })),
          ]}
        />
        <p className="text-rd-ink-3 text-[12px]">
          {changed.length === 0
            ? "No part changed."
            : `Changed: ${changed.map(words).join(", ")}.`}
        </p>
      </div>
      <div className="grid gap-3 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="Prompt parts">
          <ul className="space-y-0.5">
            {partNames.map((key) => (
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
                  {words(key)}
                  {changed.includes(key) && (
                    <span className="text-rd-ink-3 text-[11px]">edited</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 space-y-2">
          <label htmlFor={textId} className="text-rd-ink-3 block text-[12px]">
            {words(part)} ({textOf(part).length.toLocaleString("en-GB")}{" "}
            characters)
          </label>
          <textarea
            id={textId}
            value={textOf(part)}
            onChange={(e) =>
              setEdits((now) => ({ ...now, [part]: e.target.value }))
            }
            rows={16}
            className={cn(
              CONTROL,
              "h-auto w-full py-2 font-mono text-[12px] leading-relaxed"
            )}
          />
          <p className="text-rd-ink-3 text-[12px] font-medium">
            Difference from shipped
          </p>
          <Difference before={shippedText(part)} after={textOf(part)} />
        </div>
      </div>
      <div className="border-rd-hair flex flex-wrap items-end gap-2 border-t pt-3">
        <div>
          <label htmlFor={nameId} className="text-rd-ink-3 block text-[12px]">
            Version name
          </label>
          <input
            id={nameId}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={cn(CONTROL, "mt-1 w-56")}
            placeholder={`${shipped.version}-terser`}
          />
        </div>
        <div className="min-w-0 flex-1">
          <label htmlFor={reasonId} className="text-rd-ink-3 block text-[12px]">
            What it tries
          </label>
          <input
            id={reasonId}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={cn(CONTROL, "mt-1 w-full")}
          />
        </div>
        <button
          type="button"
          disabled={!name.trim() || changed.length === 0 || save.isPending}
          onClick={() =>
            save.mutate(
              {
                agent,
                name: name.trim(),
                parts: Object.fromEntries(
                  partNames.map((key) => [key, textOf(key)])
                ),
                reason: reason.trim() || null,
              },
              {
                onSuccess: () => {
                  setName("");
                  setReason("");
                },
              }
            )
          }
          className={PRIMARY}
        >
          Save version
        </button>
      </div>
      <section aria-label="Saved versions" className="space-y-1">
        <h4 className="text-rd-ink-3 text-[12px] font-medium">
          Saved versions of the {AGENT_LABELS[agent].toLowerCase()}
        </h4>
        <Versions versions={own} />
      </section>
    </div>
  );
};

export const PromptsPanel = () => {
  const prompts = usePrompts();
  const [agent, setAgent] = useState<AgentKey>("reader");
  if (!prompts.data) {
    return (
      <Nothing>
        {prompts.isError ? "The prompts did not load." : "Loading prompts…"}
      </Nothing>
    );
  }
  return (
    <div className="space-y-3">
      <fieldset className="bg-rd-bg inline-flex rounded-lg p-0.5">
        <legend className="sr-only">Agent</legend>
        {AGENTS.map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={agent === key}
            onClick={() => setAgent(key)}
            className={cn(
              "rd-focus h-7 rounded-md px-3 text-[13px]",
              agent === key
                ? "bg-rd-tile text-rd-ink font-medium"
                : "text-rd-ink-2"
            )}
          >
            {AGENT_LABELS[key]}
          </button>
        ))}
      </fieldset>
      {/* A new editor per agent, so one agent's edits never carry into another's. */}
      <Editor key={agent} agent={agent} prompts={prompts.data} />
    </div>
  );
};
