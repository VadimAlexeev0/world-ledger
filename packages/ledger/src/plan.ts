import type {
  ClaimQuantity,
  claimModalities,
  claimRelationKinds,
  highImpactKinds,
  Impact,
  levels,
  timePrecisions,
} from "@world-ledger/db/schema/ledger";

export const PLAN_VERSION = "plan-4";

const NEW_PREFIX = "new:";

/**
 * What one integration writes, built in code from placement's claim links (§6.6). Stored on the
 * integration receipt, so the ledger can show how each report was applied.
 */
export interface WritePlan {
  event: {
    impact: Impact;
    boundary_confidence: (typeof levels)[number];
  };
  claims: {
    // An existing claim ID, or "new:<document>/<claim key>" for a claim this plan creates.
    ref: string;
    proposition: string | null;
    modality: (typeof claimModalities)[number] | null;
    high_impact: (typeof highImpactKinds)[number] | null;
    durable: boolean;
    self_attested: boolean;
    // Central when any report it carries marks it so; an existing claim only ever gains it.
    central: boolean;
    // The founding report's figure, or the first report's that gives one.
    quantity: ClaimQuantity | null;
    // When the claimed happening took place (ISO 8601), from the founding extraction.
    time_start: string | null;
    time_precision: (typeof timePrecisions)[number] | null;
    // Incoming extracted claims ("<document>/<claim key>") carried by this claim.
    extracted: string[];
  }[];
  relations: {
    claim: string;
    other: string;
    kind: (typeof claimRelationKinds)[number];
    rationale: string;
  }[];
  update: {
    material: boolean;
    kind: "claims" | "context";
    headline: string;
  };
}

export const newRef = (extractedRef: string): string =>
  `${NEW_PREFIX}${extractedRef}`;

export const isNewRef = (ref: string): boolean => ref.startsWith(NEW_PREFIX);
