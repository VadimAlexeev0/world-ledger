import { misdescribed } from "../entity-kinds";
import { splitSentences } from "../sentences";
import { standingOfLabel } from "../vocabulary";
import type { EntityType, Standing, TrustLabel } from "../vocabulary";
import { factText, isFactId } from "../wikidata";
import type { WikidataFact } from "../wikidata";
import type {
  EditionSentence,
  EntityEdition,
  ProfileSentence,
  ProfileSubmission,
} from "./entity-editor";

// Code's half of the profile (writing.md §2, §4, §7): every citation and link is checked against
// what the editor was shown, the budgets are counted, and a sentence that joins claims of different
// standings or uses a banned word goes back with the reason. The model writes; code keeps it
// grounded and in its space.

export interface CitableClaim {
  id: string;
  proposition: string;
  label: TrustLabel | null;
  // The claim's own time, as shown: "2026-10-18".
  time: string | null;
}

export interface ProfileContext {
  entityId: string;
  claims: ReadonlyMap<string, CitableClaim>;
  facts: ReadonlyMap<string, WikidataFact>;
  // Records a sentence may link to: entities, events, stories and claims shown to the editor.
  linkable: ReadonlySet<string>;
  // The line under the entity's name now, which a profile keeps unless it gives another.
  current?: { type: EntityType; description: string | null };
}

export interface CheckedProfile {
  description: string | null;
  profile: ProfileSentence[];
}

export type ProfileCheck =
  | { ok: true; profile: CheckedProfile; notes: string[] }
  | { ok: false; errors: string[] };

// writing.md §7: 2–3 sentences, at most about 70 words; the peek shows two lines of it.
export const PROFILE_MAX_SENTENCES = 3;
export const PROFILE_WORDS = 70;
// "About" 70: a few words over pass, more go back.
const PROFILE_HARD_WORDS = 76;
const SENTENCE_MAX_WORDS = 40;
// The Wikidata line under the name: one line on a phone.
export const DESCRIPTION_MAX_CHARS = 80;

