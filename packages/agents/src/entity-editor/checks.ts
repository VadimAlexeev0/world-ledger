import {
  checkProfile,
  confirmedEdition,
  revisedEdition,
} from "@world-ledger/domain/contracts/check-profile";
import type { CheckedProfile } from "@world-ledger/domain/contracts/check-profile";
import {
  checkUpkeep,
  emptyUpkeep,
} from "@world-ledger/domain/contracts/check-upkeep";
import type { ResolvedUpkeep } from "@world-ledger/domain/contracts/check-upkeep";
import type {
  EntityCheckSubmission,
  EntityEdition,
  ProfileSubmission,
  UpkeepSubmission,
} from "@world-ledger/domain/contracts/entity-editor";
import type { WikidataItem } from "@world-ledger/domain/wikidata";

import type { Memory } from "../harness/session";
import type { Verdict } from "../harness/tools";
import {
  dossierOf,
  editorMemory,
  itemOf,
  loadShownClaims,
  noteSetAside,
  profileContext,
  upkeepContext,
} from "./memory";
import type { EntityEditorContext } from "./ports";
import { EMPTY_FIX } from "./prompt";

// The entity editor's submissions as code judges them: upkeep, profile, self-check. What the
// self-check accepts is what goes to the Ledger writer's profile call.

export interface EntityEditorResult {
  entityId: string;
  upkeep: ResolvedUpkeep;
  // A new one-line description, or null to keep the current one.
  description: string | null;
  edition: EntityEdition;
  // What the self-check changed and why, or null when it confirmed.
  revised: string | null;
  // The entity's Wikidata item as read for this session: its own, or the one it was given.
  item: WikidataItem | null;
  // The edition the session read, and the ledger clock it read at.
  revision: number;
  clock: number;
  // What code set aside, such as an upkeep it could not accept.
  notes: string[];
}

// WRITING.md §7: a revision reason is shown in the peek's footer.
const REASON_WORDS = 12;

const accepted = (result: unknown, notes: string[]): Verdict => ({
  ok: true,
  result,
  ...(notes.length > 0 ? { note: `Code ${notes.join("; ")}.` } : {}),
});

const citedIds = (input: {
  profile?: { cites: string[] }[];
  upkeep?: UpkeepSubmission;
}): string[] => [
  ...(input.profile ?? []).flatMap((s) => s.cites),
  ...(input.upkeep?.relations ?? []).flatMap((r) => [
    ...r.dated_by,
    ...r.add_backing.map((b) => b.claim),
  ]),
  ...(input.upkeep?.new_relations ?? []).flatMap((r) => [
    ...r.dated_by,
    ...r.backing.map((b) => b.claim),
  ]),
];

/** The Wikidata item for a QID the editor gave, read once and remembered. */
export const readGivenItem = async (
  ctx: EntityEditorContext,
  memory: Memory,
  qid: string | null
): Promise<WikidataItem | null> => {
  if (!qid) {
    return null;
  }
  const m = editorMemory(memory);
  if (!(m.items && qid in m.items)) {
    const item = await ctx.ports.wikidataItem(qid).catch(() => null);
    m.items = { ...m.items, [qid]: item };
  }
  return m.items?.[qid] ?? null;
};

export const checkUpkeepPhase = async (
  input: UpkeepSubmission,
  ctx: EntityEditorContext,
  memory: Memory
): Promise<Verdict> => {
  await loadShownClaims(ctx, memory, citedIds({ upkeep: input }));
  const checked = checkUpkeep(input, upkeepContext(memory));
  return checked.ok
    ? accepted(checked.upkeep, checked.notes)
    : { ok: false, errors: checked.errors };
};

/** An upkeep that keeps being rejected is set aside, so the profile still gets written. */
export const setUpkeepAside = (
  _results: Record<string, unknown>,
  errors: string[],
  memory: Memory
): ResolvedUpkeep => {
  noteSetAside(
    memory,
    `upkeep set aside after repeated rejection: ${errors.slice(0, 2).join("; ")}`
  );
  return emptyUpkeep();
};

