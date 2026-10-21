import { cn } from "@world-ledger/ui/lib/utils";
import { EllipsisIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";

import { COST_PER_STORY } from "@/console/audit";

import {
  useCorrect,
  useEditAgain,
  useIsOwner,
  useStartAudit,
} from "./data/console";

// The owner's "⋯" on a record (DESIGN.md §6, owner controls): hide, delete, and on a story "edit
// again" and "audit this". Readers never see it. Hiding keeps a record counted but out of view; deleting takes it out
// of every count. Both are undone from the console, where the audit's edits and proposals land.

type CorrectableKind =
  | "story"
  | "event"
  | "claim"
  | "assertion"
  | "entity"
  | "relation"
  | "topic";

// One story editor run, as the dry runs measured it (FINDINGS.md §5).
const COST_PER_EDIT = "$0.02";

const PILL =
  "rd-press rd-focus rd-callout rounded-full px-5 py-2 font-medium disabled:opacity-60";

const ITEM =
  "rd-callout rd-focus hover:bg-rd-tile disabled:text-rd-ink-3 block w-full rounded-lg px-3 py-2 text-left disabled:hover:bg-transparent";

const Menu = ({
  kind,
  id,
  what,
  className,
}: {
  kind: CorrectableKind;
  id: string;
  what: string;
  className?: string;
}) => {
  const ref = useRef<HTMLDetailsElement>(null);
  const [asking, setAsking] = useState<"delete" | "audit" | "edit" | null>(
    null
  );
  const correct = useCorrect();
  const audit = useStartAudit();
  const again = useEditAgain();
  const close = () => {
    setAsking(null);
    ref.current?.removeAttribute("open");
  };
  const run = (action: "hide" | "delete") => {
    correct.mutate({ kind, id, action, reason: null });
    close();
  };
  const startAudit = () => {
    audit.mutate({ mode: "story", storyId: id });
    close();
  };
  const editAgain = () => {
    again.mutate({ ids: [id] });
    close();
  };
  return (
    <details
      ref={ref}
      className={cn("relative inline-block", className)}
      onToggle={() => setAsking(null)}
    >
      <summary
        aria-label={`Owner actions for this ${what}`}
        className="rd-focus text-rd-ink-3 hover:bg-rd-tile hover:text-rd-ink flex size-7 cursor-pointer list-none items-center justify-center rounded-full [&::-webkit-details-marker]:hidden"
      >
        <EllipsisIcon className="size-4" aria-hidden="true" />
      </summary>
      <div className="reader rd-peek rounded-rd-peek absolute right-0 z-40 mt-1 w-56 p-1.5">
        <button
          type="button"
          className={ITEM}
          disabled={correct.isPending}
          onClick={() => run("hide")}
        >
          Hide
        </button>
        <button
          type="button"
          className={cn(ITEM, asking === "delete" && "text-st-doubtful-text")}
          disabled={correct.isPending}
          onClick={() =>
            asking === "delete" ? run("delete") : setAsking("delete")
          }
        >
          {asking === "delete" ? `Delete this ${what}: sure?` : "Delete"}
        </button>
        {kind === "story" && (
          <button
            type="button"
            className={ITEM}
            disabled={again.isPending}
            onClick={() =>
              asking === "edit" ? editAgain() : setAsking("edit")
            }
          >
            {asking === "edit" ? "Start the editor" : "Edit again"}
            <span className="rd-footnote text-rd-ink-3 block">
              {asking === "edit"
                ? `About ${COST_PER_EDIT}, within the day’s budget`
                : "The editor rewrites the story now"}
            </span>
          </button>
        )}
        {kind === "story" && (
          <button
            type="button"
            className={ITEM}
            disabled={audit.isPending}
            onClick={() =>
              asking === "audit" ? startAudit() : setAsking("audit")
            }
          >
            {asking === "audit" ? "Start the audit" : "Audit this"}
            <span className="rd-footnote text-rd-ink-3 block">
              {asking === "audit"
                ? `On tier 1, ${COST_PER_STORY}`
                : "The auditor rereads the story"}
            </span>
          </button>
        )}
      </div>
    </details>
  );
};

/** The owner's menu on a record; nothing for anyone else. */
export const OwnerMenu = (props: {
  kind: CorrectableKind;
  id: string;
  what: string;
  className?: string;
}) => (useIsOwner() ? <Menu {...props} /> : null);

// A topic's name is the ledger's own voice (WRITING.md §2); the owner can rename one in place.
const TOPIC_NAME_MAX = 80;

const TopicMenuBody = ({ id, name }: { id: string; name: string }) => {
  const ref = useRef<HTMLDetailsElement>(null);
  const field = useId();
  const [draft, setDraft] = useState(name);
  const correct = useCorrect();
  const close = () => ref.current?.removeAttribute("open");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = draft.trim();
    if (next && next !== name) {
      correct.mutate({
        kind: "topic",
        id,
        action: "rename",
        name: next,
        reason: null,
      });
    }
    close();
  };
  return (
    <details
      ref={ref}
      className="relative inline-block"
      onToggle={() => setDraft(name)}
    >
      <summary
        aria-label="Owner actions for this topic"
        className="rd-focus text-rd-ink-3 hover:bg-rd-tile hover:text-rd-ink flex size-7 cursor-pointer list-none items-center justify-center rounded-full [&::-webkit-details-marker]:hidden"
      >
        <EllipsisIcon className="size-4" aria-hidden="true" />
      </summary>
      <form
        onSubmit={submit}
        className="reader rd-peek rounded-rd-peek absolute right-0 z-40 mt-1 w-80 p-4"
      >
        <label htmlFor={field} className="rd-footnote text-rd-ink-3 block">
          Rename this topic
        </label>
        <input
          id={field}
          value={draft}
          maxLength={TOPIC_NAME_MAX}
          onChange={(e) => setDraft(e.target.value)}
          className="rd-callout rd-focus bg-rd-tile text-rd-ink mt-2 w-full rounded-lg px-3 py-2 outline-none"
        />
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={close}
            className={cn(PILL, "bg-rd-tile hover:bg-rd-tile-hover")}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={correct.isPending || draft.trim() === name}
            className={cn(PILL, "bg-rd-ink text-rd-bg")}
          >
            Rename
          </button>
        </div>
      </form>
    </details>
  );
};

/** The owner's menu on a topic: rename it. Nothing for anyone else. */
export const TopicMenu = (props: { id: string; name: string }) =>
  useIsOwner() ? <TopicMenuBody {...props} /> : null;
