import type {
  CorrectionKind,
  DocumentStatus,
  EventUpdateKind,
  EntityRole,
  EntityType,
  EvalStage,
  EventLinkType,
  MarkerKind,
  Modality,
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
  fetched: "Fetched",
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
  claims: "Claims",
  context: "Context",
  assessment: "Assessment",
  correction: "Correction",
  materiality: "Materiality",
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