export const checkProfilePhase = async (
  input: ProfileSubmission,
  ctx: EntityEditorContext,
  results: Record<string, unknown>,
  memory: Memory
): Promise<Verdict> => {
  await loadShownClaims(ctx, memory, citedIds({ profile: input.profile }));
  const upkeep = results.upkeep as ResolvedUpkeep;
  const checked = checkProfile(input, profileContext(memory, upkeep.qid));
  return checked.ok
    ? accepted(checked.profile, checked.notes)
    : { ok: false, errors: checked.errors };
};

const resultOf = (
  memory: Memory,
  upkeep: ResolvedUpkeep,
  profile: CheckedProfile,
  edition: EntityEdition,
  revised: string | null
): EntityEditorResult => {
  const dossier = dossierOf(memory);
  return {
    entityId: dossier.entity.id,
    upkeep,
    description: profile.description,
    edition,
    revised,
    item: itemOf(memory, upkeep.qid),
    revision: dossier.revision,
    clock: dossier.clock,
    notes: editorMemory(memory).notes ?? [],
  };
};

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

/** The self-check: a confirmation, or a corrected profile or upkeep that passes every check again. */
export const checkReviewPhase = async (
  input: EntityCheckSubmission,
  ctx: EntityEditorContext,
  results: Record<string, unknown>,
  memory: Memory
): Promise<Verdict> => {
  const upkeep = results.upkeep as ResolvedUpkeep;
  const profile = results.profile as CheckedProfile;
  if (input.verdict === "confirm") {
    return accepted(
      resultOf(
        memory,
        upkeep,
        profile,
        confirmedEdition(profile.profile),
        null
      ),
      []
    );
  }
  if (!(input.profile || input.upkeep)) {
    return { ok: false, errors: [EMPTY_FIX] };
  }
  const reason = input.reason?.trim();
  const words = reason?.split(/\s+/u).length ?? 0;
  if (!reason || words > REASON_WORDS) {
    return {
      ok: false,
      errors: [
        `reason: say what was wrong in at most ${REASON_WORDS} words; readers see it beside the revised sentence`,
      ],
    };
  }
  await loadShownClaims(
    ctx,
    memory,
    citedIds({ profile: input.profile?.profile, upkeep: input.upkeep })
  );
  const errors: string[] = [];
  const notes: string[] = [];
  let nextUpkeep = upkeep;
  if (input.upkeep) {
    const checked = checkUpkeep(input.upkeep, upkeepContext(memory));
    if (checked.ok) {
      nextUpkeep = checked.upkeep;
      notes.push(...checked.notes);
    } else {
      errors.push(...checked.errors);
    }
  }
  await readGivenItem(ctx, memory, nextUpkeep.qid);
  let nextProfile = profile;
  if (input.profile) {
    const checked = checkProfile(
      input.profile,
      profileContext(memory, nextUpkeep.qid)
    );
    if (checked.ok) {
      nextProfile = checked.profile;
      notes.push(...checked.notes);
    } else {
      errors.push(...checked.errors);
    }
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  if (same(nextUpkeep, upkeep) && same(nextProfile, profile)) {
    return { ok: false, errors: [EMPTY_FIX] };
  }
  const edition = same(nextProfile.profile, profile.profile)
    ? confirmedEdition(nextProfile.profile)
    : revisedEdition(profile.profile, nextProfile.profile, reason);
  return accepted(
    resultOf(memory, nextUpkeep, nextProfile, edition, reason),
    notes
  );
};

/** A self-check that cannot express its fixes keeps what it was checking, flagged. */
export const keepUnrevised = (
  results: Record<string, unknown>,
  errors: string[],
  memory: Memory
): EntityEditorResult => {
  const profile = results.profile as CheckedProfile;
  noteSetAside(
    memory,
    `self-check could not submit its fixes: ${errors.slice(0, 2).join("; ")}`
  );
  return resultOf(
    memory,
    results.upkeep as ResolvedUpkeep,
    profile,
    confirmedEdition(profile.profile),
    null
  );
};
