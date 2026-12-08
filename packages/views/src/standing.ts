import {
  standings as verdicts,
  standingOfLabel,
} from "@world-ledger/domain/vocabulary";
import type { TrustLabel } from "@world-ledger/domain/vocabulary";

// What a reader sees of a trust label: five standings, each with a mark shape as well as a colour,
// so the standing never rests on colour alone (design.md §3). A claim no editor has judged yet is
// "unjudged", not one of the five: it has no verdict to show (owner, 21 Oct).
export const standings = [...verdicts, "unjudged"] as const;
export type Standing = (typeof standings)[number];
export { trustLabels } from "@world-ledger/domain/vocabulary";
export type { TrustLabel } from "@world-ledger/domain/vocabulary";

export const standingNames: Record<Standing, string> = {
  established: "Established",
  one_bloc: "Within one bloc",
  disputed: "Disputed",
  uncorroborated: "Not yet corroborated",
  doubtful: "Doubtful",
  unjudged: "Not yet judged",
};

export const standingMeanings: Record<Standing, string> = {
  established:
    "Independent sources in more than one bloc agree, or a party admits something against its interest.",
  one_bloc: "Independent sources agree, all of them in one bloc.",
  disputed: "Credible accounts conflict.",
  uncorroborated: "One origin so far.",
  doubtful: "The evidence weighs against it.",
  unjudged:
    "The editor hasn't judged it yet; it takes its standing when the story is next edited.",
};

export const standingOf = (label: TrustLabel | null): Standing =>
  label ? standingOfLabel[label] : "unjudged";

// The weakest first: a statement takes the weakest standing among what it rests on. An unjudged
// claim comes after conflict and doubt, which still set the mark, and before any verdict.
const WEAKEST_FIRST: readonly Standing[] = [
  "disputed",
  "doubtful",
  "unjudged",
  "uncorroborated",
  "one_bloc",
];

/**
 * A statement resting on several claims: disputed if any is, then doubtful, then not yet judged,
 * then not yet corroborated; within one bloc if any is; established only if all are. Nothing to
 * rest on is not yet corroborated.
 */
export const combineStandings = (list: readonly Standing[]): Standing => {
  if (list.length === 0) {
    return "uncorroborated";
  }
  return WEAKEST_FIRST.find((s) => list.includes(s)) ?? "established";
};

const STANDING_SET: ReadonlySet<string> = new Set(standings);

/** Every standing a view holds, wherever it sits: a sheet's key lists the glyphs it shows. */
export const standingsIn = (view: unknown): Set<Standing> => {
  const found = new Set<Standing>();
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) {
        walk(item);
      }
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, inner] of Object.entries(value)) {
        if (key === "standing" && STANDING_SET.has(inner as string)) {
          found.add(inner as Standing);
        } else {
          walk(inner);
        }
      }
    }
  };
  walk(view);
  return found;
};

/** Anything short of established: prose marks these at rest. */
export const isException = (standing: Standing): boolean =>
  standing !== "established";

// At a glance (tiles, timelines, cards) only conflict and doubt are flagged: most fresh news is
// not yet corroborated, and flagging all of it would flag nothing.
export const isAlarm = (standing: Standing): boolean =>
  standing === "disputed" || standing === "doubtful";
