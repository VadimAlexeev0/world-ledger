import { nameKey } from "./keys";
import {
  TRUST_RULES_VERSION,
  clampCorroboration,
  deriveTrustLabel,
  reporterKey,
  speakerKey,
} from "./trust";
import type { BackingAssertion, Dimensions, JudgedDimensions } from "./trust";
import type {
  ClaimRelationKind,
  HighImpactKind,
  Modality,
  Stance,
  TrustLabel,
} from "./vocabulary";

// What a claim's judgement rests on, and the label rules give it (rules-5). A judgement stands until
// its evidence key changes: another outlet repeating a speaker already counted leaves the key as it
// was, so repeat coverage costs no new judgement.

export interface EvidenceAssertion {
  stance: Stance;
  actorEntityId: string | null;
  actorLabel: string;
  // Relays between the actor and the outlet, nearest the actor first.
  via: string[];
  source: { name: string; bloc: string; originGroup: string };
}

export interface EvidenceClaim {
  proposition: string;
  modality: Modality;
  highImpact: HighImpactKind | null;
}

const BACKING: ReadonlySet<Stance> = new Set(["asserts", "supports"]);

/** The chain as trust.ts reads it: the actor first, the publishing outlet last. */
const chainOf = (a: EvidenceAssertion) => ({
  actorEntityId: a.actorEntityId,
  relayChain: [
    { label: a.actorLabel },
    ...a.via.map((label) => ({ label })),
    { label: a.source.name },
  ],
});

/** Who said it, who first carried it, from which origin group and bloc. */
export const backingOf = (a: EvidenceAssertion): BackingAssertion => {
  const chain = chainOf(a);
  return {
    speaker: speakerKey(chain),
    reporter: reporterKey(chain),
    originGroup: a.source.originGroup,
    bloc: a.source.bloc,
  };
};

export const isBacking = (a: { stance: Stance }): boolean =>
  BACKING.has(a.stance);

// A polynomial hash modulo a 61-bit prime: a short, stable fingerprint, synchronous everywhere
// (Workers and Node), not a secret.
const MODULUS = 2_305_843_009_213_693_951n;
const BASE = 1_000_003n;
const HEX = 16;
const WIDTH = 16;

const fingerprint = (text: string): string => {
  let hash = 0n;
  for (const char of text) {
    hash = (hash * BASE + BigInt(char.codePointAt(0) ?? 0)) % MODULUS;
  }
  return hash.toString(HEX).padStart(WIDTH, "0");
};

const sortedUnique = (values: string[]) => [...new Set(values)].toSorted();

/**
 * Everything a judgement depends on, reduced to what can change it: the proposition, who says what
 * with which stance from which origin and bloc, and the claims it rivals.
 */
export const evidenceKey = (
  claim: EvidenceClaim,
  assertions: EvidenceAssertion[],
  rivals: { claimId: string; kind: ClaimRelationKind }[]
): string => {
  const basis = {
    claim: [nameKey(claim.proposition), claim.modality, claim.highImpact],
    assertions: sortedUnique(
      assertions.map((a) => {
        const b = backingOf(a);
        return `${a.stance}|${b.speaker}|${b.reporter}|${b.originGroup}|${b.bloc}`;
      })
    ),
    rivals: sortedUnique(rivals.map((r) => `${r.claimId}|${r.kind}`)),
  };
  return `${TRUST_RULES_VERSION}:${fingerprint(JSON.stringify(basis))}`;
};

/**
 * The label rules give a judgement, with corroboration held to what the backing allows. Every
 * citation is checked by code before it is filed, so provenance is complete.
 */
export const labelOf = (
  judged: JudgedDimensions,
  assertions: EvidenceAssertion[]
): { label: TrustLabel; dimensions: Dimensions } => {
  const backing = assertions.filter(isBacking).map(backingOf);
  const dimensions: Dimensions = {
    ...judged,
    independent_corroboration: clampCorroboration(
      judged.independent_corroboration,
      backing,
      judged.self_attested
    ),
    provenance_health: "complete",
  };
  return { label: deriveTrustLabel(dimensions), dimensions };
};

/** How far independent reporting reaches, counted the way the clamp counts it. */
export const reportingCounts = (assertions: EvidenceAssertion[]) => {
  const backing = assertions.filter(isBacking).map(backingOf);
  return {
    speakers: new Set(backing.map((b) => b.speaker)).size,
    reporters: new Set(backing.map((b) => b.reporter)).size,
    origins: new Set(backing.map((b) => b.originGroup)).size,
    blocs: new Set(backing.map((b) => b.bloc)).size,
  };
};
