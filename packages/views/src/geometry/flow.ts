// The flow (design.md §7.3): a web drawn so each relation reads as its sentence, its subject on the
// left and its object on the right, its name written on its line. Two steps, both pure: the layout
// puts parties into columns and rows; placing turns those into pixels for a given width, or says
// the width is too narrow, where the web gives sentence rows instead.

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
}

/** Which end of a line its relation's name sits at: the end no other line shares. */
export type LabelEnd = "source" | "target" | "middle";

export interface FlowNode {
  id: string;
  column: number;
  row: number;
}

/** One line between two parties; it carries every relation between them, either way. */
export interface FlowLine {
  id: string;
  // The left party and the right one; an edge running right to left is `reversed`.
  source: string;
  target: string;
  edges: { id: string; reversed: boolean }[];
  label: LabelEnd;
}

export interface FlowGroup {
  columns: number;
  rows: number;
  nodes: FlowNode[];
  lines: FlowLine[];
}

const SWEEPS = 4;

/** Parties joined by relations, each group in the order of its most important party. */
const groupsOf = (
  ids: readonly string[],
  edges: readonly FlowEdge[]
): string[][] => {
  const parent = new Map<string, string>(ids.map((id) => [id, id]));
  const find = (id: string): string => {
    let root = id;
    while (parent.get(root) !== root) {
      root = parent.get(root) ?? root;
    }
    parent.set(id, root);
    return root;
  };
  for (const e of edges) {
    parent.set(find(e.source), find(e.target));
  }
  const groups = new Map<string, string[]>();
  for (const id of ids) {
    const root = find(id);
    groups.set(root, [...(groups.get(root) ?? []), id]);
  }
  return [...groups.values()];
};

/**
 * Columns by a layered layout: longest path from the subjects, with each subject pulled right to
 * sit just left of its nearest object. A cycle is broken where it closes, for ranking only.
 */
const columnsOf = (
  ids: readonly string[],
  edges: readonly FlowEdge[]
): Map<string, number> => {
  const out = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const e of edges) {
    out.get(e.source)?.push(e.target);
  }
  const state = new Map<string, "open" | "done">();
  const ranked: [string, string][] = [];
  const visit = (id: string) => {
    state.set(id, "open");
    for (const next of out.get(id) ?? []) {
      if (state.get(next) === "open") {
        ranked.push([next, id]);
      } else {
        ranked.push([id, next]);
        if (!state.has(next)) {
          visit(next);
        }
      }
    }
    state.set(id, "done");
  };
  for (const id of ids) {
    if (!state.has(id)) {
      visit(id);
    }
  }
  const rank = new Map<string, number>(ids.map((id) => [id, 0]));
  // Longest path: relax until nothing moves; a group is small and acyclic by now.
  for (let changed = true; changed;) {
    changed = false;
    for (const [s, t] of ranked) {
      const want = (rank.get(s) ?? 0) + 1;
      if ((rank.get(t) ?? 0) < want) {
        rank.set(t, want);
        changed = true;
      }
    }
  }
  const hasIn = new Set(ranked.map(([, t]) => t));
  for (const id of ids) {
    const targets = ranked.filter(([s]) => s === id).map(([, t]) => t);
    if (!hasIn.has(id) && targets.length > 0) {
      rank.set(id, Math.min(...targets.map((t) => rank.get(t) ?? 1)) - 1);
    }
  }
  const least = Math.min(...rank.values());
  return new Map([...rank].map(([id, r]) => [id, r - least]));
};

/**
 * Rows a column's parties take, in order, at least one apart and as near their wished-for rows as
 * can be: the least-squares answer, by pooling adjacent violators.
 */
