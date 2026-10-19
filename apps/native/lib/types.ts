import type { InferClientOutputs } from "@orpc/client";
import type { AppRouterClient } from "@world-ledger/api/routers/index";

type Ledger = InferClientOutputs<AppRouterClient["ledger"]>;

export type StreamItem = Ledger["stream"]["items"][number];
export type EventCardData = StreamItem["event"];
export type BriefingItem = Ledger["briefing"][number];
export type EventPage = Ledger["event"];
export type ClaimRow = EventPage["claims"][number];
export type ClaimQuantity = NonNullable<ClaimRow["quantity"]>;
export type Relation = EventPage["relations"][number];
export type EventLink = EventPage["links"][number];
export type Report = EventPage["reports"][number];
export type ClaimPage = Ledger["claim"];
export type TopicPage = Ledger["topic"];
export type TopicLink = TopicPage["links"][number];
export type Assertion = EventPage["assertions"][number];
export type Assessment = ClaimPage["assessments"][number];
export type Thesis = Ledger["theses"]["items"][number];
export type Topic = Ledger["topics"][number];
export type Marker = EventPage["markers"][number];

export type Stance = Assertion["stance"];
export type SourceKind = Report["kind"];
export type Modality = ClaimRow["modality"];
export type RelationKind = Relation["kind"];
export type EventLinkType = EventLink["type"];
export type UpdateKind = StreamItem["update"]["kind"];
export type MarkerKind = Marker["kind"];
export type EntityRole = EventPage["entities"][number]["role"];
export type EntityType = EventPage["entities"][number]["type"];
export type ThesisRelation = ClaimPage["theses"][number]["relation"];
