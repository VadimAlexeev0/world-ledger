import { useQuery } from "@tanstack/react-query";
import { cn } from "@world-ledger/ui/lib/utils";
import { useState } from "react";
import type { ReactNode } from "react";

import {
  DataTable,
  ExpandButton,
  dataColumns,
  useDataTable,
} from "@/components/data-table";
import type { DataRow } from "@/components/data-table";
import { RefLink } from "@/components/target-link";
import type { GatewayLog, LlmAttempt, LlmCallRow } from "@/lib/api-types";
import {
  formatBytes,
  formatCompact,
  formatDuration,
  formatStamp,
  formatUsdPrecise,
  plural,
} from "@/lib/format";
import { pretty, readRequest, readResponse } from "@/lib/gateway";
import { orpc } from "@/utils/orpc";

const OK_MIN = 200;
const OK_MAX = 299;
const RATE_LIMITED = 429;

const statusTone = (status: number) => {
  if (status >= OK_MIN && status <= OK_MAX) {
    return "text-muted-foreground";
  }
  return status === RATE_LIMITED
    ? "text-trust-contested"
    : "text-trust-doubtful";
};

const statusName = (status: number) => (status === 0 ? "no reply" : status);

/** Each HTTP request of a call, in order: a retry shows as the failures before the answer. */
export const AttemptMarks = ({ attempts }: { attempts: LlmAttempt[] }) =>
  attempts.length === 0 ? (
    <span className="text-muted-foreground/50">–</span>
  ) : (
    <span className="inline-flex gap-1">
      {attempts.map((attempt, i) => (
        <span
          // oxlint-disable-next-line no-array-index-key -- attempts have no identity but their order
          key={i}
          title={`Attempt ${i + 1}: ${statusName(attempt.status)} after ${formatDuration(attempt.ms)}`}
          className={cn("font-mono", statusTone(attempt.status))}
        >
          {statusName(attempt.status)}
        </span>
      ))}
    </span>
  );

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="smallcaps text-muted-foreground text-[10px]">{label}</dt>
    <dd className="font-mono text-[11px] break-words">{children}</dd>
  </div>
);

const Text = ({ label, text }: { label: string; text: string }) =>
  text ? (
    <div>
      <h4 className="smallcaps text-muted-foreground mb-1 text-[10px]">
        {label}
      </h4>
      <pre className="bg-background max-h-80 overflow-auto border p-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap">
        {text}
      </pre>
    </div>
  ) : null;

const headNote = (size: number, complete: boolean) =>
  complete ? formatBytes(size) : `the first part of ${formatBytes(size)}`;

const RequestView = ({ log }: { log: GatewayLog }) => {
  const read = log.requestComplete ? readRequest(log.requestHead) : null;
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="text-xs font-medium">
        Request{" "}
        <span className="text-muted-foreground font-normal">
          · {headNote(log.requestSize, log.requestComplete)}
        </span>
      </h3>
      {read ? (
        <>
          {read.settings.length > 0 ? (
            <p className="text-muted-foreground font-mono text-[11px]">
              {read.settings
                .map(([key, value]) => `${key} ${value}`)
                .join(" · ")}
            </p>
          ) : null}
          <Text label="System" text={read.system} />
          <Text label="Prompt" text={read.prompt} />
        </>
      ) : (
        <Text label="As logged" text={log.requestHead ?? ""} />
      )}
    </section>
  );
};

const ResponseView = ({ log }: { log: GatewayLog }) => {
  const read = readResponse(log.responseHead);
  return (
    <section className="min-w-0 space-y-2">
      <h3 className="text-xs font-medium">
        Response{" "}
        <span className="text-muted-foreground font-normal">
          · {headNote(log.responseSize, log.responseComplete)}
        </span>
      </h3>
      {read ? (
        <>
          <Text label="Thinking" text={read.thinking} />
          <Text label="Output" text={pretty(read.text)} />
        </>
      ) : (
        <Text label="As logged" text={log.responseHead ?? ""} />
      )}
    </section>
  );
};

