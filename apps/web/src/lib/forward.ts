import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

// A signed-in page is drawn on the server (AGENT-LOOP-PLAN.md §11.2), which reads the API as the
// reader by passing on their session cookie. In the browser the cookie travels by itself.

/** The headers that make a call to the API speak for the reader. */
export const readerHeaders = createIsomorphicFn()
  .server((): Record<string, string> => {
    const cookie = getRequestHeader("cookie");
    return cookie ? { cookie } : {};
  })
  .client((): Record<string, string> => ({}));
