import { isRecord } from "./format";

const corroboration: Record<string, string> = {
  none: "Rests on one original source, however many outlets relay it.",
  single_bloc: "Backed by independent sources, all within one bloc.",
  cross_bloc: "Backed by independent sources from rival blocs.",
};

const proximity: Record<string, string> = {
  primary:
    "The best evidence is primary: documents, imagery, data or the party's own act.",
  direct_witness: "The best evidence comes from people who saw it.",
  official: "The best evidence is a statement by an authority or organization.",
  secondary: "The evidence is reporting of others' accounts.",
};

const contestation: Record<string, string> = {
  minor: "Disputed only by parties unable to know.",
  material: "Disputed by a party able to know.",
  high: "Flatly denied or contradicted by parties able to know.",
};

const incentive: Record<string, string> = {
  against_interest:
    "The party asserting it speaks against its own interest, which weighs in its favour.",
  self_serving: "The claim serves the party making it.",
};

/**
 * The assessment's dimensions as plain sentences, in the order a reader weighs them: how many
 * independent voices, how close to the event, who disputes it, whose interest it serves.
 */
export const labelReasons = (dimensions: unknown): string[] => {
  if (!isRecord(dimensions)) {
    return [];
  }
  const value = (key: string) =>
    typeof dimensions[key] === "string" ? dimensions[key] : null;
  const reasons = [
    corroboration[value("independent_corroboration") ?? ""],
    proximity[value("evidence_proximity") ?? ""],
    contestation[value("contestation") ?? ""],
    incentive[value("incentive_alignment") ?? ""],
    dimensions.self_attested === true
      ? "It is the party's own statement or act, so it is never more than corroborated."
      : null,
    value("specificity") === "low"
      ? "It is too vague to check, so repetition cannot confirm it."
      : null,
    value("plausibility") === "low"
      ? "It is judged implausible given capabilities and context."
      : null,
    dimensions.contradicted_against_interest === true
      ? "A statement against interest contradicts it."
      : null,
  ];
  return reasons.filter((r): r is string => Boolean(r));
};
