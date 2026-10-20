import { DurableObject } from "cloudflare:workers";

import type { FeedHubRpc } from "./rpc";

/** Holds hibernating WebSocket clients and pings them when the ledger changes (D27). */
export class FeedHub extends DurableObject<Env> implements FeedHubRpc {
  fetch(request: Request): Response {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Tells every open page what changed: the stories a write touched, or just that something did. */
  ping(stories: string[] = []): void {
    const message = JSON.stringify({
      type: "changed",
      stories,
      at: Date.now(),
    });
    for (const socket of this.ctx.getWebSockets()) {
      try {
        socket.send(message);
      } catch {
        // A socket that cannot be written is closing; the runtime drops it.
      }
    }
  }

  // oxlint-disable-next-line class-methods-use-this -- Hibernation API handlers must be instance methods
  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer): void {
    if (message === "ping") {
      socket.send("pong");
    }
  }

  // oxlint-disable-next-line class-methods-use-this -- Hibernation API handlers must be instance methods
  webSocketClose(socket: WebSocket, code: number): void {
    socket.close(code, "closing");
  }
}
