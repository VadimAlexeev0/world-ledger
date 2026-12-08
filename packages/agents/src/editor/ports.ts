import { dueClaims } from "@world-ledger/domain/contracts/settle-judge";
import { keyStory } from "@world-ledger/domain/contracts/story";
import type {
  StoryKeys,
  StoryView,
} from "@world-ledger/domain/contracts/story";
import { suspectDuplicates } from "@world-ledger/domain/contracts/suspects";
import type { Suspect } from "@world-ledger/domain/contracts/suspects";

import type { ToolAnswer } from "../reader/ports";

// What the story editor needs from the outside world: the story as loaded once for the session, and
// lookups into the rest of the ledger. The pipeline implements the lookups over D1; trials over a
// local database. The agent never imports a database.

export interface EditorPorts {
  searchLedger: (query: string) => Promise<ToolAnswer>;
  // An event with all its claims, a story with its events, or an entity.
  readRecord: (id: string) => Promise<ToolAnswer>;
}

export interface StoryContext {
  view: StoryView;
  keys: StoryKeys;
  // Claims whose evidence changed since their last judgement.
  due: ReadonlySet<string>;
  // Records that look filed twice, for the judge phase to decide.
  suspects: Suspect[];
  ports: EditorPorts;
}

/** The session's context from the view it was shown: keys and due claims are derived, so a replay gets the same. */
export const storyContext = (
  view: StoryView,
  ports: EditorPorts
): StoryContext => ({
  view,
  keys: keyStory(view),
  due: dueClaims(view),
  suspects: suspectDuplicates(view),
  ports,
});
