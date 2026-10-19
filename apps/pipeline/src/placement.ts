/**
 * A Durable Object stays where it was first created; new ones start in Western Europe, beside the
 * D1 primaries and the documents bucket. Objects created before this hint keep their place.
 */
export const EUROPE = { locationHint: "weur" } as const;
