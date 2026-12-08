import type { ModelError } from "./model-error";

// One request to a provider, tried again while it is rate-limited, overloaded or failing on the
// provider's side, backing off as the provider asks; anything else fails at once.

const RETRIES = 3;
const BASE_DELAY_MS = 2000;
const MAX_DELAY_MS = 30_000;
const DEFAULT_TIMEOUT_MS = 600_000;
const RATE_LIMITED = 429;
const OVERLOADED = 529;
const SERVER_ERROR = 500;
const MS_PER_SECOND = 1000;

const retryable = (status: number) =>
  status === RATE_LIMITED || status === OVERLOADED || status >= SERVER_ERROR;

const sleep = (ms: number) =>
  // oxlint-disable-next-line promise/avoid-new -- timers have no promise form in a Worker
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

const delayOf = (response: Response | null, attempt: number) => {
  const after = Number(response?.headers.get("retry-after"));
  return Number.isFinite(after) && after > 0
    ? Math.min(MAX_DELAY_MS, after * MS_PER_SECOND)
    : Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** attempt);
};

export interface Attempt<Body> {
  send: typeof fetch;
  url: string;
  init: RequestInit;
  timeoutMs?: number;
  // The error a reply is, or null when it is an answer.
  failed: (response: Response, body: Body) => ModelError | null;
}

// Workers' fetch must not be called as another object's method ("Illegal invocation"): `send`
// is taken out of the arguments and called on its own.
export const sendWithRetry = async <Body>(
  attempt: Attempt<Body>
): Promise<{ answer: Body; latencyMs: number }> => {
  const { send } = attempt;
  for (let n = 0; ; n += 1) {
    const started = Date.now();
    // oxlint-disable-next-line no-await-in-loop -- retries wait for the previous answer
    const response = await send(attempt.url, {
      ...attempt.init,
      signal: AbortSignal.timeout(attempt.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    }).catch((error: unknown) => {
      // A dropped connection is tried again; a timeout is not, it already waited its fill.
      if (error instanceof TypeError && n < RETRIES) {
        return null;
      }
      throw error;
    });
    if (!response) {
      // oxlint-disable-next-line no-await-in-loop -- backoff between attempts
      await sleep(delayOf(null, n));
      continue;
    }
    // oxlint-disable-next-line no-await-in-loop -- the body decides whether to retry
    const body = (await response.json().catch(() => ({}))) as Body;
    const error = attempt.failed(response, body);
    if (!error) {
      return { answer: body, latencyMs: Date.now() - started };
    }
    if (!retryable(error.status) || n >= RETRIES) {
      throw error;
    }
    // oxlint-disable-next-line no-await-in-loop -- backoff between attempts
    await sleep(delayOf(response, n));
  }
};
