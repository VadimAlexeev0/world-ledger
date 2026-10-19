import { useQuery } from "@tanstack/react-query";

import { orpc } from "@/utils/orpc";

const STATUS_REFRESH_MS = 60_000;

/** Whether live processing is on, refreshed every minute. */
export const useLedgerStatus = () =>
  useQuery(
    orpc.ledger.status.queryOptions({ refetchInterval: STATUS_REFRESH_MS })
  );
