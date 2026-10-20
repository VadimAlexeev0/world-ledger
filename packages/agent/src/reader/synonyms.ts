import { modalities } from "@world-ledger/ledger/vocabulary";

// Words a model sometimes uses for a modality, mapped to the one they mean (rule 20): a request,
// demand or appeal already made is a fact that it was made; an opinion is an evaluation.

const MODALITY: Record<string, (typeof modalities)[number]> = {
  request: "fact",
  demand: "fact",
  appeal: "fact",
  call: "fact",
  statement: "fact",
  opinion: "evaluation",
  view: "evaluation",
  assessment: "evaluation",
  judgement: "evaluation",
  judgment: "evaluation",
  characterization: "evaluation",
  plan: "intention",
  pledge: "intention",
  warning: "threat",
  forecast: "prediction",
  expectation: "prediction",
  accusation: "allegation",
};

const known = new Set<string>(modalities);

const modalityOf = (value: unknown): unknown => {
  if (typeof value !== "string" || known.has(value)) {
    return value;
  }
  // "diplomacy.request" and the like: the last word decides.
  const word =
    value
      .toLowerCase()
      .split(/[^a-z]+/u)
      .findLast(Boolean) ?? "";
  return MODALITY[word] ?? value;
};

/** A read submission with modality synonyms mapped to the vocabulary. */
export const prepareRead = (value: unknown): unknown => {
  if (!(value && typeof value === "object" && "claims" in value)) {
    return value;
  }
  const { claims } = value as { claims: unknown };
  if (!Array.isArray(claims)) {
    return value;
  }
  return {
    ...value,
    claims: claims.map((c: unknown) =>
      c && typeof c === "object" && "modality" in c
        ? { ...c, modality: modalityOf((c as { modality: unknown }).modality) }
        : c
    ),
  };
};
