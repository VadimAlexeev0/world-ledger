// The ledger records the reader assembles views from. Today they come from fixtures captured on
// canary; the API will serve the same shapes from D1.

export type TrustLabel =
  | "confirmed"
  | "corroborated"
  | "contested"
  | "unverified"
  | "doubtful";

// "day", "week", "month" or "year"; older records may carry others.
export type TimePrecision = string;

export type Impact = "low" | "medium" | "high" | "critical";

export type Stance = "asserts" | "supports" | "denies" | "contextualizes";

export interface TopicRecord {
  id: string;
  name: string;
}

export interface StoryRecord {
  id: string;
  topicIds: string[];
}

export interface EventRecord {
  id: string;
  storyId: string;
  headline: string;
  summary: string;
  type: string;
  family: string;
  place: string | null;
  country: string | null;
  timeStart: number;
  timePrecision: TimePrecision;
  impact: Impact;
  scheduled: boolean;
  background: boolean;
  createdAt: number;
}

export interface ClaimQuantity {
  value: number;
  upper: number | null;
  bound: "exact" | "about" | "at_least" | "at_most";
  measure: string;
}

export interface ClaimRecord {
  id: string;
  eventId: string;
  proposition: string;
  modality: string;
  highImpact: string | null;
  selfAttested: boolean;
  central: boolean;
  quantity: ClaimQuantity | null;
  timeStart: number | null;
  timePrecision: TimePrecision | null;
  label: TrustLabel | null;
  createdAt: number;
}

export interface AssertionRecord {
  id: string;
  claimId: string;
  documentId: string;
  sourceId: string;
  actorEntityId: string | null;
  actorLabel: string;
  relayChain: { label: string; entityId: string | null }[];
  stance: Stance;
  span: string;
  spanEnglish: string | null;
}

export interface ClaimRelationRecord {
  claimId: string;
  otherClaimId: string;
  kind: "contradicts" | "competes" | "refines";
}

export interface SourceRecord {
  id: string;
  name: string;
  kind: string;
  bloc: string;
  originGroup: string;
}

export interface DocumentRecord {
  id: string;
  sourceId: string;
  url: string;
  title: string | null;
  publishedAt: number | null;
}

export interface EntityRecord {
  id: string;
  name: string;
  type: string;
  qid: string | null;
  description: string | null;
  wikidataDescription: string | null;
  country: string | null;
  image: { url: string; file: string } | null;
  // Longitude, latitude.
  coords: [number, number] | null;
}

export interface RoleRecord {
  eventId: string;
  entityId: string;
  role: string;
}

export interface EventLinkRecord {
  fromEventId: string;
  toEventId: string;
  type: string;
  rationale: string;
}

export interface UpdateRecord {
  id: string;
  eventId: string;
  kind: string;
  headline: string;
  claimIds: string[];
  at: number;
}

export interface LedgerRecords {
  capturedAt: number;
  topics: TopicRecord[];
  stories: StoryRecord[];
  events: EventRecord[];
  claims: ClaimRecord[];
  assertions: AssertionRecord[];
  claimRelations: ClaimRelationRecord[];
  sources: SourceRecord[];
  documents: DocumentRecord[];
  entities: EntityRecord[];
  roles: RoleRecord[];
  eventLinks: EventLinkRecord[];
  updates: UpdateRecord[];
}
