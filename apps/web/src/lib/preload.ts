// A page's view is loaded before the server draws the page, so the HTML arrives with the page in
// it (AGENT-LOOP-PLAN.md §11.2). In the browser the load starts with the navigation but is not
// waited on: the page shows its skeleton at once and fills in (DESIGN.md §8).

/** Starts a view's load; the server waits for it, the browser does not. */
export const preload = async (load: Promise<unknown>): Promise<void> => {
  if (import.meta.env.SSR) {
    await load;
  }
};
