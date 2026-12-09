import { describe, expect, it } from "vitest";

import {
  EDITOR_PROMPT_VERSION,
  EDITOR_PROMPTS,
  EDITOR_SYSTEM,
  JUDGE_CHECKLIST,
  JUDGE_SHAPE,
  REVIEW_QUESTIONS as EDITOR_REVIEW,
  WRITE_CHECKLIST,
} from "../src/editor/prompt";
import {
  makeStoryEditorSpec,
  NO_JUDGEMENTS_DUE,
  storyEditorSpec,
} from "../src/editor/spec";
import {
  ENTITY_EDITOR_PROMPT_VERSION,
  ENTITY_EDITOR_PROMPTS,
  ENTITY_EDITOR_SYSTEM,
  PROFILE,
  REVIEW_QUESTIONS as ENTITY_REVIEW,
  UPKEEP,
} from "../src/entity-editor/prompt";
import {
  entityEditorSpec,
  makeEntityEditorSpec,
} from "../src/entity-editor/spec";
import type { AgentSpec } from "../src/harness/session";
import {
  EDIT_QUESTIONS,
  FILE_RULES,
  READ,
  READER_PROMPT_VERSION,
  READER_PROMPTS,
  READER_SYSTEM,
  REVIEW_QUESTIONS as READER_REVIEW,
  SCOPE,
} from "../src/reader/prompt";
import { makeReaderSpec, readerSpec } from "../src/reader/spec";

// Prompt sets (playground.md §3.3): production's specs say exactly what they said before, and
// a playground version changes only the parts it names.

/** A phase's instructions where they need nothing from the session. */
const fixedEntry = <Ctx>(spec: AgentSpec<Ctx>, name: string) => {
  const phase = spec.phases.find((p) => p.name === name);
  if (!phase) {
    throw new Error(`no phase ${name}`);
  }
  return phase.enter({} as Ctx, {}, {});
};

describe("prompt sets", () => {
  it("are the shipped texts", () => {
    expect(READER_PROMPTS).toEqual({
      system: READER_SYSTEM,
      scope: SCOPE,
      read: READ,
      fileRules: FILE_RULES,
      reviewQuestions: READER_REVIEW,
      editQuestions: EDIT_QUESTIONS,
    });
    expect(EDITOR_PROMPTS).toEqual({
      system: EDITOR_SYSTEM,
      judgeShape: JUDGE_SHAPE,
      judgeChecklist: JUDGE_CHECKLIST,
      writeChecklist: WRITE_CHECKLIST,
      reviewQuestions: EDITOR_REVIEW,
    });
    expect(ENTITY_EDITOR_PROMPTS).toEqual({
      system: ENTITY_EDITOR_SYSTEM,
      upkeep: UPKEEP,
      profile: PROFILE,
      reviewQuestions: ENTITY_REVIEW,
    });
  });

  it("leave production's specs as they were", async () => {
    expect(readerSpec.system).toBe(READER_SYSTEM);
    expect(storyEditorSpec.system).toBe(EDITOR_SYSTEM);
    expect(entityEditorSpec.system).toBe(ENTITY_EDITOR_SYSTEM);
    expect(await fixedEntry(readerSpec, "scope")).toBe(SCOPE);
    expect(await fixedEntry(readerSpec, "read")).toBe(READ);
    expect(await fixedEntry(entityEditorSpec, "upkeep")).toBe(UPKEEP);
  });

  it("replace only the parts a version names", async () => {
    const reader = makeReaderSpec({ prompts: { scope: "Is it news?" } });
    expect(await fixedEntry(reader, "scope")).toBe("Is it news?");
    expect(await fixedEntry(reader, "read")).toBe(READ);
    expect(reader.system).toBe(READER_SYSTEM);

    const editor = makeStoryEditorSpec({ prompts: { system: "Edit." } });
    expect(editor.system).toBe("Edit.");
    expect(editor.phases.map((p) => p.name)).toEqual(
      storyEditorSpec.phases.map((p) => p.name)
    );

    const entity = makeEntityEditorSpec({ prompts: { upkeep: "Tidy up." } });
    expect(await fixedEntry(entity, "upkeep")).toBe("Tidy up.");
    expect(entity.system).toBe(ENTITY_EDITOR_SYSTEM);
  });
});

