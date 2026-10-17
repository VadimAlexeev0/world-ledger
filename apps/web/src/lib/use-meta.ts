import { useQuery } from "@tanstack/react-query";

import { humanize } from "@/lib/format";
import { orpc } from "@/utils/orpc";

/** Taxonomy families and trust labels; static for the session. */
export const useMeta = () =>
  useQuery(
    orpc.ledger.meta.queryOptions({ staleTime: Number.POSITIVE_INFINITY })
  );

export const useFamilyName = (family: string): string => {
  const { data } = useMeta();
  return data?.families.find((f) => f.id === family)?.label ?? humanize(family);
};
