import type { Block } from "../contract";
import { standingOf } from "../standing";
import type { BlockOf, SeriesPoint } from "../views/blocks";
import type { LedgerIndex } from "./ledger-index";

// Figures over time: one series per party and measure, so rival figures sit side by side. A chart
// holds at most three series (design.md §7.1); a fourth goes to a chart of its own.

const MAX_SERIES = 3;

/** The dated figures among some claims, oldest first. */
export const seriesPoints = (
  ix: LedgerIndex,
  claimIds: Iterable<string>
): SeriesPoint[] =>
  [...claimIds]
    .flatMap((id) => {
      const claim = ix.claims.get(id);
      if (!(claim?.quantity && claim.timeStart !== null)) {
        return [];
      }
      return [
        {
          at: claim.timeStart,
          value: claim.quantity.value,
          upper: claim.quantity.upper,
          claimId: id,
          standing: standingOf(claim.label),
        },
      ];
    })
    .toSorted((a, b) => a.at - b.at);

interface Gathered {
  caption: string;
  measure: string;
  series: Map<
    string,
    { name: string; partyId: string | null; claimIds: Set<string> }
  >;
}

const measureKey = (measure: string) => measure.trim().toLowerCase();

const chunks = <T>(items: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
};

/**
 * Series from several stories merged by measure and party: one story's "people killed, per the
 * health ministry" and another's become one line. Measures with the most figures come first.
 */
export const mergeSeries = (
  blocks: readonly Block[],
  ix: LedgerIndex
): BlockOf<"figures_over_time">[] => {
  const byMeasure = new Map<string, Gathered>();
  for (const block of blocks) {
    if (block.kind !== "figures_over_time") {
      continue;
    }
    const key = measureKey(block.measure);
    const gathered = byMeasure.get(key) ?? {
      caption: block.caption,
      measure: block.measure,
      series: new Map(),
    };
    byMeasure.set(key, gathered);
    for (const s of block.series) {
      const party = s.partyId ?? s.name.toLowerCase();
      const line = gathered.series.get(party) ?? {
        name: s.name,
        partyId: s.partyId,
        claimIds: new Set<string>(),
      };
      gathered.series.set(party, line);
      for (const id of s.claimIds) {
        line.claimIds.add(id);
      }
    }
  }
  return [...byMeasure.values()]
    .map((g) => {
      const series = [...g.series.values()]
        .map((s) => ({
          name: s.name,
          partyId: s.partyId,
          points: seriesPoints(ix, s.claimIds),
        }))
        .filter((s) => s.points.length > 0)
        .toSorted((a, b) => b.points.length - a.points.length);
      return {
        g,
        series,
        points: series.reduce((n, s) => n + s.points.length, 0),
      };
    })
    .filter(({ points }) => points > 0)
    .toSorted((a, b) => b.points - a.points)
    .flatMap(({ g, series }) =>
      chunks(series, MAX_SERIES).map((part) => ({
        kind: "figures_over_time" as const,
        caption: g.caption,
        size: null,
        measure: g.measure,
        series: part,
      }))
    );
};
