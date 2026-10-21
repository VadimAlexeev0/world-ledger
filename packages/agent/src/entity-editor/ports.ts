import type { EditionSentence } from "@world-ledger/ledger/contracts/entity-editor";
import type {
  EntityType,
  RelationStance,
  TrustLabel,
} from "@world-ledger/ledger/vocabulary";
import type { WikidataItem } from "@world-ledger/ledger/wikidata";

import type { ToolAnswer, WikidataHit } from "../reader/ports";

// What the entity editor needs from the outside world. The pipeline implements these over D1 and
// the Wikidata gate; trials over a local database and a cached client. The agent never imports a
// database.

export interface EntityRef {
  id: string;
  name: string;
  type: EntityType;
  qid: string | null;
  description: string | null;
}

/** How a claim concerns the entity, strongest first. */
export type ClaimTie =
  | "asserts"
  | "named"
  | "backs_relation"
  | "acts"
  | "event";

export interface DossierClaim {
  id: string;
  proposition: string;
  modality: string;
  label: TrustLabel | null;
  central: boolean;
  // The claim's own time, else its event's: "2026-10-18".
  time: string | null;
  eventId: string;
  ties: ClaimTie[];
  // The parties that assert or back it, as reports name them, and the outlets that carry it. A claim
  // with no party is the outlets' own reporting.
  parties: string[];
  outlets: string[];
  deniers: string[];
}

export interface DossierEvent {
  id: string;
  headline: string;
  time: string;
  storyId: string;
  storyTitle: string;
  // The entity's part in it: actor, target, location, affected, mentioned.
  role: string;
  claims: number;
}

export interface DossierRelation {
  id: string;
  subject: { id: string; name: string };
  type: string;
  object: { id: string; name: string };
  from: string | null;
  to: string | null;
  label: TrustLabel | null;
  // Why a type outside the v1 list was used.
  proposed: string | null;
  backing: { claimId: string; stance: RelationStance }[];
}

export interface DuplicateCandidate extends EntityRef {
  // Why code offers it: names it shares, events they share.
  why: string;
}

export interface EntityDossier {
  entity: EntityRef & {
    wikidataDescription: string | null;
    aliases: string[];
  };
  // Its Wikidata item as code read it, when it has a QID.
  item: WikidataItem | null;
  // Wikidata items its name finds, when it has no QID.
  wikidataHits: WikidataHit[];
  events: DossierEvent[];
  moreEvents: number;
  claims: DossierClaim[];
  moreClaims: number;
  relations: DossierRelation[];
  // Entities it may link to and relate to: its relations' other ends and its events' participants.
  named: EntityRef[];
  duplicates: DuplicateCandidate[];
  // The current edition's profile, and its revision (0 before the first).
  profile: EditionSentence[] | null;
  revision: number;
  // The ledger clock when this was read.
  clock: number;
}

export interface EntityEditorPorts {
  // The entity as the ledger holds it, or null when it is gone (merged or deleted).
  dossier: (entityId: string) => Promise<EntityDossier | null>;
  // Claims by ID, as the dossier shows them: for claims the editor found through tools.
  claims: (ids: string[]) => Promise<DossierClaim[]>;
  searchLedger: (query: string) => Promise<ToolAnswer>;
  // An event with all its claims, a story with its events, an entity with its recent events.
  readRecord: (id: string) => Promise<ToolAnswer>;
  searchWikidata: (query: string) => Promise<WikidataHit[]>;
  wikidataItem: (qid: string) => Promise<WikidataItem | null>;
}

export interface EntityEditorContext {
  entityId: string;
  ports: EntityEditorPorts;
}
