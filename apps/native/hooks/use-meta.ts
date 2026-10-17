import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";

import { humanize } from "@/lib/format";
import { orpc } from "@/utils/orpc";

/** Taxonomy families and trust labels; static for the session. */
export const useMeta = () =>
  useQuery(
    orpc.ledger.meta.queryOptions({ staleTime: Number.POSITIVE_INFINITY })
  );

/** Family labels from the taxonomy; falls back to the raw code. */
export const useFamilyLabel = () => {
  const { data } = useMeta();
  return useCallback(
    (family: string) =>
      data?.families.find((entry) => entry.id === family)?.label ??
      humanize(family),
    [data]
  );
};
