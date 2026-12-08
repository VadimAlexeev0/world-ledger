import { FIT, wordCount } from "../fit";
import { proseSlots } from "./check-write";
import type { WriteResult } from "./check-write";
import type { Prose, ReviewSubmission, WriteSubmission } from "./editor";
import { noticeWrite } from "./notice-write";
import type { NoticeWriteContext } from "./notice-write";
import type { EditionCheck, EditionSentence } from "./story";

// The self-check's fixes, applied to the draft by sentence number: a sentence is rewritten, split
// or dropped, and each new sentence records the reason and the wording it replaced, which readers
// can see (design.md §3). The revised draft then passes every check the write phase did.

export type Revision = EditionCheck | null;

export type ReviseVerdict =
  | { ok: true; draft: WriteSubmission; revisions: Revision[]; changed: number }
  | { ok: false; errors: string[] };

type Fix = NonNullable<ReviewSubmission["fixes"]>[number];

const plain = (text: string) => text.trim();

const rebuild = (
  list: readonly Prose[],
  fixesAt: Map<number, Fix>,
  revisions: Revision[]
): Prose[] =>
  list.flatMap((prose, at) => {
    const fix = fixesAt.get(at);
    if (!fix) {
      revisions.push(null);
      return [prose];
    }
    // A fix that keeps the wording (a citation corrected) changes nothing a reader would see as a
    // revision: the sentence stays as it was shown.
    const reworded =
      fix.sentences.length !== 1 ||
      plain(fix.sentences[0]?.text ?? "") !== plain(prose.text);
    revisions.push(
      ...fix.sentences.map((): Revision =>
        reworded
          ? {
              status: "revised",
              reason: plain(fix.reason),
              before: plain(prose.text),
            }
          : null
      )
    );
    return fix.sentences;
  });

/** The self-check's fixes by the list and index of the prose they change, or why they can't apply. */
const fixesByPlace = (
  draft: WriteSubmission,
  review: ReviewSubmission
): { errors: string[]; byPlace: Map<string, Map<number, Fix>> } => {
  const errors: string[] = [];
  const slots = new Map(proseSlots(draft).map((s) => [s.p, s]));
  const byPlace = new Map<string, Map<number, Fix>>();
  for (const fix of review.fixes ?? []) {
    const slot = slots.get(fix.sentence);
    if (!slot) {
      errors.push(`${fix.sentence} is not a sentence number shown to you`);
      continue;
    }
    const words = wordCount(fix.reason);
    if (words > FIT.revisionReason.words) {
      errors.push(
        `${fix.sentence}: the reason runs to ${words} words; at most ${FIT.revisionReason.words}, since readers see it`
      );
    }
    const place = `${slot.list} ${slot.index}`;
    const fixes = byPlace.get(place) ?? new Map<number, Fix>();
    fixes.set(slot.at, fix);
    byPlace.set(place, fixes);
  }
  return { errors, byPlace };
};

/** The draft with the self-check's fixes applied, and each sentence's revision in reading order. */
export const reviseDraft = (
  draft: WriteSubmission,
  review: ReviewSubmission
): ReviseVerdict => {
  const { errors, byPlace } = fixesByPlace(draft, review);
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  const revisions: Revision[] = [];
  const fixesFor = (list: string, index: number) =>
    byPlace.get(`${list} ${index}`) ?? new Map<number, Fix>();
  const standfirst = rebuild(
    draft.standfirst,
    fixesFor("standfirst", 0),
    revisions
  );
  const blocks = draft.blocks.map((block, index) =>
    block.kind === "facts" || block.kind === "analysis"
      ? {
          ...block,
          sentences: rebuild(
            block.sentences,
            fixesFor("block", index),
            revisions
          ),
        }
      : block
  );
  const summaries = (draft.topic_summaries ?? []).map((s, index) => ({
    ...s,
    sentences: rebuild(s.sentences, fixesFor("summary", index), revisions),
  }));
  const emptied = [
    standfirst.length === 0 ? "the standfirst" : null,
    ...blocks.map((b, i) =>
      (b.kind === "facts" || b.kind === "analysis") && b.sentences.length === 0
        ? `blocks[${i}]`
        : null
    ),
  ].filter(Boolean);
  if (emptied.length > 0) {
    return {
      ok: false,
      errors: [
        `the fixes leave ${emptied.join(" and ")} with no sentence; rewrite a sentence instead of dropping it`,
      ],
    };
  }
  const headlines = new Map(
    (draft.headlines ?? []).map((h) => [h.event, h.headline])
  );
  for (const h of review.headlines ?? []) {
    headlines.set(h.event, h.headline);
  }
  const changed =
    (review.fixes?.length ?? 0) +
    (review.title && plain(review.title) !== plain(draft.title) ? 1 : 0) +
    (review.headlines?.length ?? 0);
  return {
    ok: true,
    changed,
    revisions,
    draft: {
      ...draft,
      title: review.title ? plain(review.title) : draft.title,
      standfirst,
      blocks,
      headlines: [...headlines].map(([event, headline]) => ({
        event,
        headline,
      })),
      ...(draft.topic_summaries ? { topic_summaries: summaries } : {}),
    },
  };
};

