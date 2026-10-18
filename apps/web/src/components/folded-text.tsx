import { cn } from "@world-ledger/ui/lib/utils";
import { useState } from "react";

/** Past this length a paragraph opens folded to its first lines. */
const FOLD_CHARS = 320;

/** A long paragraph shown as its first three lines until the reader asks for the rest. */
const FoldedText = ({
  text,
  more,
  className,
  buttonClassName,
}: {
  text: string;
  /** The button's label while folded, e.g. "Read the analysis". */
  more: string;
  className?: string;
  buttonClassName?: string;
}) => {
  const [open, setOpen] = useState(false);
  const foldable = text.length > FOLD_CHARS;
  return (
    <>
      <p className={cn(className, foldable && !open && "line-clamp-3")}>
        {text}
      </p>
      {foldable ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={cn(
            "mt-1.5 text-xs font-medium underline-offset-2 hover:underline",
            buttonClassName
          )}
        >
          {open ? "Show less" : more}
        </button>
      ) : null}
    </>
  );
};

export default FoldedText;
