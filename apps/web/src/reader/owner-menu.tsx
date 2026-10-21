import { cn } from "@world-ledger/ui/lib/utils";
import { EllipsisIcon } from "lucide-react";
import { useRef, useState } from "react";

import { useCorrect, useIsOwner } from "./data/console";

// The owner's "⋯" on a record (DESIGN.md §6, owner controls): hide, delete, and "audit this".
// Readers never see it. Hiding keeps a record counted but out of view; deleting takes it out of
// every count. Both are undone from the console.

type CorrectableKind =
  | "story"
  | "event"
  | "claim"
  | "assertion"
  | "entity"
  | "relation"
  | "topic";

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
  const [deleting, setDeleting] = useState(false);
  const correct = useCorrect();
  const run = (action: "hide" | "delete") => {
    correct.mutate({ kind, id, action, reason: null });
    setDeleting(false);
    ref.current?.removeAttribute("open");
  };
  return (
    <details
      ref={ref}
      className={cn("relative inline-block", className)}
      onToggle={() => setDeleting(false)}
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
          className={cn(ITEM, deleting && "text-st-doubtful-text")}
          disabled={correct.isPending}
          onClick={() => (deleting ? run("delete") : setDeleting(true))}
        >
          {deleting ? `Delete this ${what}: sure?` : "Delete"}
        </button>
        <button type="button" className={ITEM} disabled>
          Audit this
          <span className="rd-footnote text-rd-ink-3 block">
            Comes with the auditor
          </span>
        </button>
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
