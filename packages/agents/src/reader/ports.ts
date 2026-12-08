import type { ResolvedRead } from "@world-ledger/domain/contracts/check-read";
import type { DocumentSentence } from "@world-ledger/domain/sentences";
import type {
  EntityType,
  TimePrecision,
} from "@world-ledger/domain/vocabulary";

// What the reader needs from the outside world. The pipeline implements these over D1 and
// Wikidata; trials implement them over a local database. The agent never imports a database.

export interface ReaderDocument {
  id: string;
  url: string;
  title: string | null;
  publishedAt: Date;
  language: string | null;
  source: {
    id: string;
    name: string;
    kind: string;
    bloc: string;
    originGroup: string;
    country: string;
  };
  body: string;
}

export interface RosterEntity {
  id: string;
  name: string;
  type: EntityType;
  description: string | null;
  // The names in the document that matched it.
  matched: string[];
}

export interface CandidateClaim {
  id: string;
  proposition: string;
  label: string | null;
  central: boolean;
  // Who asserts it, briefly: "Velorian defence ministry (3 outlets)".
  asserters: string;
  time: string | null;
}

export interface CandidateEvent {
  id: string;
  storyId: string;
  storyTitle: string;
  headline: string;
  type: string;
  // Epoch milliseconds and precision, for the time guard.
  start: number;
  precision: TimePrecision;
  place: string | null;
  // Why code offered it: shared entities, words, time.
  why: string;
  claims: CandidateClaim[];
  moreClaims: number;
}

export interface CandidateStory {
  id: string;
  title: string;
  lastChange: string;
  events: number;
}

export interface CandidateRelation {
  id: string;
  subject: string;
  type: string;
  object: string;
  label: string | null;
}

export interface WikidataHit {
  qid: string;
  label: string;
  description: string | null;
}

export interface Candidates {
  // By occurrence key.
  events: Record<string, CandidateEvent[]>;
  stories: CandidateStory[];
  relations: CandidateRelation[];
  // By entity key, for entities the roster lacked.
  newEntities: Record<
    string,
    { ledger: RosterEntity[]; wikidata: WikidataHit[] }
  >;
  // The ledger clock when these were read: the writer checks what appeared since.
  clock: number;
}

// A tool's answer: text for the model, and the ledger IDs it showed.
export interface ToolAnswer {
  text: string;
  ids: string[];
  // Event times it showed, and their claims when it showed all of them, for the filing checks.
  events?: {
    id: string;
    start: number;
    precision: TimePrecision;
    claims: string[] | null;
  }[];
}

export interface ReaderPorts {
  roster: (doc: ReaderDocument) => Promise<RosterEntity[]>;
  candidates: (read: ResolvedRead, doc: ReaderDocument) => Promise<Candidates>;
  searchLedger: (query: string) => Promise<ToolAnswer>;
  // An event with all its claims, or a story with its events.
  readRecord: (id: string) => Promise<ToolAnswer>;
  searchWikidata: (query: string) => Promise<ToolAnswer>;
}

export interface ReaderContext {
  doc: ReaderDocument;
  sentences: DocumentSentence[];
  ports: ReaderPorts;
}
