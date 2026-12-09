import type { ResolvedUpkeep } from "@world-ledger/domain/contracts/check-upkeep";
import type { EntityEdition } from "@world-ledger/domain/contracts/entity-editor";
import type {
  RelationStance,
  TrustLabel,
} from "@world-ledger/domain/vocabulary";
import type { WikidataItem } from "@world-ledger/domain/wikidata";

import type { Touched } from "../filing/types";

// An entity editor's write as the Ledger writer takes it (`Ledger.profile`), and what it gives
// back. A session's result writes everything; code's own enrichment writes only Wikidata fields.

export interface ProfileWrite {
  // The session, or "code" for an enrichment that needed no model.
  sessionId: string;
  entityId: string;
  // The revision this write makes: the key of its change row and of its edition.
  revision: number;
  upkeep: ResolvedUpkeep;
  description: string | null;
  // The edition to write; null for an enrichment.
  edition: EntityEdition | null;
  // The entity's Wikidata item as read for this write.
  item: WikidataItem | null;
}

export interface ProfileReceipt {
  seq: number;
  touched: Touched;
  // New relations by their place in the upkeep (n0, n1…), and the entity merged into, if any.
  ids: Record<string, string>;
  // The entity this one was merged into, because the Wikidata ID it was given is that entity's.
  mergedInto: string | null;
  replayed: boolean;
  // What the writer did that the write did not say, such as skipping a claim that has left.
  notes: string[];
}

export type ProfileOutcome =
  | { receipt: ProfileReceipt }
  // The write cannot hold: its revision is taken, or the entity is gone.
  | { invalid: string[] };

export interface RelationState {
  id: string;
  subjectId: string;
  type: string;
  objectId: string;
  validFrom: string | null;
  validTo: string | null;
  label: TrustLabel | null;
  mergedInto: string | null;
  visibility: string;
  // Claims that back or dispute it, deleted ones left out.
  backing: Map<string, RelationStance>;
}

export interface ProfileView {
  entity: {
    id: string;
    type: string;
    qid: string | null;
    description: string | null;
    // The owner set its line (a describe fix not undone): the editor's own line is not written.
    lineByOwner: boolean;
  } | null;
  // The live entity already holding the Wikidata ID the write gives, if any.
  qidHolder: string | null;
  aliasKeys: Set<string>;
  // Every relation the entity (and the QID holder) is in, live or not, by ID.
  relations: Map<string, RelationState>;
  // Each claim the write names, followed to the live claim it is now (null when gone).
  liveClaims: Map<string, string | null>;
  // Each entity the write names, followed likewise.
  liveEntities: Map<string, string | null>;
  // Labels of the claims backing the entity's relations and of those the write adds.
  claimLabels: Map<string, TrustLabel | null>;
  // Entities already proposed as its duplicates, in open markers.
  openDuplicates: Set<string>;
  // The latest edition's revision: a new edition is numbered past it, whatever the write asked.
  lastRevision: number;
}
