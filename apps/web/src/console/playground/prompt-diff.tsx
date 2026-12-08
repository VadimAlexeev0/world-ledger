import { cn } from "@world-ledger/ui/lib/utils";
import { useMemo } from "react";

import { diffLines, foldUnchanged } from "./diff";
import { partWords } from "./text";

// A prompt's difference (design.md §14.4): removed lines struck through, added ones underlined,
// long unchanged runs folded to a count so a one-line lesson in a long part reads at a glance.

export const Difference = ({
  before,
  after,
  same = "No difference.",
}: {
  before: string;
  after: string;
  same?: string;
}) => {
  const lines = useMemo(
    () => foldUnchanged(diffLines(before, after)),
    [before, after]
  );
  if (lines.every((l) => l.kind === "same" || l.kind === "gap")) {
    return <p className="text-rd-ink-3 text-[12px]">{same}</p>;
  }
  return (
    <ol className="bg-rd-bg max-h-96 overflow-auto rounded-lg p-2 font-mono text-[11px] leading-relaxed">
      {lines.map((line, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- lines are a sequence
        <li
          key={i}
          className={cn(
            "break-words whitespace-pre-wrap",
            line.kind === "gap" && "text-rd-ink-3 py-0.5 italic",
            line.kind === "same" && "text-rd-ink-3",
            line.kind === "removed" && "text-rd-ink-2 line-through",
            line.kind === "added" &&
              "text-rd-ink underline decoration-[var(--cs-good)]"
          )}
        >
          {line.kind === "gap" &&
            `… ${line.count} unchanged ${line.count === 1 ? "line" : "lines"}`}
          {line.kind === "added" && "+ "}
          {line.kind === "removed" && "− "}
          {line.kind !== "gap" && (line.text || " ")}
        </li>
      ))}
    </ol>
  );
};

/** Every part that differs between two revisions, each with its difference. */
export const PartsDifference = ({
  before,
  after,
}: {
  before: Record<string, string>;
  after: Record<string, string>;
}) => {
  const parts = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const changed = parts.filter((p) => (before[p] ?? "") !== (after[p] ?? ""));
  if (changed.length === 0) {
    return <p className="text-rd-ink-3 text-[12px]">The same text.</p>;
  }
  return (
    <div className="space-y-2">
      {changed.map((part) => (
        <div key={part} className="space-y-1">
          <p className="text-rd-ink-3 text-[12px] font-medium">
            {partWords(part)}
          </p>
          <Difference before={before[part] ?? ""} after={after[part] ?? ""} />
        </div>
      ))}
    </div>
  );
};
