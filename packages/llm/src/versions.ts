import { stageConfig } from "./config";
import { ASSESS_PROMPT_VERSION } from "./prompts/assess";
import { BUNDLE_PROMPT_VERSION } from "./prompts/bundle";
import { DEDUPE_PROMPT_VERSION } from "./prompts/dedupe";
import { EXTRACT_PROMPT_VERSION } from "./prompts/extract";
import { LINK_PROMPT_VERSION } from "./prompts/link";
import { GATE_PROMPT_VERSION } from "./prompts/match";
import { NARRATE_PROMPT_VERSION } from "./prompts/narrate";
import { PLACE_PROMPT_VERSION } from "./prompts/place";
import { RESOLVE_PROMPT_VERSION } from "./prompts/resolve";
import { THESIS_PROMPT_VERSION } from "./prompts/thesis";
import { TRIAGE_PROMPT_VERSION } from "./prompts/triage";

const promptVersions = {
  triage: TRIAGE_PROMPT_VERSION,
  extract: EXTRACT_PROMPT_VERSION,
  resolve: RESOLVE_PROMPT_VERSION,
  dedupe: DEDUPE_PROMPT_VERSION,
  place: PLACE_PROMPT_VERSION,
  gate: GATE_PROMPT_VERSION,
  link: LINK_PROMPT_VERSION,
  narrate: NARRATE_PROMPT_VERSION,
  assess: ASSESS_PROMPT_VERSION,
  thesis: THESIS_PROMPT_VERSION,
  bundle: BUNDLE_PROMPT_VERSION,
};

/** What an eval run measured: a flat map so two runs' configurations diff key by key (§8). */
export const llmConfigSnapshot = (): Record<string, string> => {
  const snapshot: Record<string, string> = {};
  for (const [stage, config] of Object.entries(stageConfig)) {
    const escalation = config.escalatedEffort
      ? ` → ${config.escalatedEffort}`
      : "";
    snapshot[`model.${stage}`] =
      `${config.model} ${config.effort}${escalation}`;
  }
  for (const [stage, version] of Object.entries(promptVersions)) {
    snapshot[`prompt.${stage}`] = version;
  }
  return snapshot;
};
