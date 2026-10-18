import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { Platform } from "react-native";

import { authClient } from "@/lib/auth-client";
import { orpc } from "@/utils/orpc";

import { ENV } from "../src/env";

const PING_INTERVAL_MS = 30_000;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 60_000;
const HTTP_SCHEME = /^http/u;

const feedUrl = `${ENV.EXPO_PUBLIC_SERVER_URL.replace(HTTP_SCHEME, "ws")}/feed`;

// React Native's WebSocket takes headers as a third argument; the DOM typing does not.
const NativeWebSocket = WebSocket as unknown as new (
  url: string,
  protocols: null,
  options: { headers: Record<string, string> }
) => WebSocket;

const isChanged = (data: unknown): boolean => {
  if (typeof data !== "string") {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(data);
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      "type" in parsed &&
      parsed.type === "changed"
    );
  } catch {
    return false;
  }
};

/**
 * Live FeedHub pings (D27). The hub only says "something changed"; the
 * stream and the briefing are re-read from the API.
 */
export const useFeed = (enabled: boolean) => {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) {
      return;
    }
    let socket: WebSocket | null = null;
    let pinger: ReturnType<typeof setInterval> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let stopped = false;

    const refresh = () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.ledger.stream.key() }),
        queryClient.invalidateQueries({
          queryKey: orpc.ledger.briefing.key(),
        }),
      ]);

    const scheduleReconnect = (connect: () => Promise<void>) => {
      clearInterval(pinger);
      if (stopped) {
        return;
      }
      const delay = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * 2 ** attempt);
      attempt += 1;
      retry = setTimeout(connect, delay);
    };

    const connect = async () => {
      let cookie = "";
      try {
        cookie = Platform.OS === "web" ? "" : await authClient.getCookie();
      } catch {
        scheduleReconnect(connect);
        return;
      }
      if (stopped) {
        return;
      }
      const next = cookie
        ? new NativeWebSocket(feedUrl, null, { headers: { Cookie: cookie } })
        : new WebSocket(feedUrl);
      socket = next;
      next.addEventListener("open", () => {
        // Pings missed while disconnected are unknowable; re-read once.
        if (attempt > 0) {
          refresh();
        }
        attempt = 0;
        pinger = setInterval(() => next.send("ping"), PING_INTERVAL_MS);
      });
      next.addEventListener("message", (event) => {
        if (isChanged(event.data)) {
          refresh();
        }
      });
      next.addEventListener("close", () => scheduleReconnect(connect));
    };

    connect();

    return () => {
      stopped = true;
      clearInterval(pinger);
      clearTimeout(retry);
      socket?.close();
    };
  }, [enabled, queryClient]);
};
