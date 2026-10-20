import type { TrustLabel } from "./records";

// What a reader sees of a trust label: four standings, each with a mark shape as well as a colour,
// so the standing never rests on colour alone.
export const standings = [
  "established",
  "disputed",
  "uncorroborated",
  "doubtful",
] as const;

export type Standing = (typeof standings)[number];

export const standingNames: Record<Standing, string> = {
  established: "Established",
  disputed: "Disputed",
  uncorroborated: "Not yet corroborated",
  doubtful: "Doubtful",
};

export const standingMeanings: Record<Standing, string> = {
  established:
    "Independent sources agree, or the party's own act is reported by several independent outlets.",
  disputed: "A party able to know disputes it, or rival accounts conflict.",
  uncorroborated:
    "One origin so far: one party's word, or one outlet's own reporting.",
  doubtful: "The evidence weighs against it.",
};

export const standingOf = (label: TrustLabel | null): Standing => {
  switch (label) {
    case "confirmed":
    case "corroborated": {
      return "established";
    }
    case "contested": {
      return "disputed";
    }
    case "doubtful": {
      return "doubtful";
    }
    default: {
      return "uncorroborated";
    }
  }
};

/** A statement resting on several claims: disputed if any is, established only if all are. */
export const combineStandings = (list: readonly Standing[]): Standing => {
  if (list.includes("disputed")) {
    return "disputed";
  }
  if (list.includes("doubtful")) {
    return "doubtful";
  }
  if (list.length > 0 && list.every((s) => s === "established")) {
    return "established";
  }
  return "uncorroborated";
};
