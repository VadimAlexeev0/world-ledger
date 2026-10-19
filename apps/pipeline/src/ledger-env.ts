import { createDb } from "@world-ledger/db";
import {
  PRIMARY_SLOT,
  ledgerKey,
  ledgerVersions,
  parseLedgerKey,
} from "@world-ledger/db/ledgers";
import type { LedgerVersion } from "@world-ledger/db/ledgers";
import type { LedgerSlot } from "@world-ledger/db/schema/app";

import type { TaskMessage } from "./tasks/messages";

/**
 * A ledger version's environment: the runtime's own bindings with the version's database and
 * vector indexes in place of the primary's, its Durable Objects and workflow instances named
 * under its key, and its queued work tagged with it. Code below an entry point sees an ordinary
 * `Env`, so the pipeline runs unchanged for every version (AGENTIC-PLAN §2).
 *
 * The runtime's environment is the primary version's (slot a at generation 0), which keeps the
 * plain names it had before versions existed.
 */
export const PRIMARY_KEY = "a";

type Base = Env & { BASE?: Env };

const slotBindings = (env: Env, slot: LedgerSlot) => {
  if (slot === "b") {
    return {
      DB: env.LEDGER_B,
      ENTITY_INDEX: env.ENTITY_INDEX_B,
      EVENT_INDEX: env.EVENT_INDEX_B,
      CLAIM_INDEX: env.CLAIM_INDEX_B,
    };
  }
  if (slot === "c") {
    return {
      DB: env.LEDGER_C,
      ENTITY_INDEX: env.ENTITY_INDEX_C,
      EVENT_INDEX: env.EVENT_INDEX_C,
      CLAIM_INDEX: env.CLAIM_INDEX_C,
    };
  }
  return {
    DB: env.DB,
    ENTITY_INDEX: env.ENTITY_INDEX,
    EVENT_INDEX: env.EVENT_INDEX,
    CLAIM_INDEX: env.CLAIM_INDEX,
  };
};

// An object stays where it was first created; new ones start in Western Europe, beside the D1
// primaries. Objects created before the hint keep their place.
const EUROPE = { locationHint: "weur" } as const;

// Only getByName is used on these namespaces; anything else fails loudly rather than reaching
// another version's objects. The primary's objects keep their plain names.
const keyedNamespace = <T extends Rpc.DurableObjectBranded | undefined>(
  namespace: DurableObjectNamespace<T>,
  key: string
) =>
  ({
    getByName: (name: string) =>
      namespace.getByName(
        key === PRIMARY_KEY ? name : `${key}:${name}`,
        EUROPE
      ),
  }) as unknown as DurableObjectNamespace<T>;

const placedNamespaces = (base: Env, key: string) => ({
  INTEGRATOR: keyedNamespace(base.INTEGRATOR, key),
  CREATION_GATE: keyedNamespace(base.CREATION_GATE, key),
  ENTITY_REGISTRY: keyedNamespace(base.ENTITY_REGISTRY, key),
  // One hub for every version: a reader's live connection follows whichever the site shows.
  FEED_HUB: keyedNamespace(base.FEED_HUB, PRIMARY_KEY),
});

const keyedWorkflow = <P extends object>(
  workflow: Workflow<P>,
  key: string
) => {
  const options = (create?: WorkflowInstanceCreateOptions<P>) => ({
    ...create,
    id: create?.id ? `${key}-${create.id}` : undefined,
    params: { ...create?.params, ledger: key } as P,
  });
  return {
    get: (id: string) => workflow.get(`${key}-${id}`),
    create: (create?: WorkflowInstanceCreateOptions<P>) =>
      workflow.create(options(create)),
    createBatch: (batch: WorkflowInstanceCreateOptions<P>[]) =>
      workflow.createBatch(batch.map(options)),
  } as unknown as Workflow<P>;
};

