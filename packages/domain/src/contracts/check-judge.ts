import type { JudgedDimensions } from "../trust";
import type { ClaimRelationKind } from "../vocabulary";
import type { ClaimJudgement, JudgePart, RelinkKind } from "./editor";
import { kindOfKey } from "./story";
import type { StoryKeys, StoryView } from "./story";

// Code's half of the judge phase: every judgement names a claim of the story, every relink, move
// and merge joins records the model was shown, and only young events and claims are merged or
// moved (architecture.md §6: merging mature ones is the auditor's job). Stories are the editor's
// to organise: a related story on the same situation merges in, and an event of another situation
// regroups out, each a correction the owner can undo. The phase ends when every claim whose
// evidence changed has a judgement.

// A record is young when no edition has shown it yet and it was filed within this long.
export const YOUNG_MS = 6 * 3_600_000;
const SHOWN_KEYS = 20;

export interface ResolvedJudgement {
  claimId: string;
  dimensions: JudgedDimensions;
  incentives: NonNullable<ClaimJudgement["incentives"]>;
  rationale: string;
}

export interface ResolvedRelink {
  claimId: string;
  otherId: string;
  kind: RelinkKind;
  rationale: string;
}

export interface ResolvedMerge {
  kind: "event" | "story";
  fromId: string;
  intoId: string;
  rationale: string;
}

export interface ResolvedMove {
  claimId: string;
  eventId: string;
  rationale: string;
}

export interface ResolvedRegroup {
  eventId: string;
  // A related story's ID, or null for a new story with `title`.
  storyId: string | null;
  title: string | null;
  rationale: string;
}

export interface JudgeResult {
  judgements: ResolvedJudgement[];
  relinks: ResolvedRelink[];
  merges: ResolvedMerge[];
  moves: ResolvedMove[];
  regroups: ResolvedRegroup[];
}

export interface JudgeContext {
  view: StoryView;
  keys: StoryKeys;
  // Claims whose evidence changed since their last judgement, by ID: each needs one now.
  due: ReadonlySet<string>;
}

export type JudgeVerdict =
  | { ok: true; result: JudgeResult; remaining: string[]; notes: string[] }
  | { ok: false; errors: string[] };

export const emptyJudgeResult = (): JudgeResult => ({
  judgements: [],
  relinks: [],
  merges: [],
  moves: [],
  regroups: [],
});

// A new story's working title, as the reader's new_story gives one.
const TITLE_MIN = 8;
const TITLE_MAX = 120;

/** Filed since its story's last edition, and recently: no reader has been shown it as settled. */
export const isYoung = (
  createdAt: number,
  editedAt: number | null,
  now: number
): boolean =>
  (editedAt === null || createdAt > editedAt) && now - createdAt <= YOUNG_MS;

const listKeys = (keys: string[]): string =>
  keys.length > SHOWN_KEYS
    ? `${keys.slice(0, SHOWN_KEYS).join(", ")} … (${keys.length} in all)`
    : keys.join(", ");

const dimensionsOf = (j: ClaimJudgement): JudgedDimensions => ({
  self_attested: j.self_attested,
  independent_corroboration: j.independent_corroboration,
  evidence_proximity: j.evidence_proximity,
  incentive_alignment: j.incentive_alignment,
  contestation: j.contestation,
  specificity: j.specificity,
  plausibility: j.plausibility,
  contradicted_against_interest: j.contradicted_against_interest,
  enemy_losses: j.enemy_losses,
});

const NOT_YOUNG =
  "so it is not young; only records filed since the last edition merge here. Leave it, and raise a marker in the write phase for the auditor.";

interface EventPlace {
  createdAt: number;
  // The story it belongs to, and when that story's edition was last written.
  storyId: string;
  editedAt: number | null;
}

class JudgeChecker {
  readonly errors: string[] = [];
  readonly notes: string[] = [];
  readonly ctx: JudgeContext;
  readonly claims: Map<string, StoryView["claims"][number]>;
  readonly events = new Map<string, EventPlace>();
  readonly related: Map<string, StoryView["related"][number]>;

