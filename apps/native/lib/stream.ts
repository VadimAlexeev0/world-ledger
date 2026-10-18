import { dayKey } from "@/lib/format";
import { isTrustLabel } from "@/lib/labels";
import type { TrustLabel } from "@/lib/labels";
import type { EventCardData, StreamItem } from "@/lib/types";

type StreamUpdate = StreamItem["update"];

/** One event's material updates within a day, shown as a single stream entry. */
export interface StreamEntry {
  key: string;
  event: EventCardData;
  latestAt: Date;
  created: boolean;
  developments: StreamUpdate[];
  labelChanges: StreamUpdate[];
}

export interface StreamDay {
  key: string;
  date: Date;
  data: StreamEntry[];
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
      day = { key, date: update.createdAt, data: [] };
      days.push(day);
    }
    const entryKey = `${key}|${event.id}`;
    let entry = entries.get(entryKey);
    if (!entry) {
      entry = {
        key: entryKey,
        event,
        latestAt: update.createdAt,
        created: false,
        developments: [],
        labelChanges: [],
      };
      entries.set(entryKey, entry);
      day.data.push(entry);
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
  const label =
    groups?.label && isTrustLabel(groups.label) ? groups.label : null;
  return label && groups?.text
    ? { label, text: groups.text }
    : { label: null, text: headline };
};
