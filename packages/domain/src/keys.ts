const DIACRITICS = /\p{M}+/gu;
const NON_WORD = /[^\p{L}\p{N}]+/gu;

// Identity key for names and aliases: case-, accent- and punctuation-insensitive.
export const nameKey = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(DIACRITICS, "")
    .toLowerCase()
    .replace(NON_WORD, " ")
    .trim();

const POSSESSIVE = /['’]s\b/gu;
// The dots of an acronym: "U.S." is "US".
const ACRONYM_DOT = /(?<=(?:^|[^\p{L}])(?:\p{Lu}\.)*\p{Lu})\./gu;
// Words a name carries or drops without naming something else: "the", "of" in "Ministry of
// Defence", and "party": "Yashar party" and "Yashar" were kept as two entities (owner, 9 Dec 2026).
const FILLER = new Set(["the", "of", "party"]);
// British and American spellings of one word.
const SPELLINGS: Record<string, string> = {
  defence: "defense",
  organisation: "organization",
  centre: "center",
  programme: "program",
};

/**
 * Identity key for entity names and aliases: also insensitive to possessives, filler words, word
 * order and spelling, since reports name one body "Russian Defence Ministry" and "Russian
 * Ministry of Defense" in the same hour.
 */
export const identityKey = (name: string): string =>
  nameKey(name.replace(POSSESSIVE, "").replace(ACRONYM_DOT, ""))
    .split(" ")
    .filter((word) => word && !FILLER.has(word))
    .map((word) => SPELLINGS[word] ?? word)
    .toSorted()
    .join(" ");

export const slugify = (name: string): string =>
  nameKey(name).replaceAll(" ", "-");
