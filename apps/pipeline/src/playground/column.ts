import type { Usage } from "@world-ledger/agents/harness/model";
import type {
  SessionState,
  TurnRecord,
} from "@world-ledger/agents/harness/session";
import { createDb } from "@world-ledger/db";
import type { Database } from "@world-ledger/db";
import { document } from "@world-ledger/db/schema/ingest";
import {
  agentTurn,
  edition,
  entity,
  story,
} from "@world-ledger/db/schema/ledger";
import { playgroundColumn } from "@world-ledger/db/schema/playground";
import { newId } from "@world-ledger/domain/ids";
import { correct } from "@world-ledger/store/correct";
import { editStory } from "@world-ledger/store/editing/edit";
import { editorPorts } from "@world-ledger/store/editing/ports";
import { loadStoryView } from "@world-ledger/store/editing/view";
import { fileDocument } from "@world-ledger/store/filing/file";
import type { FilingReceipt } from "@world-ledger/store/filing/types";
import {
  columnConfigSchema,
  compileColumn,
} from "@world-ledger/store/playground/config";
import type { PlaygroundAgent } from "@world-ledger/store/playground/config";
import {
  closePlaygroundSession,
  endColumn,
  openPlaygroundSession,
  recordPlaygroundTurn,
  startColumn,
} from "@world-ledger/store/playground/records";
import { rewindFiling } from "@world-ledger/store/playground/rewind";
import { applyProfile } from "@world-ledger/store/profile/apply";
import { freshItem, nextRevision } from "@world-ledger/store/profile/dossier";
import { materialChange } from "@world-ledger/store/profile/material";
import { entityEditorPorts } from "@world-ledger/store/profile/ports";
import {
  promptAgents,
  revisionToRun,
} from "@world-ledger/store/prompts/history";
import {
  closeSession,
  openEditorSession,
  openSession,
  recordTurn,
} from "@world-ledger/store/sessions";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type {
  WorkflowEvent,
  WorkflowStep,
  WorkflowStepConfig,
} from "cloudflare:workers";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { runEditor } from "../editor/run";
import { gateWikidata } from "../entity-editor/edit-entity";
import { runEntityEditor } from "../entity-editor/run";
import { EUROPE } from "../placement";
import {
  entityPrecedents,
  readerPrecedents,
  storyPrecedents,
} from "../precedents";
import type { SessionPrecedents } from "../precedents";
import { livePrompt } from "../prompts";
import type { SessionPrompt } from "../prompts";
import { readerContext, loadChoices, readerModel } from "../reader/context";
import { runReader } from "../reader/run";
import type { StepKind, StepRunner } from "../reader/run";
import { bucketStore, spilling } from "../reader/spill";
import type { PlaygroundColumnParams } from "../rpc";
import { stoppedBy } from "../stopped";
import { ADVISOR_WAKE } from "./advisor-wake";
import { scratchD1 } from "./scratch-d1";
import { filedSnapshotId, snapshotLedger } from "./snapshot";

// A playground column (playground.md §3.1): production's own agents, with the column's models
// and prompts, on the column's scratch ledger. From a document the reader reads and files, the
// story editors edit what it touched and the entity editors look at the entities it touched; from a
// story or an entity, its editor alone runs. Every session's figures go to the playground's index
// as it runs and its transcript to R2 when it ends; the column's outputs go to R2 at the end.

const TURN: WorkflowStepConfig = {
  retries: { limit: 3, delay: "30 seconds", backoff: "exponential" },
  timeout: "15 minutes",
};
const QUICK: WorkflowStepConfig = {
  retries: { limit: 5, delay: "5 seconds", backoff: "exponential" },
  timeout: "2 minutes",
};
const SEED: WorkflowStepConfig = {
  retries: { limit: 2, delay: "10 seconds", backoff: "exponential" },
  timeout: "10 minutes",
};
const CONFIG: Record<StepKind, WorkflowStepConfig> = {
  turn: TURN,
  quick: QUICK,
};
// Entity editors at a time: they share Wikidata's limit with production.
const ENTITY_WIDTH = 2;