  constructor(ctx: JudgeContext) {
    this.ctx = ctx;
    const { view } = ctx;
    this.claims = new Map(view.claims.map((c) => [c.id, c]));
    this.related = new Map(view.related.map((s) => [s.id, s]));
    for (const e of view.events) {
      this.events.set(e.id, {
        createdAt: e.createdAt,
        storyId: view.story.id,
        editedAt: view.editedAt,
      });
    }
    for (const s of view.related) {
      for (const e of s.events) {
        this.events.set(e.id, {
          createdAt: e.createdAt,
          storyId: s.id,
          editedAt: s.editedAt,
        });
      }
    }
  }

  idOf(key: string, kind: "claim" | "event" | "story", where: string) {
    const id = kindOfKey(key) === kind ? this.ctx.keys.id.get(key) : undefined;
    if (!id) {
      this.errors.push(`${where}: ${key} is not a ${kind} key shown to you`);
      return null;
    }
    return id;
  }

  young(createdAt: number, editedAt: number | null) {
    return isYoung(createdAt, editedAt, this.ctx.view.loadedAt);
  }

  judgements(part: JudgePart): ResolvedJudgement[] {
    const out = new Map<string, ResolvedJudgement>();
    for (const [i, j] of part.judgements.entries()) {
      const claimId = this.idOf(j.claim, "claim", `judgements[${i}]`);
      if (!claimId) {
        continue;
      }
      // A count of the enemy's losses is an allegation about another party (rules-6, product.md
      // §5.2), never the party's own act.
      if (j.enemy_losses && j.self_attested) {
        this.errors.push(
          `judgements[${i}] (${j.claim}): a count of the enemy's losses is an allegation about another party, so self_attested is false`
        );
        continue;
      }
      if (out.has(claimId)) {
        this.notes.push(`kept your last judgement of ${j.claim}`);
      }
      out.set(claimId, {
        claimId,
        dimensions: dimensionsOf(j),
        incentives: j.incentives ?? [],
        rationale: j.why?.trim() ?? "",
      });
    }
    return [...out.values()];
  }

  relink(r: NonNullable<JudgePart["relinks"]>[number], i: number) {
    const where = `relinks[${i}]`;
    const claimId = this.idOf(r.claim, "claim", where);
    const otherId = this.idOf(r.other, "claim", where);
    if (!(claimId && otherId)) {
      return null;
    }
    if (claimId === otherId) {
      this.errors.push(`${where}: a claim cannot be linked to itself`);
      return null;
    }
    if (r.kind === "same_as") {
      const claim = this.claims.get(claimId);
      if (claim && !this.young(claim.createdAt, this.ctx.view.editedAt)) {
        this.errors.push(
          `${where}: ${r.claim} is not marked new, ${NOT_YOUNG}`
        );
        return null;
      }
      return { claimId, otherId, kind: r.kind, rationale: r.why };
    }
    const existing = this.claims
      .get(claimId)
      ?.rivals.some(
        (x) => x.claimId === otherId && x.kind === (r.kind as ClaimRelationKind)
      );
    if (existing) {
      this.notes.push(
        `dropped the relink of ${r.claim} and ${r.other}: the ledger already links them`
      );
      return null;
    }
    return { claimId, otherId, kind: r.kind, rationale: r.why };
  }

  eventMerge(m: NonNullable<JudgePart["merges"]>[number], where: string) {
    const fromId = this.idOf(m.from, "event", where);
    const intoId = this.idOf(m.into, "event", where);
    if (!(fromId && intoId) || fromId === intoId) {
      return null;
    }
    const from = this.events.get(fromId);
    const into = this.events.get(intoId);
    const story = this.ctx.view.story.id;
    if (from?.storyId !== story && into?.storyId !== story) {
      this.errors.push(
        `${where}: neither ${m.from} nor ${m.into} is an event of this story`
      );
      return null;
    }
    if (from && !this.young(from.createdAt, from.editedAt)) {
      this.errors.push(`${where}: ${m.from} is not marked new, ${NOT_YOUNG}`);
      return null;
    }
    return { fromId, intoId };
  }