/** What AI Gateway logged of one request, read on demand. */
const GatewayDetail = ({ logId }: { logId: string }) => {
  const log = useQuery(
    orpc.admin.calls.gatewayLog.queryOptions({
      input: { logId },
      staleTime: Number.POSITIVE_INFINITY,
    })
  );
  if (log.isPending) {
    return (
      <p className="text-muted-foreground text-xs">Reading the gateway log…</p>
    );
  }
  if (log.isError || !log.data) {
    return (
      <p className="text-muted-foreground text-xs">
        The gateway no longer has this log.
      </p>
    );
  }
  const { data } = log;
  const metadata = Object.entries(data.metadata);
  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4 lg:grid-cols-8">
        <Fact label="Provider">{data.provider}</Fact>
        <Fact label="Model">{data.model}</Fact>
        <Fact label="Status">
          <span className={statusTone(data.status)}>{data.status}</span>
        </Fact>
        <Fact label="Gateway time">{formatDuration(data.durationMs)}</Fact>
        <Fact label="Cached">{data.cached ? "yes" : "no"}</Fact>
        <Fact label="Tokens">
          {formatCompact(data.tokensIn)} in · {formatCompact(data.tokensOut)}{" "}
          out
        </Fact>
        <Fact label="Gateway cost">
          {data.costUsd === null ? "–" : formatUsdPrecise(data.costUsd)}
        </Fact>
        <Fact label="Logged">{formatStamp(new Date(data.createdAt))}</Fact>
        {metadata.length > 0 ? (
          <Fact label="Metadata">
            {metadata
              .map(([key, value]) => `${key} ${String(value)}`)
              .join(" · ")}
          </Fact>
        ) : null}
        <Fact label="Log">{data.id}</Fact>
      </dl>
      <div className="grid gap-4 lg:grid-cols-2">
        <RequestView log={data} />
        <ResponseView log={data} />
      </div>
    </div>
  );
};

/** A call's attempts, each opening what the gateway logged of it; the answer opens first. */
export const CallDetail = ({ call }: { call: LlmCallRow }) => {
  const logged = call.attempts.filter((attempt) => attempt.logId);
  const [chosen, setChosen] = useState(logged.at(-1)?.logId ?? null);
  if (logged.length === 0) {
    return (
      <p className="text-muted-foreground p-3 text-xs">
        {call.batch
          ? "Sent through Message Batches: the gateway logs the batch, not each request."
          : "No gateway log was recorded for this call."}
      </p>
    );
  }
  return (
    <div className="space-y-3 p-3">
      {call.attempts.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">
            {plural(call.attempts.length, "attempt")}:
          </span>
          {call.attempts.map((attempt, i) =>
            attempt.logId ? (
              <button
                // oxlint-disable-next-line no-array-index-key -- attempts have no identity but their order
                key={i}
                type="button"
                aria-pressed={chosen === attempt.logId}
                onClick={() => setChosen(attempt.logId)}
                className={cn(
                  "border px-1.5 py-0.5 font-mono text-[11px]",
                  statusTone(attempt.status),
                  chosen === attempt.logId && "border-foreground"
                )}
              >
                {i + 1}. {statusName(attempt.status)} ·{" "}
                {formatDuration(attempt.ms)}
              </button>
            ) : (
              <span
                // oxlint-disable-next-line no-array-index-key -- attempts have no identity but their order
                key={i}
                className={cn(
                  "font-mono text-[11px]",
                  statusTone(attempt.status)
                )}
              >
                {i + 1}. {statusName(attempt.status)}
              </span>
            )
          )}
        </div>
      ) : null}
      {chosen ? <GatewayDetail logId={chosen} /> : null}
    </div>
  );
};

const columnHelper = dataColumns<LlmCallRow>();

