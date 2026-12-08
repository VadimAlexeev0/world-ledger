import {
  caseScopeNames,
  caseScopes,
  faultKinds,
  faultNames,
} from "@world-ledger/domain/vocabulary";
import type { CaseScope, FaultKind } from "@world-ledger/domain/vocabulary";
import { cn } from "@world-ledger/ui/lib/utils";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent, ReactNode } from "react";

import { BUTTON, CONTROL, PRIMARY } from "./ui";

// The "Why" sheet (DESIGN.md §15.1, LEARNING-PLAN.md §3): every owner action asks for the reasoning
// behind it before it goes through, so the pipeline can learn from it. A native modal dialog, so
// focus stays in it and Escape cancels; a failed action leaves it open with what was typed.

export interface Why {
  reason: string;
  fault: FaultKind;
  scope: CaseScope;
}

// "fault": a correction or a flag, where the kind of fault is asked; "operational": preset to
// operational, the kind not asked; "decision": a prompt decision, neither kind nor scope asked.
export type WhyMode = "fault" | "operational" | "decision";

const MIN_REASON = 3;
const RECENT_KEY = "wl-recent-reasons";
const RECENT = 3;

// The fault kinds offered on a correction: the flag verdicts belong to flags, operational to
// operational actions.
const CORRECTION_KINDS = faultKinds.filter(
  (k) => k !== "flag_right" && k !== "flag_wrong" && k !== "operational"
);

const readRecent = (): string[] => {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    return raw ? (JSON.parse(raw) as string[]).slice(0, RECENT) : [];
  } catch {
    return [];
  }
};

const keepRecent = (reason: string) => {
  try {
    const next = [reason, ...readRecent().filter((r) => r !== reason)].slice(
      0,
      RECENT
    );
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // A browser that keeps nothing still takes the action.
  }
};

const Chips = <T extends string>({
  legend,
  options,
  names,
  value,
  onChange,
}: {
  legend: string;
  options: readonly T[];
  names: Record<T, string>;
  value: T | null;
  onChange: (value: T) => void;
}) => (
  <fieldset>
    <legend className="text-rd-ink-3 mb-1 text-[12px]">{legend}</legend>
    <div className="flex flex-wrap gap-1.5">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={value === option}
          onClick={() => onChange(option)}
          className={cn(
            "rd-focus h-7 rounded-full border px-2.5 text-[12px]",
            value === option
              ? "bg-rd-ink text-rd-bg border-transparent"
              : "border-rd-ink-3/35 text-rd-ink-2 hover:bg-rd-tile-hover"
          )}
        >
          {names[option]}
        </button>
      ))}
    </div>
  </fieldset>
);

export const WhySheet = ({
  title,
  note,
  children,
  action,
  mode,
  kinds,
  initialKind,
  initialScope = "record",
  blocked = false,
  pending = false,
  error = null,
  onSubmit,
  onCancel,
}: {
  // What is being done, to what: "Hide the claim 'Talks resumed…'".
  title: string;
  // What the action will do, where it is not plain: "Readers start on each document…".
  note?: string;
  // A choice the action needs besides its why, such as which correction a flag calls for.
  children?: ReactNode;
  // The action's own button.
  action: string;
  mode: WhyMode;
  // The fault kinds to offer, where they differ from a correction's.
  kinds?: readonly FaultKind[];
  initialKind?: FaultKind;
  initialScope?: CaseScope;
  // True while a choice in `children` is still to be made.
  blocked?: boolean;
  pending?: boolean;
  error?: string | null;
  onSubmit: (why: Why) => void;
  onCancel: () => void;
}) => {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<FaultKind | null>(
    initialKind ?? (mode === "fault" ? null : "operational")
  );
  const [scope, setScope] = useState<CaseScope>(initialScope);
  const recent = useMemo(() => readRecent(), []);
  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      element.showModal();
    }
    // The reasoning first, whatever choices sit above it.
    field.current?.focus();
    return () => element?.close();
  }, []);
  const ready =
    reason.trim().length >= MIN_REASON && kind !== null && !pending && !blocked;
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (!ready || kind === null) {
      return;
    }
    keepRecent(reason.trim());
    onSubmit({ reason: reason.trim(), fault: kind, scope });
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      submit();
    }
  };
  return (
    <dialog
      ref={dialog}
      aria-labelledby={`${reasonId}-title`}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      className="bg-rd-tile text-rd-ink tablet:m-auto tablet:rounded-2xl tablet:max-w-lg m-0 mt-auto w-full max-w-none rounded-t-2xl p-0 text-left shadow-xl backdrop:bg-black/40"
    >
      <form onSubmit={submit} className="space-y-3 p-4">
        <h2
          id={`${reasonId}-title`}
          className="text-rd-ink text-[15px] font-semibold"
        >
          {title}
        </h2>
        {note && <p className="text-rd-ink-2 text-[13px]">{note}</p>}
        {children}
        <div>
          <label htmlFor={reasonId} className="text-rd-ink-2 block text-[12px]">
            What was wrong, or why this call. Say it so the pipeline could learn
            it.
          </label>
          <textarea
            id={reasonId}
            ref={field}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            onKeyDown={onKey}
            rows={4}
            required
            className={cn(CONTROL, "mt-1 h-auto w-full py-2 leading-relaxed")}
          />
          {recent.length > 0 && reason.length === 0 && (
            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {recent.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className="rd-focus text-rd-accent max-w-full truncate rounded text-left text-[12px] hover:underline"
                >
                  {r}
                </button>
              ))}
            </div>
          )}
        </div>
        {mode === "fault" && (
          <Chips
            legend="What kind of fault"
            options={kinds ?? CORRECTION_KINDS}
            names={faultNames}
            value={kind}
            onChange={setKind}
          />
        )}
        {mode !== "decision" && (
          <Chips
            legend="What it applies to"
            options={caseScopes}
            names={caseScopeNames}
            value={scope}
            onChange={setScope}
          />
        )}
        {error && <p className="text-rd-ink text-[12px]">{error}</p>}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className={BUTTON}>
            Cancel
          </button>
          <button type="submit" disabled={!ready} className={PRIMARY}>
            {action}
          </button>
        </div>
      </form>
    </dialog>
  );
};

/** A button that asks why before it acts: the action runs from the sheet, which closes when done. */
export const WhyButton = ({
  label,
  className = BUTTON,
  onSubmit,
  ...sheet
}: {
  label: string;
  className?: string;
  title: string;
  note?: string;
  action: string;
  mode: WhyMode;
  kinds?: readonly FaultKind[];
  initialKind?: FaultKind;
  initialScope?: CaseScope;
  pending?: boolean;
  error?: string | null;
  onSubmit: (why: Why, done: () => void) => void;
}) => {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setAsking(true)}
        className={className}
      >
        {label}
      </button>
      {asking && (
        <WhySheet
          {...sheet}
          onSubmit={(why) => onSubmit(why, () => setAsking(false))}
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
};