  storyMerge(m: NonNullable<JudgePart["merges"]>[number], where: string) {
    const fromId = this.idOf(m.from, "story", where);
    if (!fromId) {
      return null;
    }
    if (m.into !== "st1") {
      this.errors.push(
        `${where}: a story merges into this story, st1; give into "st1"`
      );
      return null;
    }
    const from = this.related.get(fromId);
    if (!from) {
      this.errors.push(`${where}: ${m.from} is this story; it cannot merge`);
      return null;
    }
    // An older story merges only when it shares a party with this one (owner, 9 Dec 2026: the
    // editor reorganises stories); a new one may merge on its own.
    const young =
      from.revision === 0 && this.young(from.createdAt, from.editedAt);
    if (!young && from.shared.length === 0) {
      this.errors.push(
        `${where}: ${m.from} shares no party with this story, and is not new; stories that follow one situation share its parties`
      );
      return null;
    }
    return { fromId, intoId: this.ctx.view.story.id };
  }

  regroups(part: JudgePart): ResolvedRegroup[] {
    return (part.regroups ?? []).flatMap((r, i): ResolvedRegroup[] => {
      const where = `regroups[${i}]`;
      const eventId = this.idOf(r.event, "event", where);
      if (!eventId) {
        return [];
      }
      if (this.events.get(eventId)?.storyId !== this.ctx.view.story.id) {
        this.errors.push(
          `${where}: ${r.event} is not an event of this story; only this story's events move out`
        );
        return [];
      }
      if (r.story === "new") {
        const title = r.title?.trim() ?? "";
        if (title.length < TITLE_MIN || title.length > TITLE_MAX) {
          this.errors.push(
            `${where}: a new story needs a working title of ${TITLE_MIN} to ${TITLE_MAX} characters`
          );
          return [];
        }
        return [{ eventId, storyId: null, title, rationale: r.why }];
      }
      const storyId = this.idOf(r.story, "story", where);
      if (!storyId) {
        return [];
      }
      if (!this.related.has(storyId)) {
        this.errors.push(
          `${where}: ${r.story} is this story; give a related story's key or "new"`
        );
        return [];
      }
      return [{ eventId, storyId, title: null, rationale: r.why }];
    });
  }

  merges(part: JudgePart): ResolvedMerge[] {
    const out: ResolvedMerge[] = [];
    for (const [i, m] of (part.merges ?? []).entries()) {
      const where = `merges[${i}]`;
      const ends =
        m.kind === "event"
          ? this.eventMerge(m, where)
          : this.storyMerge(m, where);
      if (ends) {
        out.push({ kind: m.kind, ...ends, rationale: m.why });
      }
    }
    return out;
  }

  moves(part: JudgePart): ResolvedMove[] {
    return (part.moves ?? []).flatMap((m, i) => {
      const where = `moves[${i}]`;
      const claimId = this.idOf(m.claim, "claim", where);
      const eventId = this.idOf(m.event, "event", where);
      if (!(claimId && eventId)) {
        return [];
      }
      const claim = this.claims.get(claimId);
      if (this.events.get(eventId)?.storyId !== this.ctx.view.story.id) {
        this.errors.push(
          `${where}: ${m.event} is not an event of this story; a claim moves only within it`
        );
        return [];
      }
      if (claim && !this.young(claim.createdAt, this.ctx.view.editedAt)) {
        this.errors.push(
          `${where}: ${m.claim} is not marked new, ${NOT_YOUNG}`
        );
        return [];
      }
      return claim?.eventId === eventId
        ? []
        : [{ claimId, eventId, rationale: m.why }];
    });
  }
}