const keyedQueue = (queue: Queue<TaskMessage>, key: string) =>
  ({
    send: (body: TaskMessage, options?: QueueSendOptions) =>
      queue.send({ ...body, ledger: key }, options),
    sendBatch: (
      messages: Iterable<MessageSendRequest<TaskMessage>>,
      options?: QueueSendBatchOptions
    ) =>
      queue.sendBatch(
        [...messages].map((message) => ({
          ...message,
          body: { ...message.body, ledger: key },
        })),
        options
      ),
  }) as unknown as Queue<TaskMessage>;

/** The environment for a version's key; the key alone decides it, so it needs no lookup. */
export const ledgerEnv = (env: Env, key: string): Env => {
  const base = (env as Base).BASE ?? env;
  const parsed = parseLedgerKey(key);
  if (!parsed) {
    throw new Error(`Unknown ledger version ${key}`);
  }
  if (key === PRIMARY_KEY) {
    return {
      ...base,
      ...placedNamespaces(base, key),
      BASE: base,
      CORE: base.DB,
      LEDGER_KEY: key,
    } as Env;
  }
  return {
    ...base,
    ...slotBindings(base, parsed.slot),
    ...placedNamespaces(base, key),
    BASE: base,
    CORE: base.DB,
    LEDGER_KEY: key,
    PROCESS_DOCUMENT: keyedWorkflow(base.PROCESS_DOCUMENT, key),
    PROCESS_BACKLOG: keyedWorkflow(base.PROCESS_BACKLOG, key),
    EVAL_RUN: keyedWorkflow(base.EVAL_RUN, key),
    TRIAL_RUN: keyedWorkflow(base.TRIAL_RUN, key),
    TASK_QUEUE: keyedQueue(base.TASK_QUEUE, key),
  } as Env;
};

export const keyOf = (env: Env): string => env.LEDGER_KEY ?? PRIMARY_KEY;

const DO_NAME = /^(?<key>[a-z]\d+):/u;

/**
 * The key a Durable Object was named under: a version's objects are named `${key}:${name}`, and
 * the primary's keep their plain names.
 */
export const keyOfObjectName = (name: string | undefined): string =>
  (name && DO_NAME.exec(name)?.groups?.key) || PRIMARY_KEY;

const VERSIONS_TTL_MS = 30_000;
let cached: { at: number; versions: LedgerVersion[] } | null = null;

/** The claimed versions, read from the core at most every 30 seconds per isolate. */
export const currentVersions = async (env: Env): Promise<LedgerVersion[]> => {
  if (cached && Date.now() - cached.at < VERSIONS_TTL_MS) {
    return cached.versions;
  }
  const base = (env as Base).BASE ?? env;
  const versions = await ledgerVersions(createDb({ DB: base.DB }));
  cached = { at: Date.now(), versions };
  return versions;
};

export const forgetVersions = () => {
  cached = null;
};

/** Whether a key still names a claimed version's current generation; a wipe retires the old one. */
export const isCurrentKey = async (env: Env, key: string): Promise<boolean> => {
  if (key === PRIMARY_KEY) {
    return true;
  }
  const versions = await currentVersions(env);
  return versions.some((v) => ledgerKey(v) === key);
};

/** Each claimed version's environment, the primary first. */
export const versionEnvs = async (env: Env) => {
  const versions = await currentVersions(env);
  return versions.map((version) => ({
    version,
    env: ledgerEnv(env, ledgerKey(version)),
  }));
};

export const isPrimary = (version: Pick<LedgerVersion, "slot">) =>
  version.slot === PRIMARY_SLOT;

/**
 * Points a workflow at the version it was started for. Null when that version was wiped or
 * released since: its work ends quietly instead of writing into the new generation's ledger.
 */
export const enterLedger = async (
  env: Env,
  key: string | undefined
): Promise<Env | null> => {
  const ledger = key ?? PRIMARY_KEY;
  return (await isCurrentKey(env, ledger)) ? ledgerEnv(env, ledger) : null;
};
