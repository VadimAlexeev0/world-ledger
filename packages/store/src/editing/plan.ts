import type {
  assessment,
  claimRelation,
  correction,
  edition,
  marker,
  story,
  storyLink,
  storyTopic,
  topic,
} from "@world-ledger/db/schema/ledger";
import { newId } from "@world-ledger/domain/ids";
import { TRUST_RULES_VERSION } from "@world-ledger/domain/trust";
import type { TrustLabel } from "@world-ledger/domain/vocabulary";

import type { SearchRow } from "../filing/plan";
import type { Touched } from "../filing/types";
import type { StoryEdit } from "./types";

// The pure half of an edit: the editor's result and the ledger as it is now become the rows to
// write. References that no longer hold are left out with a note; nothing here touches the database.

type Insert<T extends { $inferInsert: unknown }> = T["$inferInsert"];

/** What the writer read just before planning. */
export interface EditState {
  // The story's current revision; null when the story is no longer live.
  revision: number | null;
  // Where each referenced claim, event and story now lives: itself, another record, or nowhere.
  live: ReadonlyMap<string, string | null>;
  // Current labels of the claims assessed.
  labels: ReadonlyMap<string, TrustLabel | null>;
  // Topics the ledger holds by slug, and each topic's latest edition revision.
  topics: ReadonlyMap<string, string>;
  topicRevisions: ReadonlyMap<string, number>;
  // The live events of each story merged into this one, kept so the merge can be undone.
  storyEvents?: ReadonlyMap<string, string[]>;
}

export interface EditPlan {
  assessments: Insert<typeof assessment>[];
  claimLabels: {
    id: string;
    label: TrustLabel;
    changed: boolean;
    judgedKey: string;
  }[];
  relationLabels: { id: string; label: TrustLabel }[];
  sameAs: { claimId: string; otherId: string }[];
  rivals: Insert<typeof claimRelation>[];
  storyMerges: string[];
  moves: { claimId: string; eventId: string }[];
  eventMerges: { fromId: string; intoId: string }[];
  // Stories opened for events moved out, then the moves themselves.
  newStories: Insert<typeof story>[];
  regroups: { eventId: string; fromStoryId: string; toStoryId: string }[];
  // The merges of stories and the regroups, each a correction the owner can undo; decided when
  // written.
  corrections: Omit<Insert<typeof correction>, "decidedAt">[];
  topics: Insert<typeof topic>[];
  storyTopics: Insert<typeof storyTopic>[];
  storyLinks: Insert<typeof storyLink>[];
  editions: Insert<typeof edition>[];
  story: {
    title: string;
    status: StoryEdit["write"]["edition"]["status"];
    significance: number;
    revision: number;
  };
  headlines: { eventId: string; headline: string }[];
  markers: Insert<typeof marker>[];
  search: SearchRow[];
  touched: Touched;
  notes: string[];
}

export type EditPlanResult =
  | { ok: true; plan: EditPlan }
  | { ok: false; errors: string[] };

const unique = (ids: Iterable<string>) => [...new Set(ids)];

