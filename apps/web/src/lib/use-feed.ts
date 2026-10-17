import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useSyncExternalStore } from "react";

import { ENV } from "@/env.public";
import { orpc } from "@/utils/orpc";

const PING_MS = 30_000;
const BACKOFF_START_MS = 1000;
const BACKOFF_MAX_MS = 30_000;
const HTTP = /^http/u;
const TRAILING_SLASH = /\/$/u;

const STREAM_PATH = ["ledger", "stream"];

const isStreamKey = (key: readonly unknown[]): boolean => {
  const [path] = key;
  return (
    Array.isArray(path) &&
    path[0] === STREAM_PATH[0] &&
    path[1] === STREAM_PATH[1]
  );
};

type Listener = () => void;

const changeListeners = new Set<Listener>();
const statusListeners = new Set<Listener>();
let connected = false;

const setConnected = (value: boolean) => {
  connected = value;
  for (const listener of statusListeners) {
    listener();
  }
};

/** Subscribes to "the ledger changed" pings from FeedHub. Returns the unsubscribe function. */
export const onLedgerChange = (listener: Listener): (() => void) => {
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

const isChanged = (data: unknown): boolean => {
  if (typeof data !== "string") {
    return false;
  }
  try {
    const message: unknown = JSON.parse(data);
    return (
      typeof message === "object" &&
      message !== null &&
      "type" in message &&
      message.type === "changed"
    );
  } catch {
    return false;
  }
};

/**
 * Holds one WebSocket to the server's /feed for the signed-in session.
 * Every ping marks ledger reads stale: open pages refetch, the stream decides for itself.
 */
export const useFeed = (): void => {
  const queryClient = useQueryClient();

  useEffect(() => {
    const url = `${ENV.VITE_SERVER_URL.replace(TRAILING_SLASH, "").replace(HTTP, "ws")}/feed`;
    let socket: WebSocket | null = null;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let backoff = BACKOFF_START_MS;
    let stopped = false;

    const notify = () => {
      queryClient.invalidateQueries({
        queryKey: orpc.ledger.key(),
        predicate: (query) => !isStreamKey(query.queryKey),
      });
      queryClient.invalidateQueries({
        queryKey: orpc.ledger.stream.key(),
        refetchType: "none",
      });
      for (const listener of changeListeners) {
        listener();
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
          notify();
        }
      });
      socket.addEventListener("message", (message) => {
        if (isChanged(message.data)) {
          notify();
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
  }, [queryClient]);
};
