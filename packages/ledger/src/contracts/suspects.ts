import { nameKey } from "../keys";
import { toleranceMs } from "./check-file";
import { isYoung } from "./check-judge";
import type { StoryKeys, StoryTime, StoryView } from "./story";

// Records that look like one thing filed twice, found by code for the judge phase to decide: claims
// whose propositions say nearly the same words, events of one family close in time whose headlines
// share words, and young related stories that share such events. Two sessions filing at once can
// open the same record twice (the second freshness conflict files regardless, by design), and the
// editor's young merges are the backstop. Code only proposes; the model decides each pair.

export interface Suspect {
  kind: "claim" | "event" | "story";
  // Ledger IDs: a is the one that would merge into b.
  a: string;
  b: string;
  // How alike they are, from 0 to 1.
  score: number;
}

const STOP = new Set(
  "a an and are as at be been but by for from had has have in into is it its of on or said says that the their this to was were which while who will with would".split(
    " "
  )
);
const MIN_WORD = 3;
const CLAIM_SCORE = 0.5;
const EVENT_SCORE = 0.3;
const MAX_SUSPECTS = 40;

const PLURAL = /(?<=\w{3})e?s$/u;

// Content words, with a plural's ending dropped: "measure" and "measures" are one word.
const words = (text: string): Set<string> =>
  new Set(
    nameKey(text)
      .split(" ")
      .filter((w) => w.length >= MIN_WORD && !STOP.has(w))
      .map((w) => w.replace(PLURAL, ""))
  );

/** Shared words over the smaller set: a short proposition inside a longer one counts as alike. */
const alike = (a: Set<string>, b: Set<string>): number => {
  const smaller = a.size <= b.size ? a : b;
  const larger = smaller === a ? b : a;
  if (smaller.size < 3) {
    return 0;
  }
  let shared = 0;
  for (const w of smaller) {
    if (larger.has(w)) {
      shared += 1;
    }
  }
  return shared / Math.max(smaller.size, (smaller.size + larger.size) / 2);
};

const closeInTime = (a: StoryTime, b: StoryTime) =>
  Math.abs(a.start - b.start) <=
  Math.max(toleranceMs(a.precision), toleranceMs(b.precision));

const familyOf = (type: string) => type.split(".")[0] ?? type;

interface Dated {
  id: string;
  createdAt: number;
  young: boolean;
}

/** The pair ordered so the younger, newer one merges into the other. */
const ordered = <T extends Dated>(x: T, y: T): [T, T] =>
  (x.young && !y.young) || (x.young === y.young && x.createdAt > y.createdAt)
    ? [x, y]
    : [y, x];

const claimSuspects = (view: StoryView): Suspect[] => {
  const linked = new Set(
    view.claims.flatMap((c) => c.rivals.map((r) => `${c.id} ${r.claimId}`))
  );
  const claims = view.claims.map((c) => ({
    ...c,
    words: words(c.proposition),
    young: isYoung(c.createdAt, view.editedAt, view.loadedAt),
  }));
  const out: Suspect[] = [];
  for (const [i, x] of claims.entries()) {
    for (const y of claims.slice(i + 1)) {
      const sameFigure =
        !(x.quantity && y.quantity) ||
        (x.quantity.value === y.quantity.value &&
          x.quantity.upper === y.quantity.upper);
      if (
        !(x.young || y.young) ||
        !sameFigure ||
        linked.has(`${x.id} ${y.id}`) ||
        (x.time && y.time && !closeInTime(x.time, y.time))
      ) {
        continue;
      }
      const score = alike(x.words, y.words);
      if (score >= CLAIM_SCORE) {
        const [a, b] = ordered(x, y);
        out.push({ kind: "claim", a: a.id, b: b.id, score });
      }
    }
  }
  return out;
};

interface EventSide extends Dated {
  type: string;
  time: StoryTime;
  background: boolean;
  words: Set<string>;
  participants: Set<string>;
}

const overlap = (a: Set<string>, b: Set<string>): number => {
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const x of a) {
    if (b.has(x)) {
      shared += 1;
    }
  }
  return shared / (a.size + b.size - shared);
};

// Reports of one happening name the same parties more reliably than they use the same words:
// a July flare-up is "Yemen conflict flares back to life" in one and "Fighting erupts after
// Houthi blockade move" in another, with the same participants.
const PARTICIPANT_WEIGHT = 0.6;
const WORD_WEIGHT = 0.4;

const eventScore = (x: EventSide, y: EventSide): number =>
  PARTICIPANT_WEIGHT * overlap(x.participants, y.participants) +
  WORD_WEIGHT * alike(x.words, y.words);

