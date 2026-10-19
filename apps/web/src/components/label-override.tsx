import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { useId, useState } from "react";
import { toast } from "sonner";

import type { TrustLabel } from "@/lib/api-types";
import { oneOf } from "@/lib/format";
import { trustLabelNames, trustLabelOrder } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

import Field from "./field";

const CLEAR = "__clear";

/**
 * Owner override of a rules-derived label (D21); clearing it hands the label back to the rules.
 * Nothing is chosen at first, so Apply never pins the current label by accident.
 */
const LabelOverride = ({
  targetType,
  targetId,
  override: active,
}: {
  targetType: "claim" | "thesis";
  targetId: string;
  override: TrustLabel | null;
}) => {
  const id = useId();
  const queryClient = useQueryClient();
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const override = useMutation(
    orpc.admin.corrections.overrideLabel.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: orpc.ledger.key() });
        toast.success(
          value === CLEAR ? "Override cleared" : "Label overridden"
        );
        setValue("");
        setNote("");
      },
      onError: (error) => toast.error(error.message),
    })
  );
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        override.mutate({
          targetType,
          targetId,
          label: oneOf(trustLabelOrder, value) ?? null,
          note: note.trim() || null,
        });
      }}
    >
      <p className="text-muted-foreground text-xs">
        {active
          ? `You set this to ${trustLabelNames[active]}; the rules no longer change it.`
          : "Set by the rules."}
      </p>
      <Field label="Label" htmlFor={`${id}-label`}>
        <NativeSelect
          id={`${id}-label`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-full"
        >
          <option value="" disabled>
            Choose a label
          </option>
          {trustLabelOrder.map((label) => (
            <option key={label} value={label} disabled={label === active}>
              {trustLabelNames[label]}
            </option>
          ))}
          {active ? <option value={CLEAR}>Clear override</option> : null}
        </NativeSelect>
      </Field>
      <Field label="Note" htmlFor={`${id}-note`}>
        <Input
          id={`${id}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <Button
        type="submit"
        size="sm"
        disabled={value === "" || override.isPending}
        className="w-full"
      >
        {override.isPending ? "Saving" : "Apply"}
      </Button>
    </form>
  );
};

export default LabelOverride;
