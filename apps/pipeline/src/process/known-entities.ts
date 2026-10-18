import { chunk } from "@world-ledger/db/limits";
import { entity, entityAlias } from "@world-ledger/db/schema/ledger";
import { identityKey } from "@world-ledger/ledger/keys";
import type { KnownEntity } from "@world-ledger/llm/prompts/extract";
import { eq, inArray } from "drizzle-orm";

import type { Services } from "../services";

// Enough for the actors of a busy report; each costs about 30 input tokens.
const MAX_KNOWN = 40;
// The document's most frequent names are looked up, in a handful of statements.
const MAX_KEYS = 360;
const MAX_SPAN_WORDS = 5;
const MIN_TAIL_CHARS = 4;
const DESCRIPTION_CHARS = 100;

const WORD_SPLIT = /[^\p{L}\p{N}'’.-]+/u;
const POSSESSIVE = /['’]s$/u;
// Words that join the parts of a name ("Ministry of Defence", "Mohammed bin Salman").
const CONNECTORS = new Set([
  "of",
  "the",
  "and",
  "for",
  "al",
  "bin",
  "de",
  "la",
]);
// Capitalized only because they open a sentence.
const STARTERS = new Set([
  ...CONNECTORS,
  "a",
  "an",
  "in",
  "on",
  "at",
  "but",
  "or",
  "it",
  "he",
  "she",
  "they",
  "we",
  "this",
  "that",
  "as",
  "by",
  "from",
  "with",
  "after",
  "before",
  "when",
  "while",
  "if",
]);

// A word that may be part of a name: capitalized, or in a script without letter case.
const isNameWord = (word: string) => {
  const first = word.at(0) ?? "";
  return first !== first.toLowerCase() || first === first.toUpperCase();
};

/** Runs of name words in the text, and every span inside them, counted. */
export const nameSpans = (text: string): Map<string, number> => {
  const counts = new Map<string, number>();
  const words = text
    .split(WORD_SPLIT)
    .map((word) => word.replace(POSSESSIVE, ""))
    .filter(Boolean);
  let run: string[] = [];
  const count = (span: string[]) => {
    const key = identityKey(span.join(" "));
    if (key && !(span.length === 1 && STARTERS.has(key))) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  };
  // A name can end in a lowercase word ("the Saudi-led coalition", "Egypt's parliament").
  const flush = (next?: string) => {
    const tail = next?.toLowerCase() ?? "";
    if (
      run.length > 0 &&
      tail.length >= MIN_TAIL_CHARS &&
      !STARTERS.has(tail)
    ) {
      for (
        let start = Math.max(0, run.length - MAX_SPAN_WORDS + 1);
        start < run.length;
        start += 1
      ) {
        if (!CONNECTORS.has(run[start]?.toLowerCase() ?? "")) {
          count([...run.slice(start), next ?? ""]);
        }
      }
    }
    for (let start = 0; start < run.length; start += 1) {
      for (
        let end = start + 1;
        end <= Math.min(run.length, start + MAX_SPAN_WORDS);
        end += 1
      ) {
        const span = run.slice(start, end);
        const edges = [span[0], span.at(-1)].map((w) => w?.toLowerCase() ?? "");
        if (!edges.some((w) => CONNECTORS.has(w))) {
          count(span);
        }
      }
    }
    run = [];
  };
  for (const word of words) {
    const joins = run.length > 0 && CONNECTORS.has(word.toLowerCase());
    if (isNameWord(word) || joins) {
      run.push(word);
    } else {
      flush(word);
    }
  }
  flush();
  return counts;
};

/**
 * The ledger's entities a document names, for the extractor to file its mentions under (§6.3):
 * the model that reads the whole report decides identity, and reuses the ledger's name and type.
 */
export const findKnownEntities = async (
  { db }: Services,
  text: string
): Promise<KnownEntity[]> => {
  const counts = nameSpans(text);
  const keys = [...counts]
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, MAX_KEYS)
    .map(([key]) => key);
  const batches = await Promise.all(
    chunk(keys).map((part) =>
      db
        .select({
          aliasKey: entityAlias.aliasKey,
          id: entity.id,
          name: entity.name,
          type: entity.type,
          description: entity.description,
        })
        .from(entityAlias)
        .innerJoin(entity, eq(entity.id, entityAlias.entityId))
        .where(inArray(entityAlias.aliasKey, part))
    )
  );
  const known = new Map<string, KnownEntity & { weight: number }>();
  for (const { aliasKey, ...row } of batches.flat()) {
    const weight =
      (known.get(row.id)?.weight ?? 0) + (counts.get(aliasKey) ?? 0);
    known.set(row.id, {
      ...row,
      description: row.description?.slice(0, DESCRIPTION_CHARS) ?? null,
      weight,
    });
  }
  return [...known.values()]
    .toSorted((a, b) => b.weight - a.weight)
    .slice(0, MAX_KNOWN)
    .map(({ weight: _weight, ...rest }) => rest);
};
