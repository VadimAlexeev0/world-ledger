import type { Sentence } from "../contract";
import type {
  AssertionRecord,
  ClaimRecord,
  EntityRecord,
  SourceRecord,
} from "../records";
import { combineStandings, standingOf } from "../standing";
import type { Standing } from "../standing";
import { parseSegments, plainText, refTypeOf } from "../text";
import type {
  ClaimGist,
  ClaimView,
  EntityChip,
  Evidence,
  Party,
  Ref,
  SentenceView,
  SourceChip,
  StandingStrip,
} from "../views/base";
import { hasPage, unique } from "./ledger-index";
import type { LedgerIndex } from "./ledger-index";

// Claims, their evidence, and the sentences that cite them.

export const emptyCounts = (): Record<Standing, number> => ({
  established: 0,
  one_bloc: 0,
  disputed: 0,
  uncorroborated: 0,
  doubtful: 0,
  unjudged: 0,
});

export const chipOf = (source: SourceRecord): SourceChip => ({
  id: source.id,
  name: source.name,
  bloc: source.bloc,
  kind: source.kind,
});

export const entityChip = (entity: EntityRecord): EntityChip => ({
  id: entity.id,
  name: entity.name,
  type: entity.type,
  image: entity.image?.url ?? null,
});

export const claimStanding = (ix: LedgerIndex, id: string): Standing =>
  standingOf(ix.claims.get(id)?.label ?? null);

const partyOf = (ix: LedgerIndex, a: AssertionRecord): Party => {
  const entity = a.actorEntityId ? ix.entities.get(a.actorEntityId) : null;
  return {
    label: entity?.name ?? a.actorLabel,
    entityId: entity?.id ?? null,
    image: entity?.image?.url ?? null,
  };
};

export const evidenceOf = (
  ix: LedgerIndex,
  a: AssertionRecord
): Evidence | null => {
  const source = ix.sources.get(a.sourceId);
  const document = ix.documents.get(a.documentId);
  if (!(source && document)) {
    return null;
  }
  return {
    assertionId: a.id,
    party: partyOf(ix, a),
    stance: a.stance,
    quote: a.span,
    translation: a.spanEnglish,
    language: a.language,
    source: chipOf(source),
    url: document.url,
    publishedAt: document.publishedAt,
    relay: a.relayChain.map((r) => r.label),
  };
};

const storyOfEvent = (ix: LedgerIndex, eventId: string): string =>
  ix.events.get(eventId)?.storyId ?? "";

export const claimView = (ix: LedgerIndex, claim: ClaimRecord): ClaimView => {
  const evidence = (ix.assertionsByClaim.get(claim.id) ?? []).flatMap((a) => {
    const e = evidenceOf(ix, a);
    return e ? [e] : [];
  });
  const parties = (stances: readonly string[]) =>
    unique(
      evidence.filter((e) => stances.includes(e.stance)).map((e) => e.party),
      (p) => p.entityId ?? p.label.toLowerCase()
    );
  return {
    id: claim.id,
    proposition: claim.proposition,
    standing: standingOf(claim.label),
    modality: claim.modality,
    central: claim.central,
    selfAttested: claim.selfAttested,
    when:
      claim.timeStart === null
        ? null
        : { at: claim.timeStart, precision: claim.timePrecision ?? "day" },
    quantity: claim.quantity,
    eventId: claim.eventId,
    storyId: storyOfEvent(ix, claim.eventId),
    evidence,
    asserters: parties(["asserts", "supports"]),
    deniers: parties(["denies"]),
    sources: unique(
      evidence.map((e) => e.source),
      (s) => s.id
    ),
    rivals: ix.rivalsByClaim.get(claim.id) ?? [],
  };
};

export const claimById = (ix: LedgerIndex, id: string): ClaimView | null => {
  const claim = ix.claims.get(id);
  return claim ? claimView(ix, claim) : null;
};

export const claimGist = (ix: LedgerIndex, claim: ClaimRecord): ClaimGist => ({
  id: claim.id,
  proposition: claim.proposition,
  standing: standingOf(claim.label),
  storyId: storyOfEvent(ix, claim.eventId),
  eventId: claim.eventId,
});

