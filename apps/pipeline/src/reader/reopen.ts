import type {
  AgentSpec,
  Memory,
  SessionState,
} from "@world-ledger/agents/harness/session";
import type { ReaderResult } from "@world-ledger/agents/reader/checks";
import {
  noteCandidates,
  readerMemory,
} from "@world-ledger/agents/reader/memory";
import type {
  CandidateEvent,
  Candidates,
} from "@world-ledger/agents/reader/ports";
import { renderCandidates } from "@world-ledger/agents/reader/render";
import { escape } from "@world-ledger/agents/reader/render-text";
import type { FileSubmission } from "@world-ledger/domain/contracts/reader";
import type { FilingConflict } from "@world-ledger/store/filing/types";

// When the Ledger writer cannot take a filing as it stands, the session gets one more turn in its
// check phase, with the record the check accepted (architecture.md §4):
// - a freshness conflict: events sharing an occurrence's entities and time were filed while it
//   worked; they are shown beside what it filed, and join its candidates so its checks accept them;
// - an invalid filing: a reference no longer holds; the writer's reasons are shown with the ledger's
//   current candidates, and the IDs that are gone are withdrawn from what it may use.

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

const checkPhase = <Ctx>(spec: AgentSpec<Ctx>) => {
  const index = spec.phases.findIndex((p) => p.name === "check");
  const phase = spec.phases[index];
  if (!phase) {
    throw new Error("the reader has no check phase");
  }
  return { index, phase };
};

/** How to answer in the check phase this session runs: patches in one call, or edits then finish. */
const howToAnswer = <Ctx>(spec: AgentSpec<Ctx>): string => {
  const { phase } = checkPhase(spec);
  const edits = (phase.read ?? []).map((t) => t.name);
  return edits.length > 0
    ? `Make the changes with ${edits.join(", ")}, replacing the filing decisions that change, then call ${phase.submit.name}. If nothing changes, call ${phase.submit.name} now.`
    : `Call ${phase.submit.name}: "fix", with under file only the decisions that change, or "confirm" if nothing changes.`;
};

/** The new events beside the occurrences they may be, and what to do about them. */
export const renderConflict = <Ctx>(
  spec: AgentSpec<Ctx>,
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
  // Two readers of one news, side by side, each open a story (findings.md §4): the later one is
  // told it may move into the other's, and the occurrences that join its new story follow it there.
  const opensStory = Object.keys(conflict.byOccurrence).some(
    (key) => decisions.get(key)?.decision === "new_story"
  );
  return [
    "Before your filing was written, the ledger gained these events, filed from other documents while you worked. Each shares entities and dates with an occurrence you are filing as new.",
    "",
    ...sections,
    "",
    "If one is the same happening as your occurrence, attach that occurrence to the event, and give each of its claims a decision: same_as the event's claim that states the same proposition, or new.",
    ...(opensStory
      ? [
          "If the new story you open follows the same news as a story shown here, file the occurrence that opens it as a new event in that story instead; the occurrences that join it follow it there.",
        ]
      : []),
    "Otherwise keep your filing.",
    howToAnswer(spec),
  ].join("\n");
};

/** Why the writer refused the filing, and the ledger as it is now. */
export const renderInvalid = <Ctx>(
  spec: AgentSpec<Ctx>,
  result: ReaderResult,
  reasons: string[],
  candidates: Candidates
): string =>
  [
    "The ledger writer could not file your record as it stands:",
    ...reasons.map((r) => `- ${escape(r)}`),
    "",
    "Here is what the ledger holds now that this document may belong to.",
    "",
    "<candidates>",
    renderCandidates(result.read, candidates),
    "</candidates>",
    "",
    "Change the decisions named above so they rest on what the ledger holds now: attach to an event shown here, file a new event in a story shown here, or open a new story; on an event you attach to, give each claim a decision. Use only IDs shown here. Keep every other decision as it is.",
    howToAnswer(spec),
  ].join("\n");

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
 * The finished session, running again in its check phase with a message before it. Its record is
 * the one the check accepted, so a fix changes what would have been filed.
 */
const reopen = <Ctx>(
  spec: AgentSpec<Ctx>,
  state: SessionState,
  memory: Memory,
  message: string
): SessionState => {
  const result = state.results.check as ReaderResult;
  const m = readerMemory(memory);
  if (m.working) {
    m.working = { ...m.working, file: result.file };
  }
  return {
    ...state,
    status: "running",
    outcome: null,
    phase: checkPhase(spec).index,
    entered: true,
    rejections: 0,
    nudges: 0,
    memory,
    results: { ...state.results, read: result.read, file: result.file },
    messages: [...state.messages, { role: "user", content: message }],
  };
};

export const reopenForConflict = <Ctx>(
  spec: AgentSpec<Ctx>,
  state: SessionState,
  conflict: FilingConflict
): SessionState => {
  const memory = structuredClone(state.memory);
  noteCandidates(
    memory,
    withConflict(readerMemory(memory).candidates, conflict)
  );
  return reopen(
    spec,
    state,
    memory,
    renderConflict(spec, state.results.check as ReaderResult, conflict)
  );
};

export const reopenForInvalid = <Ctx>(
  spec: AgentSpec<Ctx>,
  state: SessionState,
  refused: { invalid: string[]; gone: string[] },
  candidates: Candidates
): SessionState => {
  const memory = structuredClone(state.memory);
  noteCandidates(memory, candidates);
  const m = readerMemory(memory);
  const gone = new Set(refused.gone);
  m.seen = (m.seen ?? []).filter((id) => !gone.has(id));
  m.shownEvents = (m.shownEvents ?? []).filter((e) => !gone.has(e.id));
  return reopen(
    spec,
    state,
    memory,
    renderInvalid(
      spec,
      state.results.check as ReaderResult,
      refused.invalid,
      candidates
    )
  );
};
