import type {
  ResolvedClaim,
  ResolvedOccurrence,
  ResolvedRead,
  ResolvedTime,
} from "./check-read";
import type { FileSubmission } from "./reader";

// Code's half of the file phase: every decision covers what it must, uses only ledger IDs the
// model was shown, and passes the time guard. The writer checks again against the ledger as it is.

export interface FileContext {
  // Every ledger ID shown to the model, in candidates or tool answers.
  seen: ReadonlySet<string>;
  // Times of the events shown, for the time guard.
  eventTimes: ReadonlyMap<string, ResolvedTime>;
  // Claims of the events shown in full, by event.
  eventClaims: ReadonlyMap<string, ReadonlySet<string>>;
  // The story of each event shown in candidates, for tidying a join whose story moved.
  storyOfEvent?: ReadonlyMap<string, string>;
}

export type FileVerdict =
  | { ok: true; file: FileSubmission }
  | { ok: false; errors: string[] };

type OccurrenceDecision = FileSubmission["occurrences"][number];

const DAY_MS = 86_400_000;

// How far apart a report and an event may be dated and still be one happening.
const TOLERANCE_DAYS: Record<ResolvedTime["precision"], number> = {
  minute: 2,
  hour: 2,
  day: 2,
  week: 10,
  month: 45,
  year: 400,
};

/** How far from a happening's date a report of it may be dated, at a precision. */
export const toleranceMs = (precision: ResolvedTime["precision"]): number =>
  TOLERANCE_DAYS[precision] * DAY_MS;

const tooFarApart = (a: ResolvedTime, b: ResolvedTime): boolean =>
  Math.abs(a.start - b.start) >
  Math.max(toleranceMs(a.precision), toleranceMs(b.precision));

const day = (time: ResolvedTime) =>
  new Date(time.start).toISOString().slice(0, 10);

class FileChecker {
  readonly errors: string[] = [];
  readonly file: FileSubmission;
  readonly read: ResolvedRead;
  readonly ctx: FileContext;
  readonly occurrences: Map<string, ResolvedOccurrence>;
  readonly decisions: Map<string, OccurrenceDecision>;
  readonly claims: Map<string, ResolvedClaim>;

  constructor(file: FileSubmission, read: ResolvedRead, ctx: FileContext) {
    this.file = file;
    this.read = read;
    this.ctx = ctx;
    this.occurrences = new Map(read.occurrences.map((o) => [o.key, o]));
    this.decisions = new Map(file.occurrences.map((d) => [d.key, d]));
    this.claims = new Map(read.claims.map((c) => [c.key, c]));
  }

  fail(error: string) {
    this.errors.push(error);
  }

  shown(id: string, where: string) {
    if (!this.ctx.seen.has(id)) {
      this.fail(
        `${where}: ${id} was not shown to you; use an ID from the candidates or a tool answer`
      );
    }
  }