describe("the go-live trial's prompt changes (8 Dec 2026)", () => {
  // sources.md §2 and writing.md §5: each version carries the rule its failure prompted.
  it("reader-15 files the outlet as an asserter, sport crime as court news, and stories by parties and cause", () => {
    // architecture.md §4 and sources.md §2 (owner, 9 Dec).
    expect(READER_PROMPT_VERSION).toBe("reader-15");
    expect(READER_SYSTEM).toContain(
      "List the outlet among your entities (an organization) and give its key as actor"
    );
    expect(READER_SYSTEM).toContain(
      "its actor is the outlet, which vouches for it"
    );
    expect(READER_SYSTEM).toContain(
      "a criminal probe or trial in sport (betting, match-fixing, doping) is court news and in scope"
    );
    expect(FILE_RULES).toContain(
      "a story with the same parties and the same cause: a shared country is not enough"
    );
  });

  it("reader-14 files blame and motive as allegations", () => {
    // product.md §5: the White House's blame for a police chief's death was filed as a view.
    expect(READER_SYSTEM).toContain(
      "including blame for harm and a claimed motive"
    );
  });

  it("reader-13 dates a tie by its start and end, not a moment within it", () => {
    // architecture.md §6: Eisenkot "since 2008" read as current; it ended in 2011.
    expect(READER_SYSTEM).toContain(
      "since and until are when the tie began and ended"
    );
    expect(READER_SYSTEM).toContain("dates the claim (rule 25), not the tie");
  });

  it("reader-12 judges scope by the news, not the topic", () => {
    expect(READER_SYSTEM).toContain(
      "a topic in scope does not make the news so"
    );
    expect(READER_SYSTEM).toContain(
      "a private killing is out however well known the victim"
    );
    // A war's loss bulletins file into its one running record (owner, 8 Dec 2026).
    expect(FILE_RULES).toContain(
      "goes in the story the ledger follows for that war's loss counts"
    );
  });

  it("editor-17 titles a story from its own events", () => {
    // writing.md §3 (9 Dec): the US–Iran lead kept a title naming another story's threat.
    expect(EDITOR_PROMPT_VERSION).toBe("editor-17");
    expect(WRITE_CHECKLIST).toContain(
      "a title kept from the last edition that names another story's is rewritten"
    );
  });

  it("editor-16 looks at the stories even when no claim needs a judgement", () => {
    // findings.md §10 (9 Dec): with nothing to judge, editor-15 sent {"done": true} at once.
    expect(NO_JUDGEMENTS_DUE).toContain(
      "look at every event of this story against its title's situation"
    );
    expect(NO_JUDGEMENTS_DUE).not.toContain("ends the phase");
  });

  it("editor-15 organises stories: merges one situation, regroups another", () => {
    // architecture.md §6 (owner, 9 Dec): the US–Iran lead held the sailors row and the pullout
    // threats, two situations of the same two states.
    expect(EDITOR_SYSTEM).toContain(
      "Stories are yours to organise, new or not"
    );
    expect(EDITOR_SYSTEM).toContain("not merely the same countries");
    expect(JUDGE_SHAPE).toContain('"regroups":[{"event":"ev8","story":"new"');
  });

  it("editor-14 links rival accounts and sets only linked rivals side by side", () => {
    // writing.md §3 (9 Dec): 8 of 14 disputes on prod paired claims the judge never linked.
    expect(EDITOR_SYSTEM).toContain(
      "Link every pair of claims that answer one question differently"
    );
    expect(EDITOR_SYSTEM).toContain(
      "the sides are claims linked as rivals (contradicts or competes)"
    );
  });

  it("editor-13 draws no timeline of fewer than three events", () => {
    // design.md §6: on 9 Dec 53 of 55 stories opened on a timeline, most of two dates.
    expect(EDITOR_SYSTEM).toContain("A timeline needs three or more events");
  });

  it("editor-12 picks the story's own figures and captions written for their blocks", () => {
    // editor-12 (8 Dec): a plan's detail and a figure the standfirst never gave led home cards.
    expect(EDITOR_SYSTEM).toContain(
      "so it is one the standfirst states, and a story with no such number has no key figures"
    );
    expect(EDITOR_SYSTEM).toContain(
      "a timeline of dates still to come is what comes next, not how ties broke"
    );
  });

  it("editor-11 asks whether a fix leaves a sentence referring back to something else", () => {
    expect(EDITOR_REVIEW).toContain(
      "Does a fix leave a sentence that opens by referring back"
    );
    // editor-11 (owner, 8 Dec): a loss count's title may give the figure with the side that counts it.
    expect(EDITOR_SYSTEM).toContain(
      "its title may give the latest figure only with the side that counts it"
    );
    // Trust rules 6: the judge marks a count of enemy losses, never self-attested.
    expect(EDITOR_SYSTEM).toContain("9. enemy_losses:");
    expect(JUDGE_SHAPE).toContain('"enemy_losses":false');
  });

  it("entity-editor-4 keeps a relation's only backing and marks it, as code requires", () => {
    // Code refuses a relation left with no backing (check-upkeep.ts, architecture.md §6).
    expect(ENTITY_EDITOR_SYSTEM).toContain(
      "A relation always keeps one backing claim"
    );
    expect(ENTITY_EDITOR_SYSTEM).toContain(
      "a relation of yours whose only backing does not state the tie"
    );
  });

  it("entity-editor-5 tells an outlet's own reporting plainly beside its attribution rule", () => {
    // writing.md §3: the editors weighed rule 10 against rule 11 76 times in 69 sessions.
    expect(ENTITY_EDITOR_PROMPT_VERSION).toBe("entity-editor-5");
    expect(ENTITY_EDITOR_SYSTEM).toContain(
      "What an outlet reports in its own voice is told plainly, though one outlet carrying it leaves it not yet corroborated: the mark shows that (rule 11)."
    );
  });
});
