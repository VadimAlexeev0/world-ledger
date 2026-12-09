// What the method page says, in words both readers show (design.md §9: native mirrors the web).
// The rules restate packages/domain/src/trust.ts for readers; change them together.

export const JUDGED: { name: string; says: string }[] = [
  {
    name: "Kind of claim",
    says: "Whether the claim is about the world, or that a party itself said or did something.",
  },
  {
    name: "Independent support",
    says: "Whether sources that did not copy one another back it, and whether they sit in one bloc or in several.",
  },
  {
    name: "Evidence",
    says: "How close the source is to what happened: the record or act itself, a witness, an official account, or second-hand.",
  },
  {
    name: "The speaker’s interest",
    says: "Whether the party saying it gains by it, loses by it, or neither.",
  },
  {
    name: "Dispute",
    says: "Whether credible accounts conflict, and how much.",
  },
  {
    name: "Specificity and plausibility",
    says: "How precise the claim is, and how likely on what is already known.",
  },
  {
    name: "War losses",
    says: "Whether the claim is one side’s count of its enemy’s losses in a war it is fighting.",
  },
  {
    name: "Chain of sources",
    says: "Whether the claim can be traced from its speaker to the outlet. Code checks this; the editor does not.",
  },
];

export const RULES: string[] = [
  "A claim whose chain of sources is broken is not yet corroborated, whatever else is true of it.",
  "It is doubtful when its speaker gains by it, it is implausible and nothing across blocs supports it; or when a party with reason to agree contradicts it; or when it is one side’s count of its enemy’s losses that nothing independent supports and the side that took them has not admitted.",
  "It is disputed when credible accounts materially conflict. A view, or a claim that a party said or did something, is disputed only when an account says it was not said or done: rival views stand beside it instead.",
  "It is established when independent sources in more than one bloc support it, or when a party placed to know admits it against its own interest.",
  "It is within one bloc when independent sources support it but all of them sit in one bloc.",
  "Otherwise it is not yet corroborated: one origin so far.",
];

export const METHOD_INTRO =
  "Every claim carries a standing: how far the record lets us trust it. An editor answers the same questions of each claim, and fixed rules, not the editor, turn the answers into its standing.";

export const METHOD_PARTY_NOTE =
  "That a party said or did something counts as established only through independent reporters who carried it. A party’s own statement is the best evidence that it was made, and no evidence that it is true. A view, such as that a deal is safe, is always its speaker’s own: its standing says whether it was said, and those who see it otherwise appear beside it.";

export const METHOD_BLOCS =
  "Each source belongs to a bloc: outlets that answer to the same state or camp. Agreement inside one bloc is shown as such, because one camp repeating itself is not independent support.";

export const METHOD_TRACK_RECORDS =
  "A person’s or an organisation’s track record counts the claims it made by how they stand now. It says how independent reporting has treated those claims, not whether the speaker is truthful: a claim not yet corroborated may simply be new.";
