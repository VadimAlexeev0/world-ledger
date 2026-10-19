import type {
  ClaimRelationRow,
  CorrectionKind,
  DocumentStatus,
  EventUpdateKind,
  EntityRole,
  EntityType,
  EvalStage,
  EventLinkType,
  MarkerKind,
  Modality,
  SourceKind,
  Stance,
  ThesisRelation,
  TrustLabel,
} from "./api-types";

export const trustLabelNames: Record<TrustLabel, string> = {
  confirmed: "Confirmed",
  corroborated: "Corroborated",
  contested: "Contested",
  unverified: "Unverified",
  doubtful: "Doubtful",
};

export const trustLabelOrder = Object.keys(trustLabelNames) as TrustLabel[];

/** What each label means, in a reader's words; native uses the same text. */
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

/** What each standing means, beside its heading and on the method page. */
export const standingNotes: Record<Standing, string> = {
  established: "Backed by independent sources.",
  disputed: "Disputed by a party in a position to know.",
  single: "Resting on a single source, or not yet assessed.",
  doubtful: "Weak or contradicted.",
};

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

/** Blocs in the fixed reading order, unknown ones last. */
export const sortBlocs = (blocs: readonly string[]): string[] =>
  [...new Set(blocs)].toSorted((a, b) => {
    const ai = blocOrder.indexOf(a);
    const bi = blocOrder.indexOf(b);
    return (
      (ai === -1 ? blocOrder.length : ai) - (bi === -1 ? blocOrder.length : bi)
    );
  });

export const sourceKindNames: Record<SourceKind, string> = {
  outlet: "Outlet",
  wire: "Wire",
  state_media: "State media",
  public_broadcaster: "Public broadcaster",
  official: "Official",
  aggregator: "Aggregator",
};

/** Uncertainty markers as a reader sees them; null kinds are shown to admins only. */
export const markerReaderText: Record<MarkerKind, string | null> = {
  ambiguous_event_match: "Some reporting here may belong to a different event.",
  duplicate_suspected: "This may be the same happening as another event.",
  high_impact_single_origin:
    "A high-impact claim here rests on a single source.",
  label_flapping: "A claim's label has changed repeatedly.",
  ambiguous_entity: "A named party could not be identified with certainty.",
  broken_provenance: "Part of the account rests only on unnamed sources.",
  stage_failure: null,
  refusal: null,
};

// How one claim bears on another, in a reader's words.
export const relationNames: Record<ClaimRelationRow["kind"], string> = {
  contradicts: "contradicts",
  competes: "rival account",
  refines: "refines",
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

export const modalityOrder = Object.keys(modalityNames) as Modality[];

export const markerKindNames: Record<MarkerKind, string> = {
  ambiguous_event_match: "Ambiguous match",
  duplicate_suspected: "Possible duplicate",
  high_impact_single_origin: "High impact, single origin",
  label_flapping: "Label flapping",
  ambiguous_entity: "Ambiguous entity",
  broken_provenance: "Broken provenance",
  stage_failure: "Stage failure",
  refusal: "Refusal",
};

export const markerKindOrder = Object.keys(markerKindNames) as MarkerKind[];

export const documentStatusNames: Record<DocumentStatus, string> = {
  discovered: "Discovered",
  fetched: "Captured",
  queued: "In backlog",
  scrape_failed: "Scrape failed",
  processing: "Processing",
  processed: "Processed",
  skipped: "Skipped",
  failed: "Failed",
};

export const documentStatusOrder = Object.keys(
  documentStatusNames
) as DocumentStatus[];

export const evalStageNames: Record<EvalStage, string> = {
  draft_labels: "Draft labels",
  extraction: "Extraction",
  resolution: "Resolution",
  matching: "Matching",
  integration: "Integration",
  assessment: "Assessment",
  symmetry: "Symmetry",
};

export const evalStageOrder = Object.keys(evalStageNames) as EvalStage[];

export const roleNames: Record<EntityRole, string> = {
  actor: "Actors",
  target: "Targets",
  location: "Locations",
  affected: "Affected",
  mentioned: "Mentioned",
};

export const roleOrder = Object.keys(roleNames) as EntityRole[];

/** The part an entity plays in one event, as a tag beside it. */
export const roleTags: Record<EntityRole, string> = {
  actor: "Actor",
  target: "Target",
  location: "Location",
  affected: "Affected",
  mentioned: "Mentioned",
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

export const updateKindNames: Record<EventUpdateKind, string> = {
  created: "New event",
  claims: "Update",
  context: "Context",
  assessment: "Label change",
  correction: "Correction",
  materiality: "Escalation",
  merge: "Merge",
  split: "Split",
};

export const correctionKindNames: Record<CorrectionKind, string> = {
  merge_events: "Merge events",
  split_event: "Split event",
  label_override: "Label override",
  entity_fix: "Entity fix",
  resolve_marker: "Resolve marker",
  dismiss_marker: "Dismiss marker",
};

export const entityTypeNames: Record<EntityType, string> = {
  person: "Person",
  organization: "Organization",
  state: "State",
  armed_group: "Armed group",
  place: "Place",
  instrument: "Instrument",
};

export const entityTypeOrder = Object.keys(entityTypeNames) as EntityType[];
