import { faultKinds } from "@world-ledger/domain/vocabulary";
import type { FaultKind } from "@world-ledger/domain/vocabulary";
import { cn } from "@world-ledger/ui/lib/utils";
import { useState } from "react";

import { useFlag } from "@/reading/data/console";
import type { QualityData } from "@/reading/data/console";

import { labelOf } from "./audit";
import { BUTTON, LINK } from "./ui";
import { WhySheet } from "./why";

// A flag's two verdicts (LEARNING-PLAN.md §4): confirmed, with the correction it calls for if
// any, or dismissed as not a problem. Each asks why, and the case keeps the flag beside the record.

type Flag = QualityData["markers"]["rows"][number];
type Fix = "hide" | "delete" | null;

// The fault a flag's kind points to, preset on confirming it.
const FAULT_OF_FLAG: Partial<Record<string, FaultKind>> = {
  duplicate_suspected: "duplicate",
  ambiguous_event_match: "wrong_link",
  ambiguous_entity: "wrong_link",
  label_flapping: "wrong_standing",
  high_impact_single_origin: "wrong_standing",
  session_failure: "operational",
  refusal: "operational",
};

const CONFIRM_KINDS = faultKinds.filter(
  (k) => k !== "flag_right" && k !== "flag_wrong"
);

const CORRECTABLE = new Set([
  "story",
  "event",
  "claim",
  "assertion",
  "entity",
  "relation",
  "topic",
]);

const FIXES: { value: Fix; label: string }[] = [
  { value: null, label: "Leave the record as it is" },
  { value: "hide", label: "Hide it from readers" },
  { value: "delete", label: "Delete it" },
];

const FixChoice = ({
  value,
  onChange,
}: {
  value: Fix;
  onChange: (fix: Fix) => void;
}) => (
  <fieldset>
    <legend className="text-rd-ink-3 mb-1 text-[12px]">What to do</legend>
    <div className="flex flex-wrap gap-1.5">
      {FIXES.map((fix) => (
        <button
          key={fix.label}
          type="button"
          aria-pressed={value === fix.value}
          onClick={() => onChange(fix.value)}
          className={cn(
            "rd-focus h-7 rounded-full border px-2.5 text-[12px]",
            value === fix.value
              ? "bg-rd-ink text-rd-bg border-transparent"
              : "border-rd-ink-3/35 text-rd-ink-2 hover:bg-rd-tile-hover"
          )}
        >
          {fix.label}
        </button>
      ))}
    </div>
  </fieldset>
);

export const FlagActions = ({ flag }: { flag: Flag }) => {
  const settle = useFlag();
  const [asking, setAsking] = useState<"confirm" | "dismiss" | null>(null);
  const [fix, setFix] = useState<Fix>(null);
  const name = labelOf(flag.kind).toLowerCase();
  const sheet = {
    pending: settle.isPending,
    error: settle.error?.message ?? null,
    onCancel: () => setAsking(null),
  };
  const done = { onSuccess: () => setAsking(null) };
  const fault = FAULT_OF_FLAG[flag.kind];
  return (
    <div className="flex items-center justify-end gap-1">
      <button
        type="button"
        onClick={() => setAsking("confirm")}
        className={BUTTON}
      >
        Confirm…
      </button>
      <button
        type="button"
        onClick={() => setAsking("dismiss")}
        className={cn(LINK, "px-2")}
      >
        Dismiss…
      </button>
      {asking === "confirm" && (
        <WhySheet
          {...sheet}
          title={`Confirm the flag: ${name}`}
          note="The flag was right. It closes as resolved."
          action={fix ? `Confirm and ${fix}` : "Confirm"}
          mode="fault"
          kinds={CONFIRM_KINDS}
          {...(fault ? { initialKind: fault } : {})}
          onSubmit={(why) =>
            settle.mutate(
              { id: flag.id, verdict: "confirm", correction: fix, why },
              done
            )
          }
        >
          {CORRECTABLE.has(flag.subject.kind) && (
            <FixChoice value={fix} onChange={setFix} />
          )}
        </WhySheet>
      )}
      {asking === "dismiss" && (
        <WhySheet
          {...sheet}
          title={`Dismiss the flag: ${name}`}
          note="Not a problem. The flag closes with your reason, so the rule that raised it can learn."
          action="Dismiss"
          mode="fault"
          kinds={["flag_wrong"]}
          initialKind="flag_wrong"
          onSubmit={(why) =>
            settle.mutate(
              { id: flag.id, verdict: "dismiss", correction: null, why },
              done
            )
          }
        />
      )}
    </div>
  );
};
