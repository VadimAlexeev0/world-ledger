import { FetchFailureError } from "./fetch-page";

const NAVIGATION_TIMEOUT_MS = 45_000;

/** Renders a page in Browser Run and returns its HTML; used when a plain fetch is blocked. */
export const createRenderPage =
  (browser: BrowserRun) =>
  async (url: string): Promise<string> => {
    const response = await browser.quickAction("content", {
      url,
      gotoOptions: {
        waitUntil: "networkidle2",
        timeout: NAVIGATION_TIMEOUT_MS,
      },
      rejectResourceTypes: ["image", "media", "font", "stylesheet"],
    });
    if (response.status === 429 || response.status >= 500) {
      throw new FetchFailureError(`browser_${response.status}`, true);
    }
    const body = (await response.json()) as
      | { success: true; result: string; meta: { status: number } }
      | { success: false };
    if (!body.success) {
      throw new FetchFailureError(`browser_${response.status}`, false);
    }
    if (body.meta.status >= 400) {
      // Bot walls often block in bursts, so a later attempt can still get through.
      const { status } = body.meta;
      throw new FetchFailureError(
        `browser_page_${status}`,
        status === 403 || status === 429 || status >= 500
      );
    }
    return body.result;
  };