const marked = (
  sentences: EditionSentence[],
  revisions: Revision[],
  from: number
): EditionSentence[] =>
  sentences.map((s, i) => {
    const check = revisions[from + i];
    return check ? { ...s, check } : s;
  });

/** The checked result with each revised sentence's check set, in the order reviseDraft gave them. */
export const withRevisions = (
  result: WriteResult,
  revisions: Revision[]
): WriteResult => {
  let at = 0;
  const take = (sentences: EditionSentence[]) => {
    const out = marked(sentences, revisions, at);
    at += sentences.length;
    return out;
  };
  const standfirst = take(result.edition.standfirst);
  const blocks = result.edition.blocks.map((b) =>
    b.kind === "facts" || b.kind === "analysis"
      ? { ...b, sentences: take(b.sentences) }
      : b
  );
  const topicSummaries = result.topicSummaries.map((s) => ({
    ...s,
    summary: take(s.summary),
  }));
  return {
    ...result,
    edition: { ...result.edition, standfirst, blocks },
    topicSummaries,
  };
};

// Notices precise enough to refuse a fix that brings them in. In the first dry run the self-check
// added "Global Times says" to six sentences of the outlet's own, undisputed reporting.
const REFUSED_IN_FIXES = [
  / names .+ for its own report of /u,
  / joins claims of different standing /u,
];

// A party's account: "X says", "they said", "according to X". Two in one sentence make it a list
// of accounts. In the second dry run the self-check replaced an analysis that weighed what
// Washington and Moscow each gain with "Washington says …, Lavrov says …, and two sources say …".
const ACCOUNT = /\b(?:says|say|said|according to)\b/giu;
const ACCOUNTS_IN_ANALYSIS = 2;

/** An analysis sentence a fix makes into a list of what parties say, by the fix's sentence number. */
const analysisAsAccounts = (fix: Fix, draft: WriteSubmission): string[] => {
  const slot = proseSlots(draft).find((s) => s.p === fix.sentence);
  if (slot?.section !== "analysis") {
    return [];
  }
  return fix.sentences.some(
    (s) => (s.text.match(ACCOUNT)?.length ?? 0) >= ACCOUNTS_IN_ANALYSIS
  )
    ? [
        `your fix to ${fix.sentence} makes the analysis a list of what parties say. An analysis sentence weighs what the claims mean for the parties' power and security (rule 31): keep the judgement, and name the party behind a premise not established within the sentence`,
      ]
    : [];
};

// A sentence opening by referring back to the one before (writing.md §5): "That is 25% more than
// the previous record" points at whatever now stands before it.
const REFERS_BACK =
  /^(?:That|This|These|Those|It|Its|They|Their|He|She|His|Her|Such|Of (?:those|these|them|it|that))\b/u;

const sameCites = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((cite) => b.includes(cite));

/**
 * Fixes that change what a sentence reports (other claims cited, or the sentence dropped) while the
 * next sentence of its section, left as it was, refers back to it (writing.md §5, the go-live trial).
 */
export const danglingReferences = (
  review: ReviewSubmission,
  draft: WriteSubmission
): string[] => {
  const slots = proseSlots(draft);
  const fixed = new Set((review.fixes ?? []).map((fix) => fix.sentence));
  return (review.fixes ?? []).flatMap((fix) => {
    const at = slots.findIndex((slot) => slot.p === fix.sentence);
    const slot = slots[at];
    const next = slots[at + 1];
    if (
      !slot ||
      !next ||
      next.list !== slot.list ||
      next.index !== slot.index ||
      fixed.has(next.p) ||
      !REFERS_BACK.test(next.prose.text.trim())
    ) {
      return [];
    }
    const cites = fix.sentences.flatMap((s) => s.cites);
    if (fix.sentences.length > 0 && sameCites(cites, slot.prose.cites)) {
      return [];
    }
    const opening = next.prose.text.trim().split(" ").slice(0, 6).join(" ");
    return [
      `your fix to ${fix.sentence} changes what it reports, and ${next.p} ("${opening} …") refers back to it. Fix ${next.p} in the same submission so it refers to what it means, or keep ${fix.sentence}'s development`,
    ];
  });
};

/** Faults a fix's new sentences bring in, named by the fix's sentence number. */
export const faultsInFixes = (
  review: ReviewSubmission,
  draft: WriteSubmission,
  ctx: NoticeWriteContext
): string[] => [
  ...danglingReferences(review, draft),
  ...(review.fixes ?? []).flatMap((fix) => {
    if (fix.sentences.length === 0) {
      return [];
    }
    const asAccounts = analysisAsAccounts(fix, draft);
    if (asAccounts.length > 0) {
      return asAccounts;
    }
    const alone: WriteSubmission = {
      ...draft,
      standfirst: [],
      blocks: [{ kind: "facts", title: "fix", sentences: fix.sentences }],
    };
    return noticeWrite(alone, ctx)
      .notices.filter((n) => REFUSED_IN_FIXES.some((r) => r.test(n)))
      .map((n) =>
        n.replace(
          /^p(?<n>\d+)/u,
          `your fix to ${fix.sentence} (its sentence $<n>)`
        )
      );
  }),
];