/** The rows an edit writes, or why it cannot be written at all. */
export const planEdit = (
  edit: StoryEdit,
  state: EditState,
  idOf: (prefix: string) => string = newId
): EditPlanResult => {
  if (state.revision === null) {
    return {
      ok: false,
      errors: [`story ${edit.storyId} is no longer in the ledger as itself`],
    };
  }
  if (state.revision >= edit.revision) {
    return {
      ok: false,
      errors: [
        `story ${edit.storyId} already has edition ${state.revision}, not older than this one (${edit.revision})`,
      ],
    };
  }
  const notes: string[] = [];
  // A reference holds when the record is still itself: not merged elsewhere, not deleted.
  const holds = (id: string, what: string) => {
    const ok = state.live.get(id) === id;
    if (!ok) {
      notes.push(
        `left out ${what} ${id}, which is no longer in the ledger as itself`
      );
    }
    return ok;
  };
  const touchedClaims = new Set<string>();
  const touchedEvents = new Set<string>();
  const touchedStories = new Set<string>([edit.storyId]);

  const judged = edit.assessments.filter((a) =>
    holds(a.claimId, "the judgement of")
  );
  const assessments = judged.map((a) => ({
    id: idOf("asm"),
    claimId: a.claimId,
    dimensions: { ...a.dimensions },
    incentives: a.incentives,
    rationale: a.rationale,
    label: a.label,
    rulesVersion: TRUST_RULES_VERSION,
    evidenceKey: a.evidenceKey,
    sessionId: edit.sessionId,
  }));
  const claimLabels = judged.map((a) => {
    touchedClaims.add(a.claimId);
    return {
      id: a.claimId,
      label: a.label,
      changed: state.labels.get(a.claimId) !== a.label,
      judgedKey: a.evidenceKey,
    };
  });

  const sameAs = edit.relinks
    .filter((r) => r.kind === "same_as")
    .filter(
      (r) =>
        holds(r.claimId, "the merge of") && holds(r.otherId, "the merge into")
    )
    .map((r) => {
      touchedClaims.add(r.claimId);
      touchedClaims.add(r.otherId);
      return { claimId: r.claimId, otherId: r.otherId };
    });
  const rivals = edit.relinks.flatMap((r) => {
    if (
      r.kind === "same_as" ||
      !(holds(r.claimId, "the link of") && holds(r.otherId, "the link to"))
    ) {
      return [];
    }
    touchedClaims.add(r.claimId);
    touchedClaims.add(r.otherId);
    return [{ claimId: r.claimId, otherClaimId: r.otherId, kind: r.kind }];
  });

  const corrections: EditPlan["corrections"] = [];
  const mergedStories = edit.merges.filter(
    (m) => m.kind === "story" && holds(m.fromId, "the merge of story")
  );
  const storyMerges = mergedStories.map((m) => {
    touchedStories.add(m.fromId);
    // Recorded on the story it joined, which stays itself, so an undo can find it (owner, 9 Dec
    // 2026: the editor reorganises stories, and each reorganisation can be undone).
    corrections.push({
      id: idOf("cor"),
      subjectKind: "story",
      subjectId: edit.storyId,
      action: "audit_edit",
      payload: {
        fix: "story_merge",
        fromStoryId: m.fromId,
        intoStoryId: edit.storyId,
        eventIds: state.storyEvents?.get(m.fromId) ?? [],
      },
      status: "applied",
      author: edit.sessionId,
      reason: m.rationale,
    });
    return m.fromId;
  });
  const newStories: EditPlan["newStories"] = [];
  const regroups = (edit.regroups ?? [])
    .filter(
      (r) =>
        holds(r.eventId, "the regroup of event") &&
        (r.storyId === null || holds(r.storyId, "the regroup into story"))
    )
    .map((r) => {
      let toStoryId = r.storyId;
      if (toStoryId === null) {
        toStoryId = idOf("st");
        newStories.push({ id: toStoryId, title: r.title ?? "" });
      }
      touchedEvents.add(r.eventId);
      touchedStories.add(toStoryId);
      corrections.push({
        id: idOf("cor"),
        subjectKind: "event",
        subjectId: r.eventId,
        action: "audit_edit",
        payload: {
          fix: "regroup",
          eventId: r.eventId,
          fromStoryId: edit.storyId,
          toStoryId,
          newStory: r.storyId === null,
        },
        status: "applied",
        author: edit.sessionId,
        reason: r.rationale,
      });
      return { eventId: r.eventId, fromStoryId: edit.storyId, toStoryId };
    });
  const leaving = new Set(regroups.map((r) => r.eventId));
  const moves = edit.moves.filter(
    (m) => holds(m.claimId, "the move of") && holds(m.eventId, "the move to")
  );
  for (const m of moves) {
    touchedClaims.add(m.claimId);
    touchedEvents.add(m.eventId);
  }
  const eventMerges = edit.merges
    .filter(
      (m) =>
        m.kind === "event" &&
        holds(m.fromId, "the merge of event") &&
        holds(m.intoId, "the merge into event")
    )
    .map((m) => {
      touchedEvents.add(m.fromId);
      touchedEvents.add(m.intoId);
      return { fromId: m.fromId, intoId: m.intoId };
    });

  const { write } = edit;
  const topicIds: string[] = [];
  const topics: Insert<typeof topic>[] = [];
  const topicOf = (choice: StoryEdit["write"]["topics"][number]): string => {
    if ("id" in choice) {
      return choice.id;
    }
    const known =
      state.topics.get(choice.slug) ??
      topics.find((t) => t.slug === choice.slug)?.id;
    if (known) {
      return known;
    }
    const id = idOf("tp");
    topics.push({ id, slug: choice.slug, name: choice.name });
    return id;
  };
  for (const choice of write.topics) {
    topicIds.push(topicOf(choice));
  }
  const storyTopics = unique(topicIds).map((topicId) => ({
    storyId: edit.storyId,
    topicId,
  }));
  const storyLinks = write.storyLinks
    .filter((l) => holds(l.toStoryId, "the link to story"))
    .map((l) => ({
      fromStoryId: edit.storyId,
      toStoryId: l.toStoryId,
      type: l.type,
      rationale: l.rationale,
    }));
  const editions: Insert<typeof edition>[] = [
    {
      subjectKind: "story",
      subjectId: edit.storyId,
      revision: edit.revision,
      body: write.edition,
      sessionId: edit.sessionId,
    },
    ...write.topicSummaries.map((s) => {
      const topicId = topicOf(s.topic);
      return {
        subjectKind: "topic" as const,
        subjectId: topicId,
        revision: (state.topicRevisions.get(topicId) ?? 0) + 1,
        body: { summary: s.summary },
        sessionId: edit.sessionId,
      };
    }),
  ];
  const headlines = Object.entries(write.edition.eventHeadlines)
    .filter(([id]) => !leaving.has(id) && holds(id, "the headline of event"))
    .map(([eventId, headline]) => {
      touchedEvents.add(eventId);
      return { eventId, headline };
    });
  const markers = write.markers.map((m) => ({
    id: idOf("mk"),
    subjectKind: m.subjectKind,
    subjectId: m.subjectId,
    kind: "note" as const,
    origin: "model" as const,
    reason: m.reason,
    evidence: { session: edit.sessionId, story: edit.storyId },
    priority: m.priority,
  }));
  const search: SearchRow[] = [
    { kind: "story", id: edit.storyId, text: write.edition.title },
    ...newStories.map((s) => ({
      kind: "story" as const,
      id: s.id ?? "",
      text: s.title,
    })),
    ...headlines.map((h) => ({
      kind: "event" as const,
      id: h.eventId,
      text: h.headline,
    })),
  ];
  return {
    ok: true,
    plan: {
      assessments,
      claimLabels,
      relationLabels: edit.relations.map((r) => ({
        id: r.relationId,
        label: r.label,
      })),
      sameAs,
      rivals,
      storyMerges,
      moves,
      eventMerges,
      newStories,
      regroups,
      corrections,
      topics,
      storyTopics,
      storyLinks,
      editions,
      story: {
        title: write.edition.title,
        status: write.edition.status,
        significance: write.edition.significance,
        revision: edit.revision,
      },
      headlines,
      markers,
      search,
      touched: {
        story: [...touchedStories],
        event: [...touchedEvents],
        claim: [...touchedClaims],
        relation: edit.relations.map((r) => r.relationId),
        topic: unique([
          ...topicIds,
          ...editions
            .filter((e) => e.subjectKind === "topic")
            .map((e) => e.subjectId),
        ]),
      },
      notes,
    },
  };
};
