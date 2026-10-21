// Why a session stopped, for its outcome. A failed query's own message is the query and its
// params; what the database said is in its cause, so the causes lead, deepest first.

const DEPTH = 4;
const LONGEST = 600;

export const stoppedBy = (error: unknown): string => {
  const messages: string[] = [];
  let at: unknown = error;
  while (at !== undefined && messages.length < DEPTH) {
    messages.push(at instanceof Error ? at.message : String(at));
    at = at instanceof Error ? at.cause : undefined;
  }
  return `stopped: ${messages.toReversed().join(" ← ")}`.slice(0, LONGEST);
};
