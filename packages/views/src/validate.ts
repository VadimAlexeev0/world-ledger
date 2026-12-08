import type { Block, Editorial, Sentence } from "./contract";
import { relationTypes } from "./contract";
import type { LedgerRecords } from "./records";
import { referencedIds } from "./text";

interface BlockRefs {
  // Ids that must be claims.
  claims: string[];
  // Ids that must be any known record.
  records: string[];
  sentences: Sentence[];
}

const NO_REFS: BlockRefs = { claims: [], records: [], sentences: [] };

/** Every id a block names, sorted by what it must be. */
const refsOf = (b: Block): BlockRefs => {
  switch (b.kind) {
    case "key_figures": {
      return { ...NO_REFS, claims: b.items.map((i) => i.claimId) };
    }
    case "figures_over_time": {
      return { ...NO_REFS, claims: b.series.flatMap((s) => s.claimIds) };
    }
    case "timeline": {
      return { ...NO_REFS, records: b.eventIds };
    }
    case "whats_next": {
      return { ...NO_REFS, claims: b.items.flatMap((i) => i.cites) };
    }
    case "rival_accounts": {
      return {
        ...NO_REFS,
        claims: b.disputes.flatMap((d) => d.accounts.map((a) => a.claimId)),
      };
    }
    case "quotes": {
      return { ...NO_REFS, records: b.assertionIds };
    }
    case "map": {
      return {
        ...NO_REFS,
        records: b.places.flatMap((p) => [p.entityId, ...p.eventIds]),
      };
    }
    case "actors": {
      return { ...NO_REFS, records: b.entityIds };
    }
    case "facts":
    case "analysis": {
      return { ...NO_REFS, sentences: b.sentences };
    }
    default: {
      return NO_REFS;
    }
  }
};

// Code's half of the grounding contract: every id an editor writes must exist, and every claim a
// sentence cites must be one the reader can open. The errors go back to the model to fix.
export const validateEditorial = (
  records: LedgerRecords,
  editorial: Editorial
): string[] => {
  const ids = new Set<string>([
    ...records.claims.map((c) => c.id),
    ...records.events.map((e) => e.id),
    ...records.entities.map((e) => e.id),
    ...records.assertions.map((a) => a.id),
    ...editorial.stories.map((s) => s.id),
  ]);
  const claimIds = new Set(records.claims.map((c) => c.id));
  const errors: string[] = [];
  const need = (where: string, id: string, set: Set<string> = ids) => {
    if (!set.has(id)) {
      errors.push(`${where}: unknown id ${id}`);
    }
  };
  const sentence = (where: string, s: Sentence) => {
    for (const id of referencedIds(s.text)) {
      need(`${where} link`, id);
    }
    for (const id of s.cites) {
      need(`${where} cite`, id, claimIds);
    }
  };
  for (const story of editorial.stories) {
    for (const [i, s] of story.standfirst.entries()) {
      sentence(`${story.id} standfirst[${i}]`, s);
    }
    for (const [i, b] of story.blocks.entries()) {
      const where = `${story.id} ${b.kind}#${i}`;
      const refs = refsOf(b);
      for (const id of refs.claims) {
        need(where, id, claimIds);
      }
      for (const id of refs.records) {
        need(where, id);
      }
      for (const [j, s] of refs.sentences.entries()) {
        sentence(`${where}[${j}]`, s);
      }
    }
    for (const id of Object.keys(story.eventHeadlines)) {
      need(`${story.id} headline`, id);
    }
  }
  const known = new Set<string>(relationTypes);
  for (const r of records.relations) {
    need(r.id, r.subjectId);
    need(r.id, r.objectId);
    if (!(known.has(r.type) || r.proposedReason)) {
      errors.push(
        `${r.id}: type ${r.type} is not listed and carries no proposal`
      );
    }
  }
  const relationIds = new Set(records.relations.map((r) => r.id));
  for (const c of records.relationClaims) {
    need(c.relationId, c.relationId, relationIds);
    need(c.relationId, c.claimId, claimIds);
  }
  for (const e of editorial.entities) {
    need(`profile ${e.id}`, e.id);
    for (const [i, s] of e.profile.entries()) {
      sentence(`profile ${e.id}[${i}]`, s);
    }
  }
  for (const t of editorial.topics) {
    for (const [i, s] of t.summary.entries()) {
      sentence(`summary ${t.id}[${i}]`, s);
    }
  }
  return errors;
};
