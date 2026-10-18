import type {
  EventCardData,
  EventUpdateKind,
  StreamItem,
  TrustLabel,
} from "./api-types";
import { dayKey } from "./format";
import { trustLabelOrder } from "./labels";

export interface StreamUpdate {
  id: string;
  kind: EventUpdateKind;
  headline: string;
  createdAt: Date;
}

/** One event's material updates within a day, shown as a single stream entry. */
export interface StreamEntry {
  event: EventCardData;
  latestAt: Date;
  created: boolean;
  developments: StreamUpdate[];
  labelChanges: StreamUpdate[];
}

export interface StreamDay {
  key: string;
  date: Date;
  entries: StreamEntry[];
}

/**
 * Groups the stream by day, and within a day collapses an event's updates into one entry at the
 * position of its newest update, so a story told in several updates reads once.
 */
export const groupStream = (items: StreamItem[]): StreamDay[] => {
  const days: StreamDay[] = [];
  const entries = new Map<string, StreamEntry>();
  for (const { update, event } of items) {
    const key = dayKey(update.createdAt);
    let day = days.at(-1);
    if (day?.key !== key) {
      day = { key, date: update.createdAt, entries: [] };
      days.push(day);
    }
    const entryKey = `${key}|${event.id}`;
    let entry = entries.get(entryKey);
    if (!entry) {
      entry = {
        event,
        latestAt: update.createdAt,
        created: false,
        developments: [],
        labelChanges: [],
      };
      entries.set(entryKey, entry);
      day.entries.push(entry);
    }
    entry.created ||= update.kind === "created";
    (update.kind === "assessment"
      ? entry.labelChanges
      : entry.developments
    ).push(update);
  }
  return days;
};

const LABEL_CHANGE = /^Now (?<label>\w+): (?<text>.+)$/su;

/** "Now corroborated: X" as the new label and the claim it concerns. */
export const parseLabelChange = (
  headline: string
): { label: TrustLabel | null; text: string } => {
  const groups = LABEL_CHANGE.exec(headline)?.groups;
  const label = trustLabelOrder.find((l) => l === groups?.label) ?? null;
  return label && groups?.text
    ? { label, text: groups.text }
    : { label: null, text: headline };
};