/** Where an ID referenced in prose leads, if the view holds the record it names. */
export const resolveRef = (ix: LedgerIndex, id: string): Ref | null => {
  switch (refTypeOf(id)) {
    case "entity": {
      return ix.entities.has(id) ? { type: "entity", id } : null;
    }
    case "story": {
      return hasPage(ix, id) ? { type: "story", id } : null;
    }
    case "event": {
      const event = ix.events.get(id);
      return event ? { type: "event", id, storyId: event.storyId } : null;
    }
    case "claim": {
      const claim = ix.claims.get(id);
      const event = claim ? ix.events.get(claim.eventId) : undefined;
      return claim && event
        ? { type: "claim", id, storyId: event.storyId, eventId: event.id }
        : null;
    }
    default: {
      return null;
    }
  }
};

const sourcesOfClaims = (
  ix: LedgerIndex,
  claimIds: readonly string[]
): SourceChip[] =>
  unique(
    claimIds.flatMap((id) =>
      (ix.assertionsByClaim.get(id) ?? []).flatMap((a) => {
        const source = ix.sources.get(a.sourceId);
        return source ? [chipOf(source)] : [];
      })
    ),
    (s) => s.id
  );

export const sentenceView = (
  ix: LedgerIndex,
  sentence: Sentence
): SentenceView => {
  const cited = sentence.cites.filter((id) => ix.claims.has(id));
  return {
    segments: parseSegments(sentence.text, (id) => resolveRef(ix, id)),
    standing: combineStandings(cited.map((id) => claimStanding(ix, id))),
    claimIds: cited,
    sources: sourcesOfClaims(ix, cited),
    // The earlier wording reads as plain text: its names linked to what they named then.
    check:
      sentence.check.status === "confirmed"
        ? sentence.check
        : { ...sentence.check, before: plainText(sentence.check.before) },
  };
};

// A disagreement is the disputed claims on one event, joined across events where claims are linked
// as rivals. Counting claims read "18 points disputed" on a story whose 13 were the terms of one
// leaked draft its parties denied (9 Dec, design.md §3).
const RIVAL_KINDS = new Set(["contradicts", "competes"]);

export const disagreementsOf = (
  ix: LedgerIndex,
  claimList: readonly ClaimRecord[]
): number => {
  const disputed = claimList.filter((c) => standingOf(c.label) === "disputed");
  const parent = new Map<string, string>();
  const find = (key: string): string => {
    let root = key;
    while (parent.get(root) !== root) {
      root = parent.get(root) ?? root;
    }
    parent.set(key, root);
    return root;
  };
  const join = (a: string, b: string) => {
    parent.set(find(a), find(b));
  };
  for (const c of disputed) {
    for (const key of [c.id, `event:${c.eventId}`]) {
      if (!parent.has(key)) {
        parent.set(key, key);
      }
    }
    join(c.id, `event:${c.eventId}`);
  }
  for (const c of disputed) {
    for (const rival of ix.rivalsByClaim.get(c.id) ?? []) {
      if (RIVAL_KINDS.has(rival.kind) && parent.has(rival.claimId)) {
        join(c.id, rival.claimId);
      }
    }
  }
  return new Set(disputed.map((c) => find(c.id))).size;
};

/** How a set of claims stands, and how widely they are reported. */
export const stripOf = (
  ix: LedgerIndex,
  claimList: readonly ClaimRecord[]
): StandingStrip => {
  const counts = emptyCounts();
  for (const c of claimList) {
    counts[standingOf(c.label)] += 1;
  }
  const used = claimList.flatMap((c) => ix.assertionsByClaim.get(c.id) ?? []);
  const sourceIds = new Set(used.map((a) => a.sourceId));
  const blocCounts = new Map<string, number>();
  for (const id of sourceIds) {
    const bloc = ix.sources.get(id)?.bloc ?? "other";
    blocCounts.set(bloc, (blocCounts.get(bloc) ?? 0) + 1);
  }
  return {
    counts,
    disputes: disagreementsOf(ix, claimList),
    blocs: [...blocCounts]
      .map(([bloc, n]) => ({ bloc, sources: n }))
      .toSorted((a, b) => b.sources - a.sources),
    sources: sourceIds.size,
    documents: new Set(used.map((a) => a.documentId)).size,
  };
};

/** How an event or a place stands: by the claims reports led with. */
export const centralStanding = (claimList: readonly ClaimRecord[]): Standing =>
  combineStandings(
    claimList.filter((c) => c.central).map((c) => standingOf(c.label))
  );