export const columnPrefix = (runId: string, columnId: string) =>
  `playground/${runId}/${columnId}`;

interface Ending {
  state: SessionState | null;
  status: "done" | "skipped" | "failed";
  outcome: string;
}

interface SessionSummary {
  id: string;
  agent: string;
  subject: string;
  status: Ending["status"];
  outcome: string;
}

/** Up to `width` jobs at a time, in order of the list. */
const pool = async <T>(
  items: readonly T[],
  width: number,
  job: (item: T) => Promise<void>
) => {
  const queue = [...items];
  await Promise.all(
    Array.from({ length: width }, async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        // oxlint-disable-next-line no-await-in-loop -- each worker takes the next job when it is free
        await job(next);
      }
    })
  );
};

/**
 * The newest edition of each subject the column wrote, beside its name. Only the column's own
 * sessions count: an edition that came with the snapshot was not written here.
 */
const editionsOf = async (
  scratch: Database,
  kind: "story" | "entity",
  ids: string[],
  sessionIds: ReadonlySet<string>
) => {
  if (ids.length === 0) {
    return [];
  }
  const rows = await scratch
    .select()
    .from(edition)
    .where(and(eq(edition.subjectKind, kind), inArray(edition.subjectId, ids)))
    .orderBy(desc(edition.revision));
  const names =
    kind === "story"
      ? await scratch
          .select({ id: story.id, name: story.title })
          .from(story)
          .where(inArray(story.id, ids))
      : await scratch
          .select({ id: entity.id, name: entity.name })
          .from(entity)
          .where(inArray(entity.id, ids));
  return ids.map((id) => ({
    id,
    name: names.find((n) => n.id === id)?.name ?? null,
    edition:
      rows.find(
        (r) => r.subjectId === id && sessionIds.has(r.sessionId ?? "")
      ) ?? null,
  }));
};

/**
 * What a column's editors of a kind edit: the subject when it is of that kind, else what the reader
 * touched, or, when the column starts from a kept filing, what that filing touched.
 */
const editedOf = (
  kind: "story" | "entity",
  subject: PlaygroundColumnParams["subject"],
  receipt: FilingReceipt | null,
  touched: PlaygroundColumnParams["touched"]
): string[] => {
  if (subject.kind === kind) {
    return [subject.id];
  }
  return receipt?.touched[kind] ?? touched?.[kind] ?? [];
};

/** A subject's name in the column's own ledger: a document's title, a story's, an entity's name. */
const nameIn = async (
  scratch: Database,
  kind: string,
  id: string
): Promise<string | null> => {
  if (kind === "entity") {
    const [row] = await scratch
      .select({ name: entity.name })
      .from(entity)
      .where(eq(entity.id, id));
    return row?.name ?? null;
  }
  if (kind === "story") {
    const [row] = await scratch
      .select({ name: story.title })
      .from(story)
      .where(eq(story.id, id));
    return row?.name ?? null;
  }
  const [row] = await scratch
    .select({ name: document.title })
    .from(document)
    .where(eq(document.id, id));
  return row?.name ?? null;
};

export class PlaygroundColumn extends WorkflowEntrypoint<
  Env,
  PlaygroundColumnParams
