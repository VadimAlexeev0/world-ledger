import type { PipelineEnv } from "@world-ledger/infra/alchemy.run";

// InferEnv leaves Vectorize indexes as resources; they are VectorizeIndex bindings at runtime.
type VectorBindings =
  | "ENTITY_INDEX"
  | "EVENT_INDEX"
  | "CLAIM_INDEX"
  | "ENTITY_INDEX_B"
  | "EVENT_INDEX_B"
  | "CLAIM_INDEX_B"
  | "ENTITY_INDEX_C"
  | "EVENT_INDEX_C"
  | "CLAIM_INDEX_C";

export type CloudflareEnv = Omit<PipelineEnv, VectorBindings> &
  Record<VectorBindings, VectorizeIndex> & {
    // Set on a version's environment (ledger-env.ts): the core database and the version's key.
    // Absent on the runtime's own environment, which is the primary version's.
    CORE?: D1Database;
    LEDGER_KEY?: string;
  };

declare global {
  type Env = CloudflareEnv;
}

declare module "cloudflare:workers" {
  namespace Cloudflare {
    // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type -- module augmentation must be an interface to merge with Cloudflare.Env
    export interface Env extends CloudflareEnv {}
  }
}
