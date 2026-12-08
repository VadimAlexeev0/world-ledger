import type { Database } from "@world-ledger/db";
import { SUPERSEDED_REASON } from "@world-ledger/db/reasons";
import { document } from "@world-ledger/db/schema/ingest";
import { and, eq, gte, inArray } from "drizzle-orm";

import { sourceTrims } from "./sources";

// A re-issued story's versions (sources.md §6): readers wait for the later one, and a later one
// skips the earlier ones still unread.

/** How long a versioned source's articles wait before a reader starts on them. */
export const VERSION_HOLD_MS = 2 * 60 * 60 * 1000;
// Re-issues arrive within hours; two days covers them and keeps the lookup small.
const VERSION_WINDOW_MS = 2 * 24 * 60 * 60 * 1000;

/** The sources whose addresses name a story's version. */
export const versionedSources = (): string[] =>
  Object.entries(sourceTrims).flatMap(([id, trim]) =>
    trim.versions ? [id] : []
  );

/** The story an address belongs to and its version, when the address names them. */
export const storyVersion = (
  pattern: RegExp,
  url: string
): { story: string; version: number } | null => {
  const groups = pattern.exec(url)?.groups;
  const story = groups?.story;
  const version = groups?.version;
  return story && version ? { story, version: Number(version) } : null;
};

/** Of a source's documents, those a later version of the same story supersedes. */
export const supersededIds = (
  pattern: RegExp,
  rows: readonly { id: string; url: string }[]
): string[] => {
  const latest = new Map<string, number>();
  const parsed = rows.map((row) => ({
    id: row.id,
    at: storyVersion(pattern, row.url),
  }));
  for (const { at } of parsed) {
    if (at) {
      latest.set(at.story, Math.max(latest.get(at.story) ?? 0, at.version));
    }
  }
  return parsed.flatMap(({ id, at }) =>
    at && at.version < (latest.get(at.story) ?? 0) ? [id] : []
  );
};

/** Skips a versioned source's unread documents that a later captured version supersedes. */
export const skipSupersededVersions = async (
  db: Database,
  sourceId: string,
  now = new Date()
): Promise<string[]> => {
  const pattern = sourceTrims[sourceId]?.versions;
  if (!pattern) {
    return [];
  }
  const recent = await db
    .select({ id: document.id, url: document.url, status: document.status })
    .from(document)
    .where(
      and(
        eq(document.sourceId, sourceId),
        gte(document.discoveredAt, new Date(now.getTime() - VERSION_WINDOW_MS))
      )
    );
  const unread = new Set(
    recent
      .filter((row) => row.status === "discovered" || row.status === "fetched")
      .map((row) => row.id)
  );
  const skipped = supersededIds(pattern, recent).filter((id) => unread.has(id));
  if (skipped.length > 0) {
    await db
      .update(document)
      .set({
        status: "skipped",
        failureReason: SUPERSEDED_REASON,
        updatedAt: now,
      })
      .where(
        and(
          inArray(document.id, skipped),
          inArray(document.status, ["discovered", "fetched"])
        )
      );
  }
  return skipped;
};

/** Whether a fetched document waits for the sweep, its source re-issuing stories (sources.md §6). */
export const isHeld = async (
  db: Database,
  documentId: string
): Promise<boolean> => {
  const held = versionedSources();
  if (held.length === 0) {
    return false;
  }
  const [row] = await db
    .select({ sourceId: document.sourceId })
    .from(document)
    .where(eq(document.id, documentId));
  return row !== undefined && held.includes(row.sourceId);
};
