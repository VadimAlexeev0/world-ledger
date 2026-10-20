import type { PipelineEnv } from "@world-ledger/infra/alchemy.run";

declare global {
  type Env = PipelineEnv;
}

declare module "cloudflare:workers" {
  namespace Cloudflare {
    // oxlint-disable-next-line typescript/no-empty-interface, typescript/no-empty-object-type -- module augmentation must be an interface to merge with Cloudflare.Env
    export interface Env extends PipelineEnv {}
  }
}