const eventSides = (view: StoryView) => {
  const gist = new Map<string, string[]>();
  for (const c of view.claims) {
    if (c.central) {
      gist.set(c.eventId, [...(gist.get(c.eventId) ?? []), c.proposition]);
    }
  }
  const mine: EventSide[] = view.events.map((e) => ({
    id: e.id,
    type: e.type,
    time: e.time,
    background: e.background,
    createdAt: e.createdAt,
    words: words([e.headline, ...(gist.get(e.id) ?? [])].join(" ")),
    participants: new Set(e.participants.map((p) => p.entityId)),
    young: isYoung(e.createdAt, view.editedAt, view.loadedAt),
  }));
  const theirs = view.related.flatMap((s) =>
    s.events.map((e): EventSide & { storyId: string } => ({
      id: e.id,
      storyId: s.id,
      type: e.type,
      time: e.time,
      background: e.background,
      createdAt: e.createdAt,
      words: words(`${e.headline} ${e.gist}`),
      participants: new Set(e.participants),
      young: isYoung(e.createdAt, s.editedAt, view.loadedAt),
    }))
  );
  return { mine, theirs };
};

interface EventPair extends Suspect {
  // News on at least one side: one story's background can be the other's news, but two stories
  // that only recall the same history are not one story.
  news: boolean;
}

const eventSuspects = (view: StoryView): EventPair[] => {
  const { mine, theirs } = eventSides(view);
  const out: EventPair[] = [];
  for (const [i, x] of mine.entries()) {
    for (const y of [...mine.slice(i + 1), ...theirs]) {
      if (
        !(x.young || y.young) ||
        familyOf(x.type) !== familyOf(y.type) ||
        !closeInTime(x.time, y.time)
      ) {
        continue;
      }
      const score = eventScore(x, y);
      if (score >= EVENT_SCORE) {
        const [a, b] = ordered(x, y);
        out.push({
          kind: "event",
          a: a.id,
          b: b.id,
          score,
          news: !(x.background && y.background),
        });
      }
    }
  }
  return out;
};

/** Young related stories that share a news event with this one: one situation filed twice. */
const storySuspects = (view: StoryView, events: EventPair[]): Suspect[] => {
  const storyOf = new Map(
    view.related.flatMap((s) => s.events.map((e) => [e.id, s] as const))
  );
  const out = new Map<string, Suspect>();
  for (const pair of events.filter((p) => p.news)) {
    const other = storyOf.get(pair.a) ?? storyOf.get(pair.b);
    const young =
      other &&
      other.revision === 0 &&
      isYoung(other.createdAt, other.editedAt, view.loadedAt);
    if (other && young) {
      const best = out.get(other.id);
      out.set(other.id, {
        kind: "story",
        a: other.id,
        b: view.story.id,
        score: Math.max(best?.score ?? 0, pair.score),
      });
    }
  }
  return [...out.values()];
};

/** Likely duplicates for the judge phase, the likeliest first. */
export const suspectDuplicates = (view: StoryView): Suspect[] => {
  const events = eventSuspects(view);
  return [
    ...storySuspects(view, events),
    ...events
      .toSorted((x, y) => y.score - x.score)
      .map(({ kind, a, b, score }) => ({ kind, a, b, score })),
    ...claimSuspects(view).toSorted((x, y) => y.score - x.score),
  ].slice(0, MAX_SUSPECTS);
};

const QUOTE_CHARS = 110;
const clip = (text: string) =>
  text.length > QUOTE_CHARS ? `${text.slice(0, QUOTE_CHARS)}…` : text;

/** The suspects as the judge phase shows them, by key, each side with its words. */
export const describeSuspects = (
  suspects: Suspect[],
  view: StoryView,
  keys: StoryKeys
): string[] => {
  const k = (id: string) => keys.key.get(id) ?? id;
  const claims = new Map(view.claims.map((c) => [c.id, c]));
  const events = new Map<string, { headline: string; story: string }>([
    ...view.events.map(
      (e) => [e.id, { headline: e.headline, story: "st1" }] as const
    ),
    ...view.related.flatMap((s) =>
      s.events.map(
        (e) => [e.id, { headline: e.headline, story: k(s.id) }] as const
      )
    ),
  ]);
  const side = (kind: Suspect["kind"], id: string) => {
    if (kind === "claim") {
      const c = claims.get(id);
      return `${k(id)} "${clip(c?.proposition ?? "")}" (on ${k(c?.eventId ?? "")})`;
    }
    if (kind === "event") {
      const e = events.get(id);
      return `${k(id)} "${clip(e?.headline ?? "")}" (in ${e?.story ?? "?"})`;
    }
    return k(id);
  };
  return suspects.map(
    (s) =>
      `${s.kind}: ${side(s.kind, s.a)} and ${side(s.kind, s.b)}, ${Math.round(s.score * 100)}% alike`
  );
};
