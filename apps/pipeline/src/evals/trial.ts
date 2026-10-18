import { claim, event } from "@world-ledger/db/schema/ledger";
import {
  TRUST_RULES_VERSION,
  clampCorroboration,
  deriveTrustLabel,
} from "@world-ledger/ledger/trust";
import { EXTRACT_SYSTEM_PREVIOUS } from "@world-ledger/llm/prompts/extract-previous";
import { WorkflowEntrypoint } from "cloudflare:workers";
import type { WorkflowEvent, WorkflowStep } from "cloudflare:workers";
import { and, eq, isNull } from "drizzle-orm";

import { replanEvent } from "../ledger/integrate";
import { loadBody, loadDocument } from "../process/document";
import { runExtraction } from "../process/extract";
import { errorMessage } from "../refusal";
import { createServices } from "../services";
import { judgeClaims, loadBasis } from "../tasks/assess";
import type { ClaimBasis } from "../tasks/assess";
import type { TrialParams, TrialVariant } from "./trial-params";

// Tuning trials (§6.9): run one stage under named variants on chosen inputs and keep every
// output in R2 for side-by-side reading. Nothing is written to the ledger, and each call is
// tagged in llm_call (prompt version "<version>+trial-<name>-<variant>") for its cost.

const DEFAULT_BATCH = 8;

const trialKey = (params: TrialParams, variant: string, id: string) =>
  `trials/${params.name}/${variant}/${id}.json`;

const RETRY = {
  retries: { limit: 1, delay: "30 seconds", backoff: "constant" },
  timeout: "15 minutes",
} as const;

export class TrialRun extends WorkflowEntrypoint<Env, TrialParams> {
  async run(
    workflowEvent: Readonly<WorkflowEvent<TrialParams>>,
    step: WorkflowStep
  ) {
    const params = workflowEvent.payload;
    let done = 0;
    for (const id of params.ids) {
      for (const variant of params.variants) {
        // oxlint-disable-next-line no-await-in-loop -- one input and variant at a time keeps trial cost visible
        const ok = await step.do(`${variant.name}:${id}`, RETRY, async () => {
          try {
            const result = await this.runOne(params, variant, id);
            await this.env.DOCUMENTS.put(
              trialKey(params, variant.name, id),
              JSON.stringify(result)
            );
            return true;
          } catch (error) {
            await this.env.DOCUMENTS.put(
              trialKey(params, variant.name, id),
              JSON.stringify({ error: errorMessage(error) })
            );
            return false;
          }
        });
        done += ok ? 1 : 0;
      }
    }
    return { done };
  }

  private runOne(params: TrialParams, variant: TrialVariant, id: string) {
    if (params.kind === "extract") {
      return this.extract(params, variant, id);
    }
    if (params.kind === "integrate") {
      return replanEvent(createServices(this.env), id, {
        effort: variant.effort,
        promptTag: `trial-${params.name}-${variant.name}`,
      });
    }
    return this.assess(params, variant, id);
  }

  private async extract(
    params: TrialParams,
    variant: TrialVariant,
    documentId: string
  ) {
    const services = createServices(this.env);
    const doc = await loadDocument(services, documentId);
    if (!doc?.bodyKey) {
      throw new Error("Document has no body");
    }
    const report = await runExtraction(
      services,
      doc,
      await loadBody(this.env, doc.bodyKey),
      {
        effort: variant.effort,
        system:
          variant.prompt === "previous" ? EXTRACT_SYSTEM_PREVIOUS : undefined,
        promptTag: `trial-${params.name}-${variant.name}`,
      }
    );
    return {
      document: { id: doc.id, source: doc.sourceName, title: doc.title },
      spansTotal: report.spansTotal,
      spansDropped: report.spansDropped,
      extraction: report.extraction,
    };
  }

  private async assess(
    params: TrialParams,
    variant: TrialVariant,
    eventId: string
  ) {
    const services = createServices(this.env);
    const { db } = services;
    const [current] = await db
      .select({ title: event.title, summary: event.summary })
      .from(event)
      .where(eq(event.id, eventId))
      .limit(1);
    if (!current) {
      throw new Error("Event does not exist");
    }
    const claims = await db
      .select({ id: claim.id })
      .from(claim)
      .where(and(eq(claim.eventId, eventId), isNull(claim.supersededBy)));
    const loaded = await Promise.all(
      claims.map((c) => loadBasis(services, c.id, { force: true }))
    );
    const bases = loaded.filter((b): b is ClaimBasis => b !== null);
    const size = variant.batch ?? DEFAULT_BATCH;
    const results = [];
    for (let i = 0; i < bases.length; i += size) {
      const batch = bases.slice(i, i + size);
      // oxlint-disable-next-line no-await-in-loop -- batches in turn, as the live stage runs them
      const judged = await judgeClaims(
        services,
        { eventId, ...current },
        batch,
        {
          effort: variant.effort,
          promptTag: `trial-${params.name}-${variant.name}`,
        }
      );
      for (const basis of batch) {
        const output = judged.get(basis.claim.id);
        const backing = basis.assertions.filter(
          (a) => a.stance === "asserts" || a.stance === "supports"
        );
        results.push({
          claimId: basis.claim.id,
          proposition: basis.claim.proposition,
          liveLabel: basis.claim.trustLabel,
          label: output
            ? deriveTrustLabel({
                ...output.dimensions,
                independent_corroboration: clampCorroboration(
                  output.dimensions.independent_corroboration,
                  backing,
                  output.dimensions.self_attested
                ),
                provenance_health: "complete",
              })
            : null,
          output: output ?? null,
        });
      }
    }
    return {
      event: { id: eventId, ...current },
      rules: TRUST_RULES_VERSION,
      results,
    };
  }
}
