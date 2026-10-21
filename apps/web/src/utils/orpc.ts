import { ORPCError, createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { QueryCache, QueryClient } from "@tanstack/react-query";
import type { AppRouterClient } from "@world-ledger/api/routers/index";

import { readerHeaders } from "@/lib/forward";
import { notify } from "@/lib/toast";

import { ENV } from "../env.public";

const MAX_RETRIES = 2;
const CLIENT_ERROR = 400;
const SERVER_ERROR = 500;

// A refusal (missing record, no access, bad input) is the answer; retrying it only delays the page.
const isRefusal = (error: Error) =>
  error instanceof ORPCError &&
  error.status >= CLIENT_ERROR &&
  error.status < SERVER_ERROR;

const isSignedOut = (error: Error) =>
  error instanceof ORPCError && error.code === "UNAUTHORIZED";

export const createQueryClient = () =>
  new QueryClient({
    queryCache: new QueryCache({
      onError: (error, query) => {
        // An expired session goes back to sign-in rather than failing page by page.
        if (isSignedOut(error) && typeof window !== "undefined") {
          window.location.assign("/login");
          return;
        }
        // A first load shows its own empty or error state; only a failed refresh of a page
        // already on screen needs saying, and once.
        if (query.state.data === undefined || isRefusal(error)) {
          return;
        }
        notify.error(`Could not refresh: ${error.message}`, {
          id: "refresh-failed",
          action: {
            label: "retry",
            onClick: () => {
              query.invalidate();
            },
          },
        });
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: 60 * 1000,
        retry: (failures, error) => !isRefusal(error) && failures < MAX_RETRIES,
      },
    },
  });

const link = new RPCLink({
  url: `${ENV.VITE_SERVER_URL.replace(/\/$/u, "")}/rpc`,
  // On the server, the reader's cookie; in the browser, nothing (credentials: "include" sends it).
  headers: () => readerHeaders(),
  fetch(url, options) {
    return fetch(url, {
      ...options,
      credentials: "include",
    });
  },
});

export const client: AppRouterClient = createORPCClient(link);

export const orpc = createTanstackQueryUtils(client);
