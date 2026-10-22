import type { ColumnConfig } from "./data";

// Words for the Playground tab: an edition's text as a reader reads it, and a column's
// configuration on one line (DESIGN.md §14.3).

// An entity link in an edition's text: [Name](ent_…).
const LINK = /\[(?<name>[^\]]+)\]\((?<id>[a-z]+_[a-z0-9]+)\)/gu;

/** "[Türkiye](ent_…) signed" → "Türkiye signed". */
export const plainText = (text: string): string =>
  text.replaceAll(LINK, (_, name: string) => name);

export const AGENT_LABELS = {
  reader: "Reader",
  storyEditor: "Story editor",
  entityEditor: "Entity editor",
} as const;
export type AgentKey = keyof typeof AGENT_LABELS;
export const AGENTS = Object.keys(AGENT_LABELS) as AgentKey[];

/** The agent as the session rows name it. */
export const SESSION_AGENTS: Record<string, string> = {
  reader: "Reader",
  story_editor: "Story editor",
  entity_editor: "Entity editor",
};

const shortModel = (model: string) => model.split("/").at(-1) ?? model;

/**
 * "Reader: claude-haiku-5-5 (medium), r4 · Story editor: shipped model, live prompt". `numberOf`
 * names a revision by its number where the history is at hand.
 */
export const configLine = (
  config: ColumnConfig,
  numberOf: (id: string) => number | null = () => null
): string =>
  AGENTS.map((agent) => {
    const a = config[agent];
    if (!a.run) {
      return `${AGENT_LABELS[agent]}: off`;
    }
    const model = a.model
      ? `${shortModel(a.model.model)}${a.model.effort ? ` (${a.model.effort})` : ""}`
      : "shipped model";
    const n = a.revision ? numberOf(a.revision) : null;
    let prompt = "live prompt";
    if (a.revision) {
      prompt = n === null ? "an older prompt" : `r${n}`;
    }
    const edited = Object.keys(a.prompts).length > 0 ? ", edited" : "";
    const precedents = a.precedents ? "" : ", no precedents";
    return `${AGENT_LABELS[agent]}: ${model}, ${prompt}${edited}${precedents}`;
  }).join(" · ");

/** "scope" → "scope", "storyRules" → "story rules": a prompt part as the panel names it. */
export const partWords = (key: string) =>
  key
    .replaceAll(/(?<lower>[a-z])(?<upper>[A-Z])/gu, "$<lower> $<upper>")
    .toLowerCase();

// A prompt revision in words (DESIGN.md §14.4).
export const KIND_WORDS = {
  shipped: "from the code",
  lesson: "a lesson",
  edit: "an edit",
  advisor: "the advisor's",
  rollback: "a rollback",
} as const;

/** Who made a revision, or decided on one. */
export const authorWords = (author: string): string => {
  if (author === "code") {
    return "the code";
  }
  if (author === "session") {
    return "a development session";
  }
  if (author.startsWith("adv_") || author.startsWith("pgs_")) {
    return "the advisor";
  }
  if (author.startsWith("tch_")) {
    return "the teacher";
  }
  return "you";
};

/** How a revision came about: "from the code", "a lesson by the teacher", "an edit by you". */
export const madeWords = (r: {
  kind: keyof typeof KIND_WORDS;
  author: string;
}) => {
  if (r.kind === "shipped") {
    return "from the code";
  }
  if (r.kind === "advisor") {
    return "by the advisor";
  }
  return `${KIND_WORDS[r.kind]} by ${authorWords(r.author)}`;
};

/** "4m 12s" from two moments, or "—". */
export const tookOf = (start: number | null, end: number | null) => {
  if (start === null || end === null) {
    return null;
  }
  return end - start;
};

/** Who started a run, in words: the owner, the advisor, or a development session. */
export const starterOf = (startedBy: string): string => {
  if (startedBy.startsWith("adv_")) {
    return "the advisor";
  }
  if (startedBy === "session") {
    return "a development session";
  }
  if (startedBy === "self") {
    return "the learning loop";
  }
  if (startedBy.startsWith("tch_")) {
    return "the teacher";
  }
  return "you";
};
