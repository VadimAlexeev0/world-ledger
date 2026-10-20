import type { Check, Template, TileSize } from "./contract";
import type { ClaimQuantity, Stance, TimePrecision } from "./records";
import type { Standing } from "./standing";
import type { Tile } from "./tiles";

// Everything a reader screen renders, platform-neutral: web and native draw the same views.

export interface When {
  at: number;
  precision: TimePrecision;
}

export interface SourceChip {
  id: string;
  name: string;
  bloc: string;
  kind: string;
}

export interface Party {
  label: string;
  entityId: string | null;
}

export type RefType = "entity" | "event" | "story" | "claim";

export interface Ref {
  type: RefType;
  id: string;
}

export type Segment =
  | { kind: "text"; text: string }
  | { kind: "ref"; text: string; ref: Ref };

export interface Evidence {
  assertionId: string;
  party: Party;
  stance: Stance;
  quote: string;
  translation: string | null;
  source: SourceChip;
  url: string;
  publishedAt: number | null;
  relay: string[];
}

export interface ClaimView {
  id: string;
  proposition: string;
  standing: Standing;
  modality: string;
  central: boolean;
  selfAttested: boolean;
  when: When | null;
  quantity: ClaimQuantity | null;
  eventId: string;
  storyId: string;
  evidence: Evidence[];
  asserters: Party[];
  deniers: Party[];
  sources: SourceChip[];
  rivals: { claimId: string; kind: string }[];
}

export interface SentenceView {
  segments: Segment[];
  standing: Standing;
  claimIds: string[];
  sources: SourceChip[];
  check: Check;
}

export interface StandingStrip {
  counts: Record<Standing, number>;
  blocs: { bloc: string; sources: number }[];
  sources: number;
  documents: number;
}

export interface FigureItem {
  label: string;
  claim: ClaimView;
}

export interface SeriesPoint {
  at: number;
  value: number;
  upper: number | null;
  claimId: string;
  standing: Standing;
}

export interface TimelineEntry {
  eventId: string;
  when: When;
  headline: string;
  place: string | null;
  background: boolean;
  scheduled: boolean;
  standing: Standing;
  sources: number;
}

export interface RelationView {
  id: string;
  subject: EntityChip;
  // A listed RelationType, or a type the editor proposed.
  type: string;
  object: EntityChip;
  validFrom: string | null;
  validTo: string | null;
  standing: Standing;
  claimIds: string[];
  disputedBy: string[];
  proposed: boolean;
}

export interface EntityChip {
  id: string;
  name: string;
  type: string;
  image: string | null;
}

export interface PlaceMark {
  entityId: string;
  label: string;
  coords: [number, number];
  eventIds: string[];
  standing: Standing;
}

export type QuoteView = Evidence & { claimId: string; standing: Standing };

// Visual blocks carry the size the editor asked for, if any.
interface Sized {
  size: TileSize | null;
}

export type BlockView =
  | { kind: "key_figures"; caption: string; items: FigureItem[] }
  | (Sized & {
      kind: "figures_over_time";
      caption: string;
      measure: string;
      series: { name: string; partyId: string | null; points: SeriesPoint[] }[];
    })
  | (Sized & { kind: "timeline"; caption: string; entries: TimelineEntry[] })
  | (Sized & {
      kind: "whats_next";
      caption: string;
      items: {
        at: string;
        precision: "day" | "week" | "month";
        label: string;
        standing: Standing;
        claimIds: string[];
      }[];
    })
  | (Sized & {
      kind: "rival_accounts";
      caption: string;
      disputes: {
        question: string;
        accounts: { party: string; claim: ClaimView }[];
      }[];
    })
  | (Sized & { kind: "quotes"; caption: string; quotes: QuoteView[] })
  | (Sized & { kind: "map"; caption: string; places: PlaceMark[] })
  | (Sized & {
      kind: "actors";
      caption: string;
      nodes: EntityChip[];
      edges: RelationView[];
    })
  | { kind: "facts"; title: string; sentences: SentenceView[] }
  | { kind: "analysis"; sentences: SentenceView[] }
  | {
      kind: "sources";
      outlets: { source: SourceChip; documents: number; claims: number }[];
      silentBlocs: string[];
    };

export interface EventSection {
  id: string;
  headline: string;
  when: When;
  place: string | null;
  country: string | null;
  background: boolean;
  scheduled: boolean;
  claims: ClaimView[];
  strip: StandingStrip;
}

export interface ChecksSummary {
  checked: number;
  revised: { text: string; before: string; reason: string }[];
}

export interface StoryCard {
  id: string;
  title: string;
  topics: { id: string; name: string }[];
  template: Template;
  status: "developing" | "settled";
  updatedAt: number;
  lead: SentenceView;
  latest: { eventId: string; headline: string; at: number };
  // The tile drawn on the story's card.
  cover: Tile | null;
  strip: StandingStrip;
  weight: number;
}

export interface StoryView extends StoryCard {
  standfirst: SentenceView[];
  blocks: BlockView[];
  // The visual blocks as tiles for the glance grid, in the editor's order.
  glance: Tile[];
  events: EventSection[];
  checks: ChecksSummary;
  related: { id: string; title: string; via: string }[];
}

export interface FeedItem {
  id: string;
  at: number;
  storyId: string;
  storyTitle: string;
  eventId: string;
  headline: string;
  // A new event, more on one, a claim newly corroborated or contested, or a correction.
  change: "new" | "development" | "corroborated" | "contested" | "correction";
  figure: { value: string; measure: string } | null;
  standing: Standing;
  sources: SourceChip[];
}

// Updates to one story close together in time, read as one moment.
export interface FeedGroup {
  id: string;
  storyId: string;
  storyTitle: string;
  at: number;
  items: FeedItem[];
  // Claims newly corroborated in this moment: told as a count, not one line each.
  corroborated: number;
}

export interface UpcomingItem {
  at: string;
  precision: "day" | "week" | "month";
  label: string;
  standing: Standing;
  claimIds: string[];
  storyId: string;
  storyTitle: string;
}

export interface HomeView {
  now: number;
  // The lead and the stories beside it.
  top: StoryCard[];
  // Further stories, told by headline only.
  more: StoryCard[];
  feed: FeedGroup[];
  upcoming: UpcomingItem[];
}

export interface TrackRecord {
  total: number;
  counts: Record<Standing, number>;
  examples: Record<Standing, string[]>;
}

export interface EntityView extends EntityChip {
  qid: string | null;
  description: string | null;
  wikidataDescription: string | null;
  coords: [number, number] | null;
  profile: SentenceView[];
  stories: { id: string; title: string; role: string; updatedAt: number }[];
  relations: RelationView[];
  timeline: (TimelineEntry & { storyId: string; storyTitle: string })[];
  trackRecord: TrackRecord | null;
  network: Extract<BlockView, { kind: "actors" }>;
}

export type Peek =
  | {
      type: "entity";
      entity: EntityChip;
      line: string | null;
      stories: number;
      relations: RelationView[];
    }
  | { type: "story"; card: StoryCard }
  | { type: "event"; section: EventSection; storyTitle: string }
  | { type: "claim"; claim: ClaimView };

export interface GraphView {
  center: string;
  nodes: (EntityChip & { degree: number })[];
  edges: RelationView[];
}

export interface SearchHit {
  ref: Ref;
  title: string;
  subtitle: string;
}
