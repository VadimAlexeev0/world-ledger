import { useQuery } from "@tanstack/react-query";

import { humanize } from "@/lib/format";
import { orpc } from "@/utils/orpc";

/** Taxonomy families and trust labels; static for the session. */
export const useMeta = () =>
  useQuery(
    orpc.ledger.meta.queryOptions({ staleTime: Number.POSITIVE_INFINITY })
  );

/** An occurrence type's short name: its description up to the first comma ("Ground assault"). */
export const useTypeName = (type: string): string => {
  const { data } = useMeta();
  const description = data?.types[type];
  return description
    ? (description.split(",")[0] ?? description)
    : humanize(type.split(".").at(-1) ?? type);
};

export const useFamilyName = (family: string): string => {
  const { data } = useMeta();
  return data?.families.find((f) => f.id === family)?.label ?? humanize(family);
};
