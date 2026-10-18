import type { TrustLabel } from "@world-ledger/db/schema/ledger";
import { z } from "zod";

import { nameKey } from "./keys";

export const TRUST_RULES_VERSION = "rules-4";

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

// Pure and versioned. Order matters: the most informative label wins. A party's own statement
// or act is primary evidence that it happened, whatever the party gains from it.
export const deriveTrustLabel = (judged: Dimensions): TrustLabel => {
  const d: Dimensions = judged.self_attested
    ? {
        ...judged,
        evidence_proximity: "primary",
        incentive_alignment: "neutral",
      }
    : judged;
  if (d.provenance_health === "broken") {
    return "unverified";
  }
  const selfServingAndImplausible =
    d.incentive_alignment === "self_serving" &&
    d.independent_corroboration !== "cross_bloc" &&
    d.plausibility === "low";
  if (selfServingAndImplausible || d.contradicted_against_interest) {
    return "doubtful";
  }
  if (d.contestation === "material" || d.contestation === "high") {
    return "contested";
  }
  // That a party said or did something is never more than corroborated: the record of its
  // own statement is not independent confirmation (owner's call, rules-4).
  if (
    !d.self_attested &&
    d.independent_corroboration === "cross_bloc" &&
    isStrongEvidence(d) &&
    isUndisputed(d) &&
    d.specificity === "high" &&
    d.plausibility !== "low"
  ) {
    return "confirmed";
  }
  if (d.independent_corroboration === "none") {
    // A statement against interest from a party able to know is a signal on its own.
    const credibleAdmission =
      d.incentive_alignment === "against_interest" &&
      (isStrongEvidence(d) || d.evidence_proximity === "official") &&
      d.plausibility !== "low";
    return credibleAdmission ? "corroborated" : "unverified";
  }
  return "corroborated";
};

export interface ThesisEvidence {
  relation: "supports" | "challenges" | "contextualizes";
  label: TrustLabel | null;
}

const SUPPORTIVE_LABELS: ReadonlySet<TrustLabel | null> = new Set([
  "confirmed",
  "corroborated",
]);

// A thesis label summarizes its linked claims: strong support without strong challenge.
export const deriveThesisLabel = (evidence: ThesisEvidence[]): TrustLabel => {
  const strongSupport = evidence.filter(
    (e) => e.relation === "supports" && SUPPORTIVE_LABELS.has(e.label)
  ).length;
  const strongChallenge = evidence.filter(
    (e) => e.relation === "challenges" && SUPPORTIVE_LABELS.has(e.label)
  ).length;
  const confirmedSupport = evidence.some(
    (e) => e.relation === "supports" && e.label === "confirmed"
  );
  if (strongSupport > 0 && strongChallenge > 0) {
    return "contested";
  }
  if (strongChallenge > 0) {
    return "doubtful";
  }
  if (confirmedSupport && strongSupport >= 2) {
    return "confirmed";
  }
  if (strongSupport > 0) {
    return "corroborated";
  }
  return "unverified";
};
