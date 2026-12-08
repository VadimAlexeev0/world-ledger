import type {
  ReaderDocument,
  RosterEntity,
} from "@world-ledger/agents/reader/ports";
import type { Database } from "@world-ledger/db";
import { identityKey } from "@world-ledger/domain/keys";
import type { EntityType } from "@world-ledger/domain/vocabulary";
import { sql } from "drizzle-orm";

import { inList } from "./statements";

// The roster: entities the ledger knows whose names occur in a document, so the reader can use
// their IDs from the start. Names are found as phrases of capitalised words (or words of scripts
// without case) and looked up by identity key among every entity's aliases.

const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}'’.-]*/gu;
const CASED = /[\p{Lu}\p{Ll}]/u;
const UPPER = /\p{Lu}/u;
const BETWEEN = /^[\s-]*$/u;
// A short capitalised word before a dot is an abbreviation (St., Gen., Mr.), not a sentence end.
const ABBREVIATION = /^\p{Lu}\p{L}{0,2}$/u;
const TRAILING_DOT = /(?<![.\p{Lu}])\.$/u;
// Words that join a name's parts: "Ministry of Defence", "Bosnia and Herzegovina", "bin Salman".
const JOINERS = new Set([
  "of",
  "the",
  "and",
  "for",
  "on",
  "de",
  "del",
  "la",
  "le",
  "al",
  "el",
  "bin",
  "ibn",
  "von",
  "van",
  "der",
  "du",
  "da",
]);
const MAX_NAME_WORDS = 6;
const MAX_KEYS = 4000;
const MAX_ROSTER = 80;

interface Word {
  text: string;
  start: number;
  end: number;
}

const nameLike = (word: string): boolean =>
  UPPER.test(word) || !CASED.test(word);

/** Runs of name-like words, joined only by spaces or hyphens and joiner words. */
const runs = (text: string): Word[][] => {
  const found: Word[][] = [];
  let run: Word[] = [];
  let last: Word | null = null;
  const close = () => {
    while (run.length > 0 && !nameLike(run.at(-1)?.text ?? "")) {
      run.pop();
    }
    if (run.length > 0) {
      found.push(run);
    }
    run = [];
  };
  for (const match of text.matchAll(WORD)) {
    const word = {
      text: match[0].replace(TRAILING_DOT, ""),
      start: match.index,
      end: match.index + match[0].length,
    };
    const joined =
      last !== null && BETWEEN.test(text.slice(last.end, word.start));
    if (!joined) {
      close();
    }
    if (
      nameLike(word.text) ||
      (run.length > 0 && JOINERS.has(word.text.toLowerCase()))
    ) {
      run.push(word);
    } else {
      close();
    }
    last = word;
    const endsSentence =
      match[0].endsWith(".") &&
      !word.text.endsWith(".") &&
      !ABBREVIATION.test(word.text);
    if (endsSentence) {
      close();
      last = null;
    }
  }
  close();
  return found;
};

/** Every phrase that could be a name, by identity key, with the first wording seen. */
export const namePhrases = (text: string): Map<string, string> => {
  const phrases = new Map<string, string>();
  for (const run of runs(text)) {
    for (let i = 0; i < run.length; i += 1) {
      for (let j = i; j < Math.min(run.length, i + MAX_NAME_WORDS); j += 1) {
        const first = run[i];
        const end = run[j];
        if (!(first && end && nameLike(first.text) && nameLike(end.text))) {
          continue;
        }
        const phrase = text
          .slice(first.start, end.end)
          .replace(TRAILING_DOT, "");
        const key = identityKey(phrase);
        if (key && !phrases.has(key) && phrases.size < MAX_KEYS) {
          phrases.set(key, phrase);
        }
      }
    }
  }
  return phrases;
};

interface AliasRow {
  key: string;
  id: string;
  name: string;
  type: EntityType;
  description: string | null;
  qid: string | null;
}

/** Entities known by any of these identity keys, live ones only. */
export const entitiesByKeys = (
  db: Database,
  keys: string[]
): Promise<AliasRow[]> =>
  keys.length === 0
    ? Promise.resolve([])
    : db.all<AliasRow>(sql`
        select a.alias_key as key, e.id, e.name, e.type, e.description, e.qid
        from entity_alias a join entity e on e.id = a.entity_id
        where a.alias_key in ${inList(keys)}
          and e.merged_into is null and e.visibility != 'deleted'`);

export const roster = async (
  db: Database,
  doc: ReaderDocument
): Promise<RosterEntity[]> => {
  const text = `${doc.title ?? ""}\n${doc.body}`;
  const phrases = namePhrases(text);
  const rows = await entitiesByKeys(db, [...phrases.keys()]);
  const byId = new Map<string, RosterEntity & { at: number }>();
  for (const row of rows) {
    const phrase = phrases.get(row.key) ?? row.key;
    const entry = byId.get(row.id) ?? {
      id: row.id,
      name: row.name,
      type: row.type,
      description: row.description,
      matched: [],
      at: text.indexOf(phrase),
    };
    entry.matched.push(phrase);
    byId.set(row.id, entry);
  }
  return [...byId.values()]
    .toSorted((a, b) => a.at - b.at)
    .slice(0, MAX_ROSTER)
    .map(({ at: _at, ...entity }) => entity);
};
