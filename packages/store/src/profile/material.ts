import type { Database } from "@world-ledger/db";
import { misdescribed } from "@world-ledger/domain/entity-kinds";
import { sql } from "drizzle-orm";

import {
  isLive,
  loadEntity,
  namesWithdrawnCountry,
  WIKIDATA_KEPT_MS,
} from "./dossier";

// Whether an entity the writer marked dirty needs its editor (architecture.md §6: "on a material
// change"). Every filing touches a dozen entities, most in passing, and a session costs a model's
// tokens, so code decides first, from counts:
// - a first profile once enough is known about it: claims it asserts, central claims of events where
//   it acts or is acted on, and claims backing its relations;
// - a new profile when, since the last, it gained such a claim or a relation, or a claim the profile
//   cites changed its standing or left the ledger;
// - otherwise, only Wikidata enrichment when its item is missing or a month old, which needs no model.

export type EditMode = "edit" | "enrich" | "skip";

export interface Materiality {
  mode: EditMode;
  reason: string;
}

// Claims about it before it gets a profile: enough for two or three sentences about the present.
export const MIN_CLAIMS_FOR_PROFILE = 4;
// What an editor wrote in the same batch as its edition is not news since it.
const SAME_WRITE_MS = 5000;
// How long a profile rests before new claims and relations about it are worth another edit. The
// busiest entities were re-profiled after every story that touched them: on the first night live,
// entity upkeep was 45% of the day's spend and held readers at the pace for an hour (findings.md
// §10). A changed citation or a wrong line still wants an edit at once; the next edit after the
// rest counts everything since the last revision.
export const PROFILE_REST_MS = 6 * 60 * 60_000;

interface Counts {
  claims: number;
  relations: number;
}

/** Claims about the entity and relations it is in, created after a time (0 for all). */
const countsSince = async (
  db: Database,
  id: string,
  since: number
): Promise<Counts> => {
  const row = await db.get<Counts>(sql`
    select
      (select count(distinct c.id) from claim c
        where c.merged_into is null and c.visibility != 'deleted' and c.created_at > ${since}
          and (c.id in (select claim_id from assertion where actor_entity_id = ${id} and visibility != 'deleted')
            or (c.central = 1 and c.event_id in (
              select event_id from event_entity where entity_id = ${id} and role in ('actor', 'target')))
            or c.id in (select rc.claim_id from relation_claim rc join relation r on r.id = rc.relation_id
              where r.subject_id = ${id} or r.object_id = ${id}))) as claims,
      (select count(*) from relation r
        where (r.subject_id = ${id} or r.object_id = ${id}) and r.merged_into is null
          and r.visibility != 'deleted' and r.created_at > ${since}) as relations`);
  return row ?? { claims: 0, relations: 0 };
};

interface EditionRow {
  revision: number;
  createdAt: number;
  body: string;
}

/** Claims the profile cites that changed standing, merged or left since it was written. */
const changedCitations = async (
  db: Database,
  edition: EditionRow
): Promise<number> => {
  const body = JSON.parse(edition.body) as {
    profile?: { cites?: string[] }[];
  };
  const cited = (body.profile ?? []).flatMap((s) =>
    (s.cites ?? []).filter((c) => c.startsWith("cl_"))
  );
  if (cited.length === 0) {
    return 0;
  }
  const row = await db.get<{ n: number }>(sql`
    select count(*) as n from claim
    where id in (select value from json_each(${JSON.stringify(cited)}))
      and (merged_into is not null or visibility = 'deleted' or label_changed_at > ${edition.createdAt})`);
  const found = await db.get<{ n: number }>(sql`
    select count(*) as n from claim where id in (select value from json_each(${JSON.stringify(cited)}))`);
  return (row?.n ?? 0) + (cited.length - (found?.n ?? 0));
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const materialChange = async (
  db: Database,
  id: string,
  now = Date.now()
): Promise<Materiality> => {
  const entity = await loadEntity(db, id);
  if (!isLive(entity)) {
    return { mode: "skip", reason: "the entity is no longer in the ledger" };
  }
  const stale =
    entity.qid !== null &&
    (entity.enrichedAt === null ||
      now - entity.enrichedAt >= WIKIDATA_KEPT_MS ||
      namesWithdrawnCountry(entity));
  const fallback: Materiality = stale
    ? {
        mode: "enrich",
        reason:
          "its Wikidata item is missing, a month old or names a country that no longer exists",
      }
    : { mode: "skip", reason: "nothing material" };
  const [edition] = await db.all<EditionRow>(sql`
    select revision, created_at as createdAt, body from edition
    where subject_kind = 'entity' and subject_id = ${id}
    order by revision desc limit 1`);
  if (!edition) {
    const all = await countsSince(db, id, 0);
    return all.claims >= MIN_CLAIMS_FOR_PROFILE
      ? {
          mode: "edit",
          reason: `first profile: ${plural(all.claims, "claim")} about it`,
        }
      : {
          ...fallback,
          reason: `${fallback.reason}; ${plural(all.claims, "claim")} about it, ${MIN_CLAIMS_FOR_PROFILE} needed for a profile`,
        };
  }
  const wrongKind = misdescribed(entity.type, entity.description);
  const [since, cited] = await Promise.all([
    countsSince(db, id, edition.createdAt + SAME_WRITE_MS),
    changedCitations(db, edition),
  ]);
  const rested = now - edition.createdAt >= PROFILE_REST_MS;
  const news = [
    since.claims > 0 ? `${plural(since.claims, "new claim")} about it` : null,
    since.relations > 0 ? plural(since.relations, "new relation") : null,
  ].filter(Boolean);
  const changes = [
    ...(rested ? news : []),
    cited > 0 ? `${plural(cited, "cited claim")} changed` : null,
    // A line filed before the reader's check names another kind of thing ("US political party"
    // under Tim Walz, first night live): only an edit writes a new one (findings.md §10).
    wrongKind
      ? `its line names ${wrongKind} and its type is ${entity.type}`
      : null,
  ].filter(Boolean);
  return changes.length > 0
    ? {
        mode: "edit",
        reason: `since revision ${edition.revision}: ${changes.join(", ")}`,
      }
    : {
        ...fallback,
        reason:
          news.length > 0
            ? `${fallback.reason} since revision ${edition.revision}; ${news.join(", ")} wait until it is ${PROFILE_REST_MS / 3_600_000} hours old`
            : `${fallback.reason} since revision ${edition.revision}`,
      };
};