// Inline references as the reader parses them (packages/views text.ts): [label](id).
export const LINK = /\[(?<label>[^\]]+)\]\((?<id>[a-z]+_[A-Za-z0-9_]+)\)/gu;
const LINKABLE_PREFIXES = new Set(["ent", "ev", "st", "cl"]);
// A ledger ID written as text instead of a link.
const BARE_ID = /\b(?:ent|ev|st|cl|rel|as|mk)_[a-z0-9]{8,}\b/u;
const BROKEN_LINK = /\]\s+\(|\[[^\]]*$|\]\((?![a-z]+_)/u;
const TERMINAL = /[.!?…]["'”’)]*$/u;
const WORD = /\S+/gu;

// writing.md §2: the marks carry verification, so prose never hedges or talks about the ledger.
const BANNED: { pattern: RegExp; why: string }[] = [
  {
    pattern:
      /\b(?:reportedly|allegedly|apparently|seemingly|purportedly|it remains unclear|remains unclear|according to reports|multiple outlets)\b/iu,
    why: "hedges in words; the page's marks carry how far it holds, and a party's account names the party",
  },
  {
    pattern:
      /\b(?:unverified|unconfirmed|uncorroborated|corroborated|the ledger|trust label)\b/iu,
    why: "talks about verification or the ledger; the marks say that",
  },
  {
    pattern:
      /\b(?:(?:is|are|was|were) (?:believed|thought|said|understood|rumou?red) to|it is (?:believed|thought|said|understood) that)\b/iu,
    why: 'a passive hedge hides who says it: name the party ("police say he belongs to…")',
  },
];

/** The text a reader sees: links replaced by their labels. */
export const plainText = (text: string): string =>
  text.replaceAll(LINK, "$<label>");

const wordCount = (text: string): number =>
  plainText(text).match(WORD)?.length ?? 0;

const standingOf = (label: TrustLabel | null): Standing =>
  label ? standingOfLabel[label] : "uncorroborated";

const standingName = (label: TrustLabel | null): string =>
  label ? standingOf(label).replace("_", " ") : "not yet judged";

const quote = (text: string, max = 90): string =>
  text.length > max ? `"${text.slice(0, max - 1)}…"` : `"${text}"`;

interface SentenceState {
  links: Set<string>;
  errors: string[];
  notes: string[];
}

const checkLinks = (
  where: string,
  text: string,
  ctx: ProfileContext,
  state: SentenceState
): void => {
  for (const match of text.matchAll(LINK)) {
    const { id = "", label = "" } = match.groups ?? {};
    const prefix = id.split("_")[0] ?? "";
    if (!LINKABLE_PREFIXES.has(prefix)) {
      state.errors.push(
        `${where}: [${label}](${id}) links a ${prefix}_ ID; link only entities (ent_), events (ev_), stories (st_) or claims (cl_)`
      );
    } else if (id === ctx.entityId) {
      state.errors.push(
        `${where}: [${label}](${id}) links the entity to itself; this is its own page, so write its name without a link`
      );
    } else if (!ctx.linkable.has(id)) {
      state.errors.push(
        `${where}: [${label}](${id}) links ${id}, which was not shown to you`
      );
    } else if (state.links.has(id)) {
      state.errors.push(
        `${where}: ${id} is already linked earlier in the profile; link a name only on its first mention`
      );
    }
    state.links.add(id);
  }
  const plain = plainText(text);
  if (BARE_ID.test(plain)) {
    state.errors.push(
      `${where}: write names, not IDs, in the text; a name links as [name](ID)`
    );
  } else if (BROKEN_LINK.test(text)) {
    state.errors.push(
      `${where}: a link is malformed; write it as [name](ID) with no space between ] and (`
    );
  }
};

const checkCites = (
  where: string,
  sentence: ProfileSentence,
  ctx: ProfileContext,
  state: SentenceState
): string[] => {
  const cites = [...new Set(sentence.cites.map((c) => c.trim()))];
  const claims: CitableClaim[] = [];
  for (const id of cites) {
    const claim = ctx.claims.get(id);
    if (claim) {
      claims.push(claim);
    } else if (isFactId(id)) {
      if (!ctx.facts.has(id)) {
        state.errors.push(
          `${where}: cites ${id}, which is not among the Wikidata facts shown`
        );
      }
    } else {
      state.errors.push(`${where}: cites ${id}, which was not shown to you`);
    }
  }
  if (claims.length === 0) {
    state.errors.push(
      `${where}: cites no claim; every sentence rests on at least one claim, and Wikidata facts can only support it`
    );
  }
  const standings = new Set(claims.map((c) => standingOf(c.label)));
  if (standings.size > 1) {
    state.errors.push(
      `${where}: joins claims of different standings (${claims.map((c) => `${c.id} ${standingName(c.label)}`).join(", ")}); a sentence takes the weakest of them, so split it into one sentence per standing`
    );
  }
  return cites;
};

const checkWords = (
  where: string,
  text: string,
  state: SentenceState
): void => {
  const plain = plainText(text);
  if (splitSentences(plain).length > 1) {
    state.errors.push(
      `${where} holds more than one sentence; give each sentence its own item with its own cites`
    );
  }
  const words = wordCount(text);
  if (words > SENTENCE_MAX_WORDS) {
    state.errors.push(
      `${where} runs to ${words} words; keep a sentence under ${SENTENCE_MAX_WORDS}`
    );
  }
  for (const { pattern, why } of BANNED) {
    const found = pattern.exec(plain)?.[0];
    if (found) {
      state.errors.push(`${where}: "${found}" ${why}. Rewrite without it`);
    }
  }
};

const tidyDescription = (
  raw: string | null | undefined,
  errors: string[]
): string | null => {
  const line = raw?.trim().replace(/\.$/u, "") ?? "";
  if (!line) {
    return null;
  }
  if (line.length > DESCRIPTION_MAX_CHARS) {
    errors.push(
      `description runs to ${line.length} characters; it is one line under the name, at most ${DESCRIPTION_MAX_CHARS}`
    );
  }
  return line;
};

/** A profile as the editor submitted it, checked and tidied, or the reasons it goes back. */
export const checkProfile = (
  submission: ProfileSubmission,
  ctx: ProfileContext
): ProfileCheck => {
  const state: SentenceState = { links: new Set(), errors: [], notes: [] };
  const sentences = submission.profile;
  if (sentences.length > PROFILE_MAX_SENTENCES) {
    state.errors.push(
      `the profile has ${sentences.length} sentences; write ${PROFILE_MAX_SENTENCES} at most: what it is and why it is in the news now`
    );
  }
  const total = sentences.reduce((n, s) => n + wordCount(s.text), 0);
  if (total > PROFILE_HARD_WORDS) {
    state.errors.push(
      `the profile runs to ${total} words; its budget is about ${PROFILE_WORDS}, since a peek shows two lines of it. Cut what the page's tiles already show`
    );
  }
  const profile: ProfileSentence[] = [];
  for (const [i, sentence] of sentences.entries()) {
    const where = `profile[${i}]`;
    let text = sentence.text.trim().replaceAll(/\s+/gu, " ");
    if (!TERMINAL.test(text)) {
      text = `${text}.`;
    }
    checkLinks(where, text, ctx, state);
    checkWords(where, text, state);
    const cites = checkCites(where, sentence, ctx, state);
    profile.push({ text, cites });
  }
  const description = tidyDescription(submission.description, state.errors);
  // A line filed before the reader's check can name another kind of thing ("US political party"
  // under Tim Walz, findings.md §10); keeping it would leave it under the name.
  const wrongKind =
    description === null && ctx.current
      ? misdescribed(ctx.current.type, ctx.current.description)
      : null;
  if (wrongKind && ctx.current) {
    state.errors.push(
      `description: the current line "${ctx.current.description}" names ${wrongKind} and its type is ${ctx.current.type}; give a line that says what it is`
    );
  }
  if (state.errors.length > 0) {
    return { ok: false, errors: state.errors };
  }
  return { ok: true, profile: { description, profile }, notes: state.notes };
};

/** Each sentence beside what it cites, for the self-check. */
export const citedEvidence = (
  sentence: ProfileSentence,
  ctx: Pick<ProfileContext, "claims" | "facts">
): string[] =>
  sentence.cites.map((id) => {
    const claim = ctx.claims.get(id);
    if (claim) {
      return `${id} [${standingName(claim.label)}] ${quote(claim.proposition, 240)}`;
    }
    const fact = ctx.facts.get(id);
    return fact ? `${id} [Wikidata] ${factText(fact)}` : `${id} [not found]`;
  });

/** The edition as written, every sentence confirmed by the self-check. */
export const confirmedEdition = (
  profile: ProfileSentence[]
): EntityEdition => ({
  profile: profile.map((s) => ({ ...s, check: { status: "confirmed" } })),
});

const sameSentence = (a: ProfileSentence, b: ProfileSentence): boolean =>
  a.text === b.text &&
  a.cites.length === b.cites.length &&
  a.cites.every((c) => b.cites.includes(c));

/**
 * The edition after a self-check that revised it: a sentence it kept is confirmed; one it changed
 * records the reason and the wording it replaced, which readers can see (writing.md §5).
 */
export const revisedEdition = (
  before: ProfileSentence[],
  after: ProfileSentence[],
  reason: string
): EntityEdition => ({
  profile: after.map((s, i): EditionSentence => {
    if (before.some((b) => sameSentence(b, s))) {
      return { ...s, check: { status: "confirmed" } };
    }
    return {
      ...s,
      check: { status: "revised", reason, before: before[i]?.text ?? "" },
    };
  }),
});