const baseColumns = columnHelper.columns([
  columnHelper.display({
    id: "open",
    header: () => <span className="sr-only">Detail</span>,
    cell: ({ row }) => (
      <ExpandButton
        row={row}
        label={`Gateway detail of ${row.original.stage}`}
      />
    ),
    meta: { className: "w-6 pr-0" },
  }),
  columnHelper.accessor("createdAt", {
    header: "At",
    sortFn: "datetime",
    cell: ({ getValue }) => formatStamp(getValue()),
    meta: {
      className:
        "font-mono text-[11px] whitespace-nowrap text-muted-foreground",
    },
  }),
  columnHelper.accessor("stage", {
    header: "Stage",
    sortFn: "text",
    cell: ({ row }) => (
      <>
        {row.original.stage}
        {row.original.batch ? (
          <span className="text-muted-foreground"> · batch</span>
        ) : null}
        {row.original.error ? (
          <div className="text-trust-doubtful max-w-md break-words">
            {row.original.error}
          </div>
        ) : null}
        {row.original.stopReason && row.original.stopReason !== "end_turn" ? (
          <div className="text-trust-contested">{row.original.stopReason}</div>
        ) : null}
      </>
    ),
    meta: { className: "font-mono text-[11px]" },
  }),
  columnHelper.accessor("model", {
    header: "Model",
    sortFn: "text",
    cell: ({ row }) => (
      <>
        {row.original.model}
        {row.original.effort ? (
          <span className="text-muted-foreground/70">
            {" "}
            · {row.original.effort}
          </span>
        ) : null}
      </>
    ),
    meta: {
      className:
        "text-muted-foreground font-mono text-[11px] whitespace-nowrap",
    },
  }),
]);

const refColumn = columnHelper.accessor("refId", {
  header: "For",
  enableSorting: false,
  cell: ({ getValue }) => {
    const refId = getValue();
    return refId ? <RefLink refId={refId} /> : null;
  },
});

const measureColumns = columnHelper.columns([
  columnHelper.accessor("inputTokens", {
    header: "In",
    cell: ({ row }) => (
      <span
        title={`${formatCompact(row.original.cacheReadTokens)} read from cache, ${formatCompact(row.original.cacheWriteTokens)} written`}
      >
        {formatCompact(row.original.inputTokens + row.original.cacheReadTokens)}
      </span>
    ),
    meta: { numeric: true, title: "Input tokens, cached included" },
  }),
  columnHelper.accessor("outputTokens", {
    header: "Out",
    cell: ({ getValue }) => formatCompact(getValue()),
    meta: { numeric: true, title: "Output tokens, thinking included" },
  }),
  columnHelper.accessor((row) => row.attempts.length, {
    id: "attempts",
    header: "HTTP",
    cell: ({ row }) => <AttemptMarks attempts={row.original.attempts} />,
    meta: {
      numeric: true,
      title: "Each request's status; more than one is a retry",
    },
  }),
  columnHelper.accessor("latencyMs", {
    header: "Time",
    cell: ({ getValue }) => formatDuration(getValue()),
    meta: { numeric: true },
  }),
  columnHelper.accessor("costUsd", {
    header: "Cost",
    cell: ({ getValue }) => formatUsdPrecise(getValue()),
    meta: { numeric: true },
  }),
]);

const withRef = columnHelper.columns([
  ...baseColumns,
  refColumn,
  ...measureColumns,
]);
const withoutRef = columnHelper.columns([...baseColumns, ...measureColumns]);

const callDetail = (row: DataRow<LlmCallRow>) => (
  <CallDetail call={row.original} />
);

/** Model calls, newest first, each opening its attempts and what the gateway logged. */
export const CallTable = ({
  calls,
  showRef = true,
}: {
  calls: LlmCallRow[];
  showRef?: boolean;
}) => {
  const columns = showRef ? withRef : withoutRef;
  const table = useDataTable({
    columns,
    data: calls,
    getRowId: (row) => row.id,
    getRowCanExpand: () => true,
  });
  return <DataTable table={table} renderDetail={callDetail} />;
};