export const spreadRows = (wished: readonly number[]): number[] => {
  const blocks: { sum: number; count: number }[] = [];
  for (const [i, w] of wished.entries()) {
    blocks.push({ sum: w - i, count: 1 });
    while (blocks.length > 1) {
      const last = blocks.at(-1);
      const before = blocks.at(-2);
      if (
        !(last && before) ||
        before.sum / before.count <= last.sum / last.count
      ) {
        break;
      }
      blocks.splice(-2, 2, {
        sum: before.sum + last.sum,
        count: before.count + last.count,
      });
    }
  }
  const rows: number[] = [];
  for (const block of blocks) {
    for (let k = 0; k < block.count; k += 1) {
      rows.push(block.sum / block.count + rows.length);
    }
  }
  return rows;
};

const mean = (values: readonly number[]) =>
  values.reduce((s, v) => s + v, 0) / values.length;

/** Lines between parties: one per pair, carrying each relation between them. */
const linesOf = (
  edges: readonly FlowEdge[],
  column: ReadonlyMap<string, number>
): FlowLine[] => {
  const lines = new Map<string, FlowLine>();
  for (const e of edges) {
    const reversed = (column.get(e.source) ?? 0) > (column.get(e.target) ?? 0);
    const [left, right] = reversed
      ? [e.target, e.source]
      : [e.source, e.target];
    const key = `${left}\u0000${right}`;
    const line = lines.get(key) ?? {
      id: e.id,
      source: left,
      target: right,
      edges: [],
      label: "middle" as LabelEnd,
    };
    line.edges.push({ id: e.id, reversed });
    lines.set(key, line);
  }
  const all = [...lines.values()];
  const leaving = (id: string) => all.filter((l) => l.source === id).length;
  const arriving = (id: string) => all.filter((l) => l.target === id).length;
  for (const line of all) {
    if (leaving(line.source) === 1) {
      line.label = "source";
    } else if (arriving(line.target) === 1) {
      line.label = "target";
    }
  }
  return all;
};

const neighboursOf = (lines: readonly FlowLine[]) => {
  const neighbours = new Map<string, string[]>();
  for (const l of lines) {
    neighbours.set(l.source, [...(neighbours.get(l.source) ?? []), l.target]);
    neighbours.set(l.target, [...(neighbours.get(l.target) ?? []), l.source]);
  }
  return neighbours;
};

/** Each column ordered by its neighbours, a few sweeps each way, so lines rarely cross. */
const orderColumns = (
  byColumn: string[][],
  lines: readonly FlowLine[]
): string[][] => {
  const neighbours = neighboursOf(lines);
  const ordered = byColumn.map((c) => [...c]);
  const position = () => {
    const at = new Map<string, number>();
    for (const column of ordered) {
      for (const [i, id] of column.entries()) {
        at.set(id, i - (column.length - 1) / 2);
      }
    }
    return at;
  };
  const sortBy = (c: number, from: (n: number) => boolean) => {
    const at = position();
    const columnOf = new Map(
      ordered.flatMap((col, i) => col.map((id) => [id, i] as const))
    );
    const column = ordered[c] ?? [];
    const keyOf = (id: string) => {
      const near = (neighbours.get(id) ?? []).filter((n) =>
        from(columnOf.get(n) ?? c)
      );
      return near.length > 0
        ? mean(near.map((n) => at.get(n) ?? 0))
        : (at.get(id) ?? 0);
    };
    const keyed = column.map((id, i) => ({ id, key: keyOf(id), i }));
    ordered[c] = keyed
      .toSorted((a, b) => a.key - b.key || a.i - b.i)
      .map((k) => k.id);
  };
  for (let sweep = 0; sweep < SWEEPS; sweep += 1) {
    for (let c = 1; c < ordered.length; c += 1) {
      sortBy(c, (n) => n < c);
    }
    for (let c = ordered.length - 2; c >= 0; c -= 1) {
      sortBy(c, (n) => n > c);
    }
  }
  return ordered;
};

/** A stand-in line for ordering and rows only: it carries no relation. */
const link = (source: string, target: string): FlowLine => ({
  id: `${source}\u0000${target}`,
  source,
  target,
  edges: [],
  label: "middle",
});

