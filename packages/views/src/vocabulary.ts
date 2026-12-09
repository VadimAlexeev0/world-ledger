// Names readers see for the ledger's own vocabulary, shared by web and native.

export const blocNames: Record<string, string> = {
  west: "West",
  russia: "Russia",
  china: "China",
  dprk: "North Korea",
  iran: "Iran",
  gulf: "Gulf",
  palestine: "Palestine",
  turkey: "Turkey",
  india: "India",
  pakistan: "Pakistan",
  asean: "Southeast Asia",
  africa: "Africa",
  latam: "Latin America",
  un: "United Nations",
};

// Blocs in the fixed reading order.
export const blocOrder = Object.keys(blocNames);

export const blocName = (bloc: string): string =>
  blocNames[bloc] ?? `${bloc.charAt(0).toUpperCase()}${bloc.slice(1)}`;

/** Blocs in the fixed reading order, unknown ones last. */
export const sortBlocs = (blocs: readonly string[]): string[] =>
  [...new Set(blocs)].toSorted((a, b) => {
    const ai = blocOrder.indexOf(a);
    const bi = blocOrder.indexOf(b);
    return (
      (ai === -1 ? blocOrder.length : ai) - (bi === -1 ? blocOrder.length : bi)
    );
  });

// An entity's part in a story, as its "In the news" rows say it: the ledger's role names are its own
// terms, and "target · 11m ago" read as a label, not a part (8 Dec, Israel's page). "Acting" read
// as a title on a politician's page ("Acting · 2h ago" under Gadi Eisenkot, 9 Dec).
const ROLE_WORDS: Record<string, string> = {
  actor: "Acts in it",
  target: "Targeted",
  location: "Where it happens",
  affected: "Affected",
  mentioned: "Mentioned",
};

export const roleWord = (role: string): string =>
  ROLE_WORDS[role] ?? role.replaceAll("_", " ");
