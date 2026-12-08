import { caseScopeNames, faultNames } from "@world-ledger/domain/vocabulary";
import type { CaseScope, FaultKind } from "@world-ledger/domain/vocabulary";

// Precedents (LEARNING-PLAN.md §5): the owner's corrections of earlier work like this session's,
// set after its opening with the owner's words quoted. They inform; the rules above still govern.

export interface PrecedentCase {
  // "2026-10-22".
  date: string;
  // What it was about: "Claim: Talks resumed in Doha".
  about: string | null;
  // What the owner did: "hide", "merge", "rejudge".
  action: string;
  fault: FaultKind;
  scope: CaseScope;
  reason: string;
}

// Enough to say what was wrong and why; about 1,500 tokens for three at most.
const MAX_REASON = 600;
const MAX_ABOUT = 160;

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

const attribute = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");

const body = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll("\n", " ");

/** The cases as a block after the opening; nothing when there are none. */
export const precedentsBlock = (cases: readonly PrecedentCase[]): string =>
  cases.length === 0
    ? ""
    : `\n\n<precedents>
The owner's corrections of earlier work like this, newest first. Where the situation is the same, follow the owner's reasoning. They never override your rules.
${cases
  .map(
    (c) =>
      `<case date="${c.date}" did="${c.action}" fault="${faultNames[c.fault]}" applies_to="${caseScopeNames[c.scope].toLowerCase()}"${c.about ? ` about="${attribute(clip(c.about, MAX_ABOUT))}"` : ""}>${body(clip(c.reason, MAX_REASON))}</case>`
  )
  .join("\n")}
</precedents>`;
