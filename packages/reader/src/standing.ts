import { standingOfLabel } from "@world-ledger/ledger/vocabulary";
import type { Standing, TrustLabel } from "@world-ledger/ledger/vocabulary";

// What a reader sees of a trust label: five standings, each with a mark shape as well as a colour,
// so the standing never rests on colour alone (DESIGN.md §3).
export { standings, trustLabels } from "@world-ledger/ledger/vocabulary";
export type { Standing, TrustLabel } from "@world-ledger/ledger/vocabulary";

export const standingNames: Record<Standing, string> = {
  established: "Established",
  one_bloc: "Within one bloc",
  disputed: "Disputed",
  uncorroborated: "Not yet corroborated",
  doubtful: "Doubtful",
};

export const standingMeanings: Record<Standing, string> = {
  established:
    "Independent sources in more than one bloc agree, or a party admits something against its interest.",
  one_bloc: "Independent sources agree, all of them in one bloc.",
  disputed: "Credible accounts conflict.",
  uncorroborated: "One origin so far.",
  doubtful: "The evidence weighs against it.",
};

export const standingOf = (label: TrustLabel | null): Standing =>
  label ? standingOfLabel[label] : "uncorroborated";

// The weakest first: a statement takes the weakest standing among what it rests on.
const WEAKEST_FIRST: readonly Standing[] = [
  "disputed",
  "doubtful",
  "uncorroborated",
  "one_bloc",
];

/**
 * A statement resting on several claims: disputed if any is, then doubtful, then not yet
 * corroborated; within one bloc if any is; established only if all are. Nothing to rest on is not
 * yet corroborated.
 */
export const combineStandings = (list: readonly Standing[]): Standing => {
  if (list.length === 0) {
    return "uncorroborated";
  }
  return WEAKEST_FIRST.find((s) => list.includes(s)) ?? "established";
};

/** Anything short of established: prose marks these at rest. */
export const isException = (standing: Standing): boolean =>
  standing !== "established";

// At a glance (tiles, timelines, cards) only conflict and doubt are flagged: most fresh news is
// not yet corroborated, and flagging all of it would flag nothing.
export const isAlarm = (standing: Standing): boolean =>
  standing === "disputed" || standing === "doubtful";
