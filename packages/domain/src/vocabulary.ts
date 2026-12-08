// The ledger's closed vocabularies. The database schema, the agents' contracts and the reader's
// views all take their enums from here, so a value means one thing everywhere.

export const entityTypes = [
  "person",
  "organization",
  "state",
  "armed_group",
  "place",
  "instrument",
] as const;
export type EntityType = (typeof entityTypes)[number];

// How an entity takes part in an event.
export const entityRoles = [
  "actor",
  "target",
  "location",
  "affected",
  "mentioned",
] as const;
export type EntityRole = (typeof entityRoles)[number];

export const timePrecisions = [
  "minute",
  "hour",
  "day",
  "week",
  "month",
  "year",
] as const;
export type TimePrecision = (typeof timePrecisions)[number];

export const impacts = ["low", "medium", "high", "critical"] as const;
export type Impact = (typeof impacts)[number];

// What an assertion does to its claim.
export const stances = [
  "asserts",
  "supports",
  "denies",
  "contextualizes",
] as const;
export type Stance = (typeof stances)[number];

// What kind of proposition a claim is (tuned through extract-20): something that happened or is the
// case, an accusation of wrongdoing, a stated plan, a conditional warning of harm, a forecast, or a
// judgement or characterization.
export const modalities = [
  "fact",
  "allegation",
  "intention",
  "threat",
  "prediction",
  "evaluation",
] as const;
export type Modality = (typeof modalities)[number];

// Kinds of claim a reader would treat as high-stakes: one origin for these raises a marker.
export const highImpactKinds = [
  "casualties",
  "attack_attribution",
  "wmd",
  "leadership_change",
  "territorial_change",
  "nuclear",
] as const;
export type HighImpactKind = (typeof highImpactKinds)[number];

export const quantityBounds = [
  "exact",
  "about",
  "at_least",
  "at_most",
] as const;
export type QuantityBound = (typeof quantityBounds)[number];

export const claimRelationKinds = [
  "contradicts",
  "competes",
  "refines",
] as const;
export type ClaimRelationKind = (typeof claimRelationKinds)[number];

export const eventLinkTypes = [
  "follows",
  "caused_by",
  "retaliation_for",
  "escalation_of",
  "de_escalation_of",
  "response_to",
  "part_of",
  "contradicts",
  "supersedes",
  "related",
] as const;
export type EventLinkType = (typeof eventLinkTypes)[number];

export const storyLinkTypes = [
  "follows",
  "caused_by",
  "response_to",
  "part_of",
  "related",
] as const;
export type StoryLinkType = (typeof storyLinkTypes)[number];

// Entity-to-entity relations, fixed for v1. A model may propose another type: it applies at once
// and is flagged for the owner's second look.
export const relationTypes = [
  "allied_with",
  "member_of",
  "leads",
  "holds_office",
  "backs",
  "opposes",
  "at_war_with",
  "sanctions",
  "negotiates_with",
  "owns",
  "part_of",
  "located_in",
  "successor_of",
] as const;
export type RelationType = (typeof relationTypes)[number];

export const relationStances = ["backs", "disputes"] as const;
export type RelationStance = (typeof relationStances)[number];

// Trust labels derived by rules from judged dimensions (D8, rules-5). one_bloc: independent
// support, all from one bloc (owner, 20 Oct 2026).
export const trustLabels = [
  "confirmed",
  "corroborated",
  "one_bloc",
  "contested",
  "unverified",
  "doubtful",
] as const;
export type TrustLabel = (typeof trustLabels)[number];

// What a reader sees: labels grouped into standings.
export const standings = [
  "established",
  "one_bloc",
  "disputed",
  "uncorroborated",
  "doubtful",
] as const;
export type Standing = (typeof standings)[number];

export const standingOfLabel: Record<TrustLabel, Standing> = {
  confirmed: "established",
  corroborated: "established",
  one_bloc: "one_bloc",
  contested: "disputed",
  unverified: "uncorroborated",
  doubtful: "doubtful",
};

export const storyStatuses = ["developing", "settled"] as const;
export type StoryStatus = (typeof storyStatuses)[number];

export const storyTemplates = [
  "conflict",
  "diplomacy",
  "election",
  "disaster",
  "economy",
  "dispute",
  "legal",
  "science",
] as const;
export type StoryTemplate = (typeof storyTemplates)[number];

// What a feed entry tells the reader changed.
export const updateKinds = [
  "new",
  "development",
  "corroborated",
  "contested",
  "correction",
  "relation",
] as const;
export type UpdateKind = (typeof updateKinds)[number];

export const markerKinds = [
  // Raised by rules.
  "ambiguous_event_match",
  "duplicate_suspected",
  "high_impact_single_origin",
  "label_flapping",
  "ambiguous_entity",
  "session_failure",
  "refusal",
  // Raised by a model, with a reason and evidence.
  "note",
] as const;
export type MarkerKind = (typeof markerKinds)[number];

export const markerOrigins = ["rule", "model"] as const;
export type MarkerOrigin = (typeof markerOrigins)[number];

export const markerStatuses = ["open", "resolved", "dismissed"] as const;
export type MarkerStatus = (typeof markerStatuses)[number];

export const subjectKinds = [
  "document",
  "story",
  "event",
  "claim",
  "assertion",
  "entity",
  "relation",
  "topic",
] as const;
export type SubjectKind = (typeof subjectKinds)[number];

// Hidden: out of view, still counted. Deleted: out of view and out of every count.
export const visibilities = ["visible", "hidden", "deleted"] as const;
export type Visibility = (typeof visibilities)[number];

export const correctionActions = [
  "hide",
  "delete",
  "undo",
  "audit_edit",
  "rename",
] as const;
export type CorrectionAction = (typeof correctionActions)[number];

export const correctionStatuses = ["applied", "proposed", "rejected"] as const;
export type CorrectionStatus = (typeof correctionStatuses)[number];

export const agents = [
  "reader",
  "story_editor",
  "entity_editor",
  "auditor",
] as const;
export type Agent = (typeof agents)[number];

export const sessionStatuses = [
  "running",
  "done",
  "skipped",
  "failed",
] as const;
export type SessionStatus = (typeof sessionStatuses)[number];

// Learning from the owner (LEARNING-PLAN.md §3): what kind of fault an action answers, and how far
// the owner's reasoning reaches. Shared by the "Why" sheet, the cases and the teacher.
export const faultKinds = [
  "out_of_scope",
  "misattributed",
  "unfaithful",
  "missed",
  "duplicate",
  "wrong_link",
  "wrong_standing",
  "wrong_name",
  "prose",
  "flag_right",
  "flag_wrong",
  "operational",
  "other",
] as const;
export type FaultKind = (typeof faultKinds)[number];

export const faultNames: Record<FaultKind, string> = {
  out_of_scope: "Out of scope",
  misattributed: "Misattributed",
  unfaithful: "Not what the source says",
  missed: "Missed what matters",
  duplicate: "Duplicate",
  wrong_link: "Wrong link",
  wrong_standing: "Wrong standing",
  wrong_name: "Wrong name or type",
  prose: "Prose",
  flag_right: "The flag was right",
  flag_wrong: "The flag was wrong",
  operational: "Operational",
  other: "Other",
};

export const caseScopes = ["record", "source", "kind", "everywhere"] as const;
export type CaseScope = (typeof caseScopes)[number];

export const caseScopeNames: Record<CaseScope, string> = {
  record: "This record",
  source: "This source",
  kind: "This kind",
  everywhere: "Everywhere",
};
