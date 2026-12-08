// A line-by-line difference between a shipped prompt part and an edited one (design.md §14.4), by
// the longest common run of lines. Prompt parts are at most a few hundred lines, so the table stays
// small.

export type DiffLine =
  | { kind: "same"; text: string }
  | { kind: "added"; text: string }
  | { kind: "removed"; text: string };

/** For each i, j: the longest common run of a[i..] and b[j..], in one flat table. */
const commonRuns = (a: string[], b: string[]) => {
  const width = b.length + 1;
  const table = new Int32Array((a.length + 1) * width);
  const at = (i: number, j: number) => table[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j]
          ? at(i + 1, j + 1) + 1
          : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  return at;
};

export const diffLines = (before: string, after: string): DiffLine[] => {
  const a = before.split("\n");
  const b = after.split("\n");
  const at = commonRuns(a, b);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const left = a[i];
    const right = b[j];
    if (left !== undefined && left === right) {
      out.push({ kind: "same", text: left });
      i += 1;
      j += 1;
    } else if (
      left !== undefined &&
      (right === undefined || at(i + 1, j) >= at(i, j + 1))
    ) {
      out.push({ kind: "removed", text: left });
      i += 1;
    } else {
      out.push({ kind: "added", text: right ?? "" });
      j += 1;
    }
  }
  return out;
};

export type FoldedLine = DiffLine | { kind: "gap"; count: number };

/** The changed lines with `context` unchanged ones either side; longer unchanged runs fold to a gap. */
export const foldUnchanged = (lines: DiffLine[], context = 2): FoldedLine[] => {
  const near = lines.map(() => false);
  for (const [i, line] of lines.entries()) {
    if (line.kind === "same") {
      continue;
    }
    for (
      let k = Math.max(0, i - context);
      k <= Math.min(lines.length - 1, i + context);
      k += 1
    ) {
      near[k] = true;
    }
  }
  const out: FoldedLine[] = [];
  let gap = 0;
  for (const [i, line] of lines.entries()) {
    if (line.kind !== "same" || near[i]) {
      if (gap > 0) {
        out.push({ kind: "gap", count: gap });
        gap = 0;
      }
      out.push(line);
    } else {
      gap += 1;
    }
  }
  if (gap > 0) {
    out.push({ kind: "gap", count: gap });
  }
  return out;
};
