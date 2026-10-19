import { impacts } from "@world-ledger/db/schema/ledger";
import type { Impact, levels } from "@world-ledger/db/schema/ledger";
import { claimTimeOf, timesApart } from "@world-ledger/ledger/claim-time";
import type { VerifiedClaim } from "@world-ledger/ledger/extraction";
import { isNewRef, newRef } from "@world-ledger/ledger/plan";
import type { WritePlan } from "@world-ledger/ledger/plan";

import type { ClaimLink } from "./rpc";

/** One placed occurrence of one document, as the integrator applies it. */
export interface PlanInput {
  // "d1", "d2", … within one integration.
  ref: string;
  documentId: string;
  sourceName: string;
  occurrenceSummary: string;
  // The occurrence's headline; the summary for extractions before extract-14.
  occurrenceHeadline: string;
  background: boolean;
  // Planned or expected and not yet begun at publication.
  scheduled: boolean;
  impact: Impact;
  lowConfidence: boolean;
  links: ClaimLink[] | null;
  seenAt: number;
  material: boolean;
  headline: string | null;
  claims: VerifiedClaim[];
}

export interface Relink {
  sameAs: string | null;
  relation: ClaimLink["relation"];
}

export const claimRef = (input: { ref: string }, c: { key: string }) =>
  `${input.ref}/${c.key}`;

const placedLink = (
  input: PlanInput,
  key: string,
  existingIds: ReadonlySet<string>
) => {
  const link = input.links?.find((l) => l.key === key);
  return {
    sameAs: link?.sameAs && existingIds.has(link.sameAs) ? link.sameAs : null,
    relation:
      link?.relation && existingIds.has(link.relation.claimId)
        ? link.relation
        : null,
  };
};

/** Incoming claims placement did not link to a current claim of the event, in plan order. */
export const unlinkedClaims = (
  incoming: PlanInput[],
  existingIds: ReadonlySet<string>
) =>
  incoming.flatMap((input) =>
    input.claims
      .filter((c) => !placedLink(input, c.key, existingIds).sameAs)
      .map((c) => ({ input, c, ref: claimRef(input, c) }))
  );

const maxImpact = (current: Impact, incoming: PlanInput[]): Impact => {
  let max = current;
  for (const input of incoming) {
    if (impacts.indexOf(input.impact) > impacts.indexOf(max)) {
      max = input.impact;
    }
  }
  return max;
};

interface Added {
  founded: VerifiedClaim[];
  related: boolean;
}

interface Landing {
  carried: Map<string, string[]>;
  founders: Map<string, VerifiedClaim>;
  added: Map<string, Added>;
  relations: WritePlan["relations"];
  // Each incoming claim ("<document>/<claim key>") and the claim it landed on.
  target: Map<string, string>;
}

const timeOfClaim = (c: VerifiedClaim) =>
  claimTimeOf(c.time_start, c.time_precision);

// Rival accounts a report gives side by side ("the ministry says it was a fuel depot, the army a
// logistics hub") are related as the report relates them, wherever each claim landed. Relating two
// claims the event already held adds no news: repeat coverage restates the same dispute.
const rivalRelations = (
  incoming: PlanInput[],
  { target, added, relations }: Landing
) => {
  const seen = new Set(relations.map((r) => `${r.claim}|${r.other}`));
  for (const input of incoming) {
    for (const c of input.claims) {
      const other = c.rival
        ? input.claims.find((x) => x.key === c.rival?.claim)
        : undefined;
      const from = target.get(claimRef(input, c));
      const to = other ? target.get(claimRef(input, other)) : undefined;
      const fresh =
        c.rival &&
        other &&
        from &&
        to &&
        from !== to &&
        !seen.has(`${from}|${to}`) &&
        !seen.has(`${to}|${from}`) &&
        !timesApart(timeOfClaim(c), timeOfClaim(other));
      if (fresh && c.rival) {
        seen.add(`${from}|${to}`);
        relations.push({
          claim: from,
          other: to,
          kind: c.rival.kind,
          rationale: "Rival accounts in one report",
        });
        const adds = added.get(input.ref);
        if (adds && (isNewRef(from) || isNewRef(to))) {
          adds.related = true;
        }
      }
    }
  }
};

// Each incoming claim lands on the existing claim placement or relinking named, or founds a new
// claim that later incoming claims stating it join.
const landClaims = (
  incoming: PlanInput[],
  existingIds: ReadonlySet<string>,
  relinks: ReadonlyMap<string, Relink>
): Landing => {
  const target = new Map<string, string>();
  const landing: Landing = {
    carried: new Map(),
    founders: new Map(),
    added: new Map(),
    relations: [],
    target,
  };
  const joined = (sameAs: string | null | undefined) => {
    if (!sameAs) {
      return null;
    }
    return existingIds.has(sameAs) ? sameAs : (target.get(sameAs) ?? null);
  };
  for (const input of incoming) {
    const adds: Added = { founded: [], related: false };
    landing.added.set(input.ref, adds);
    for (const c of input.claims) {
      const ref = claimRef(input, c);
      const placed = placedLink(input, c.key, existingIds);
      const relink = relinks.get(ref);
      const planRef = placed.sameAs ?? joined(relink?.sameAs) ?? newRef(ref);
      target.set(ref, planRef);
      const list = landing.carried.get(planRef);
      if (list) {
        list.push(ref);
      } else {
        landing.carried.set(planRef, [ref]);
      }
      const relation = relink?.relation ?? placed.relation;
      if (planRef === newRef(ref)) {
        landing.founders.set(planRef, c);
        adds.founded.push(c);
        if (relation && existingIds.has(relation.claimId)) {
          adds.related = true;
          landing.relations.push({
            claim: planRef,
            other: relation.claimId,
            kind: relation.kind,
            rationale: relink?.relation
              ? "Linked at integration"
              : "Linked at placement",
          });
        }
      }
    }
  }
  rivalRelations(incoming, landing);
  return landing;
};

