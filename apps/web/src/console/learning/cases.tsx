import { caseScopeNames, faultNames } from "@world-ledger/ledger/vocabulary";
import type { FaultKind } from "@world-ledger/ledger/vocabulary";
import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { Ago } from "@/reader/ago";

import { AGENT_NAMES } from "../format";
import { Messages } from "../playground/sessions";
import { Nothing, Pager, Select } from "../ui";
import { useCase, useCases, useSessionTranscript } from "./data";
import type { CaseFilter, CaseRow } from "./data";

// The owner's cases (DESIGN.md §15.2): every correction, flag verdict and decision with its why,
// newest first, filtered by agent and kind of fault. A row opens to what the record was before and
// after, the session that made it, and where it has been shown since as a precedent.

const SIZE = 50;

const ACTION_WORDS: Record<string, string> = {
  note: "A note",
  teach: "Ran the teacher",
  hide: "Hid",
  delete: "Deleted",
  undo: "Undid",
  rename: "Renamed",
  approve: "Approved",
  reject: "Rejected",
  flag_confirm: "Confirmed a flag",
  flag_dismiss: "Dismissed a flag",
  merge: "Merged",
  move: "Moved",
  relink: "Relinked",
  retype: "Retyped",
  rewrite: "Rewrote",
  fix_attribution: "Fixed the attribution",
  rejudge: "Judged again",
  redo: "Asked for a redo",
};

const actionWords = (action: string) =>
  ACTION_WORDS[action] ?? action.replaceAll("_", " ");

const agentWords = (agent: string | null) =>
  agent && agent in AGENT_NAMES
    ? AGENT_NAMES[agent as keyof typeof AGENT_NAMES]
    : "No agent";

const AGENT_OPTIONS = [
  { value: "", label: "Every agent" },
  { value: "reader", label: "Reader" },
  { value: "story_editor", label: "Story editor" },
  { value: "entity_editor", label: "Entity editor" },
] as const;

const FAULT_OPTIONS = [
  { value: "", label: "Every kind of fault" },
  ...Object.entries(faultNames).map(([value, label]) => ({ value, label })),
];

const isAgent = (v: string): v is NonNullable<CaseFilter["agent"]> =>
  AGENT_OPTIONS.some((o) => o.value === v && v !== "");

const isFault = (v: string): v is FaultKind => v in faultNames;

const PREVIEW = 12;

/** A record as it was kept: its fields, a long one folded. */
const Kept = ({ label, value }: { label: string; value: unknown }) => {
  const [open, setOpen] = useState(false);
  if (value === null || value === undefined) {
    return null;
  }
  const text =
    typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const lines = text.split("\n");
  const long = lines.length > PREVIEW;
  return (
    <div className="min-w-0">
      <h4 className="text-rd-ink-3 text-[12px] font-medium">{label}</h4>
      <pre className="bg-rd-bg text-rd-ink-2 mt-1 overflow-x-auto rounded-lg p-2 text-[11px] leading-relaxed whitespace-pre-wrap">
        {open || !long ? text : `${lines.slice(0, PREVIEW).join("\n")}\n…`}
      </pre>
      {long && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className="rd-focus text-rd-accent rounded text-[12px] hover:underline"
        >
          {open ? "Less" : `All ${lines.length} lines`}
        </button>
      )}
    </div>
  );
};

const Transcript = ({ sessionId }: { sessionId: string }) => {
  const [open, setOpen] = useState(false);
  const query = useSessionTranscript(sessionId, open);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rd-focus text-rd-accent rounded text-[12px] hover:underline"
      >
        {open ? "Hide the session" : "Read the session"}
      </button>
      {open && (
        <div className="mt-2">
          {query.data ? (
            <Messages transcript={query.data} />
          ) : (
            <p className="text-rd-ink-3 text-[12px]">
              {query.isError || query.data === null
                ? "Its transcript is not kept."
                : "Loading the session…"}
            </p>
          )}
        </div>
      )}
    </div>
  );
};

