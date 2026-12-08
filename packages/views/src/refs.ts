import type { Block, Sentence, StoryEditorial } from "./contract";
import { referencedIds, refTypeOf } from "./text";

// Every record an edition names, by kind: what a server must load, beyond the story's own events
// and claims, for the assembler to draw the edition whole.

export interface RecordRefs {
  claims: Set<string>;
  events: Set<string>;
  entities: Set<string>;
  stories: Set<string>;
  assertions: Set<string>;
  relations: Set<string>;
}

export const emptyRefs = (): RecordRefs => ({
  claims: new Set(),
  events: new Set(),
  entities: new Set(),
  stories: new Set(),
  assertions: new Set(),
  relations: new Set(),
});

const addAll = (set: Set<string>, ids: Iterable<string>) => {
  for (const id of ids) {
    set.add(id);
  }
};

/** What some sentences cite and link to. */
export const sentenceRefs = (
  sentences: readonly Sentence[],
  refs: RecordRefs = emptyRefs()
): RecordRefs => {
  for (const sentence of sentences) {
    addAll(refs.claims, sentence.cites);
    for (const id of referencedIds(sentence.text)) {
      const type = refTypeOf(id);
      if (type === "entity") {
        refs.entities.add(id);
      } else if (type === "event") {
        refs.events.add(id);
      } else if (type === "story") {
        refs.stories.add(id);
      } else if (type === "claim") {
        refs.claims.add(id);
      }
    }
  }
  return refs;
};

const blockRefs = (block: Block, refs: RecordRefs): void => {
  switch (block.kind) {
    case "key_figures": {
      addAll(
        refs.claims,
        block.items.map((i) => i.claimId)
      );
      break;
    }
    case "figures_over_time": {
      addAll(
        refs.claims,
        block.series.flatMap((s) => s.claimIds)
      );
      addAll(
        refs.entities,
        block.series.flatMap((s) => (s.partyId ? [s.partyId] : []))
      );
      break;
    }
    case "timeline": {
      addAll(refs.events, block.eventIds);
      break;
    }
    case "whats_next": {
      addAll(
        refs.claims,
        block.items.flatMap((i) => i.cites)
      );
      break;
    }
    case "rival_accounts": {
      addAll(
        refs.claims,
        block.disputes.flatMap((d) => d.accounts.map((a) => a.claimId))
      );
      break;
    }
    case "quotes": {
      addAll(refs.assertions, block.assertionIds);
      break;
    }
    case "map": {
      addAll(
        refs.entities,
        block.places.map((p) => p.entityId)
      );
      addAll(
        refs.events,
        block.places.flatMap((p) => p.eventIds)
      );
      break;
    }
    case "actors": {
      addAll(refs.entities, block.entityIds);
      addAll(refs.relations, block.relationIds);
      break;
    }
    case "facts":
    case "analysis": {
      sentenceRefs(block.sentences, refs);
      break;
    }
    default:
    // The sources block names nothing: it counts the story's own claims.
  }
};

/** Everything a story's edition names. */
export const storyRefs = (
  story: StoryEditorial,
  refs: RecordRefs = emptyRefs()
): RecordRefs => {
  sentenceRefs(story.standfirst, refs);
  for (const block of story.blocks) {
    blockRefs(block, refs);
  }
  addAll(refs.events, Object.keys(story.eventHeadlines));
  return refs;
};

/** The entities among which an edition's actor networks draw their relations. */
export const actorSets = (story: StoryEditorial): string[][] =>
  story.blocks.flatMap((b) => (b.kind === "actors" ? [b.entityIds] : []));
