import { cn } from "@world-ledger/ui/lib/utils";
import { EllipsisIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import type { FormEvent } from "react";

import { WhySheet } from "@/console/why";

import { useCorrect, useIsOwner } from "./data/console";
import { FixFlow, ITEM_WORDS, fixesOf } from "./owner/fixes";
import type { FixKey, FixTarget } from "./owner/fixes";

// The owner's "⋯" on a record (design.md §6, owner controls): the corrections that record allows
// (owner/fixes.tsx), each asking why first (§15.1). Readers never see it.

const ITEM =
  "rd-callout rd-focus hover:bg-rd-tile disabled:text-rd-ink-3 block w-full rounded-lg px-3 py-2 text-left disabled:hover:bg-transparent";

const PILL =
  "rd-press rd-focus rd-callout rounded-full px-5 py-2 font-medium disabled:opacity-60";

const Menu = ({ className, ...target }: FixTarget & { className?: string }) => {
  const ref = useRef<HTMLDetailsElement>(null);
  const [fix, setFix] = useState<FixKey | null>(null);
  const choose = (next: FixKey) => {
    ref.current?.removeAttribute("open");
    setFix(next);
  };
  return (
    <>
      <details ref={ref} className={cn("relative inline-block", className)}>
        <summary
          aria-label={`Owner actions for this ${target.what}`}
          className="rd-focus text-rd-ink-3 hover:bg-rd-tile hover:text-rd-ink flex size-7 cursor-pointer list-none items-center justify-center rounded-full [&::-webkit-details-marker]:hidden"
        >
          <EllipsisIcon className="size-4" aria-hidden="true" />
        </summary>
        <div className="reader rd-peek rounded-rd-peek absolute right-0 z-40 mt-1 w-60 p-1.5">
          {fixesOf(target.kind).map((key) => (
            <button
              key={key}
              type="button"
              className={ITEM}
              onClick={() => choose(key)}
            >
              {ITEM_WORDS[key].label}
              {ITEM_WORDS[key].hint && (
                <span className="rd-footnote text-rd-ink-3 block">
                  {ITEM_WORDS[key].hint}
                </span>
              )}
            </button>
          ))}
        </div>
      </details>
      {fix && (
        <FixFlow target={target} fix={fix} onClose={() => setFix(null)} />
      )}
    </>
  );
};

/** The owner's menu on a record; nothing for anyone else. */
export const OwnerMenu = (props: FixTarget & { className?: string }) =>
  useIsOwner() ? <Menu {...props} /> : null;

// A topic's name is the ledger's own voice (writing.md §2); the owner can rename one in place.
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