  /** Each required key decided exactly once, and nothing else decided. */
  coverage(label: string, required: string[], decided: string[]) {
    const counts = new Map<string, number>();
    for (const key of decided) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const key of required) {
      if (!counts.has(key)) {
        this.fail(`${label}: no decision for ${key}`);
      }
    }
    for (const [key, n] of counts) {
      if (!required.includes(key)) {
        this.fail(`${label}: ${key} needs no decision here`);
      } else if (n > 1) {
        this.fail(`${label}: ${key} is decided ${n} times; decide it once`);
      }
    }
  }

  attachedEvent(occurrenceKey: string): string | null {
    const d = this.decisions.get(occurrenceKey);
    return d?.decision === "attach" ? d.event : null;
  }

  entities() {
    this.coverage(
      "entities",
      this.read.entities.filter((e) => !e.ref).map((e) => e.key),
      this.file.entities.map((e) => e.key)
    );
    for (const e of this.file.entities) {
      if (e.decision === "existing") {
        this.shown(e.ref, e.key);
      }
    }
  }

  occurrence(d: OccurrenceDecision) {
    if (d.decision === "attach") {
      this.shown(d.event, d.key);
      const o = this.occurrences.get(d.key);
      const eventTime = this.ctx.eventTimes.get(d.event);
      if (o && eventTime && tooFarApart(o.time, eventTime)) {
        this.fail(
          `${d.key} is dated ${day(o.time)} but ${d.event} is dated ${day(eventTime)}; attach only reports of the same happening, and file a later development as a new event in the story`
        );
      }
      return;
    }
    if (d.decision === "new_event") {
      this.shown(d.story, d.key);
      return;
    }
    if (d.with) {
      const joined = this.decisions.get(d.with);
      if (joined?.decision !== "new_story" || joined.with) {
        this.fail(
          `${d.key}.with: ${d.with} must open a new story itself (decision new_story with a story_title)`
        );
      }
    } else if (!d.story_title) {
      this.fail(
        `${d.key}: a new story needs a story_title, or "with" naming the occurrence whose new story it joins`
      );
    }
  }

  occurrenceDecisions() {
    this.coverage(
      "occurrences",
      this.read.occurrences.map((o) => o.key),
      this.file.occurrences.map((o) => o.key)
    );
    for (const d of this.file.occurrences) {
      this.occurrence(d);
    }
  }

  claimDecisions() {
    const decided = this.file.claims.map((c) => c.key);
    const onAttached = this.read.claims
      .filter((c) => this.attachedEvent(c.occurrence))
      .map((c) => c.key);
    // Claims on attached events need a decision; claims on new events may have one for rivals.
    this.coverage(
      "claims",
      [
        ...new Set([
          ...onAttached,
          ...decided.filter((k) => this.claims.has(k)),
        ]),
      ],
      decided
    );
    for (const d of this.file.claims) {
      const claim = this.claims.get(d.key);
      if (!claim) {
        continue;
      }
      if (d.decision === "new") {
        for (const rival of d.rivals) {
          this.shown(rival.claim, `${d.key}.rivals`);
        }
        continue;
      }
      this.shown(d.claim, d.key);
      const event = this.attachedEvent(claim.occurrence);
      const known = event ? this.ctx.eventClaims.get(event) : undefined;
      if (!event) {
        this.fail(
          `${d.key}: same_as is only for a claim on an event you attach to; ${claim.occurrence} is new`
        );
      } else if (known && !known.has(d.claim)) {
        this.fail(
          `${d.key}: ${d.claim} is not a claim of ${event}; same_as joins claims on the same event`
        );
      }
    }
  }

  relations() {
    for (const r of this.file.relations) {
      if (r.index >= this.read.relations.length) {
        this.fail(
          `relations: index ${r.index} is past your ${this.read.relations.length} relations`
        );
      }
      if (r.decision === "existing") {
        this.shown(r.relation, `relations[${r.index}]`);
      }
    }
    this.coverage(
      "relations",
      this.read.relations.map((_, i) => String(i)),
      this.file.relations.map((r) => String(r.index))
    );
  }

  updates() {
    const updated = new Set<string>();
    for (const u of this.file.updates) {
      const o = this.occurrences.get(u.occurrence);
      if (!o) {
        this.fail(`updates: ${u.occurrence} is not one of your occurrences`);
        continue;
      }
      if (o.background) {
        this.fail(
          `updates: ${u.occurrence} is background, not news; give updates only for news`
        );
      }
      if (updated.has(u.occurrence)) {
        this.fail(
          `updates: ${u.occurrence} has two updates; give one per occurrence`
        );
      }
      updated.add(u.occurrence);
      for (const key of u.claims) {
        if (this.claims.get(key)?.occurrence !== u.occurrence) {
          this.fail(`updates: ${key} is not a claim of ${u.occurrence}`);
        }
      }
    }
  }

  markers() {
    const keys = new Set([
      ...this.read.entities.map((e) => e.key),
      ...this.read.occurrences.map((o) => o.key),
      ...this.read.claims.map((c) => c.key),
    ]);
    for (const m of this.file.markers) {
      if (!(keys.has(m.subject) || this.ctx.seen.has(m.subject))) {
        this.fail(
          `markers: ${m.subject} is neither a key of this document nor an ID you were shown`
        );
      }
    }
  }
}

export const checkFile = (
  file: FileSubmission,
  read: ResolvedRead,
  ctx: FileContext
): FileVerdict => {
  const check = new FileChecker(file, read, ctx);
  check.entities();
  check.occurrenceDecisions();
  check.claimDecisions();
  check.relations();
  check.updates();
  check.markers();
  return check.errors.length > 0
    ? { ok: false, errors: check.errors }
    : { ok: true, file };
};
