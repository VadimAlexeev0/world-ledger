import { EMBEDDING_MODEL, embed, embedOne } from "./embed";

export interface VectorRecord {
  id: string;
  text: string;
  metadata: Record<string, string>;
}

export interface VectorMatch {
  id: string;
  score: number;
}

const MONTHS_PER_YEAR = 12;

export const dateBucket = (date: Date): string =>
  `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;

// Month buckets spanning a window, for Vectorize metadata filters.
export const dateBuckets = (from: Date, to: Date): string[] => {
  const buckets: string[] = [];
  let year = from.getUTCFullYear();
  let month = from.getUTCMonth();
  const endKey = to.getUTCFullYear() * MONTHS_PER_YEAR + to.getUTCMonth();
  while (year * MONTHS_PER_YEAR + month <= endKey) {
    buckets.push(`${year}-${String(month + 1).padStart(2, "0")}`);
    month += 1;
    if (month === MONTHS_PER_YEAR) {
      month = 0;
      year += 1;
    }
  }
  return buckets;
};

export const upsertVectors = async (
  ai: Ai,
  index: VectorizeIndex,
  records: VectorRecord[]
): Promise<void> => {
  if (records.length === 0) {
    return;
  }
  const vectors = await embed(
    ai,
    records.map((r) => r.text)
  );
  await index.upsert(
    records.map((record, i) => ({
      id: record.id,
      values: vectors[i] ?? [],
      metadata: { ...record.metadata, model: EMBEDDING_MODEL },
    }))
  );
};

export const queryVectors = async (
  ai: Ai,
  index: VectorizeIndex,
  text: string,
  options: { topK: number; filter?: VectorizeVectorMetadataFilter }
): Promise<VectorMatch[]> => {
  const vector = await embedOne(ai, text);
  const result = await index.query(vector, {
    topK: options.topK,
    filter: options.filter,
    returnMetadata: "none",
  });
  return result.matches.map((m) => ({ id: m.id, score: m.score }));
};