const CaseBody = ({ row }: { row: CaseRow }) => {
  const detail = useCase(row.id, true);
  if (!detail.data) {
    return (
      <p className="text-rd-ink-3 py-2 text-[12px]">
        {detail.isError ? "The case did not load." : "Loading…"}
      </p>
    );
  }
  const d = detail.data;
  return (
    <div className="space-y-3 pt-1 pb-3">
      <p className="text-rd-ink text-[13px] whitespace-pre-line">{d.reason}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Kept label="Before" value={d.before} />
        <Kept label="After" value={d.after} />
      </div>
      <p className="text-rd-ink-3 text-[12px]">
        {d.session
          ? `Made by the ${agentWords(d.session.agent).toLowerCase()}`
          : "No session behind it"}
        {d.model && `, on ${d.model}`}
        {d.promptRevision && `, prompt ${d.promptRevision}`}.
      </p>
      {d.session?.hasTranscript && <Transcript sessionId={d.session.id} />}
      {d.uses.length > 0 && (
        <div>
          <h4 className="text-rd-ink-3 text-[12px] font-medium">
            Shown since as a precedent
          </h4>
          <ul className="mt-1 space-y-0.5 text-[12px]">
            {d.uses.map((u) => (
              <li key={u.sessionId} className="text-rd-ink-2">
                To the {agentWords(u.agent).toLowerCase()} on {u.subjectId},{" "}
                <Ago at={u.at} />
                {u.recurred && (
                  <span className="text-rd-ink font-medium">
                    {" "}
                    · the fault came back
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

const CaseLine = ({ row }: { row: CaseRow }) => {
  const [open, setOpen] = useState(false);
  return (
    <li id={`case-${row.id}`} className="border-rd-hair border-t px-4">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="rd-focus group flex w-full items-start gap-2 rounded py-2 text-left"
      >
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            "text-rd-ink-3 mt-0.5 size-4 shrink-0 transition-transform duration-150",
            open && "rotate-90"
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="text-rd-ink block text-[13px]">
            <span className="font-medium">{actionWords(row.action)}</span>{" "}
            {row.subjectLabel ?? row.subjectId}
          </span>
          <span className="text-rd-ink-3 block text-[12px]">
            {agentWords(row.agent)} · {faultNames[row.fault]} ·{" "}
            {caseScopeNames[row.scope]} · <Ago at={row.at} />
            {row.status === "trial" && " · a trial"}
            {row.uses > 0 &&
              ` · shown ${row.uses === 1 ? "once" : `${row.uses} times`}`}
            {row.lessonRevision && " · in a lesson"}
          </span>
          {!open && (
            <span className="text-rd-ink-2 line-clamp-1 text-[12px]">
              {row.reason}
            </span>
          )}
        </span>
      </button>
      {open && <CaseBody row={row} />}
    </li>
  );
};

export const Cases = () => {
  const [page, setPage] = useState(0);
  const [agent, setAgent] = useState("");
  const [fault, setFault] = useState("");
  const query = useCases({
    page,
    size: SIZE,
    ...(isAgent(agent) ? { agent } : {}),
    ...(isFault(fault) ? { fault } : {}),
  });
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2">
        <div className="flex flex-wrap gap-2">
          <Select
            label="Agent"
            value={agent}
            onChange={(v) => {
              setAgent(v);
              setPage(0);
            }}
            options={AGENT_OPTIONS}
          />
          <Select
            label="Kind of fault"
            value={fault}
            onChange={(v) => {
              setFault(v);
              setPage(0);
            }}
            options={FAULT_OPTIONS}
          />
        </div>
        {query.data && query.data.total > SIZE && (
          <Pager
            page={page}
            size={SIZE}
            total={query.data.total}
            onPage={setPage}
          />
        )}
      </div>
      {query.data && query.data.rows.length > 0 && (
        <ul>
          {query.data.rows.map((row) => (
            <CaseLine key={row.id} row={row} />
          ))}
        </ul>
      )}
      {query.data?.rows.length === 0 && (
        <Nothing>
          No case yet. Each correction, flag verdict and decision you make with
          a reason comes here.
        </Nothing>
      )}
      {!query.data && (
        <Nothing>
          {query.isError ? "The cases did not load." : "Loading…"}
        </Nothing>
      )}
    </div>
  );
};