/**
 * Room for a line that passes a column on its way: a stand-in party in each column it crosses,
 * chained between its ends, so ordering and rows keep a slot clear for it and the column's own
 * parties sit off its path. Only for placing rows; the stand-ins are never drawn. On 9 Dec "Saudi
 * Arabia leads the coalition" ran from the first column to the third straight through Ansar
 * Allah, its relation's name on top of his.
 */
const roomForPassing = (
  lines: readonly FlowLine[],
  column: ReadonlyMap<string, number>,
  byColumn: readonly string[][]
): { byColumn: string[][]; lines: FlowLine[] } => {
  const columns = byColumn.map((c) => [...c]);
  const chained: FlowLine[] = [];
  for (const line of lines) {
    const from = column.get(line.source) ?? 0;
    const to = column.get(line.target) ?? 0;
    if (to - from < 2) {
      chained.push(line);
      continue;
    }
    let previous = line.source;
    for (let c = from + 1; c < to; c += 1) {
      const standIn = `\u0000${line.id}\u0000${c}`;
      columns[c]?.push(standIn);
      chained.push(link(previous, standIn));
      previous = standIn;
    }
    chained.push(link(previous, line.target));
  }
  return { byColumn: columns, lines: chained };
};

/** Rows: the fullest column evenly, the others beside their neighbours, outward from it. */
const rowsOf = (
  ordered: readonly string[][],
  lines: readonly FlowLine[]
): Map<string, number> => {
  const neighbours = neighboursOf(lines);
  let fullest = 0;
  for (const [i, column] of ordered.entries()) {
    if (column.length > (ordered[fullest]?.length ?? 0)) {
      fullest = i;
    }
  }
  const row = new Map<string, number>();
  const order = ordered
    .map((_, i) => i)
    .toSorted((a, b) => Math.abs(a - fullest) - Math.abs(b - fullest) || a - b);
  for (const c of order) {
    const column = ordered[c] ?? [];
    const wished = column.map((id, i) => {
      const placed = (neighbours.get(id) ?? []).flatMap((n) => {
        const r = row.get(n);
        return r === undefined ? [] : [r];
      });
      return placed.length > 0 ? mean(placed) : i;
    });
    for (const [i, r] of spreadRows(wished).entries()) {
      const id = column[i];
      if (id !== undefined) {
        row.set(id, r);
      }
    }
  }
  const least = Math.min(...row.values());
  return new Map([...row].map(([id, r]) => [id, r - least]));
};

/**
 * The flow's groups, largest first: each party's column and row, and the lines between them. The
 * parties come in order of importance, which breaks every tie.
 */
export const layoutFlow = (
  nodeIds: readonly string[],
  edges: readonly FlowEdge[]
): FlowGroup[] => {
  const usable = edges.filter((e) => e.source !== e.target);
  const joined = new Set(usable.flatMap((e) => [e.source, e.target]));
  const ids = [
    ...nodeIds.filter((id) => joined.has(id)),
    ...[...joined].filter((id) => !nodeIds.includes(id)),
  ];
  const groups = groupsOf(ids, usable).map((members) => {
    const inGroup = new Set(members);
    const own = usable.filter((e) => inGroup.has(e.source));
    const column = columnsOf(members, own);
    const lines = linesOf(own, column);
    const columns = Math.max(...column.values()) + 1;
    const byColumn = Array.from({ length: columns }, (_, c) =>
      members.filter((id) => column.get(id) === c)
    );
    const room = roomForPassing(lines, column, byColumn);
    const placed = rowsOf(orderColumns(room.byColumn, room.lines), room.lines);
    const row = new Map(members.map((id) => [id, placed.get(id) ?? 0]));
    const top = Math.min(...row.values());
    for (const [id, r] of row) {
      row.set(id, r - top);
    }
    return {
      columns,
      rows: Math.max(...row.values()) + 1,
      nodes: members.map((id) => ({
        id,
        column: column.get(id) ?? 0,
        row: row.get(id) ?? 0,
      })),
      lines,
    };
  });
  return groups.toSorted((a, b) => b.lines.length - a.lines.length);
};

