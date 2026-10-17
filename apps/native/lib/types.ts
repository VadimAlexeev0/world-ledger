import type { InferClientOutputs } from "@orpc/client";
import type { AppRouterClient } from "@world-ledger/api/routers/index";

type Ledger = InferClientOutputs<AppRouterClient["ledger"]>;

export type StreamItem = Ledger["stream"]["items"][number];
export type EventCardData = StreamItem["event"];
export type EventPage = Ledger["event"];
export type ClaimPage = Ledger["claim"];
export type Assertion = EventPage["assertions"][number];
export type Assessment = ClaimPage["assessments"][number];
export type Thesis = Ledger["theses"]["items"][number];
export type Topic = Ledger["topics"][number];
export type Marker = EventPage["markers"][number];