> {
  async run(
    event: Readonly<WorkflowEvent<PlaygroundColumnParams>>,
    step: WorkflowStep
  ): Promise<string> {
    const { runId, columnId, snapshotId, subject, touched, notify } =
      event.payload;
    const prod = createDb(this.env);
    const ledger = this.env.SCRATCH_LEDGER.getByName(columnId, EUROPE);
    const scratch = createDb({ DB: scratchD1(ledger) });
    const prefix = columnPrefix(runId, columnId);
    const model = readerModel(this.env, await loadChoices(prod));
    const wikidata = gateWikidata(this.env);
    const sessions: SessionSummary[] = [];

    try {
      const raw = await step.do("config", QUICK, async () => {
        const [row] = await prod
          .select({ config: playgroundColumn.config })
          .from(playgroundColumn)
          .where(eq(playgroundColumn.id, columnId));
        return JSON.stringify(row?.config ?? null);
      });
      const config = columnConfigSchema.parse(JSON.parse(raw));
      // Each agent's prompt: the revision the column names, or the live one (learning.md §6.1).
      const prompts = JSON.parse(
        await step.do("prompts", QUICK, async () => {
          const resolved: Record<string, SessionPrompt & { n: number | null }> =
            {};
          for (const agent of promptAgents) {
            const named = config[agent].revision;
            // oxlint-disable-next-line no-await-in-loop -- three small reads
            const revision = named ? await revisionToRun(prod, named) : null;
            resolved[agent] = revision
              ? { revision: revision.id, n: revision.n, parts: revision.parts }
              : // oxlint-disable-next-line no-await-in-loop -- three small reads
                { ...(await livePrompt(prod, agent)), n: null };
          }
          return JSON.stringify(resolved);
        })
      ) as Record<PlaygroundAgent, SessionPrompt & { n: number | null }>;
      const agents = compileColumn(config, {
        reader: prompts.reader.parts,
        storyEditor: prompts.storyEditor.parts,
        entityEditor: prompts.entityEditor.parts,
      });
      await step.do("seed", SEED, async () => {
        const report = await ledger.seed(snapshotId);
        await startColumn(prod, columnId, report);
        return report.tables;
      });
      // A document production read is read afresh: its filing rewound on this copy.
      const rewound =
        subject.kind === "document"
          ? await step.do("rewind", SEED, () =>
              rewindFiling(scratch, subject.id)
            )
          : null;
      // The owner's correction undone on this copy, for an editor's replay.
      const { revert } = config;
      if (revert) {
        await step.do("revert", QUICK, async () => {
          const outcome = await correct(scratch, {
            key: `revert:${columnId}`,
            author: "playground",
            subject: revert,
            action: "undo",
            reason: "Replaying the owner's case",
          });
          // A claim is judged afresh, as before the owner's label.
          if (revert.kind === "claim") {
            await scratch.run(
              sql`update claim set judged_key = null where id = ${revert.id}`
            );
          }
          return "invalid" in outcome ? outcome.invalid.join("; ") : "undone";
        });
      }

      /** A step runner of the session's own, so concurrent sessions never share a step name. */
      const stepsOf = (sessionId: string, label: string): StepRunner =>
        spilling(
          (name, kind, work) => step.do(`${label} ${name}`, CONFIG[kind], work),
          bucketStore(this.env.DOCUMENTS),
          `${prefix}/steps/${sessionId}`
        );

      /** Figures to the index after each turn, the turn to the scratch ledger's own record. */
      const recorder =
        (sessionId: string) => async (turn: TurnRecord, totals: Usage) => {
          await recordTurn(scratch, sessionId, turn, totals);
          await recordPlaygroundTurn(
            prod,
            sessionId,
            turn.model,
            turn.n,
            totals
          );
        };

      /** The transcript to R2 with its turns, both records closed. */
      const end = async (
        sessionId: string,
        agent: string,
        subjectId: string,
        ending: Ending,
        extra: Record<string, unknown> = {}
      ) => {
        await step.do(`${agent} ${subjectId} end`, QUICK, async () => {
          const key = `${prefix}/sessions/${sessionId}.json`;
          const turns = await scratch
            .select()
            .from(agentTurn)
            .where(eq(agentTurn.sessionId, sessionId))
            .orderBy(agentTurn.n);
          await this.env.DOCUMENTS.put(
            key,
            JSON.stringify({
              sessionId,
              agent,
              subjectId,
              status: ending.status,
              outcome: ending.outcome,
              usage: ending.state?.usage ?? null,
              turns,
              messages: ending.state
                ? [...ending.state.archive, ...ending.state.messages]
                : [],
              ...extra,
            }),
            { httpMetadata: { contentType: "application/json" } }
          );
          await closeSession(scratch, sessionId, {
            status: ending.status,
            outcome: ending.outcome,
            revised: false,
            transcriptKey: key,
          });
          await closePlaygroundSession(prod, sessionId, {
            status: ending.status === "failed" ? "failed" : "done",
            outcome: ending.outcome,
            transcriptKey: key,
          });
          return key;
        });
        sessions.push({
          id: sessionId,
          agent,
          subject: subjectId,
          status: ending.status,
          outcome: ending.outcome,
        });
      };

      /** Both records of a session: the index's, and the scratch ledger's own. */
      const register = async (
        id: string,
        agent: string,
        subjectKind: string,
        subjectId: string
      ) => {
        await openPlaygroundSession(prod, {
          id,
          columnId,
          agent,
          subjectKind,
          subjectId,
          subjectName: await nameIn(scratch, subjectKind, subjectId),
        });
        await (agent === "reader"
          ? openSession(scratch, { id, agent: "reader", documentId: subjectId })
          : openEditorSession(scratch, {
              id,
              agent: agent as "story_editor" | "entity_editor",
              subjectKind: subjectKind as "story" | "entity",
              subjectId,
            }));
      };

      const open = (agent: string, subjectKind: string, subjectId: string) =>
        step.do(`${agent} ${subjectId} open`, QUICK, async () => {
          const id = newId("pgs");
          await register(id, agent, subjectKind, subjectId);
          return id;
        });

      // The reader, from a document.
      let receipt: FilingReceipt | null = null;
      let filed: unknown = null;
      if (subject.kind === "document" && config.reader.run) {
        const sessionId = await open("reader", "document", subject.id);
        // Production's precedents for this document, unless the column runs without them.
        const shown = agents.reader.precedents
          ? await step.do("reader precedents", QUICK, () =>
              readerPrecedents(prod, subject.id)
            )
          : null;
        const ending = await runReader({
          sessionId,
          step: stepsOf(sessionId, "reader"),
          context: () => readerContext(this.env, subject.id, scratch),
          model,
          file: (filing, options) => fileDocument(scratch, filing, options),
          record: recorder(sessionId),
          spec: agents.reader.with(shown?.cases),
          options: agents.reader.options,
        });
        ({ receipt } = ending);
        filed = ending.state.results.check ?? null;
        await end(sessionId, "reader", subject.id, ending, { receipt, filed });
        // The ledger as the reader left it, so the advisor's rounds can start the editors from
        // this filing rather than a new reading (playground.md §3.4).
        if (receipt) {
          await step.do("keep filing", SEED, async () => {
            const manifest = await snapshotLedger(
              scratchD1(ledger),
              this.env.DOCUMENTS,
              filedSnapshotId(columnId)
            );
            return manifest.bytes;
          });
        }
      }

      // Story editors: what the reader touched, or the story asked for.
      const stories = editedOf("story", subject, receipt, touched);
      if (config.storyEditor.run) {
        for (const storyId of stories) {
          // oxlint-disable-next-line no-await-in-loop -- one editor at a time, as their writes land in order
          const revision = await step.do(
            `story ${storyId} revision`,
            QUICK,
            async () => {
              const view = await loadStoryView(scratch, storyId);
              return view ? view.story.revision + 1 : null;
            }
          );
          if (revision === null) {
            continue;
          }
          // oxlint-disable-next-line no-await-in-loop -- one editor at a time
          const sessionId = await open("story_editor", "story", storyId);
          let shown: SessionPrecedents | null = null;
          if (agents.storyEditor.precedents) {
            // oxlint-disable-next-line no-await-in-loop -- one editor at a time
            shown = await step.do(`story ${storyId} precedents`, QUICK, () =>
              storyPrecedents(prod, scratch, storyId)
            );
          }
          // oxlint-disable-next-line no-await-in-loop -- one editor at a time
          const ending = await runEditor({
            sessionId,
            revision,
            step: stepsOf(sessionId, `story ${storyId}`),
            load: () => loadStoryView(scratch, storyId),
            ports: editorPorts(scratch),
            model,
            edit: (edit) => editStory(scratch, edit),
            record: recorder(sessionId),
            spec: agents.storyEditor.with(shown?.cases),
            options: agents.storyEditor.options,
          });
          // oxlint-disable-next-line no-await-in-loop -- one editor at a time
          await end(sessionId, "story_editor", storyId, ending);
        }
      }

      // Entity editors: what the reader touched, or the entity asked for, which always gets one.
      const entities = editedOf("entity", subject, receipt, touched);
      if (config.entityEditor.run) {
        await pool(entities, ENTITY_WIDTH, async (entityId) => {
          const revision = await step.do(
            `entity ${entityId} revision`,
            QUICK,
            () => nextRevision(scratch, entityId)
          );
          // Its session ID before it runs: the editor may decide no session is needed.
          const sessionId = await step.do(`entity ${entityId} id`, QUICK, () =>
            Promise.resolve(newId("pgs"))
          );
          const shown = agents.entityEditor.precedents
            ? await step.do(`entity ${entityId} precedents`, QUICK, () =>
                entityPrecedents(prod, scratch, entityId)
              )
            : null;
          let opened = false;
          const ending = await runEntityEditor({
            sessionId,
            entityId,
            revision,
            step: stepsOf(sessionId, `entity ${entityId}`),
            ports: () => entityEditorPorts(scratch, wikidata),
            model,
            materiality: async () =>
              subject.kind === "entity"
                ? { mode: "edit", reason: "asked for in the playground" }
                : await materialChange(scratch, entityId),
            enrichment: () => freshItem(scratch, wikidata, entityId),
            // Called inside the editor's own "open" step, so it runs once.
            open: async () => {
              opened = true;
              await register(sessionId, "entity_editor", "entity", entityId);
            },
            profile: (write) => applyProfile(scratch, write),
            record: recorder(sessionId),
            spec: agents.entityEditor.with(shown?.cases),
            options: agents.entityEditor.options,
          });
          // A replayed run skips the open step, but a session that ran has turns or a state.
          if (opened || ending.state) {
            await end(sessionId, "entity_editor", entityId, ending);
          }
        });
      }

      // What the column produced, for the tab, the advisor and a development session.
      const outputsKey = await step.do("outputs", QUICK, async () => {
        const key = `${prefix}/outputs.json`;
        const own = new Set(sessions.map((x) => x.id));
        await this.env.DOCUMENTS.put(
          key,
          JSON.stringify({
            runId,
            columnId,
            subject,
            config,
            // The revision each agent ran: a column's base, which the advisor starts from.
            revisions: Object.fromEntries(
              promptAgents.map((agent) => [agent, prompts[agent].revision])
            ),
            rewound,
            receipt,
            filed,
            stories: config.storyEditor.run
              ? await editionsOf(scratch, "story", stories, own)
              : [],
            entities: config.entityEditor.run
              ? await editionsOf(scratch, "entity", entities, own)
              : [],
            sessions,
          }),
          { httpMetadata: { contentType: "application/json" } }
        );
        return key;
      });
      const failed = sessions.filter((s) => s.status === "failed").length;
      const outcome = `${sessions.length} sessions${failed > 0 ? `, ${failed} failed` : ""}`;
      await step.do("end", QUICK, async () => {
        await endColumn(prod, columnId, {
          status: "done",
          outcome,
          outputsKey,
        });
        return outcome;
      });
      await this.wake(step, notify, columnId);
      return outcome;
    } catch (error) {
      const outcome = stoppedBy(error);
      await step.do("failed", QUICK, async () => {
        await endColumn(prod, columnId, {
          status: "failed",
          outcome,
          outputsKey: null,
        });
        return outcome;
      });
      await this.wake(step, notify, columnId);
      return outcome;
    }
  }

  /** Wakes the advisor waiting on this column; it also looks by itself, so a lost wake only delays it. */
  private async wake(
    step: WorkflowStep,
    advisorId: string | undefined,
    columnId: string
  ) {
    if (!advisorId) {
      return;
    }
    try {
      await step.do("wake advisor", QUICK, async () => {
        const advisor = await this.env.ADVISOR_RUN.get(advisorId);
        await advisor.sendEvent({ type: ADVISOR_WAKE, payload: columnId });
        return true;
      });
    } catch {
      // The advisor looks at the column's status every few minutes regardless.
    }
  }
}
