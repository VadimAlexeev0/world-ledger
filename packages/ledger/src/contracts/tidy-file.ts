import type { ResolvedRead } from "./check-read";
import type { FileSubmission } from "./reader";

// What code can safely correct in a filing instead of rejecting it, which would cost a turn:
// decisions nothing needed, exact repeats, and keys code itself merged. Each correction is named
// back to the model. Judgements (which event, which story, which claim) are never touched.

export interface TidiedFile {
  file: FileSubmission;
  notes: string[];
}

interface Keyed {
  key: string;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Drops decisions for keys outside `wanted` and exact repeats; differing repeats stay for the checker. */
const keepWanted = <T extends Keyed>(
  label: string,
  items: T[],
  wanted: ReadonlySet<string>,
  notes: string[]
): T[] => {
  const kept: T[] = [];
  for (const item of items) {
    if (!wanted.has(item.key)) {
      notes.push(
        `dropped the ${label} decision for ${item.key}, which needs none`
      );
    } else if (kept.some((k) => same(k, item))) {
      notes.push(`dropped a repeated ${label} decision for ${item.key}`);
    } else {
      kept.push(item);
    }
  }
  return kept;
};

/** Decisions on an occurrence code merged into another move to it, unless it has its own. */
const remapOccurrences = (
  occurrences: FileSubmission["occurrences"],
  merged: Record<string, string>,
  notes: string[]
): FileSubmission["occurrences"] => {
  const own = new Set(occurrences.map((o) => o.key).filter((k) => !merged[k]));
  return occurrences.flatMap((o) => {
    const root = merged[o.key];
    const moved =
      o.decision === "new_story" && o.with && merged[o.with]
        ? { ...o, with: merged[o.with] }
        : o;
    if (!root) {
      return [moved];
    }
    if (own.has(root)) {
      notes.push(
        `dropped the decision for ${o.key}, merged into ${root}, which has its own`
      );
      return [];
    }
    own.add(root);
    notes.push(
      `moved the decision for ${o.key} to ${root}, which it was merged into`
    );
    return [{ ...moved, key: root }];
  });
};

const updateUnfit = (
  o: ResolvedRead["occurrences"][number] | undefined,
  repeated: boolean
): string | null => {
  if (!o) {
    return "no such occurrence";
  }
  if (o.background) {
    return "it is background";
  }
  return repeated ? "it already has one" : null;
};

const tidyUpdates = (
  updates: FileSubmission["updates"],
  read: ResolvedRead,
  notes: string[]
): FileSubmission["updates"] => {
  const occurrences = new Map(read.occurrences.map((o) => [o.key, o]));
  const claimOf = new Map(read.claims.map((c) => [c.key, c.occurrence]));
  const done = new Set<string>();
  return updates.flatMap((u) => {
    const key = read.merged[u.occurrence] ?? u.occurrence;
    const o = occurrences.get(key);
    const unfit = updateUnfit(o, done.has(key));
    if (unfit) {
      notes.push(`dropped the update for ${u.occurrence}: ${unfit}`);
      return [];
    }
    done.add(key);
    const claims = u.claims.filter((c) => claimOf.get(c) === key);
    if (claims.length < u.claims.length) {
      notes.push(`kept only ${key}'s own claims in its update`);
    }
    return claims.length > 0 ? [{ ...u, occurrence: key, claims }] : [];
  });
};

const tidyRelations = (
  relations: FileSubmission["relations"],
  count: number,
  notes: string[]
): FileSubmission["relations"] => {
  const kept: FileSubmission["relations"] = [];
  for (const r of relations) {
    if (r.index >= count) {
      notes.push(
        `dropped the decision for relation ${r.index}, past your ${count}`
      );
    } else if (kept.some((k) => same(k, r))) {
      notes.push(`dropped a repeated decision for relation ${r.index}`);
    } else {
      kept.push(r);
    }
  }
  return kept;
};

type OccurrenceDecision = FileSubmission["occurrences"][number];

/**
 * An occurrence that joins another's new story, when that other now attaches to a ledger event or
 * opens an event in a ledger story, joins that story instead: it meant to sit beside it. This is
 * what a switch in the self-check leaves behind, and rejecting it cost a turn each time.
 */
const rejoin = (
  occurrences: OccurrenceDecision[],
  storyOfEvent: ReadonlyMap<string, string>,
  notes: string[]
): OccurrenceDecision[] => {
  const byKey = new Map(occurrences.map((o) => [o.key, o]));
  const storyOf = (d: OccurrenceDecision | undefined): string | null => {
    if (d?.decision === "attach") {
      return storyOfEvent.get(d.event) ?? null;
    }
    return d?.decision === "new_event" ? d.story : null;
  };
  return occurrences.map((o) => {
    if (o.decision !== "new_story" || !o.with) {
      return o;
    }
    const story = storyOf(byKey.get(o.with));
    if (!story) {
      return o;
    }
    notes.push(
      `${o.key} joined ${o.with}'s new story, but ${o.with} is filed in ${story}, so ${o.key} is now a new event in ${story}`
    );
    return { key: o.key, decision: "new_event", story };
  });
};

export const tidyFile = (
  file: FileSubmission,
  read: ResolvedRead,
  storyOfEvent: ReadonlyMap<string, string> = new Map()
): TidiedFile => {
  const notes: string[] = [];
  const occurrences = rejoin(
    remapOccurrences(file.occurrences, read.merged, notes),
    storyOfEvent,
    notes
  );
  return {
    file: {
      entities: keepWanted(
        "entity",
        file.entities,
        new Set(read.entities.filter((e) => !e.ref).map((e) => e.key)),
        notes
      ),
      occurrences: keepWanted(
        "occurrence",
        occurrences,
        new Set(read.occurrences.map((o) => o.key)),
        notes
      ),
      claims: keepWanted(
        "claim",
        file.claims,
        new Set(read.claims.map((c) => c.key)),
        notes
      ),
      relations: tidyRelations(file.relations, read.relations.length, notes),
      updates: tidyUpdates(file.updates, read, notes),
      markers: file.markers.map((m) => ({
        ...m,
        subject: read.merged[m.subject] ?? m.subject,
      })),
    },
    notes,
  };
};
