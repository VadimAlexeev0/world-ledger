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

/** "Reader: claude-haiku-5-5 (medium), prompts edited · Story editor: shipped". */
export const configLine = (config: ColumnConfig): string =>
  AGENTS.map((agent) => {
    const a = config[agent];
    if (!a.run) {
      return `${AGENT_LABELS[agent]}: off`;
    }
    const model = a.model
      ? `${shortModel(a.model.model)}${a.model.effort ? ` (${a.model.effort})` : ""}`
      : "shipped";
    const prompts = Object.keys(a.prompts).length > 0 ? ", prompts edited" : "";
    return `${AGENT_LABELS[agent]}: ${model}${prompts}`;
  }).join(" · ");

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
  return "you";
};