const byKey = <T>(earlier: T[], later: T[], keyOf: (x: T) => string) => {
  const next = new Map(earlier.map((x) => [keyOf(x), x]));
  for (const x of later) {
    next.set(keyOf(x), x);
  }
  return [...next.values()];
};

const pairKey = (r: ResolvedRelink) =>
  [r.claimId, r.otherId].toSorted().join("|");

/**
 * Claims merged as one that would still sit on different events once the result's event merges and
 * moves apply. One proposition reported twice is about one happening, so it sits on one event: the
 * first trial merged "parliament postponed the vote" on the session into "parliament will vote" on
 * the vote itself.
 */
const acrossEvents = (
  result: JudgeResult,
  eventOf: ReadonlyMap<string, string>,
  keyOf: (id: string) => string
): string[] => {
  const into = new Map(
    result.merges
      .filter((m) => m.kind === "event")
      .map((m) => [m.fromId, m.intoId])
  );
  const moved = new Map(result.moves.map((m) => [m.claimId, m.eventId]));
  const landing = (claimId: string): string | undefined => {
    const event = moved.get(claimId) ?? eventOf.get(claimId);
    return event === undefined ? undefined : (into.get(event) ?? event);
  };
  return result.relinks.flatMap((r) => {
    if (r.kind !== "same_as") {
      return [];
    }
    const a = landing(r.claimId);
    const b = landing(r.otherId);
    return a && b && a !== b
      ? [
          `${keyOf(r.claimId)} (on ${keyOf(a)}) and ${keyOf(r.otherId)} (on ${keyOf(b)}) are on different events, and one proposition reported twice is on one event: merge the events if they are one happening, move the claim if it is on the wrong one, or else they are different propositions and stay apart`,
        ]
      : [];
  });
};

/** What conflicts in a combined result: a record merged twice, or into one merged away. */
const consistency = (
  result: JudgeResult,
  keyOf: (id: string) => string,
  eventOf: ReadonlyMap<string, string>
) => {
  const errors: string[] = [...acrossEvents(result, eventOf, keyOf)];
  const mergedAway = new Map<string, string>();
  for (const r of result.relinks.filter((x) => x.kind === "same_as")) {
    const earlier = mergedAway.get(r.claimId);
    if (earlier && earlier !== r.otherId) {
      errors.push(
        `${keyOf(r.claimId)} is merged into both ${keyOf(earlier)} and ${keyOf(r.otherId)}; keep one`
      );
    }
    mergedAway.set(r.claimId, r.otherId);
  }
  for (const r of result.relinks) {
    const into = mergedAway.get(r.otherId);
    if (into) {
      errors.push(
        `${keyOf(r.otherId)} is itself merged away; link ${keyOf(r.claimId)} to ${keyOf(into)} instead`
      );
    }
  }
  const eventsAway = new Set(
    result.merges.filter((m) => m.kind === "event").map((m) => m.fromId)
  );
  for (const m of result.merges) {
    if (m.kind === "event" && eventsAway.has(m.intoId)) {
      errors.push(
        `${keyOf(m.intoId)} is itself merged away; merge ${keyOf(m.fromId)} into what it joins`
      );
    }
  }
  for (const m of result.moves) {
    if (eventsAway.has(m.eventId)) {
      errors.push(
        `${keyOf(m.eventId)} is merged away; move ${keyOf(m.claimId)} to what it joins`
      );
    }
  }
  return { errors, mergedAway };
};

/** Claims a finished judge phase still owes a judgement: changed evidence, or a new link. */
const owed = (
  result: JudgeResult,
  due: ReadonlySet<string>,
  mergedAway: ReadonlyMap<string, string>
): string[] => {
  const judged = new Set(result.judgements.map((j) => j.claimId));
  const needed = new Set<string>(due);
  for (const r of result.relinks) {
    needed.add(r.otherId);
    if (r.kind !== "same_as") {
      needed.add(r.claimId);
    }
  }
  return [...needed].filter((id) => !(judged.has(id) || mergedAway.has(id)));
};

