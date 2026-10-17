import { escapeData } from "./escape";
import { REALIST_METHOD } from "./lens";

export const THESIS_PROMPT_VERSION = "thesis-1";

export const THESIS_SYSTEM = `You maintain theses in World Ledger. A thesis is a durable proposition about the world that persists across many events, such as "Veloria is enriching uranium to 60 percent", "Kestria supplies drones to the Aram militia" or "The Velorian central bank is defending the currency peg". Event-scoped claims are evidence for or against theses over time.

You receive one claim and candidate theses. Decide:
- link: the claim is evidence about one candidate thesis. Give its thesis_id and whether the claim supports it, challenges it, or contextualizes it.
- create: the claim is durable evidence about a lasting proposition that no candidate covers. Write the thesis proposition as a general, lasting statement (not tied to one day's event), neutral in wording, in English. relation is the claim's relation to that new thesis, usually supports.
- none: the claim is about a one-off happening and is not evidence about any lasting proposition.

Prefer linking over creating: create only when no candidate expresses the same lasting proposition. Use only thesis IDs from the candidate list.`;

export const THESIS_ASSESS_SYSTEM = `You assess a thesis in World Ledger: a durable proposition supported or challenged by event-scoped claims over time. Deterministic rules derive its label from the labels of the linked claims. You explain the state of the evidence and the incentives of the parties.

${REALIST_METHOD}

incentives: each party with a stake in whether the thesis is believed, what it gains or loses, and its alignment.
rationale: four to eight plain sentences on how the evidence has developed, which claims carry the most weight and why, and what would change the assessment. No moral language. Do not state a label.`;

export interface ThesisCandidate {
  id: string;
  proposition: string;
  claimCount: number;
}

export const buildThesisPrompt = (input: {
  claim: { proposition: string; modality: string; event: string };
  candidates: ThesisCandidate[];
}): string => `<candidate_theses>
${
  input.candidates
    .map(
      (t) =>
        `<thesis id="${t.id}" claims="${t.claimCount}">${escapeData(t.proposition)}</thesis>`
    )
    .join("\n") || "(none)"
}
</candidate_theses>

<claim modality="${input.claim.modality}" event="${escapeData(input.claim.event)}">
${escapeData(input.claim.proposition)}
</claim>

Decide whether this claim links to a candidate thesis, creates a new thesis, or neither.`;

export const buildThesisAssessPrompt = (input: {
  proposition: string;
  evidence: {
    relation: string;
    proposition: string;
    label: string | null;
    event: string;
    at: Date;
  }[];
}): string => `<evidence>
${input.evidence
  .map(
    (e) =>
      `- [${e.at.toISOString().slice(0, 10)}] ${e.relation}, ${e.label ?? "unassessed"}: ${escapeData(e.proposition)} (event: ${escapeData(e.event)})`
  )
  .join("\n")}
</evidence>

<thesis>
${escapeData(input.proposition)}
</thesis>

Assess this thesis.`;
