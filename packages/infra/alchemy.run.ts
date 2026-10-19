import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import "varlock/auto-load";

import type { TrialParams } from "../../apps/pipeline/src/evals/trial-params";
import type {
  CreationGateRpc,
  EntityRegistryRpc,
  EventIntegratorRpc,
  FeedHubRpc,
} from "../../apps/pipeline/src/ledger/rpc";

const ROOT_DOMAIN = "worldledger.co.uk";
const DIGEST_SENDER = `digest@${ROOT_DOMAIN}`;
const EMBEDDING_DIMENSIONS = 1024;

interface StageDomains {
  web: string;
  api: string;
  cookiePrefix: string;
}

// Deployed stages get their own hostnames under the root domain; dev runs on localhost.
const deployedStages: Record<string, StageDomains> = {
  prod: { web: ROOT_DOMAIN, api: `api.${ROOT_DOMAIN}`, cookiePrefix: "wl" },
  canary: {
    web: `canary.${ROOT_DOMAIN}`,
    api: `api-canary.${ROOT_DOMAIN}`,
    cookiePrefix: "wl-canary",
  },
};

const stageDomains = Effect.map(
  Alchemy.Stage,
  (stage: string): StageDomains | undefined => deployedStages[stage]
);

const optionalSecret = (name: string) =>
  Config.Redacted(name).pipe(Config.withDefault(Redacted.make("")));

// Everything stays in Western Europe. The core databases and the documents buckets already run
// there (WEUR, served from London). They carry no location hint, because alchemy replaces a
// database or bucket whose hint changes, and the replacement would start empty.
const EUROPE_D1 = "weur";
// Fetch handlers run beside them. Cron, queue and Workflow invocations cannot be placed; what
// they read and write stays in Western Europe all the same.
const EUROPE_PLACEMENT = { region: "aws:eu-west-2" };

export const db = Cloudflare.D1.Database("database", {
  migrations: "../../packages/db/src/migrations",
});

export const documents = Cloudflare.R2.Bucket("documents");

export const fetchQueue = Cloudflare.Queues.Queue("fetch");
export const fetchDeadLetters = Cloudflare.Queues.Queue("fetch-dlq");
export const taskQueue = Cloudflare.Queues.Queue("tasks");
export const taskDeadLetters = Cloudflare.Queues.Queue("tasks-dlq");

export const entityIndex = Cloudflare.Vectorize.Index("entities", {
  dimensions: EMBEDDING_DIMENSIONS,
  metric: "cosine",
});
export const eventIndex = Cloudflare.Vectorize.Index("events", {
  dimensions: EMBEDDING_DIMENSIONS,
  metric: "cosine",
});
// Holds claims and theses, told apart by the "kind" metadata field.
export const claimIndex = Cloudflare.Vectorize.Index("claims", {
  dimensions: EMBEDDING_DIMENSIONS,
  metric: "cosine",
});

// Ledger versions past the primary (slot a, in the core database) each own a database and vector
// indexes; sources and documents are copied in from the core, so every version reads the same
// reporting (AGENTIC-PLAN §2).
const vectorIndex = (name: string) =>
  Cloudflare.Vectorize.Index(name, {
    dimensions: EMBEDDING_DIMENSIONS,
    metric: "cosine",
  });
const ledgerSlot = (slot: string) => ({
  db: Cloudflare.D1.Database(`ledger-${slot}`, {
    migrations: "../../packages/db/src/migrations",
    primaryLocationHint: EUROPE_D1,
  }),
  entities: vectorIndex(`entities-${slot}`),
  events: vectorIndex(`events-${slot}`),
  claims: vectorIndex(`claims-${slot}`),
});
export const slotB = ledgerSlot("b");
export const slotC = ledgerSlot("c");

// Every model call is logged, prompts and responses included; the console reads them back per
// call. At the default 100k the gateway stops logging, so it keeps the newest 10M instead.
export const gateway = Cloudflare.AI.Gateway("gateway", {
  collectLogs: true,
  cacheTtl: null,
  logManagement: 10_000_000,
  logManagementStrategy: "DELETE_OLDEST",
});