// A report the gate redirected was never judged by placement against this event, so it counts
// only for a new high-impact claim or a relation.
const isReporting = (input: PlanInput, adds: Added | undefined): boolean => {
  if (!adds) {
    return false;
  }
  if (input.links === null) {
    return adds.related || adds.founded.some((c) => c.high_impact);
  }
  return input.material && (adds.related || adds.founded.length > 0);
};

// A stream entry states the development; one about the report ("Folha reports…", "Source
// says…") gives way to the report's own top new claim.
const ABOUT_THE_REPORT = /^(?:the )?(?:document|source|report|article)s?\b/iu;

const statesDevelopment = (input: PlanInput, headline: string) =>
  !(
    ABOUT_THE_REPORT.test(headline) ||
    headline.toLowerCase().startsWith(input.sourceName.toLowerCase())
  );

// Modalities whose proposition already names whose it is ("the premier called the fire…").
const OWN_VOICE: ReadonlySet<string> = new Set([
  "evaluation",
  "intention",
  "threat",
  "prediction",
]);
const SPEAKING: ReadonlySet<string> = new Set(["asserts", "supports"]);

// A fact or an allegation states only its content, so a stream entry built from one names who
// asserts it, unless the outlet asserts it in its own voice.
const attributed = (c: VerifiedClaim, sourceName: string): string => {
  const speaker = c.assertions.find((a) => SPEAKING.has(a.stance))?.actor_label;
  if (
    c.self_attested ||
    OWN_VOICE.has(c.modality) ||
    !speaker ||
    speaker.toLowerCase() === sourceName.toLowerCase()
  ) {
    return c.proposition;
  }
  return `${speaker.charAt(0).toUpperCase()}${speaker.slice(1)}: ${c.proposition}`;
};

const headlineFor = (
  isFirst: boolean,
  incoming: PlanInput[],
  reporting: PlanInput[],
  founded: { c: VerifiedClaim; input: PlanInput }[]
): string => {
  const opening = incoming.find((input) => !input.background);
  if (isFirst) {
    return (opening ?? incoming[0])?.occurrenceHeadline ?? "New event";
  }
  const [lead] = reporting.toSorted(
    (a, b) => impacts.indexOf(b.impact) - impacts.indexOf(a.impact)
  );
  const top =
    founded.find(({ c }) => c.high_impact) ??
    founded.find(({ c }) => c.central) ??
    founded[0];
  const sources = [...new Set(incoming.map((i) => i.sourceName))].join(", ");
  const headline =
    lead?.headline && statesDevelopment(lead, lead.headline)
      ? lead.headline
      : null;
  return (
    headline ??
    (top ? attributed(top.c, top.input.sourceName) : null) ??
    `Further reporting from ${sources}`
  );
};

/**
 * Builds the write plan in code (§6.6). A report is material when placement judged it so and it
 * still adds a claim or a relation once claims placed in parallel are joined; an impact raised by
 * news reporting is material too.
 */
export const buildPlan = ({
  current,
  isFirst,
  existingIds,
  incoming,
  relinks,
}: {
  current: { impact: Impact; boundaryConfidence: (typeof levels)[number] };
  isFirst: boolean;
  existingIds: ReadonlySet<string>;
  incoming: PlanInput[];
  relinks: ReadonlyMap<string, Relink>;
}): WritePlan => {
  const { carried, founders, added, relations } = landClaims(
    incoming,
    existingIds,
    relinks
  );
  const byRef = new Map(
    incoming.flatMap((input) =>
      input.claims.map((c) => [claimRef(input, c), { c, input }] as const)
    )
  );
  const claims = [...carried.entries()].map(([ref, extracted]) => {
    const founder = founders.get(ref);
    const reports = extracted.flatMap((r) => byRef.get(r)?.c ?? []);
    return {
      ref,
      proposition: founder?.proposition ?? null,
      modality: founder?.modality ?? null,
      high_impact: founder?.high_impact ?? null,
      durable: founder?.durable ?? false,
      // Extractions before extract-9 carry no flag, and before extract-11 no claim time;
      // before extract-14, no central flag or figure.
      self_attested: founder?.self_attested === true,
      central: reports.some((c) => c.central === true),
      quantity:
        founder?.quantity ?? reports.find((c) => c.quantity)?.quantity ?? null,
      time_start: founder?.time_start || null,
      time_precision: founder?.time_start ? founder.time_precision : null,
      extracted,
    };
  });
  const impact = maxImpact(
    current.impact,
    incoming.filter((input) => !input.background)
  );
  const escalated = !isFirst && impact !== current.impact;
  const reporting = incoming.filter((input) =>
    isReporting(input, added.get(input.ref))
  );
  return {
    event: {
      impact,
      boundary_confidence: incoming.some((i) => i.lowConfidence)
        ? "low"
        : current.boundaryConfidence,
    },
    claims,
    relations,
    update: {
      material: escalated || reporting.length > 0,
      kind:
        founders.size > 0 || [...added.values()].some((a) => a.related)
          ? "claims"
          : "context",
      headline: headlineFor(
        isFirst,
        incoming,
        reporting,
        // A founded claim's first carried report is its founder.
        [...founders.keys()].flatMap((ref) => {
          const founded = byRef.get(carried.get(ref)?.[0] ?? "");
          return founded ? [founded] : [];
        })
      ),
    },
  };
};
