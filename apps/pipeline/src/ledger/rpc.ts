// RPC shapes of the pipeline's Durable Objects, kept free of Env so infra can type bindings without a cycle.
import type { VerifiedExtraction } from "@world-ledger/ledger/extraction";

// Placement's link of one extracted claim against the event's claims.
export interface ClaimLink {
  key: string;
  sameAs: string | null;
  relation: {
    kind: "contradicts" | "competes" | "refines";
    claimId: string;
  } | null;
}

export interface PendingItem {
  eventId: string;
  documentId: string;
  occurrenceKey: string;
  // Placement's judgement of the occurrence, not the document's triage.
  impact: "low" | "medium" | "high" | "critical";
  // Attached to its best-guess event (§5.4): the event's boundary confidence drops to low.
  lowConfidence: boolean;
  // A recap of a past happening: it waits for a long batch, since it never needs to be fast.
  background: boolean;
  // Placement's claim links, or null when the event was not the one placement chose (a gate
  // redirect, a merge): every claim is then compared at integration.
  links: ClaimLink[] | null;
  // When placement read the event's claims; claims added since are compared at integration.
  seenAt: number;
  material: boolean;
  headline: string | null;
}

export interface CreateEventRequest {
  documentId: string;
  extraction: VerifiedExtraction;
  occurrenceKey: string;
  entityIds: string[];
  roles: {
    entityId: string;
    role: "actor" | "target" | "location" | "affected" | "mentioned";
  }[];
  seenCandidateIds: string[];
  // When placement read its candidates: only events created since are rechecked.
  seenAt: number;
  // Placement's low-confidence attach: kept unless an event created since fits better.
  attachTo: string | null;
  publishedAt: string;
  impact: "low" | "medium" | "high" | "critical";
  confidence: "low" | "medium" | "high";
}

export interface CreateEventResult {
  eventId: string;
  created: boolean;
  reason: string;
}

export interface CreateThesisRequest {
  proposition: string;
  seenThesisIds: string[];
}

export interface EventIntegratorRpc extends Rpc.DurableObjectBranded {
  enqueue: (item: PendingItem) => Promise<void>;
  // Merge and split rewrite the event's claims, so they run inside its single writer; validated there.
  correct: (request: unknown) => Promise<unknown>;
  // Assessment labelled the event's claims: a changed label rewrites the account, and first labels
  // release a rewrite waiting for them.
  labelled: (eventId: string, changed: boolean) => Promise<void>;
}

export interface CreationGateRpc extends Rpc.DurableObjectBranded {
  createEvent: (request: CreateEventRequest) => Promise<CreateEventResult>;
  createThesis: (
    request: CreateThesisRequest
  ) => Promise<{ thesisId: string; created: boolean }>;
}

// A mention the resolver found no existing entity for: the registry finds or creates it.
export interface EnsureEntityRequest {
  name: string;
  type:
    | "person"
    | "organization"
    | "state"
    | "armed_group"
    | "place"
    | "instrument";
  description: string | null;
  qid: string | null;
  // Other names for the same thing from the same mention ("Ansar Allah"), checked and stored too.
  aka: string[];
  // The report naming it, for the model when a parallel report may have just filed it.
  context: {
    surface: string;
    documentId: string;
    documentTitle: string | null;
    sourceName: string;
  };
}

export interface EnsureEntityResult {
  id: string;
  created: boolean;
}

// One entity folded into another, by an editor or by the dedupe sweep (authorId null).
export interface EntityMergeRequest {
  entityId: string;
  intoId: string;
  note: string | null;
  authorId: string | null;
}

export interface EntityRegistryRpc extends Rpc.DurableObjectBranded {
  ensure: (request: EnsureEntityRequest) => Promise<EnsureEntityResult>;
  merge: (request: EntityMergeRequest) => Promise<{ correctionId: string }>;
}

export interface FeedHubRpc extends Rpc.DurableObjectBranded {
  fetch: (request: Request) => Response | Promise<Response>;
  ping: () => void;
}