export const pipeline = Cloudflare.Worker(
  "pipeline",
  Effect.gen(function* pipeline() {
    const domains = yield* stageDomains;
    const aiGateway = yield* gateway;
    const mockLlmUrl = Option.filter(
      yield* Config.option(Config.String("MOCK_LLM_URL")),
      (url) => url.length > 0
    );
    return {
      main: "../../apps/pipeline/src/index.ts",
      placement: EUROPE_PLACEMENT,
      // Reached only through the server's service binding once deployed.
      workersDev: !domains,
      crons: ["*/5 * * * *", "45 * * * *", "0 7 * * *"],
      env: {
        DB: db,
        DOCUMENTS: documents,
        FETCH_QUEUE: fetchQueue,
        TASK_QUEUE: taskQueue,
        // The local emulator lacks quick actions; dev uses the live Browser Run service.
        BROWSER: Cloudflare.Browser("BROWSER").pipe(Alchemy.remote()),
        AI: Cloudflare.Workers.AI(),
        ENTITY_INDEX: entityIndex,
        EVENT_INDEX: eventIndex,
        CLAIM_INDEX: claimIndex,
        LEDGER_B: slotB.db,
        ENTITY_INDEX_B: slotB.entities,
        EVENT_INDEX_B: slotB.events,
        CLAIM_INDEX_B: slotB.claims,
        LEDGER_C: slotC.db,
        ENTITY_INDEX_C: slotC.entities,
        EVENT_INDEX_C: slotC.events,
        CLAIM_INDEX_C: slotC.claims,
        // Every workflow's params carry the ledger version it runs for (`ledger`, absent for the
        // primary), so one set of workflows serves every version.
        PROCESS_DOCUMENT: Cloudflare.Workflow<{
          documentId: string;
          chosen?: boolean;
          extracted?: boolean;
          ledger?: string;
        }>("ProcessDocument", { className: "ProcessDocument" }),
        // Captured documents triaged and extracted through Message Batches (§6.9).
        PROCESS_BACKLOG: Cloudflare.Workflow<{
          documentIds: string[];
          ledger?: string;
        }>("ProcessBacklog", { className: "ProcessBacklog" }),
        EVAL_RUN: Cloudflare.Workflow<{ runId: string; ledger?: string }>(
          "EvalRun",
          { className: "EvalRun" }
        ),
        // Stage variants on chosen inputs, outputs to R2, no ledger writes (tuning, §6.9).
        TRIAL_RUN: Cloudflare.Workflow<TrialParams>("TrialRun", {
          className: "TrialRun",
        }),
        INTEGRATOR:
          Cloudflare.DurableObject<EventIntegratorRpc>("EventIntegrator"),
        CREATION_GATE:
          Cloudflare.DurableObject<CreationGateRpc>("CreationGate"),
        ENTITY_REGISTRY:
          Cloudflare.DurableObject<EntityRegistryRpc>("EntityRegistry"),
        FEED_HUB: Cloudflare.DurableObject<FeedHubRpc>("FeedHub"),
        EMAIL: Cloudflare.Email.SendEmail("digest-email", {
          allowedSenderAddresses: [DIGEST_SENDER],
        }),
        // A local stage can point at a mock model server to exercise the pipeline without spend.
        ANTHROPIC_BASE_URL:
          !domains && Option.isSome(mockLlmUrl)
            ? mockLlmUrl.value
            : Output.interpolate`https://gateway.ai.cloudflare.com/v1/${aiGateway.accountId}/${aiGateway.gatewayId}/anthropic`,
        ANTHROPIC_API_KEY: optionalSecret("ANTHROPIC_API_KEY"),
        // Versions that run on OpenRouter models (AGENTIC-PLAN §3), through the same gateway.
        OPENROUTER_BASE_URL: Output.interpolate`https://gateway.ai.cloudflare.com/v1/${aiGateway.accountId}/${aiGateway.gatewayId}/openrouter`,
        OPENROUTER_API_KEY: optionalSecret("OPENROUTER_API_KEY"),
        // Reads a call's gateway log back for the console (status, timing, prompt and response).
        AI_GATEWAY_ID: aiGateway.gatewayId,
        OWNER_EMAIL: Config.String("OWNER_EMAIL"),
        DIGEST_SENDER,
        WEB_URL: domains
          ? `https://${domains.web}`
          : Config.String("CORS_ORIGIN"),
        DAILY_BUDGET_USD: Config.String("DAILY_BUDGET_USD").pipe(
          Config.withDefault("20")
        ),
      },
      dev: { port: 3002 },
    };
  })
);

