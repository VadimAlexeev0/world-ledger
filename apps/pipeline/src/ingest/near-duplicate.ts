import type { Database } from "@world-ledger/db";
import { document, documentSketch } from "@world-ledger/db/schema/ingest";
import { and, eq, gte, lt, ne } from "drizzle-orm";

// A republication from the same outlet (a re-slugged URL, a section copy, a site-wide re-post)
// says nothing new and would pay for every stage again. On bodies captured in October 2026,
// 8-character shingles separate copies (Jaccard >= 0.85) from real updates such as LEAD rewrites
// and rolling live pages (<= 0.82). Cross-source wire copies are kept: the speaker clamp already
// counts them as one voice, and their framing is the outlet's own.
const SHINGLE = 8;
const HASHES = 64;
const WINDOW_MS = 72 * 60 * 60 * 1000;
// Cheap signature estimate that makes a document worth an exact comparison.
const CANDIDATE_JACCARD = 0.6;
const MAX_CANDIDATES = 3;
// Share of the new text already present in the earlier one: anything less may carry news.
const COPY_CONTAINMENT = 0.95;

// Below this, a different headline over the same body means the body is page furniture, unless
// the body is longer than furniture runs (paywall offers and newsletter forms are under 1,100
// characters): the outlet re-titled its story (The National, 8,465 characters, 2026-10-19).
const SAME_TITLE = 0.5;
const FURNITURE_MAX_CHARS = 2000;

const WHITESPACE = /\s+/gu;
const WORD = /[\p{L}\p{N}]+/gu;
const FNV_OFFSET = 0x81_1c_9d_c5;
const FNV_PRIME = 0x01_00_01_93;

export const shingles = (text: string): Set<string> => {
  const normal = text.toLowerCase().replaceAll(WHITESPACE, " ").trim();
  const set = new Set<string>();
  for (let i = 0; i + SHINGLE <= normal.length; i += 1) {
    set.add(normal.slice(i, i + SHINGLE));
  }
  if (set.size === 0 && normal.length > 0) {
    set.add(normal);
  }
  return set;
};

/* oxlint-disable no-bitwise -- 32-bit hashing */
const fnv1a = (value: string): number => {
  let hash = FNV_OFFSET;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.codePointAt(i) ?? 0;
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
};

// Murmur3 finaliser over the shingle hash and a per-function seed: one cheap hash family.
const mix = (hash: number, seed: number): number => {
  let h = (hash ^ seed) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85_eb_ca_6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2_b2_ae_35);
  return (h ^ (h >>> 16)) >>> 0;
};

/* oxlint-enable no-bitwise */

const SEEDS = Array.from({ length: HASHES }, (_, i) =>
  mix(i + 1, 0x9e_37_79_b9)
);

export const signature = (set: Set<string>): Uint32Array => {
  const minima = new Uint32Array(HASHES).fill(0xff_ff_ff_ff);
  for (const shingle of set) {
    const hash = fnv1a(shingle);
    for (let i = 0; i < HASHES; i += 1) {
      const value = mix(hash, SEEDS[i] ?? 0);
      if (value < (minima[i] ?? 0)) {
        minima[i] = value;
      }
    }
  }
  return minima;
};

export const estimateJaccard = (a: Uint32Array, b: Uint32Array): number => {
  let same = 0;
  for (let i = 0; i < HASHES; i += 1) {
    if (a[i] === b[i]) {
      same += 1;
    }
  }
  return same / HASHES;
};

/** Share of `next`'s shingles already present in `earlier`. */
export const containment = (next: Set<string>, earlier: Set<string>) => {
  if (next.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const shingle of next) {
    if (earlier.has(shingle)) {
      shared += 1;
    }
  }
  return shared / next.size;
};

const titleWords = (title: string | null) =>
  new Set((title ?? "").toLowerCase().match(WORD));

/** Word Jaccard of two headlines; outlets often re-title a re-post slightly. */
export const titleSimilarity = (a: string | null, b: string | null) => {
  const x = titleWords(a);
  const y = titleWords(b);
  const union = new Set([...x, ...y]).size;
  if (union === 0) {
    return 1;
  }
  return [...x].filter((w) => y.has(w)).length / union;
};

/** Whether a body found again is the story re-posted or page furniture that stories share. */
export const matchKind = (
  title: string | null,
  earlierTitle: string | null,
  chars: number
): SameSourceMatch["kind"] =>
  titleSimilarity(title, earlierTitle) >= SAME_TITLE ||
  chars > FURNITURE_MAX_CHARS
    ? "copy"
    : "boilerplate";

const encode = (minima: Uint32Array): string =>
  btoa(String.fromCodePoint(...new Uint8Array(minima.buffer)));

const decode = (value: string): Uint32Array =>
  new Uint32Array(
    Uint8Array.from(atob(value), (c) => c.codePointAt(0) ?? 0).buffer
  );

interface NearDuplicateInput {
  documentId: string;
  sourceId: string;
  title: string | null;
  text: string;
  loadBody: (documentId: string) => Promise<string | null>;
}

export interface SameSourceMatch {
  documentId: string;
  // copy: the outlet re-posted the story. boilerplate: other stories share this body, so the
  // extractor captured page furniture (a video stub, a paywall notice) instead of the article.
  kind: "copy" | "boilerplate";
}

/**
 * Finds an earlier same-source document whose body already holds this text, or records the
 * text's sketch so later copies can find it.
 */
export const findSameSourceMatch = async (
  db: Database,
  { documentId, sourceId, title, text, loadBody }: NearDuplicateInput
): Promise<SameSourceMatch | null> => {
  const set = shingles(text);
  const own = signature(set);
  const recent = await db
    .select({
      documentId: documentSketch.documentId,
      signature: documentSketch.signature,
      title: document.title,
    })
    .from(documentSketch)
    .innerJoin(document, eq(document.id, documentSketch.documentId))
    .where(
      and(
        eq(documentSketch.sourceId, sourceId),
        gte(documentSketch.createdAt, new Date(Date.now() - WINDOW_MS)),
        ne(documentSketch.documentId, documentId)
      )
    );
  const candidates = recent
    .map((row) => ({
      id: row.documentId,
      title: row.title,
      estimate: estimateJaccard(own, decode(row.signature)),
    }))
    .filter((c) => c.estimate >= CANDIDATE_JACCARD)
    .toSorted((a, b) => b.estimate - a.estimate)
    .slice(0, MAX_CANDIDATES);
  for (const candidate of candidates) {
    // oxlint-disable-next-line no-await-in-loop -- at most a few, usually none
    const earlier = await loadBody(candidate.id);
    if (earlier && containment(set, shingles(earlier)) >= COPY_CONTAINMENT) {
      return {
        documentId: candidate.id,
        kind: matchKind(title, candidate.title, text.length),
      };
    }
  }
  await db
    .insert(documentSketch)
    .values({ documentId, sourceId, signature: encode(own) })
    .onConflictDoNothing();
  return null;
};

export const pruneSketches = (db: Database) =>
  db
    .delete(documentSketch)
    .where(lt(documentSketch.createdAt, new Date(Date.now() - WINDOW_MS)));
