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

export const slugify = (name: string): string =>
  nameKey(name).replaceAll(" ", "-");