export const server = Cloudflare.Worker(
  "server",
  Effect.gen(function* server() {
    const domains = yield* stageDomains;
    return {
      main: "../../apps/server/src/index.ts",
      placement: EUROPE_PLACEMENT,
      domain: domains?.api,
      env: {
        DB: db,
        LEDGER_B: slotB.db,
        LEDGER_C: slotC.db,
        DOCUMENTS: documents,
        PIPELINE: pipeline,
        CORS_ORIGIN: domains
          ? `https://${domains.web}`
          : Config.String("CORS_ORIGIN"),
        BETTER_AUTH_SECRET: Config.Redacted("BETTER_AUTH_SECRET"),
        BETTER_AUTH_URL: Cloudflare.Worker.URL,
        OWNER_EMAIL: Config.String("OWNER_EMAIL"),
        AUTH_COOKIE_DOMAIN: domains ? ROOT_DOMAIN : "",
        AUTH_COOKIE_PREFIX: domains?.cookiePrefix ?? "wl-dev",
        // Verification mail proves an address before an owner or invite role is granted.
        EMAIL: Cloudflare.Email.SendEmail("auth-email", {
          allowedSenderAddresses: [DIGEST_SENDER],
        }),
        MAIL_SENDER: DIGEST_SENDER,
      },
      dev: { port: 3000 },
    };
  })
);

export type ServerEnv = Cloudflare.InferEnv<typeof server>;
export type PipelineEnv = Cloudflare.InferEnv<typeof pipeline>;

const queueSettings = {
  batchSize: 10,
  maxWaitTimeMs: 5000,
  maxRetries: 3,
  retryDelay: 60,
};

export default Alchemy.Stack(
  "world-ledger",
  {
    providers: Cloudflare.providers(),
    state: Cloudflare.state(),
  },
  Effect.gen(function* () {
    const domains = yield* stageDomains;
    const serverWorker = yield* server;
    const pipelineWorker = yield* pipeline;
    const fetchQueueResource = yield* fetchQueue;
    const fetchDeadLetterResource = yield* fetchDeadLetters;
    const taskQueueResource = yield* taskQueue;
    const taskDeadLetterResource = yield* taskDeadLetters;

    for (const [name, index] of [
      ["entities", entityIndex],
      ["events", eventIndex],
      ["claims", claimIndex],
      ["entities-b", slotB.entities],
      ["events-b", slotB.events],
      ["claims-b", slotB.claims],
      ["entities-c", slotC.entities],
      ["events-c", slotC.events],
      ["claims-c", slotC.claims],
    ] as const) {
      const resource = yield* index;
      // Metadata indexes must exist before the first insert to be filterable.
      for (const propertyName of ["kind", "date_bucket", "country", "family"]) {
        yield* Cloudflare.Vectorize.MetadataIndex(`${name}-${propertyName}`, {
          indexName: resource.indexName,
          propertyName,
          indexType: "string",
        });
      }
    }

    // maxRetries + 1 must equal MAX_FETCH_ATTEMPTS in apps/pipeline/src/ingest/fetch-queue.ts.
    yield* Cloudflare.Queues.Consumer("fetch-consumer", {
      queueId: fetchQueueResource.queueId,
      scriptName: pipelineWorker.workerName,
      deadLetterQueue: fetchDeadLetterResource.queueName,
      settings: queueSettings,
    });
    yield* Cloudflare.Queues.Consumer("task-consumer", {
      queueId: taskQueueResource.queueId,
      scriptName: pipelineWorker.workerName,
      deadLetterQueue: taskDeadLetterResource.queueName,
      settings: queueSettings,
    });
    // Dead-lettered work becomes an uncertainty marker (BASELINE §6.8).
    for (const [name, queue] of [
      ["fetch-dlq-consumer", fetchDeadLetterResource],
      ["tasks-dlq-consumer", taskDeadLetterResource],
    ] as const) {
      yield* Cloudflare.Queues.Consumer(name, {
        queueId: queue.queueId,
        scriptName: pipelineWorker.workerName,
        settings: { ...queueSettings, maxRetries: 1 },
      });
    }

    const webWorker = yield* Cloudflare.Website.Vite("web", {
      rootDir: "../../apps/web",
      placement: EUROPE_PLACEMENT,
      domain: domains?.web,
      env: {
        VITE_SERVER_URL: domains
          ? `https://${domains.api}`
          : serverWorker.url.as<string>(),
      },
      dev: { port: 3001 },
    });

    return {
      web: webWorker.url,
      server: serverWorker.url,
      pipeline: pipelineWorker.url,
    };
  })
);
