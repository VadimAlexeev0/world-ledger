import {
  auditReviewSchema,
  auditSchema,
  resolveAudit,
} from "@world-ledger/domain/contracts/audit";
import type {
  ResolvedAudit,
  ResolvedFinding,
} from "@world-ledger/domain/contracts/audit";

import type { StoryContext } from "../editor/ports";
import { renderStory } from "../editor/render";
import { READ_TOOLS } from "../editor/spec";
import type { AgentSpec, Phase } from "../harness/session";
import { submitTool } from "../harness/tools";
import {
  AUDIT_INSTRUCTIONS,
  AUDITOR_SYSTEM,
  REVIEW_INSTRUCTIONS,
} from "./prompt";

// The auditor's story session (architecture.md §6): it reads the story as its editor saw it, with
// the current edition, reports findings with exact edits, and checks them once before they stand.
// The check phase's result goes to the Ledger writer's audit call.

const MAX_TURNS = 10;
const MAX_REJECTIONS = 3;

const keyOf = (ctx: StoryContext, id: string) => ctx.keys.key.get(id) ?? id;

const describeFix = (ctx: StoryContext, f: ResolvedFinding): string => {
  const { fix } = f;
  switch (fix?.kind) {
    case "prose": {
      return `rewrites "${fix.before.text.replaceAll(/\[(?<l>[^\]]+)\]\([^)]+\)/gu, "$<l>")}" as ${fix.after.length === 0 ? "nothing (dropped)" : fix.after.map((s) => `"${s.text.replaceAll(/\[(?<l>[^\]]+)\]\([^)]+\)/gu, "$<l>")}"`).join(" + ")}`;
    }
    case "relink": {
      return `links ${keyOf(ctx, fix.claimId)} ${fix.relation} ${keyOf(ctx, fix.otherId)}`;
    }
    case "merge": {
      return `merges ${keyOf(ctx, fix.fromId)} into ${keyOf(ctx, fix.intoId)}`;
    }
    case "move": {
      return `moves ${keyOf(ctx, fix.claimId)} to ${keyOf(ctx, fix.eventId)}`;
    }
    case "hide": {
      return `hides ${keyOf(ctx, fix.subject.id)}`;
    }
    case "retype": {
      return `retypes ${keyOf(ctx, fix.entityId)} from ${fix.before} to ${fix.after}`;
    }
    default: {
      return "no edit";
    }
  }
};

const fate = (f: ResolvedFinding): string => {
  if (!f.fix) {
    return "reaches the owner as a note";
  }
  return f.safe ? "code applies it at once" : "proposed to the owner";
};

/** The findings as code resolved them, for the self-check. */
const renderFindings = (ctx: StoryContext, audit: ResolvedAudit): string => {
  const lines = audit.findings.map(
    (f, i) =>
      `${i + 1}. [${f.check}] ${f.about.map((a) => keyOf(ctx, a.id)).join(", ")}: ${f.note} — ${describeFix(ctx, f)}; ${fate(f)}`
  );
  return `Phase 2 of 2: check. Your findings, as code will act on them:
${lines.length > 0 ? lines.join("\n") : "(none)"}
Summary: ${audit.summary}

${REVIEW_INSTRUCTIONS}`;
};

const auditPhase: Phase<StoryContext> = {
  name: "audit",
  tier: "audit",
  enter: () => Promise.resolve(AUDIT_INSTRUCTIONS),
  read: READ_TOOLS,
  submit: submitTool({
    name: "submit_audit",
    description: "Submit the story's findings, each with its exact edit.",
    schema: auditSchema,
    check: (input, ctx: StoryContext) =>
      Promise.resolve(resolveAudit(input, { view: ctx.view, keys: ctx.keys })),
  }),
};

const checkPhase: Phase<StoryContext> = {
  name: "check",
  tier: "audit",
  enter: (ctx, results) =>
    Promise.resolve(renderFindings(ctx, results.audit as ResolvedAudit)),
  read: READ_TOOLS,
  // Out of rejections, the audit as first submitted stands.
  giveUp: (results) => results.audit,
  submit: submitTool({
    name: "submit_check",
    description: "Confirm the findings, or submit the corrected list.",
    schema: auditReviewSchema,
    check: (input, ctx: StoryContext, results) => {
      const first = results.audit as ResolvedAudit;
      if (input.verdict === "confirm") {
        return Promise.resolve({ ok: true, result: first });
      }
      return Promise.resolve(
        resolveAudit(
          {
            findings: input.findings ?? [],
            summary: input.summary ?? first.summary,
          },
          { view: ctx.view, keys: ctx.keys }
        )
      );
    },
  }),
};

export const auditorSpec: AgentSpec<StoryContext> = {
  agent: "auditor",
  system: AUDITOR_SYSTEM,
  opening: (ctx) => Promise.resolve(renderStory(ctx)),
  maxTurns: MAX_TURNS,
  maxRejections: MAX_REJECTIONS,
  phases: [auditPhase, checkPhase],
};
