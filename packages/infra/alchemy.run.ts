import * as Alchemy from "alchemy";
import * as Cloudflare from "alchemy/Cloudflare";
import * as Output from "alchemy/Output";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Redacted from "effect/Redacted";
import "varlock/auto-load";

import type {
  AdvisorRunParams,
  AuditParams,
  EditEntityParams,
  EditStoryParams,
  FeedHubRpc,
  LedgerRpc,
  PlaygroundColumnParams,
  PlaygroundRunParams,
  ReadDocumentParams,
  ScratchLedgerRpc,
  TeacherRunParams,
  WikidataRpc,
} from "../../apps/pipeline/src/rpc";

const ROOT_DOMAIN = "worldledger.co.uk";
const DIGEST_SENDER = `digest@${ROOT_DOMAIN}`;

interface StageDomains {
  web: string;
  api: string;
  cookiePrefix: string;
}

// Deployed stages get their own hostnames under the root domain; dev runs on localhost.
const deployedStages: Record<string, StageDomains> = {
  // Canary was torn down on 21 Oct 2026 (owner).
  prod: { web: ROOT_DOMAIN, api: `api.${ROOT_DOMAIN}`, cookiePrefix: "wl" },
  cc: {
    web: `cc.${ROOT_DOMAIN}`,
    api: `api-cc.${ROOT_DOMAIN}`,
    cookiePrefix: "wl-cc",
  },
};

const stageDomains = Effect.map(
  Alchemy.Stage,
  (stage: string): StageDomains | undefined => deployedStages[stage]
);

interface StageGraph {
  // A tier profile in packages/agents/src/harness/tiers.ts.
  profile: string;
  // The share of the daily budget the profile's Command Code models may spend, paced over the day.
  commandCodeDailyUsd: string;
  // The stage whose captured documents this one reads instead of capturing its own.
  mirrorOf: string;
}

// Stages that build their own graph on other models from another stage's documents (owner,
// 24 Oct 2026: DeepSeek on Command Code's GOAT plan, $70 of credit a month, read from production's
// captures).
const stageGraphs: Record<string, StageGraph> = {
  cc: { profile: "commandcode", commandCodeDailyUsd: "2.30", mirrorOf: "prod" },
};

const stageGraph = Effect.map(
  Alchemy.Stage,
  (stage: string): StageGraph | undefined => stageGraphs[stage]
);

const optionalSecret = (name: string) =>
  Config.Redacted(name).pipe(Config.withDefault(Redacted.make("")));

// Everything stays in Western Europe. The documents bucket already runs there (WEUR, served from
// London) and carries no location hint, because alchemy replaces a bucket whose hint changes.
// Fetch handlers run beside them. Cron, queue and Workflow invocations cannot be placed; what
// they read and write stays in Western Europe all the same.
const EUROPE_PLACEMENT = { region: "aws:eu-west-2" };

// The lean-loop rebuild starts on a fresh database (owner, 20 Oct 2026); the classic one is gone.
export const db = Cloudflare.D1.Database("db", {
  migrations: "../../packages/db/src/migrations",
  primaryLocationHint: "weur",
});

export const documents = Cloudflare.R2.Bucket("documents");

