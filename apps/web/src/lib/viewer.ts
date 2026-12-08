import { authClient } from "@/lib/auth-client";
import { readerHeaders } from "@/lib/forward";

// Who is reading. Anyone may read, with no account; the owner, signed in, also has the console and
// the tools on each record.

export interface Viewer {
  signedIn: boolean;
  owner: boolean;
}

const ANYONE: Viewer = { signedIn: false, owner: false };

/** The reader behind this page load: on the server by their cookie, in the browser by asking. */
export const loadViewer = async (): Promise<Viewer> => {
  const headers = readerHeaders();
  // A request that carries no cookie has no session to look up.
  if (import.meta.env.SSR && !headers.cookie) {
    return ANYONE;
  }
  const session = await authClient.getSession({ fetchOptions: { headers } });
  if (!session.data) {
    return ANYONE;
  }
  return { signedIn: true, owner: session.data.user.role === "admin" };
};
