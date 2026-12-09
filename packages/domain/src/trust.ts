import { z } from "zod";

import { nameKey } from "./keys";
import type { RelationStance, TrustLabel } from "./vocabulary";

// rules-5 (owner, 20 Oct 2026): rules-4 unchanged, plus one_bloc for claims about the world whose
// independent support all comes from one bloc, and relation labels derived from their claims.
// rules-6 (owner, 8 Dec 2026): rules-5, plus a belligerent's count of its enemy's losses starts
// doubtful and is never self-attested (product.md §5.2).
// rules-7 (owner, 9 Dec 2026): rules-6, plus a view is always the speaker's own claim, and a claim of
// what a party said or did is disputed only by a claim that cannot stand beside it, never by a rival
// view (product.md §5.2). It changes only how code reads a judgement.
export const TRUST_RULES_VERSION = "rules-7";
// What the judge is asked, so when a stored judgement must be made again. rules-7 asks nothing new:
// judgements made under rules-6 stand, and code derives their labels again for free.
export const JUDGEMENT_VERSION = "rules-6";

export const corroborationValues = [
  "none",
  "single_bloc",
  "cross_bloc",
] as const;
export const proximityValues = [
  "primary",
  "direct_witness",
  "official",
  "secondary",
  "unknown",
] as const;
export const incentiveValues = [
  "against_interest",
  "neutral",
  "self_serving",
] as const;
export const contestationValues = [
  "none",
  "minor",
  "material",
  "high",
] as const;
export const gradeValues = ["low", "medium", "high"] as const;
export const provenanceValues = ["complete", "partial", "broken"] as const;

// Dimensions the model judges; provenance health is computed by code.
export const judgedDimensionsSchema = z.object({
  // The claim is that the asserting party itself said, announced, decided or did something.
  self_attested: z.boolean(),
  independent_corroboration: z.enum(corroborationValues),
  evidence_proximity: z.enum(proximityValues),
  incentive_alignment: z.enum(incentiveValues),
  contestation: z.enum(contestationValues),
  specificity: z.enum(gradeValues),
  plausibility: z.enum(gradeValues),
  contradicted_against_interest: z.boolean(),
  // A belligerent's count of its adversary's losses in a war it is fighting (product.md §5.1).
  enemy_losses: z.boolean(),
});

export type JudgedDimensions = z.infer<typeof judgedDimensionsSchema>;

export interface Dimensions extends JudgedDimensions {
  provenance_health: (typeof provenanceValues)[number];
}

export type Corroboration = (typeof corroborationValues)[number];

const CORROBORATION_RANK: Record<Corroboration, number> = {
  none: 0,
  single_bloc: 1,
  cross_bloc: 2,
};

// Labels that name no one in particular: two outlets' "officials" are only the same people
// when they came through the same reporter.
export const ANONYMOUS_ACTOR =
  /\b(?:sources?|officials?|reports?|residents?|witnesses?|people)\b/iu;

export interface SpeakerAssertion {
  actorEntityId: string | null;
  // The relay chain as stored: the actor first, the publishing outlet last.
  relayChain: { label: string }[];
}

/**
 * Who originally said it, for counting independent sources. A resolved actor is itself; a named
 * but unresolved one is its name; an anonymous one is tied to the first reporter that carried it,
 * so wire copy republished by many outlets is still one speaker.
 */
export const speakerKey = (a: SpeakerAssertion): string => {
  if (a.actorEntityId) {
    return a.actorEntityId;
  }
  const [actor, ...carriers] = a.relayChain;
  const label = nameKey(actor?.label ?? "");
  if (!ANONYMOUS_ACTOR.test(label)) {
    return label;
  }
  return `${label}|${nameKey(carriers[0]?.label ?? "")}`;
};

/**
 * Who first carried it to print: the outlet, or the wire or reporter it names. Independent
 * reporters of one statement witness that it was made.
 */
export const reporterKey = (a: SpeakerAssertion): string =>
  nameKey(a.relayChain[1]?.label ?? a.relayChain[0]?.label ?? "");

export interface BackingAssertion {
  speaker: string;
  reporter: string;
  originGroup: string;
  bloc: string;
}

/**
 * The model may judge corroboration lower than the sources allow, never higher. Independence
 * needs two original speakers carried by two origin groups: ten outlets quoting one ministry,
 * or one outlet quoting two people, is none. One bloc is at most single_bloc. For a
 * self-attested claim the question is whether the statement or act happened, so independent
 * reporters stand in for speakers: wire copy of the statement is still one.
 */
export const clampCorroboration = (
  judged: Corroboration,
  backing: BackingAssertion[],
  selfAttested = false
): Corroboration => {
  const speakers = new Set(
    backing.map((b) => (selfAttested ? b.reporter : b.speaker))
  ).size;
  const origins = new Set(backing.map((b) => b.originGroup)).size;
  const blocs = new Set(backing.map((b) => b.bloc)).size;
  let ceiling: Corroboration = "cross_bloc";
  if (speakers <= 1 || origins <= 1) {
    ceiling = "none";
  } else if (blocs <= 1) {
    ceiling = "single_bloc";
  }
  return CORROBORATION_RANK[judged] <= CORROBORATION_RANK[ceiling]
    ? judged
    : ceiling;
};

