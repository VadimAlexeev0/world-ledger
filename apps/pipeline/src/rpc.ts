// The Durable Objects' RPC surfaces, typed for the infra stack's bindings.

export interface FeedHubRpc extends Rpc.DurableObjectBranded {
  fetch: (request: Request) => Response | Promise<Response>;
  ping: () => void;
}
