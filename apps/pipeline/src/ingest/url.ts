const TRACKING_PARAMS =
  /^(?:utm_|fbclid$|gclid$|ocid$|cmpid$|at_|ns_|ito$|ref$|rss$|traffic_source$)/iu;

// Media pages carry a player and a caption, not the full body text the ledger needs (D15).
const MEDIA_SEGMENT =
  /^(?:videos?|photos?|gallery|galleries|podcasts?|audio|live-tv|tv-shows)$/iu;

// Sections outside the ledger's scope (sport, entertainment, lifestyle, culture, opinion), in
// the feeds' languages. Dropping them at discovery is free; the scope check catches what slips through.
const OFF_SCOPE_SEGMENT =
  /^(?:sports?|football|soccer|cricket|tennis|golf|rugby|formula-?1|olympics|entertainment|celebrit(?:y|ies)|showbiz|lifestyle|life-?style|life-and-style|travel|food|recipes|fashion|style|beauty|wellness|horoscopes?|astrology|movies|film|music|books|arts|culture|games|gaming|puzzles|crosswords?|shopping|deals|opinions?|editorials?|comment|commentisfree|columns?|columnists|letters|blogs|opinionista|deportes?|cultura|estilo|gastronomia|opiniao|esportes?|ilustrada|colunas|kultur|stil|meinung|reise|spor|sporarena|kelebek|yazarlar|seyahat)$/iu;

// A query that is a path of its own (MEA's "?dtl/41886/…") is no list of parameters: rewriting it
// would escape its slashes and append "=", and the page would not be found.
const BARE_QUERY = /^\?[^=&]*$/u;

/** Normalizes an article URL so the same article from one feed always fingerprints identically. */
export const canonicalizeUrl = (raw: string): string => {
  const url = new URL(raw.trim());
  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  if (BARE_QUERY.test(url.search)) {
    return url.toString();
  }
  // oxlint-disable-next-line unicorn/no-useless-spread -- copy keys first: deleting while iterating the live iterator skips entries
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(key)) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  // The path stays as published: without its trailing slash Al-Masirah answers 404 and Politico
  // Europe serves a list of related stories.
  return url.toString();
};

/** Pages discovery drops: media players and sections outside the ledger's scope. */
export const isSkippedPage = (url: string): boolean =>
  new URL(url).pathname
    .split("/")
    .some(
      (segment) =>
        MEDIA_SEGMENT.test(segment) || OFF_SCOPE_SEGMENT.test(segment)
    );

export const sha256 = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text)
  );
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
};
