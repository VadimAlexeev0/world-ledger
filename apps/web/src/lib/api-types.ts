import type { InferClientInputs, InferClientOutputs } from "@orpc/client";
import type { AppRouterClient } from "@world-ledger/api/routers/index";

type Outputs = InferClientOutputs<AppRouterClient>;
type Inputs = InferClientInputs<AppRouterClient>;

export type StreamItem = Outputs["ledger"]["stream"]["items"][number];
export type EventCardData = StreamItem["event"];
export type EventDetail = Outputs["ledger"]["event"];
export type ClaimRow = EventDetail["claims"][number];
export type ClaimQuantity = NonNullable<ClaimRow["quantity"]>;
export type AssertionRow = EventDetail["assertions"][number];
export type ClaimRelationRow = EventDetail["relations"][number];
export type MarkerRow = EventDetail["markers"][number];
export type ClaimDetail = Outputs["ledger"]["claim"];
export type AssessmentRow = ClaimDetail["assessments"][number];
export type ThesisDetail = Outputs["ledger"]["thesis"];
export type EntityDetail = Outputs["ledger"]["entity"];
export type SearchResults = Outputs["ledger"]["search"];
export type BriefingItem = Outputs["ledger"]["briefing"][number];
export type ReportRow = EventDetail["reports"][number];
export type TopicDetail = Outputs["ledger"]["topic"];
export type TopicLink = TopicDetail["links"][number];
export type PipelineStatus = NonNullable<
  Outputs["admin"]["overview"]["processing"]
>;
export type SourceStats = Outputs["admin"]["sources"]["list"];
export type SourceStatRow = SourceStats["sources"][number];
export type SourceWindow = SourceStatRow["day"];
export type VersionList = Outputs["admin"]["versions"]["list"];
export type VersionRow = VersionList["versions"][number];
export type LlmCallRow = Outputs["admin"]["calls"]["list"]["items"][number];
export type LlmAttempt = LlmCallRow["attempts"][number];
export type GatewayLog = NonNullable<Outputs["admin"]["calls"]["gatewayLog"]>;
export type CallOutcome = NonNullable<
  Inputs["admin"]["calls"]["list"]["outcome"]
>;
export type CostReport = Outputs["admin"]["cost"];
export type CostDay = CostReport["daily"][number];
export type Activity = Outputs["admin"]["activity"];
export type OpenRouterKey = NonNullable<Outputs["admin"]["openrouter"]>;
export type SkipKind = Outputs["admin"]["overview"]["skipped"][number]["kind"];

export type TrustLabel = NonNullable<ClaimRow["trustLabel"]>;
export type Stance = AssertionRow["stance"];
export type Modality = ClaimRow["modality"];
export type TimePrecision = EventCardData["timePrecision"];
export type EventLinkType = EventDetail["links"][number]["type"];
export type EntityRole = EventDetail["entities"][number]["role"];
export type ThesisRelation = ThesisDetail["evidence"][number]["relation"];

export type MarkerKind = NonNullable<
  Inputs["admin"]["markers"]["list"]["kind"]
>;
export type MarkerStatus = NonNullable<
  Inputs["admin"]["markers"]["list"]["status"]
>;
export type DocumentStatus = NonNullable<
  Inputs["admin"]["documents"]["list"]["status"]
>;
export type EvalStage = Inputs["admin"]["evals"]["run"]["stage"];
export type LabelStatus = Inputs["admin"]["evals"]["saveLabel"]["status"];
export type StreamFilters = Omit<Inputs["ledger"]["stream"], "cursor">;
export type EventUpdateKind = StreamItem["update"]["kind"];
export type CorrectionKind =
  Outputs["admin"]["corrections"]["list"]["items"][number]["kind"];
export type EntityType = EntityDetail["entity"]["type"];
export type SourceKind = ReportRow["kind"];
export type StageDefault = VersionList["stages"][number];
export type ModelProfile = VersionRow["models"];
export type ModelChoice = NonNullable<ModelProfile["all"]>;
export type ModelCatalog = Outputs["admin"]["versions"]["models"];
export type CatalogModel = ModelCatalog["models"][number];
export type ProbeResult = Outputs["admin"]["versions"]["probe"];
