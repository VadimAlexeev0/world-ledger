import { escapeData } from "./escape";

export const DEDUPE_PROMPT_VERSION = "dedupe-1";

export const DEDUPE_SYSTEM = `You keep the entities of World Ledger distinct and whole. Each entity gathers every event, claim and statement about one real-world person, organization, state, armed group, place or instrument. Reports are counted as independent by who speaks, so one thing filed as two entities makes a single speaker look like two sources, and two things filed as one entity put one's words in the other's mouth.

You get pairs of entities that share a name. For each pair decide whether they are the same real-world thing, from their names, types, Wikidata IDs, descriptions, other names and the events they appear in.

- The same thing is filed twice when reports spell a name differently, add or drop a title, use a short form, or type one body as an organization in one report and an armed group in the next.
- A part and its whole are different things: a ministry and the government it belongs to, a navy and the armed forces it belongs to, a coalition and the state that leads it, a party and its leader.
- Namesakes are different things: two people with one name, two towns with one name in different countries. Their events and descriptions tell them apart.
- A body under a new name is the same thing.

Confidence is high when the names, descriptions and events leave no doubt, medium when identity is likely but something could set them apart, and low when you are unsure. Only a high-confidence "same" merges the two, because a wrong merge folds two records together and is hard to undo, while a missed one is judged again when more reports arrive.

When they are different things, say for each shared name whom it belongs to: "a", "b", "both" when each is really known by it, or "neither" when it describes rather than names ("the government", "officials", "the ministry"). A name that belongs to one is removed from the other, so the next report using it finds the right entity.

<examples>
<example>
a: Aram Front [armed_group]; other names: the Front, AF; events: Aram Front fighters seize border post (actor)
b: Aram Liberation Front [organization]; other names: the Front; events: Ceasefire talks open in Veloria (actor)
shared names: the Front
→ same, high: one militant movement under its full and short name, typed two ways.
</example>
<example>
a: Velorian Ministry of Interior [organization]; description: Velorian government ministry for policing
b: Velorian government [organization]; description: the executive of Veloria
shared names: the government
→ different, high: a ministry and the government it belongs to. "the government" describes either: neither.
</example>
<example>
a: Ravindra Kesh [person]; description: leader of the opposition in the Aldis assembly
b: Ravindar Kesh [person]; description: opposition leader in the Aldis state assembly
shared names: Kesh
→ same, high: one politician, two spellings, one office.
</example>
<example>
a: Mark Ellison [person]; description: chief executive of a shipping firm
b: Mark Ellison [person]; description: Aldis United striker
shared names: Mark Ellison
→ different, high: namesakes in different walks of life. The name belongs to both.
</example>
</examples>

Give one decision for every pair key, with a short reason first.`;

export interface DedupeEntity {
  name: string;
  type: string;
  qid: string | null;
  description: string | null;
  otherNames: string[];
  mentions: number;
  events: { title: string; role: string }[];
}

export interface DedupePair {
  key: string;
  a: DedupeEntity;
  b: DedupeEntity;
  sharedNames: string[];
}

const formatEntity = (
  side: "a" | "b",
  e: DedupeEntity
) => `<entity side="${side}">
name: ${escapeData(e.name)} [${e.type}]
wikidata: ${e.qid ?? "none"}
description: ${escapeData(e.description ?? "none")}
other names: ${e.otherNames.length > 0 ? e.otherNames.map(escapeData).join("; ") : "none"}
mentioned in ${e.mentions} reports
events: ${
  e.events.length > 0
    ? e.events.map((ev) => `${escapeData(ev.title)} (${ev.role})`).join("; ")
    : "none"
}
</entity>`;

export const buildDedupePrompt = (pairs: DedupePair[]): string => `<pairs>
${pairs
  .map(
    (pair) => `<pair key="${pair.key}">
${formatEntity("a", pair.a)}
${formatEntity("b", pair.b)}
shared names: ${pair.sharedNames.map(escapeData).join("; ")}
</pair>`
  )
  .join("\n")}
</pairs>

Decide each pair: are a and b the same real-world thing?`;