export const fetchQueue = Cloudflare.Queues.Queue("fetch");
export const fetchDeadLetters = Cloudflare.Queues.Queue("fetch-dlq");
export const taskQueue = Cloudflare.Queues.Queue("tasks");
export const taskDeadLetters = Cloudflare.Queues.Queue("tasks-dlq");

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
    const graph = yield* stageGraph;
    const aiGateway = yield* gateway;
    // The stage whose captures this one reads: its database and bucket, bound by reference, are
    // read and never managed from here. A stage that captures its own binds its own, unused.
    const mirror = graph
      ? {
          MIRROR_OF: graph.mirrorOf,
          MIRROR_DB: yield* Cloudflare.D1.Database.ref("db", {
            stage: graph.mirrorOf,
          }),
          MIRROR_DOCUMENTS: yield* Cloudflare.R2.Bucket.ref("documents", {
            stage: graph.mirrorOf,
          }),
        }
      : { MIRROR_OF: "", MIRROR_DB: db, MIRROR_DOCUMENTS: documents };
    return {
      main: "../../apps/pipeline/src/index.ts",
      placement: EUROPE_PLACEMENT,
      // Reached only through the server's service binding once deployed.
      workersDev: !domains,
      crons: ["*/5 * * * *"],
      env: {
        DB: db,
        DOCUMENTS: documents,
        FETCH_QUEUE: fetchQueue,
        TASK_QUEUE: taskQueue,
        // The local emulator lacks quick actions; dev uses the live Browser Run service.
        BROWSER: Cloudflare.Browser("BROWSER").pipe(Alchemy.remote()),
        // "on" reads the sources that need a rendered page through Browser Run, which bills for
        // browser time; the binding costs nothing while this is off.
        BROWSER_RENDERING: Config.String("BROWSER_RENDERING").pipe(
          Config.withDefault("off")
        ),
        FEED_HUB: Cloudflare.DurableObject<FeedHubRpc>("FeedHub"),
        // The single ledger writer (ARCHITECTURE.md §4), with its scheduling state in SQLite.
        LEDGER: Cloudflare.DurableObject<LedgerRpc>("Ledger"),
        // A playground column's own ledger, seeded from a snapshot of this one (PLAYGROUND-PLAN.md).
        SCRATCH_LEDGER:
          Cloudflare.DurableObject<ScratchLedgerRpc>("ScratchLedger"),
        // Every Wikidata request of every session, one at a time, each name kept for a month.
        WIKIDATA: Cloudflare.DurableObject<WikidataRpc>("WikidataGate"),
        // One reader session per captured document, keyed by document ID.
        READ_DOCUMENT: Cloudflare.Workflow<ReadDocumentParams>("ReadDocument", {
          className: "ReadDocument",
        }),
        // One story editor session per story revision, started by the Ledger writer.
        EDIT_STORY: Cloudflare.Workflow<EditStoryParams>("EditStory", {
          className: "EditStory",
        }),
        // An audit the owner starts from the console, on tier 1.
        AUDIT: Cloudflare.Workflow<AuditParams>("Audit", {
          className: "Audit",
        }),
        // One entity editor run per entity revision, started by the Ledger writer.
        EDIT_ENTITY: Cloudflare.Workflow<EditEntityParams>("EditEntity", {
          className: "EditEntity",
        }),
        // A playground run: the ledger snapshotted, then a column Workflow each (PLAYGROUND-PLAN.md).
        PLAYGROUND_RUN: Cloudflare.Workflow<PlaygroundRunParams>(
          "PlaygroundRun",
          {
            className: "PlaygroundRun",
          }
        ),
        PLAYGROUND_COLUMN: Cloudflare.Workflow<PlaygroundColumnParams>(
          "PlaygroundColumn",
          { className: "PlaygroundColumn" }
        ),
        // The advisor tuning one agent's prompt, round by round, on tier 1 (PLAYGROUND-PLAN.md §3.4).
        ADVISOR_RUN: Cloudflare.Workflow<AdvisorRunParams>("AdvisorRun", {
          className: "AdvisorRun",
        }),
        // The teacher: lessons from the owner's cases, replayed and judged (LEARNING-PLAN.md §6.2).
        TEACHER_RUN: Cloudflare.Workflow<TeacherRunParams>("TeacherRun", {
          className: "TeacherRun",
        }),
        EMAIL: Cloudflare.Email.SendEmail("digest-email", {
          allowedSenderAddresses: [DIGEST_SENDER],
        }),
        // Every model call goes to OpenRouter through the gateway (ARCHITECTURE.md §5).
        OPENROUTER_BASE_URL: Output.interpolate`https://gateway.ai.cloudflare.com/v1/${aiGateway.accountId}/${aiGateway.gatewayId}/openrouter`,
        OPENROUTER_API_KEY: optionalSecret("OPENROUTER_API_KEY"),
        // The tier that runs on Anthropic (the auditor), direct through the same gateway.
        ANTHROPIC_BASE_URL: Output.interpolate`https://gateway.ai.cloudflare.com/v1/${aiGateway.accountId}/${aiGateway.gatewayId}/anthropic`,
        ANTHROPIC_API_KEY: optionalSecret("ANTHROPIC_API_KEY"),
        // Read-only use of Anthropic's Admin API: the organisation's cost, for the console's balance.
        ANTHROPIC_ADMIN_KEY: optionalSecret("ANTHROPIC_ADMIN_KEY"),
        // Command Code's provider API, through the gateway as the account's custom provider
        // "commandcode" (base URL https://api.commandcode.ai/provider), for a stage whose profile
        // runs on it.
        COMMANDCODE_BASE_URL: Output.interpolate`https://gateway.ai.cloudflare.com/v1/${aiGateway.accountId}/${aiGateway.gatewayId}/custom-commandcode`,
        COMMANDCODE_API_KEY: optionalSecret("COMMANDCODE_API_KEY"),
        MODEL_PROFILE: graph?.profile ?? "",
        COMMANDCODE_DAILY_USD: graph?.commandCodeDailyUsd ?? "",
        ...mirror,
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
    // Dead-lettered work becomes a marker (ARCHITECTURE.md §8).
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
