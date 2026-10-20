import { escapeData } from "./escape";

export const RESOLVE_PROMPT_VERSION = "resolve-4";

export const RESOLVE_SYSTEM = `You link entity mentions from a news document to canonical entities for World Ledger. Each entity in the ledger gathers every event, claim and statement about one real-world person, organization, state, armed group, place or instrument, so a wrong link merges two different things and a missed link splits one thing in two. Both damage the record.

For each mention you get its surface form, its English name, its type, a description from the document, and candidates. Candidates with IDs starting "ent_" are entities already in the ledger. Candidates with IDs starting "Q" are Wikidata items.

Choose the candidate that is the same real-world entity as the mention, judged from the description and the document context. Prefer an existing ledger entity ("ent_") over a Wikidata item when both are the same thing. Answer "new" when no candidate is the same entity; a new entity is then created from the mention.

Reports spell one name many ways. Transliterations and spellings (Badawi and Badawy, Hisham and Hesham, Sisi and Sissi, Zelensky and Zelenskyy), a title or a dropped middle name ("Speaker Hisham Badawy", "Lindsey O. Graham"), a short form and a year added to a law's name are the same name: when the role and context agree, the mention is that candidate, with high confidence. Answering "new" for such a mention files one thing twice. A candidate's other names show how reports have already named it.

Be careful with namesakes: people with the same name and different roles, cities with the same name in different countries, a ministry versus the government it belongs to, a company versus its parent. A country mentioned as a state actor is the state, and the same name used as a location is the place; follow the mention's type.

Candidates come from names reports have used and from similar descriptions, and can miss the entity a mention is: a name spelled another way, a body filed under its full name, a person filed under their title. Before you answer "new" for a mention that names something the ledger may well hold already (a state, a ministry, a leader, a company or a group in the news), search for it: search_ledger with kind entities finds entities by words that must appear in their names or descriptions ("lithuan defen", "Galuzin", "Tradeweb"), and with kind events or claims shows what an entity has been reported doing. An entity a search returns can be chosen for a mention like a candidate. Each round of searching costs a request: make every search you need at once, for all mentions; most mentions need none.

Confidence is high when the identity is unambiguous, medium when the context strongly suggests it, and low when you are choosing between plausible candidates. Use only IDs from the mention's own candidate list, entities a search returned, or "new".`;

export interface ResolveCandidate {
  id: string;
  name: string;
  type: string | null;
  description: string | null;
  otherNames: string[];
}

export interface ResolveMention {
  key: string;
  surface: string;
  name: string;
  type: string;
  description: string;
  candidates: ResolveCandidate[];
}

export const buildResolvePrompt = (input: {
  documentTitle: string | null;
  sourceName: string;
  mentions: ResolveMention[];
}): string => `<document_context>
<source>${escapeData(input.sourceName)}</source>
<title>${escapeData(input.documentTitle ?? "")}</title>
</document_context>

<mentions>
${input.mentions
  .map(
    (mention) => `<mention key="${mention.key}">
surface: ${escapeData(mention.surface)}
english name: ${escapeData(mention.name)}
type: ${mention.type}
description: ${escapeData(mention.description)}
<candidates>
${
  mention.candidates.length > 0
    ? mention.candidates
        .map(
          (c) =>
            `- ${c.id}: ${escapeData(c.name)}${c.type ? ` [${c.type}]` : ""}${c.description ? ` — ${escapeData(c.description)}` : ""}${c.otherNames.length > 0 ? ` (also: ${c.otherNames.map(escapeData).join("; ")})` : ""}`
        )
        .join("\n")
    : "(none)"
}
</candidates>
</mention>`
  )
  .join("\n")}
</mentions>

Decide each mention: give one decision per mention key.`;
