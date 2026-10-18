import { impacts } from "@world-ledger/db/schema/ledger";
import type { Impact, levels } from "@world-ledger/db/schema/ledger";
import type { VerifiedClaim } from "@world-ledger/ledger/extraction";
import { newRef } from "@world-ledger/ledger/plan";
import type { WritePlan } from "@world-ledger/ledger/plan";

import type { ClaimLink } from "./rpc";

/** One placed occurrence of one document, as the integrator applies it. */
export interface PlanInput {
  // "d1", "d2", … within one integration.
  ref: string;
  documentId: string;
  sourceName: string;
  occurrenceSummary: string;
  background: boolean;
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
}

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

const headlineFor = (
  isFirst: boolean,
  incoming: PlanInput[],
  reporting: PlanInput[],
  founded: VerifiedClaim[]
): string => {
  const opening = incoming.find((input) => !input.background);
  if (isFirst) {
    return (opening ?? incoming[0])?.occurrenceSummary ?? "New event";
  }
  const [lead] = reporting.toSorted(
    (a, b) => impacts.indexOf(b.impact) - impacts.indexOf(a.impact)
  );
  const topClaim = founded.find((c) => c.high_impact) ?? founded[0];
  const sources = [...new Set(incoming.map((i) => i.sourceName))].join(", ");
  const headline =
    lead?.headline && statesDevelopment(lead, lead.headline)
      ? lead.headline
      : null;
  return (
    headline ?? topClaim?.proposition ?? `Further reporting from ${sources}`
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
  const claims = [...carried.entries()].map(([ref, extracted]) => {
    const founder = founders.get(ref);
    return {
      ref,
      proposition: founder?.proposition ?? null,
      modality: founder?.modality ?? null,
      high_impact: founder?.high_impact ?? null,
      durable: founder?.durable ?? false,
      // Extractions before extract-9 carry no flag, and before extract-11 no claim time.
      self_attested: founder?.self_attested === true,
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
      kind: founders.size > 0 || relations.length > 0 ? "claims" : "context",
      headline: headlineFor(isFirst, incoming, reporting, [
        ...founders.values(),
      ]),
    },
  };
};
