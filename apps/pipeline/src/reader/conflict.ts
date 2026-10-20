import type { ReaderResult } from "@world-ledger/agent/reader/checks";
import {
  noteCandidates,
  readerMemory,
} from "@world-ledger/agent/reader/memory";
import type {
  CandidateEvent,
  Candidates,
} from "@world-ledger/agent/reader/ports";
import { escape } from "@world-ledger/agent/reader/render-text";
import type { AgentSpec, SessionState } from "@world-ledger/agent/session";
import type { FileSubmission } from "@world-ledger/ledger/contracts/reader";
import type { FilingConflict } from "@world-ledger/store/filing/types";

// A freshness conflict (ARCHITECTURE.md §4): events sharing an occurrence's entities and time were
// filed while the session worked. The session gets one more turn, in its check phase, with those
// events shown beside what it filed: it confirms, or fixes its filing to attach to one. The events
// join its candidates, so the check's own validation accepts them.

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const filedAs = (d: FileSubmission["occurrences"][number] | undefined) => {
  if (d?.decision === "new_event") {
    return `filed as a new event in ${d.story}`;
  }
  if (d?.decision === "new_story") {
    return d.with
      ? `filed as joining the new story of ${d.with}`
      : `filed as opening the new story "${escape(d.story_title ?? "")}"`;
  }
  return "filed";
};

const eventLines = (e: CandidateEvent): string[] => [
  `  ${e.id}: "${escape(e.headline)}" — ${day(e.start)} ${e.precision}${e.place ? ` · ${escape(e.place)}` : ""} · story ${e.storyId} "${escape(e.storyTitle)}" · ${e.why}`,
  ...e.claims.map((c) => {
    const tags = [c.central ? "central" : null, c.label ?? "unjudged", c.time]
      .filter(Boolean)
      .join(", ");
    return `    ${c.id} [${tags}] ${escape(c.proposition)} — ${escape(c.asserters)}`;
  }),
  ...(e.moreClaims > 0 ? [`    … ${e.moreClaims} more claims`] : []),
];

/** The new events beside the occurrences they may be, and what to do about them. */
export const renderConflict = (
  result: ReaderResult,
  conflict: FilingConflict
): string => {
  const decisions = new Map(result.file.occurrences.map((d) => [d.key, d]));
  const sections = Object.entries(conflict.byOccurrence).flatMap(
    ([key, events]) => {
      const o = result.read.occurrences.find((x) => x.key === key);
      return [
        `For ${key} "${escape(o?.headline ?? key)}" (${o ? day(o.time.start) : "?"}), ${filedAs(decisions.get(key))}:`,
        ...events.flatMap(eventLines),
      ];
    }
  );
  return [
    "Before your filing was written, the ledger gained these events, filed from other documents while you worked. Each shares entities and dates with an occurrence you are filing as new.",
    "",
    ...sections,
    "",
    "If one is the same happening as your occurrence, fix your filing: under file, attach that occurrence to the event, and give each of its claims a decision, same_as the event's claim that states the same proposition, or new. If none is, confirm. Call submit_check.",
  ].join("\n");
};

/** The conflict's events added to what the session was shown, at the conflict's clock. */
const withConflict = (
  candidates: Candidates | undefined,
  conflict: FilingConflict
): Candidates => {
  const base: Candidates = candidates ?? {
    events: {},
    stories: [],
    relations: [],
    newEntities: {},
    clock: 0,
  };
  const events = { ...base.events };
  for (const [key, found] of Object.entries(conflict.byOccurrence)) {
    const shown = events[key] ?? [];
    events[key] = [
      ...found,
      ...shown.filter((e) => !found.some((f) => f.id === e.id)),
    ];
  }
  return { ...base, events, clock: conflict.clock };
};

/**
 * The finished session, running again in its check phase with the conflict before it. Its record
 * is the one the check accepted, so a fix patches what would have been filed.
 */
export const reopenForConflict = <Ctx>(
  spec: AgentSpec<Ctx>,
  state: SessionState,
  conflict: FilingConflict
): SessionState => {
  const check = spec.phases.findIndex((p) => p.name === "check");
  const result = state.results.check as ReaderResult;
  const memory = structuredClone(state.memory);
  noteCandidates(
    memory,
    withConflict(readerMemory(memory).candidates, conflict)
  );
  return {
    ...state,
    status: "running",
    outcome: null,
    phase: check,
    entered: true,
    rejections: 0,
    nudges: 0,
    memory,
    results: { ...state.results, read: result.read, file: result.file },
    messages: [
      ...state.messages,
      { role: "user", content: renderConflict(result, conflict) },
    ],
  };
};
