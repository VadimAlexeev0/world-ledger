import { entityLine } from "@world-ledger/domain/entity-kinds";

import { matchesWords, queryWords } from "../search";
import type { SearchMatch } from "../search";
import { standingOf } from "../standing";
import { searchKinds } from "../views/search";
import type { SearchHit, SearchKind, SearchView } from "../views/search";
import { headlineOf } from "./blocks";
import { centralStanding, resolveRef } from "./claims";
import { hasPage, storyIdsOf, storyTitle } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";

type Row = Omit<SearchHit, "ref">;

const storyRow = (ix: LedgerIndex, id: string): Row | null => {
  const title = storyTitle(ix, id);
  const record = ix.storyRecords.get(id);
  const topic = ix.topics.get(record?.topicIds[0] ?? "");
  if (!(title && hasPage(ix, id))) {
    return null;
  }
  return {
    title,
    subtitle: topic ? `Story · ${topic.name}` : "Story",
    image: null,
    standing: null,
    when: record?.lastMaterialAt
      ? { at: record.lastMaterialAt, precision: "day" }
      : null,
  };
};

const entityRow = (ix: LedgerIndex, id: string): Row | null => {
  const entity = ix.entities.get(id);
  if (!entity) {
    return null;
  }
  return {
    title: entity.name,
    subtitle: entityLine(entity) ?? entity.type.replaceAll("_", " "),
    image: entity.image?.url ?? null,
    standing: null,
    when: null,
  };
};

const eventRow = (ix: LedgerIndex, id: string): Row | null => {
  const event = ix.events.get(id);
  const story = event ? storyTitle(ix, event.storyId) : null;
  if (!(event && story)) {
    return null;
  }
  return {
    title: headlineOf(ix, event),
    subtitle: story,
    image: null,
    standing: centralStanding(ix.claimsByEvent.get(event.id) ?? []),
    when: { at: event.timeStart, precision: event.timePrecision },
  };
};

const claimRow = (ix: LedgerIndex, id: string): Row | null => {
  const claim = ix.claims.get(id);
  const event = claim ? ix.events.get(claim.eventId) : undefined;
  const story = event ? storyTitle(ix, event.storyId) : null;
  if (!(claim && story)) {
    return null;
  }
  return {
    title: claim.proposition,
    subtitle: story,
    image: null,
    standing: standingOf(claim.label),
    when:
      claim.timeStart === null
        ? null
        : { at: claim.timeStart, precision: claim.timePrecision ?? "day" },
  };
};

const ROWS: Record<SearchKind, (ix: LedgerIndex, id: string) => Row | null> = {
  story: storyRow,
  entity: entityRow,
  event: eventRow,
  claim: claimRow,
};

/** One match drawn as a result row, or null when the view no longer holds what it names. */
export const hitOf = (
  ix: LedgerIndex,
  match: SearchMatch
): SearchHit | null => {
  const ref = resolveRef(ix, match.id);
  const row = ref ? ROWS[match.kind](ix, match.id) : null;
  return ref && row ? { ref, ...row } : null;
};

/**
 * Matches in rank order, grouped by kind in the reading order of the results page, each group
 * showing its best `perGroup` and counting all.
 */
export const searchView = (
  ix: LedgerIndex,
  query: string,
  matches: readonly SearchMatch[],
  perGroup: number,
  totals: Partial<Record<SearchKind, number>> = {}
): SearchView => ({
  query,
  groups: searchKinds.flatMap((kind) => {
    const hits = matches
      .filter((m) => m.kind === kind)
      .flatMap((m) => {
        const hit = hitOf(ix, m);
        return hit ? [hit] : [];
      });
    return hits.length > 0
      ? [
          {
            kind,
            hits: hits.slice(0, perGroup),
            total: Math.max(totals[kind] ?? 0, hits.length),
          },
        ]
      : [];
  }),
});

/** Search over the records in memory, for the fixtures: every word must start a word. */
export const matchRecords = (ix: LedgerIndex, query: string): SearchMatch[] => {
  const words = queryWords(query);
  if (words.length === 0) {
    return [];
  }
  const hit = (text: string) => matchesWords(text, words);
  return [
    ...storyIdsOf(ix)
      .filter((id) => hit(storyTitle(ix, id) ?? ""))
      .map((id) => ({ kind: "story" as const, id })),
    ...ix.records.entities
      .filter((e) => hit(e.name))
      .map((e) => ({ kind: "entity" as const, id: e.id })),
    ...ix.records.events
      .filter((e) =>
        hit(
          `${e.headline} ${ix.stories.get(e.storyId)?.eventHeadlines[e.id] ?? ""}`
        )
      )
      .map((e) => ({ kind: "event" as const, id: e.id })),
    ...ix.records.claims
      .filter((c) => hit(c.proposition))
      .map((c) => ({ kind: "claim" as const, id: c.id })),
  ];
};
