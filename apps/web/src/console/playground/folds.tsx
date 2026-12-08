import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronRightIcon } from "lucide-react";
import { createContext, use, useCallback, useMemo, useState } from "react";
import type { ReactNode } from "react";

// Folds that stay aligned across a run's columns (design.md §14.3): opening "Filed" in one column
// opens it in all of them, and so with a session of the same agent on the same subject, so the same
// part of each column sits side by side.

interface Folds {
  open: ReadonlySet<string>;
  toggle: (key: string) => void;
}

const FoldsContext = createContext<Folds | null>(null);

export const FoldsProvider = ({
  initial,
  children,
}: {
  initial: readonly string[];
  children: ReactNode;
}) => {
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(initial));
  const toggle = useCallback(
    (key: string) =>
      setOpen((now) => {
        const next = new Set(now);
        if (!next.delete(key)) {
          next.add(key);
        }
        return next;
      }),
    []
  );
  const value = useMemo(() => ({ open, toggle }), [open, toggle]);
  return <FoldsContext value={value}>{children}</FoldsContext>;
};

const useFold = (key: string): [boolean, () => void] => {
  const folds = use(FoldsContext);
  const [own, setOwn] = useState(false);
  if (!folds) {
    return [own, () => setOwn((o) => !o)];
  }
  return [folds.open.has(key), () => folds.toggle(key)];
};

/** A heading that opens and closes what is under it, aligned with its fellows by `foldKey`. */
export const Fold = ({
  foldKey,
  title,
  aside,
  children,
  className,
}: {
  foldKey: string;
  title: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) => {
  const [open, toggle] = useFold(foldKey);
  return (
    <section className={className}>
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className="rd-focus hover:bg-rd-tile-hover flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left"
      >
        <ChevronRightIcon
          aria-hidden="true"
          className={cn(
            "text-rd-ink-3 size-3.5 shrink-0 transition-transform duration-150",
            open && "rotate-90"
          )}
        />
        <span className="text-rd-ink min-w-0 flex-1 text-[13px] font-semibold">
          {title}
        </span>
        {aside && (
          <span className="text-rd-ink-3 shrink-0 text-[12px] tabular-nums">
            {aside}
          </span>
        )}
      </button>
      {open && <div className="px-2 pt-1 pb-2">{children}</div>}
    </section>
  );
};