export interface FlowMetrics {
  // A single line's width in pixels: a party's name, or a line's relation names.
  measure: (text: string, kind: "name" | "label") => number;
  face: number;
  faceGap: number;
  // Room between a party and where its lines begin or end.
  port: number;
  // A name wider than this wraps, to two lines at most; it may narrow to `nameMin` to fit.
  nameMax: number;
  nameMin: number;
  // The height of a party: its face, or a name on two lines.
  partyHeight: number;
  // Rows sit this far apart, and up to `rowGapMax` where the box has height to spare.
  rowGap: number;
  rowGapMax: number;
  // Line before and after a relation's name, and the arrowhead's room.
  stub: number;
  arrow: number;
  // The least run a line has to curve in, beside its relation's name.
  curve: number;
  // Columns sit at least far enough apart for their names and curves, and spread into spare
  // width up to this.
  gapMax: number;
  groupGap: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface PlacedParty {
  id: string;
  // The left edge, and the vertical middle.
  x: number;
  y: number;
  width: number;
  nameWidth: number;
  // A subject alone in the first column is set against its line: name, then face.
  faceLast: boolean;
}

export interface PlacedLine {
  line: FlowLine;
  path: string;
  label: Point;
  labelWidth: number;
  align: "start" | "end" | "middle";
  // An arrowhead where the line meets its object, unless other lines meet it there too: a hub's
  // gathered lines already say which way they run, and their heads would only pile up.
  head: boolean;
}

export interface PlacedFlow {
  width: number;
  height: number;
  parties: PlacedParty[];
  lines: PlacedLine[];
}

const round = (n: number) => Math.round(n * 10) / 10;

// The room left clear of the line either side of a relation's name.
const LABEL_CLEAR = 4;

/**
 * A line's path: level where its relation's name sits, broken around the name so the tile shows
 * through, and curving between the ends elsewhere.
 */
const pathOf = (
  from: Point,
  to: Point,
  label: PlacedLine["align"],
  labelWidth: number,
  m: FlowMetrics
): string => {
  const curve = (a: Point, b: Point) => {
    const bend = (b.x - a.x) / 2;
    return `C ${round(a.x + bend)} ${round(a.y)} ${round(b.x - bend)} ${round(b.y)} ${round(b.x)} ${round(b.y)}`;
  };
  const move = (p: Point) => `M ${round(p.x)} ${round(p.y)}`;
  if (label === "start") {
    const name = from.x + m.stub;
    const level = { x: name + labelWidth + m.stub, y: from.y };
    return `${move(from)} H ${round(name - LABEL_CLEAR)} ${move({ x: name + labelWidth + LABEL_CLEAR, y: from.y })} H ${round(level.x)} ${curve(level, to)}`;
  }
  if (label === "end") {
    const name = to.x - m.arrow - m.stub - labelWidth;
    const level = { x: name - m.stub, y: to.y };
    return `${move(from)} ${curve(from, level)} H ${round(name - LABEL_CLEAR)} ${move({ x: name + labelWidth + LABEL_CLEAR, y: to.y })} H ${round(to.x)}`;
  }
  // A level line breaks around a name at its middle too: a line passing a column ran straight
  // through "at war with" (9 Dec).
  if (from.y === to.y && labelWidth > 0) {
    const middle = (from.x + to.x) / 2;
    return `${move(from)} H ${round(middle - labelWidth / 2 - LABEL_CLEAR)} ${move({ x: middle + labelWidth / 2 + LABEL_CLEAR, y: to.y })} H ${round(to.x)}`;
  }
  return `${move(from)} ${curve(from, to)}`;
};

/**
 * The room between two columns: the widest relation's name with its line either side, or more
 * where a name at a line's start and one at another's end share a row in the same gap.
 */
const gapNeeded = (
  groups: readonly FlowGroup[],
  labelWidth: ReadonlyMap<string, number>,
  m: FlowMetrics
): number => {
  const one = (w: number) => w + 2 * m.stub + m.arrow + 2 * m.port;
  let needed = one(Math.max(0, ...labelWidth.values()));
  for (const g of groups) {
    const node = new Map(g.nodes.map((n) => [n.id, n]));
    const shared = new Map<string, number>();
    for (const l of g.lines) {
      const end =
        l.label === "target" ? node.get(l.target) : node.get(l.source);
      if (!end || l.label === "middle") {
        continue;
      }
      const column = l.label === "target" ? end.column - 1 : end.column;
      const key = `${column}:${end.row}`;
      shared.set(key, (shared.get(key) ?? 0) + one(labelWidth.get(l.id) ?? 0));
    }
    needed = Math.max(needed, ...shared.values());
  }
  return needed;
};

// A small web fills at most this share of a box's height: rows spread, but not to its edges.
const FILL = 0.8;

const sum = (values: readonly number[]) => {
  let total = 0;
  for (const v of values) {
    total += v;
  }
  return total;
};

const groupWidth = (cols: readonly number[], gap: number) =>
  sum(cols) + (cols.length - 1) * gap;

interface Fitted {
  cols: number[];
  columnX: number[];
  gap: number;
  across: number;
  unit: number;
  nameCap: number;
}

/**
 * Columns as wide as their names, narrowed to fit; the gaps between them wide enough for their
 * relations' names and a curve, spread into spare width; and how many groups fit side by side.
 */
const fitColumns = (
  groups: readonly FlowGroup[],
  nameWidth: ReadonlyMap<string, number>,
  least: number,
  width: number,
  m: FlowMetrics
): Fitted | null => {
  const columns = Math.max(...groups.map((g) => g.columns));
  const columnWidths = (nameCap: number) =>
    Array.from({ length: columns }, (_, c) =>
      Math.max(
        0,
        ...groups.flatMap((g) =>
          g.nodes
            .filter((n) => n.column === c)
            .map(
              (n) =>
                m.face + m.faceGap + Math.min(nameCap, nameWidth.get(n.id) ?? 0)
            )
        )
      )
    );
  let nameCap = m.nameMax;
  let cols = columnWidths(nameCap);
  while (groupWidth(cols, least) > width && nameCap > m.nameMin) {
    nameCap = Math.max(m.nameMin, nameCap - 8);
    cols = columnWidths(nameCap);
  }
  if (groupWidth(cols, least) > width) {
    return null;
  }
  const across = Math.max(
    1,
    Math.min(
      groups.length,
      Math.floor((width + m.groupGap) / (groupWidth(cols, least) + m.groupGap))
    )
  );
  const spare =
    width - across * groupWidth(cols, least) - (across - 1) * m.groupGap;
  const gap =
    columns > 1
      ? Math.min(m.gapMax, least + spare / (across * (columns - 1)))
      : least;
  return {
    cols,
    columnX: cols.map((_, c) => sum(cols.slice(0, c)) + c * gap),
    gap,
    across,
    unit: groupWidth(cols, gap),
    nameCap,
  };
};

/** One group's parties and lines, from its top left corner. */
const placeGroup = (
  g: FlowGroup,
  origin: Point,
  fitted: Fitted,
  pitch: number,
  measured: {
    name: ReadonlyMap<string, number>;
    label: ReadonlyMap<string, number>;
  },
  m: FlowMetrics
): { parties: PlacedParty[]; lines: PlacedLine[] } => {
  const at = new Map<string, PlacedParty>();
  for (const n of g.nodes) {
    const name = Math.min(fitted.nameCap, measured.name.get(n.id) ?? 0);
    const partyWidth = m.face + m.faceGap + name;
    const faceLast = n.column === 0 && g.columns > 1;
    const colX = origin.x + (fitted.columnX[n.column] ?? 0);
    const colW = fitted.cols[n.column] ?? partyWidth;
    at.set(n.id, {
      id: n.id,
      x: faceLast ? colX + colW - partyWidth : colX,
      y: origin.y + n.row * pitch + m.partyHeight / 2,
      width: partyWidth,
      nameWidth: name,
      faceLast,
    });
  }
  const arriving = new Map<string, number>();
  for (const line of g.lines) {
    arriving.set(line.target, (arriving.get(line.target) ?? 0) + 1);
  }
  const labelRoom = Math.max(
    0,
    fitted.gap - 2 * m.stub - m.arrow - m.curve - 2 * m.port
  );
  const lines = g.lines.flatMap((line): PlacedLine[] => {
    const a = at.get(line.source);
    const b = at.get(line.target);
    if (!(a && b)) {
      return [];
    }
    const from = { x: a.x + a.width + m.port, y: a.y };
    const to = { x: b.x - m.port, y: b.y };
    const w = Math.min(measured.label.get(line.id) ?? 0, labelRoom);
    const align = (
      { source: "start", target: "end", middle: "middle" } as const
    )[line.label];
    const label = {
      start: { x: from.x + m.stub, y: from.y },
      end: { x: to.x - m.arrow - m.stub, y: to.y },
      middle: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    }[align];
    return [
      {
        line,
        path: pathOf(from, to, align, w, m),
        label,
        labelWidth: w,
        align,
        head: (arriving.get(line.target) ?? 0) === 1,
      },
    ];
  });
  return { parties: [...at.values()], lines };
};

/**
 * The flow in pixels within `width`, centred, or null when even the narrowest names leave no room
 * for a relation's name between the columns. Groups share their columns' widths and sit side by
 * side when the width holds more than one. Given a box's `height`, rows spread into what it spares.
 */
export const placeFlow = (
  groups: readonly FlowGroup[],
  names: ReadonlyMap<string, string>,
  labels: ReadonlyMap<string, string>,
  width: number,
  m: FlowMetrics,
  height: number = Number.POSITIVE_INFINITY
): PlacedFlow | null => {
  if (groups.length === 0) {
    return null;
  }
  const measured = {
    label: new Map(
      groups.flatMap((g) =>
        g.lines.map((l) => [l.id, m.measure(labels.get(l.id) ?? "", "label")])
      )
    ),
    name: new Map(
      groups.flatMap((g) =>
        g.nodes.map((n) => [n.id, m.measure(names.get(n.id) ?? "", "name")])
      )
    ),
  };
  const least = Math.min(
    m.gapMax,
    gapNeeded(groups, measured.label, m) + m.curve
  );
  const fitted = fitColumns(groups, measured.name, least, width, m);
  if (!fitted) {
    return null;
  }
  const bands: FlowGroup[][] = [];
  for (let i = 0; i < groups.length; i += fitted.across) {
    bands.push(groups.slice(i, i + fitted.across));
  }
  const heightOf = (g: FlowGroup, pitch: number) =>
    (g.rows - 1) * pitch + m.partyHeight;
  const heightAt = (rowGap: number) =>
    sum(
      bands.map((band) =>
        Math.max(...band.map((g) => heightOf(g, m.partyHeight + rowGap)))
      )
    ) +
    (bands.length - 1) * m.groupGap;
  let rowGap = Number.isFinite(height) ? m.rowGapMax : m.rowGap;
  while (rowGap > m.rowGap && heightAt(rowGap) > height * FILL) {
    rowGap -= 2;
  }
  const pitch = m.partyHeight + Math.max(rowGap, m.rowGap);
  const usedWidth =
    Math.min(groups.length, fitted.across) * (fitted.unit + m.groupGap) -
    m.groupGap;
  const left = (width - usedWidth) / 2;
  const parties: PlacedParty[] = [];
  const lines: PlacedLine[] = [];
  let top = 0;
  for (const band of bands) {
    const bandHeight = Math.max(...band.map((g) => heightOf(g, pitch)));
    for (const [slot, g] of band.entries()) {
      const placed = placeGroup(
        g,
        {
          x: left + slot * (fitted.unit + m.groupGap),
          y: top + (bandHeight - heightOf(g, pitch)) / 2,
        },
        fitted,
        pitch,
        measured,
        m
      );
      parties.push(...placed.parties);
      lines.push(...placed.lines);
    }
    top += bandHeight + m.groupGap;
  }
  return { width, height: top - m.groupGap, parties, lines };
};
