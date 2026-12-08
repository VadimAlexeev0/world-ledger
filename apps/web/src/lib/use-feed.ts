import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import { ENV } from "@/env.public";
import { orpc } from "@/utils/orpc";

const PING_MS = 30_000;
const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 30_000;
const HTTP = /^http/u;
const TRAILING_SLASH = /\/$/u;

type Listener = () => void;
// The stories a write touched, or null when what changed is unknown (the socket was down).
type ChangeListener = (stories: string[] | null) => void;

const changeListeners = new Set<ChangeListener>();
const statusListeners = new Set<Listener>();
let connected = false;

const setConnected = (value: boolean) => {
  connected = value;
  for (const listener of statusListeners) {
    listener();
  }
};

/** Subscribes to "the ledger changed" pings from FeedHub. Returns the unsubscribe function. */
export const onLedgerChange = (listener: ChangeListener): (() => void) => {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
};

export const useFeedConnected = (): boolean =>
  useSyncExternalStore(
    (listener) => {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
    () => connected,
    () => false
  );

/** The stories a "changed" ping names, an empty list if it names none, or null for another message. */
const changedStories = (data: unknown): string[] | null => {
  if (typeof data !== "string") {
    return null;
  }
  try {
    const message: unknown = JSON.parse(data);
    if (
      typeof message !== "object" ||
      message === null ||
      !("type" in message) ||
      message.type !== "changed"
    ) {
      return null;
    }
    const stories = "stories" in message ? message.stories : [];
    return Array.isArray(stories)
      ? stories.filter((s): s is string => typeof s === "string")
      : [];
  } catch {
    return null;
  }
};

/**
 * Holds one WebSocket to the server's /feed for a signed-in reader. A ping marks the reader's
 * views stale without refetching them, so nothing moves under the reader: an open page offers its
 * new updates in a pill (DESIGN.md §4.4), and the next page visited loads fresh.
 *
 * A reader with no account holds no socket, since the server opens one only for a session: their
 * pages are as fresh as when they were loaded, and the next page they visit loads fresh.
 */
export const useFeed = (signedIn: boolean): void => {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!signedIn) {
      return;
    }
    const url = `${ENV.VITE_SERVER_URL.replace(TRAILING_SLASH, "").replace(HTTP, "ws")}/feed`;
    let socket: WebSocket | null = null;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let backoff = BACKOFF_START_MS;
    let stopped = false;

    const notify = (stories: string[] | null) => {
      queryClient.invalidateQueries({
        queryKey: orpc.reader.key(),
        refetchType: "none",
      });
      for (const listener of changeListeners) {
        listener(stories);
      }
    };

    const connect = () => {
      socket = new WebSocket(url);
      socket.addEventListener("open", () => {
        const reconnected = backoff > BACKOFF_START_MS;
        backoff = BACKOFF_START_MS;
        setConnected(true);
        pingTimer = setInterval(() => socket?.send("ping"), PING_MS);
        if (reconnected) {
          notify(null);
        }
      });
      socket.addEventListener("message", (message) => {
        const stories = changedStories(message.data);
        if (stories) {
          notify(stories);
        }
      });
      socket.addEventListener("close", () => {
        clearInterval(pingTimer);
        setConnected(false);
        if (stopped) {
          return;
        }
        retryTimer = setTimeout(connect, backoff);
        backoff = Math.min(backoff * 2, BACKOFF_MAX_MS);
      });
    };

    connect();
    return () => {
      stopped = true;
      clearInterval(pingTimer);
      clearTimeout(retryTimer);
      socket?.close();
    };
  }, [queryClient, signedIn]);
};