const keyNumber = (key: string) => Number(key.replaceAll(/\D/gu, ""));

/** Regroups that clash with a merge, or that would leave this story with no event. */
const regroupConflicts = (
  result: JudgeResult,
  view: StoryView,
  keyOf: (id: string) => string
): string[] => {
  const merged = new Set(
    result.merges.flatMap((m) =>
      m.kind === "event" ? [m.fromId, m.intoId] : []
    )
  );
  const errors = result.regroups
    .filter((r) => merged.has(r.eventId))
    .map(
      (r) =>
        `${keyOf(r.eventId)} is both merged and moved to another story; keep one`
    );
  const leaving = new Set(result.regroups.map((r) => r.eventId));
  if (view.events.length > 0 && view.events.every((e) => leaving.has(e.id))) {
    errors.push(
      "every event of this story would move out; keep the events of the situation this story follows, and move only those of another"
    );
  }
  return errors;
};

/** One part of the judge phase, added to the parts before it. */
const progressed = (before: JudgeResult, after: JudgeResult): boolean =>
  after.judgements.length > before.judgements.length ||
  after.relinks.length > before.relinks.length ||
  after.merges.length > before.merges.length ||
  after.moves.length > before.moves.length ||
  after.regroups.length > before.regroups.length;

/** One part of the judge phase, added to the parts before it (`earlier`, absent for the first). */
export const checkJudgePart = (
  part: JudgePart,
  ctx: JudgeContext,
  earlier?: JudgeResult
): JudgeVerdict => {
  const sofar = earlier ?? emptyJudgeResult();
  const checker = new JudgeChecker(ctx);
  const judgements = checker.judgements(part);
  const relinks = (part.relinks ?? []).flatMap((r, i) => {
    const resolved = checker.relink(r, i);
    return resolved ? [resolved] : [];
  });
  const merges = checker.merges(part);
  const moves = checker.moves(part);
  const regroups = checker.regroups(part);
  if (checker.errors.length > 0) {
    return { ok: false, errors: checker.errors };
  }
  const result: JudgeResult = {
    judgements: byKey(sofar.judgements, judgements, (j) => j.claimId),
    relinks: byKey(sofar.relinks, relinks, pairKey),
    merges: byKey(sofar.merges, merges, (m) => m.fromId),
    moves: byKey(sofar.moves, moves, (m) => m.claimId),
    regroups: byKey(sofar.regroups, regroups, (r) => r.eventId),
  };
  const keyOf = (id: string) => ctx.keys.key.get(id) ?? id;
  const eventOf = new Map(ctx.view.claims.map((c) => [c.id, c.eventId]));
  const { errors, mergedAway } = consistency(result, keyOf, eventOf);
  errors.push(...regroupConflicts(result, ctx.view, keyOf));
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  const moved = progressed(sofar, result);
  // A claim merged away needs no label of its own.
  result.judgements = result.judgements.filter(
    (j) => !mergedAway.has(j.claimId)
  );
  const remaining = owed(result, ctx.due, mergedAway)
    .map(keyOf)
    .toSorted((a, b) => keyNumber(a) - keyNumber(b));
  // A later part that adds nothing is refused, not kept: answered "accepted" with no progress, one
  // editor sent the same part, its fields inside an "arguments" object, until its turns ran out
  // (8 Dec 2026, 22:03).
  if (earlier && remaining.length > 0 && !moved) {
    return {
      ok: false,
      errors: [
        `this part judged no new claim and changed nothing; send done and judgements as the submission's own fields, not inside another object, and judge the next ones: ${listKeys(remaining)}`,
      ],
    };
  }
  if (part.done === true && remaining.length > 0) {
    return {
      ok: false,
      errors: [
        `done is true, but these claims still need a judgement: ${listKeys(remaining)}. Judge them, or leave done out and submit them in the next part.`,
      ],
    };
  }
  return { ok: true, result, remaining, notes: checker.notes };
};

export const describeRemaining = (remaining: string[]): string =>
  listKeys(remaining);
