import { entityView } from "./assemble/entities";
import { graphView } from "./assemble/graph";
import { feedPageOf, homeView } from "./assemble/home";
import { indexLedger, storyIdsOf } from "./assemble/ledger-index";
import { peekOf } from "./assemble/peeks";
import { matchRecords, searchView } from "./assemble/search";
import { storyView } from "./assemble/stories";
import { topicView } from "./assemble/topics";
import type { Editorial } from "./contract";
import type { LedgerRecords } from "./records";
import type { SearchMatch } from "./search";
import type { PeekTarget } from "./views/peek";
import type { SearchKind } from "./views/search";

const DEFAULT_DEPTH = 2;
const SEARCH_PER_GROUP = 8;

/**
 * A reader over a set of records and the editors' writing about them. The server builds one per
 * request from the records that view needs; the fixtures build one over a whole small ledger. The
 * views are the same either way.
 */
export const createReader = (records: LedgerRecords, editorial: Editorial) => {
  const ix = indexLedger(records, editorial);
  return {
    now: ix.now,
    home: () => homeView(ix),
    story: (id: string) => storyView(ix, id),
    entity: (id: string) => entityView(ix, id),
    topic: (id: string) => topicView(ix, id),
    /** The updates the view holds as one page of the feed, past the home's three days. */
    feedPage: () => feedPageOf(ix),
    peek: (target: PeekTarget) => peekOf(ix, target),
    graph: (center: string, depth = DEFAULT_DEPTH) =>
      graphView(ix, center, depth),
    /** Results for matches found elsewhere (FTS5 on the server), in their rank order. */
    results: (
      query: string,
      matches: readonly SearchMatch[],
      perGroup = SEARCH_PER_GROUP,
      totals: Partial<Record<SearchKind, number>> = {}
    ) => searchView(ix, query, matches, perGroup, totals),
    /** Search over the records in memory, as the fixtures do. */
    search: (query: string, perGroup = SEARCH_PER_GROUP) =>
      searchView(ix, query, matchRecords(ix, query), perGroup),
    storyIds: () => storyIdsOf(ix),
    entityIds: () => [...ix.entities.keys()],
    topicIds: () => [...ix.topics.keys()],
  };
};

export type Reader = ReturnType<typeof createReader>;
