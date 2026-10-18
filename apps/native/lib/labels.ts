import type {
  EntityRole,
  EntityType,
  EventLinkType,
  MarkerKind,
  Modality,
  RelationKind,
  SourceKind,
  Stance,
  ThesisRelation,
  UpdateKind,
} from "@/lib/types";

// Reader vocabulary shared with the web app; keep the two identical.

export const trustLabels = [
  "confirmed",
  "corroborated",
  "contested",
  "unverified",
  "doubtful",
] as const;

export type TrustLabel = (typeof trustLabels)[number];

export const isTrustLabel = (value: string): value is TrustLabel =>
  (trustLabels as readonly string[]).includes(value);

export const trustLabelNames: Record<TrustLabel, string> = {
  confirmed: "Confirmed",
  corroborated: "Corroborated",
  contested: "Contested",
  unverified: "Unverified",
  doubtful: "Doubtful",
};

/** What each label means, in a reader's words. */
export const trustLabelMeanings: Record<TrustLabel, string> = {
  confirmed:
    "Independent sources from rival blocs agree, with direct evidence, and no one able to know disputes it.",
  corroborated: "Backed by more than one independent source.",
  contested: "Disputed by a party in a position to know.",
  unverified: "Rests on a single source so far.",
  doubtful:
    "Self-serving and implausible, or contradicted by a statement against interest.",
};

export const PENDING_MEANING = "Not yet assessed.";

export const SELF_ATTESTED_NOTE =
  "A party's own statement or act counts as at most corroborated: a government's word about itself is never confirmed by the outlets that relay it.";

export const ANALYSIS_NOTE =
  "World Ledger's realist reading: interpretation, not part of the record.";

export const labelMeaning = (label: TrustLabel | null): string =>
  label ? trustLabelMeanings[label] : PENDING_MEANING;

/** How a reader groups an event's claims: what holds, what is fought over, what rests on one voice. */
export const standings = [
  {
    id: "established",
    name: "Established",
    labels: ["confirmed", "corroborated"],
  },
  { id: "disputed", name: "Disputed", labels: ["contested"] },
  {
    id: "single",
    name: "Not yet corroborated",
    labels: ["unverified", null],
  },
  { id: "doubtful", name: "Doubtful", labels: ["doubtful"] },
] as const satisfies readonly {
  id: string;
  name: string;
  labels: readonly (TrustLabel | null)[];
}[];

export type Standing = (typeof standings)[number]["id"];

export const standingOf = (label: TrustLabel | null): Standing =>
  standings.find((s) =>
    (s.labels as readonly (TrustLabel | null)[]).includes(label)
  )?.id ?? "single";

export const blocNames: Record<string, string> = {
  west: "West",
  russia: "Russia",
  china: "China",
  dprk: "North Korea",
  iran: "Iran",
  gulf: "Gulf",
  palestine: "Palestine",
  turkey: "Turkey",
  india: "India",
  pakistan: "Pakistan",
  asean: "Southeast Asia",
  africa: "Africa",
  latam: "Latin America",
  un: "United Nations",
};

export const blocOrder = Object.keys(blocNames);

export const blocName = (bloc: string): string =>
  blocNames[bloc] ?? `${bloc.charAt(0).toUpperCase()}${bloc.slice(1)}`;

const blocRank = (bloc: string): number => {
  const index = blocOrder.indexOf(bloc);
  return index === -1 ? blocOrder.length : index;
};

/** Blocs in the fixed reading order, unknown ones last. */
export const sortBlocs = (blocs: readonly string[]): string[] =>
  [...new Set(blocs)].toSorted((a, b) => blocRank(a) - blocRank(b));

export const sourceKindNames: Record<SourceKind, string> = {
  outlet: "Outlet",
  wire: "Wire",
  state_media: "State media",
  public_broadcaster: "Public broadcaster",
  official: "Official",
  aggregator: "Aggregator",
};

/** Uncertainty markers as a reader sees them; null kinds are for admins only. */
export const markerReaderText: Record<MarkerKind, string | null> = {
  ambiguous_event_match: "Some reporting here may belong to a different event.",
  duplicate_suspected: "This may be the same happening as another event.",
  high_impact_single_origin:
    "A high-impact claim here rests on a single source.",
  label_flapping: "A claim's label has changed repeatedly.",
  ambiguous_entity: "A named party could not be identified with certainty.",
  broken_provenance: "A quote could not be verified against its source.",
  stage_failure: null,
  refusal: null,
};

export const stanceNames: Record<Stance, string> = {
  asserts: "Asserts",
  supports: "Supports",
  denies: "Denies",
  contextualizes: "Contextualizes",
};

export const stanceOrder = Object.keys(stanceNames) as Stance[];

export const modalityNames: Record<Modality, string> = {
  fact: "Fact",
  allegation: "Allegation",
  intention: "Intention",
  threat: "Threat",
  prediction: "Prediction",
  evaluation: "Evaluation",
};

export const roleNames: Record<EntityRole, string> = {
  actor: "Actors",
  target: "Targets",
  location: "Locations",
  affected: "Affected",
  mentioned: "Mentioned",
};

export const roleOrder = Object.keys(roleNames) as EntityRole[];

/** Reads a claim relation from the side of the claim the page is about. */
export const relationPhrase: Record<
  RelationKind,
  { outgoing: string; incoming: string }
> = {
  contradicts: { outgoing: "Contradicts", incoming: "Contradicted by" },
  competes: { outgoing: "Competes with", incoming: "Competes with" },
  refines: { outgoing: "Refines", incoming: "Refined by" },
};

export const thesisRelationNames: Record<ThesisRelation, string> = {
  supports: "Supports",
  challenges: "Challenges",
  contextualizes: "Contextualizes",
};

export const thesisRelationOrder = Object.keys(
  thesisRelationNames
) as ThesisRelation[];

/** Reads a typed link from the side of the event the page is about. */
export const linkPhrase: Record<
  EventLinkType,
  { outgoing: string; incoming: string }
> = {
  follows: { outgoing: "Follows", incoming: "Followed by" },
  caused_by: { outgoing: "Caused by", incoming: "Caused" },
  retaliation_for: { outgoing: "Retaliation for", incoming: "Retaliated by" },
  escalation_of: { outgoing: "Escalation of", incoming: "Escalated by" },
  de_escalation_of: {
    outgoing: "De-escalation of",
    incoming: "De-escalated by",
  },
  response_to: { outgoing: "Response to", incoming: "Responded to by" },
  part_of: { outgoing: "Part of", incoming: "Includes" },
  contradicts: { outgoing: "Contradicts", incoming: "Contradicted by" },
  supersedes: { outgoing: "Supersedes", incoming: "Superseded by" },
  related: { outgoing: "Related", incoming: "Related" },
};

export const updateKindNames: Record<UpdateKind, string> = {
  created: "New event",
  claims: "Update",
  context: "Context",
  assessment: "Label change",
  correction: "Correction",
  materiality: "Escalation",
  merge: "Merge",
  split: "Split",
};

export const entityTypeNames: Record<EntityType, string> = {
  person: "Person",
  organization: "Organization",
  state: "State",
  armed_group: "Armed group",
  place: "Place",
  instrument: "Instrument",
};
