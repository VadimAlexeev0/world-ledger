export const USER_AGENT =
  "Mozilla/5.0 (compatible; WorldLedgerBot/1.0; +https://worldledger.co.uk)";

const FETCH_TIMEOUT_MS = 20_000;
const MAX_HTML_BYTES = 5_000_000;

export class FetchFailureError extends Error {
  readonly reason: string;
  readonly retryable: boolean;

  constructor(reason: string, retryable: boolean) {
    super(reason);
    this.name = "FetchFailureError";
    this.reason = reason;
    this.retryable = retryable;
  }
}

const request = (url: string) =>
  fetch(url, {
    headers: {
      "user-agent": USER_AGENT,
      accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    },
    redirect: "follow",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

// Some feeds link to a bare domain that only answers on its www host.
const wwwVariant = (url: string): string | null => {
  const parsed = new URL(url);
  if (parsed.hostname.startsWith("www.")) {
    return null;
  }
  parsed.hostname = `www.${parsed.hostname}`;
  return parsed.toString();
};

const requestWithFallback = async (url: string): Promise<Response> => {
  try {
    return await request(url);
  } catch (error) {
    const fallback = wwwVariant(url);
    if (!fallback) {
      throw error;
    }
    return await request(fallback);
  }
};

const PAGE_TYPES = ["html", "xml"];
const JSON_TYPES = ["json"];

const fetchBody = async (
  url: string,
  types: readonly string[]
): Promise<string> => {
  let response: Response;
  try {
    response = await requestWithFallback(url);
  } catch (error) {
    throw new FetchFailureError(`network: ${(error as Error).message}`, true);
  }
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw new FetchFailureError(`http_${response.status}`, retryable);
  }
  const type = response.headers.get("content-type") ?? "";
  if (!types.some((accepted) => type.includes(accepted))) {
    throw new FetchFailureError(`content_type: ${type}`, false);
  }
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_HTML_BYTES) {
    throw new FetchFailureError("too_large", false);
  }
  return await response.text();
};

/** Fetches a page's HTML directly over HTTP. */
export const fetchDirect = (url: string): Promise<string> =>
  fetchBody(url, PAGE_TYPES);

/** Fetches a JSON document directly over HTTP, for sites that serve articles from an API. */
export const fetchJson = async (url: string): Promise<unknown> => {
  const body = await fetchBody(url, JSON_TYPES);
  try {
    return JSON.parse(body) as unknown;
  } catch {
    throw new FetchFailureError("api: malformed json", false);
  }
};
