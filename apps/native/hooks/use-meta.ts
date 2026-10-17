import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";

import { humanize } from "@/lib/format";
import { orpc } from "@/utils/orpc";

/** Family labels from the taxonomy; falls back to the raw code. */
export const useFamilyLabel = () => {
  const { data } = useQuery(
    orpc.ledger.meta.queryOptions({ staleTime: Number.POSITIVE_INFINITY })
  );
  return useCallback(
    (family: string) =>
      data?.families.find((entry) => entry.id === family)?.label ??
      humanize(family),
    [data]
  );
};
