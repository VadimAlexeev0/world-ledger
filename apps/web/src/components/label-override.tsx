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

/** Owner override of a rules-derived label (D21); clearing it hands the label back to the rules. */
const LabelOverride = ({
  targetType,
  targetId,
  current,
}: {
  targetType: "claim" | "thesis";
  targetId: string;
  current: TrustLabel | null;
}) => {
  const id = useId();
  const queryClient = useQueryClient();
  const [value, setValue] = useState<string>(
    current ?? trustLabelOrder[0] ?? ""
  );
  const [note, setNote] = useState("");
  const override = useMutation(
    orpc.admin.corrections.overrideLabel.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: orpc.ledger.key() });
        toast.success(
          value === CLEAR ? "Override cleared" : "Label overridden"
        );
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
      <Field label="Label" htmlFor={`${id}-label`}>
        <NativeSelect
          id={`${id}-label`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          className="w-full"
        >
          {trustLabelOrder.map((label) => (
            <option key={label} value={label}>
              {trustLabelNames[label]}
            </option>
          ))}
          <option value={CLEAR}>Clear override</option>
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
        disabled={override.isPending}
        className="w-full"
      >
        {override.isPending ? "Saving" : "Apply"}
      </Button>
    </form>
  );
};

export default LabelOverride;