const isStrongEvidence = (d: Dimensions): boolean =>
  d.evidence_proximity === "primary" ||
  d.evidence_proximity === "direct_witness";

const isUndisputed = (d: Dimensions): boolean =>
  d.contestation === "none" || d.contestation === "minor";

// A count of enemy losses nobody else supports, and that the side which took them has not
// admitted, is doubtful whatever its plausibility (rules-6, product.md §5.2).
const isUnbackedEnemyCount = (d: Dimensions): boolean =>
  d.enemy_losses &&
  d.independent_corroboration === "none" &&
  d.incentive_alignment !== "against_interest";

const isDoubtful = (d: Dimensions): boolean =>
  (d.incentive_alignment === "self_serving" &&
    d.independent_corroboration !== "cross_bloc" &&
    d.plausibility === "low") ||
  d.contradicted_against_interest ||
  isUnbackedEnemyCount(d);

const isContested = (d: Dimensions): boolean =>
  d.contestation === "material" || d.contestation === "high";

// That a party said or did something is never more than corroborated: the record of its own
// statement is not independent confirmation (owner's call, rules-4).
const isConfirmed = (d: Dimensions): boolean =>
  !d.self_attested &&
  d.independent_corroboration === "cross_bloc" &&
  isStrongEvidence(d) &&
  isUndisputed(d) &&
  d.specificity === "high" &&
  d.plausibility !== "low";

// A statement against interest from a party able to know is a signal on its own.
const isCredibleAdmission = (d: Dimensions): boolean =>
  d.incentive_alignment === "against_interest" &&
  (isStrongEvidence(d) || d.evidence_proximity === "official") &&
  d.plausibility !== "low";

// What independent support makes of a claim that is neither doubtful, contested nor confirmed.
const supportedLabel = (d: Dimensions): TrustLabel => {
  const admission = isCredibleAdmission(d);
  if (d.independent_corroboration === "none") {
    return admission ? "corroborated" : "unverified";
  }
  // Support from one camp only is shown as such (owner, 20 Oct 2026). Whether a party said or did
  // something is checkable by any reporter, so a self-attested claim is exempt.
  if (
    d.independent_corroboration === "single_bloc" &&
    !d.self_attested &&
    !admission
  ) {
    return "one_bloc";
  }
  return "corroborated";
};

// Pure and versioned. Order matters: the most informative label wins. A party's own statement
// or act is primary evidence that it happened, whatever the party gains from it.
export const deriveTrustLabel = (judged: Dimensions): TrustLabel => {
  // A count of the enemy's losses is an allegation about another party, never the party's own
  // act (rules-6); the judge check refuses the pair, and this holds for stored judgements.
  const d: Dimensions =
    judged.self_attested && !judged.enemy_losses
      ? {
          ...judged,
          evidence_proximity: "primary",
          incentive_alignment: "neutral",
        }
      : judged;
  if (d.provenance_health === "broken") {
    return "unverified";
  }
  if (isDoubtful(d)) {
    return "doubtful";
  }
  if (isContested(d)) {
    return "contested";
  }
  if (isConfirmed(d)) {
    return "confirmed";
  }
  return supportedLabel(d);
};

export interface RelationEvidence {
  stance: RelationStance;
  label: TrustLabel | null;
}

const LABEL_RANK: Record<TrustLabel, number> = {
  confirmed: 5,
  corroborated: 4,
  one_bloc: 3,
  contested: 2,
  unverified: 1,
  doubtful: 0,
};

const ESTABLISHED: ReadonlySet<TrustLabel | null> = new Set([
  "confirmed",
  "corroborated",
]);

/**
 * A relation's label follows from the claims that back or dispute it (owner, 20 Oct 2026):
 * established backing with no established dispute holds; established claims on both sides
 * contest it; an established dispute outweighs weaker backing; otherwise it is as strong as its
 * best backing. Deleted claims are left out by the caller; hidden ones still count.
 */
export const deriveRelationLabel = (
  evidence: RelationEvidence[]
): TrustLabel => {
  const backing = evidence.filter((e) => e.stance === "backs");
  const establishedBacking = backing.some((e) => ESTABLISHED.has(e.label));
  const establishedDispute = evidence.some(
    (e) => e.stance === "disputes" && ESTABLISHED.has(e.label)
  );
  if (establishedBacking && establishedDispute) {
    return "contested";
  }
  if (establishedDispute) {
    return "doubtful";
  }
  const labels = backing.flatMap((e) => (e.label ? [e.label] : []));
  if (labels.length === 0) {
    return "unverified";
  }
  let best: TrustLabel = "doubtful";
  for (const label of labels) {
    if (LABEL_RANK[label] > LABEL_RANK[best]) {
      best = label;
    }
  }
  return best;
};
