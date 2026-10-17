import type { PipelineEnv } from "@world-ledger/infra/alchemy.run";

// InferEnv leaves Vectorize indexes as resources; they are VectorizeIndex bindings at runtime.
type VectorBindings = "ENTITY_INDEX" | "EVENT_INDEX" | "CLAIM_INDEX";

export type CloudflareEnv = Omit<PipelineEnv, VectorBindings> &
  Record<VectorBindings, VectorizeIndex>;

declare global {
  type Env = CloudflareEnv;
}

declare module "cloudflare:workers" {
  namespace Cloudflare {
    // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type -- module augmentation must be an interface to merge with Cloudflare.Env
    export interface Env extends CloudflareEnv {}
  }
}
