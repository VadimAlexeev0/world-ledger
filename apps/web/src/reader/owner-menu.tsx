import { cn } from "@world-ledger/ui/lib/utils";
import { EllipsisIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";

import { COST_PER_STORY } from "@/console/audit";
import { WhySheet } from "@/console/why";
import type { Why, WhyMode } from "@/console/why";

import {
  useCorrect,
  useEditAgain,
  useIsOwner,
  useStartAudit,
} from "./data/console";

// The owner's "⋯" on a record (DESIGN.md §6, owner controls): hide, delete, and on a story "edit
// again" and "audit this", each asking why first (§15.1). Readers never see it. Hiding keeps a
// record counted but out of view; deleting takes it out of every count. Both are undone from the
// console, where the audit's edits and proposals land.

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

type Asking = "hide" | "delete" | "edit" | "audit";

const ASK: Record<
  Asking,
  { title: (what: string) => string; action: string; mode: WhyMode }
> = {
  hide: { title: (what) => `Hide this ${what}`, action: "Hide", mode: "fault" },
  delete: {
    title: (what) => `Delete this ${what}`,
    action: "Delete",
    mode: "fault",
  },
  edit: {
    title: () => "Edit this story again",
    action: "Start the editor",
    mode: "operational",
  },
  audit: {
    title: () => "Audit this story",
    action: "Start the audit",
    mode: "operational",
  },
};

const NOTE: Record<Asking, string> = {
  hide: "Readers stop seeing it; it still counts, and you see it dimmed, with an undo.",
  delete:
    "It leaves every count; you still see it dimmed, with an undo in the console.",
  edit: `The editor rewrites the story now, about ${COST_PER_EDIT}, within the day’s budget.`,
  audit: `The auditor rereads the story on tier 1, ${COST_PER_STORY}.`,
};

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
  const [asking, setAsking] = useState<Asking | null>(null);
  const correct = useCorrect();
  const audit = useStartAudit();
  const again = useEditAgain();
  const ask = (next: Asking) => {
    ref.current?.removeAttribute("open");
    setAsking(next);
  };
  const done = { onSuccess: () => setAsking(null) };
  const submit = (why: Why) => {
    if (asking === "hide" || asking === "delete") {
      correct.mutate({ kind, id, action: asking, why }, done);
    } else if (asking === "edit") {
      again.mutate({ ids: [id], why }, done);
    } else if (asking === "audit") {
      audit.mutate({ mode: "story", storyId: id, why }, done);
    }
  };
  const error = correct.error ?? again.error ?? audit.error;
  return (
    <>
      <details ref={ref} className={cn("relative inline-block", className)}>
        <summary
          aria-label={`Owner actions for this ${what}`}
          className="rd-focus text-rd-ink-3 hover:bg-rd-tile hover:text-rd-ink flex size-7 cursor-pointer list-none items-center justify-center rounded-full [&::-webkit-details-marker]:hidden"
        >
          <EllipsisIcon className="size-4" aria-hidden="true" />
        </summary>
        <div className="reader rd-peek rounded-rd-peek absolute right-0 z-40 mt-1 w-56 p-1.5">
          <button type="button" className={ITEM} onClick={() => ask("hide")}>
            Hide…
          </button>
          <button type="button" className={ITEM} onClick={() => ask("delete")}>
            Delete…
          </button>
          {kind === "story" && (
            <button type="button" className={ITEM} onClick={() => ask("edit")}>
              Edit again…
              <span className="rd-footnote text-rd-ink-3 block">
                The editor rewrites the story now
              </span>
            </button>
          )}
          {kind === "story" && (
            <button type="button" className={ITEM} onClick={() => ask("audit")}>
              Audit this…
              <span className="rd-footnote text-rd-ink-3 block">
                The auditor rereads the story
              </span>
            </button>
          )}
        </div>
      </details>
      {asking && (
        <WhySheet
          title={ASK[asking].title(what)}
          note={NOTE[asking]}
          action={ASK[asking].action}
          mode={ASK[asking].mode}
          pending={correct.isPending || again.isPending || audit.isPending}
          error={error?.message ?? null}
          onSubmit={submit}
          onCancel={() => setAsking(null)}
        />
      )}
    </>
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
  const [asking, setAsking] = useState(false);
  const correct = useCorrect();
  const close = () => ref.current?.removeAttribute("open");
  const next = draft.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    close();
    if (next && next !== name) {
      setAsking(true);
    }
  };
  return (
    <>
      {asking && (
        <WhySheet
          title={`Rename “${name}” to “${next}”`}
          action="Rename"
          mode="fault"
          initialKind="wrong_name"
          pending={correct.isPending}
          error={correct.error?.message ?? null}
          onSubmit={(why) =>
            correct.mutate(
              { kind: "topic", id, action: "rename", name: next, why },
              { onSuccess: () => setAsking(false) }
            )
          }
          onCancel={() => setAsking(false)}
        />
      )}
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
              disabled={draft.trim() === name}
              className={cn(PILL, "bg-rd-ink text-rd-bg")}
            >
              Rename
            </button>
          </div>
        </form>
      </details>
    </>
  );
};

/** The owner's menu on a topic: rename it. Nothing for anyone else. */
export const TopicMenu = (props: { id: string; name: string }) =>
  useIsOwner() ? <TopicMenuBody {...props} /> : null;
