import { useMutation, useQuery } from "@tanstack/react-query";
import { functionalUpdate } from "@tanstack/react-table";
import type { RowSelectionState } from "@tanstack/react-table";
import { Button } from "@world-ledger/ui/components/button";
import { Checkbox } from "@world-ledger/ui/components/checkbox";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useMemo, useState } from "react";

import { DataTable, dataColumns, useDataTable } from "@/components/data-table";
import Field from "@/components/field";
import { CallTable } from "@/components/llm-calls";
import type { CatalogModel, ModelChoice, ProbeResult } from "@/lib/api-types";
import { formatCompact, formatDate, oneOf } from "@/lib/format";
import { orpc } from "@/utils/orpc";

// The efforts the pipeline sends, lowest first; a model's own list may name others.
export const efforts = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof efforts)[number];

const providers = ["all", "anthropic", "openrouter"] as const;
export const providerNames = {
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
} as const;

// The catalog holds hundreds of models; the search narrows it.
const MAX_ROWS = 60;
const CATALOG_STALE_MS = 600_000;
const CENT = 0.01;

export const modelKey = (model: { provider: string; id: string }) =>
  `${model.provider}:${model.id}`;

/** A per-million-token price: "free", "$0.08", "$15". */
export const formatPerMillion = (value: number | null | undefined) => {
  if (value === null || value === undefined) {
    return "–";
  }
  if (value === 0) {
    return "free";
  }
  return value < CENT
    ? `$${value.toPrecision(2)}`
    : `$${Number(value.toFixed(2))}`;
};

/** The effort a model is sent, as the pipeline fits it: the nearest it takes at or below. */
export const fitEffort = (
  effort: Effort,
  taken: readonly string[] | undefined
): Effort | null => {
  if (!taken) {
    return effort;
  }
  const offered = efforts.filter((level) => taken.includes(level));
  const asked = efforts.indexOf(effort);
  return (
    offered.findLast((level) => efforts.indexOf(level) <= asked) ??
    offered[0] ??
    null
  );
};

export const useModelCatalog = () =>
  useQuery({
    ...orpc.admin.versions.models.queryOptions(),
    staleTime: CATALOG_STALE_MS,
  });

const choiceOf = (model: CatalogModel, effort: Effort | null): ModelChoice => ({
  provider: model.provider,
  model: model.id,
  effort,
  efforts: model.efforts,
  output: model.structuredOutputs ? "schema" : "json",
  tools: model.tools,
  price: model.price,
});

// A stage answers in a JSON schema: enforced by the provider, or asked for in JSON mode.
const answersJson = (model: CatalogModel) =>
  model.structuredOutputs || model.jsonMode;

const helper = dataColumns<CatalogModel>();

const catalogColumns = helper.columns([
  helper.display({
    id: "pick",
    header: () => <span className="sr-only">Pick</span>,
    cell: ({ row }) => (
      <input
        type="radio"
        name="catalog-pick"
        checked={row.getIsSelected()}
        onChange={row.getToggleSelectedHandler()}
        aria-label={`Pick ${row.original.name}`}
        className="accent-foreground size-3.5"
      />
    ),
    meta: { className: "w-6" },
  }),
  helper.accessor("name", {
    header: "Model",
    sortFn: "text",
    cell: ({ row }) => (
      <span className="flex flex-col">
        <span className="font-medium">{row.original.name}</span>
        <span className="text-muted-foreground font-mono text-[10px]">
          {row.original.id}
        </span>
      </span>
    ),
  }),
  helper.accessor("provider", {
    header: "Via",
    cell: ({ getValue }) => providerNames[getValue()],
  }),
  helper.accessor((model) => model.created ?? "", {
    id: "created",
    header: "Released",
    sortFn: "text",
    cell: ({ getValue }) => {
      const created = getValue();
      return created ? formatDate(new Date(created)) : "–";
    },
    meta: { className: "text-muted-foreground font-mono text-[11px]" },
  }),
  helper.accessor((model) => model.contextLength ?? 0, {
    id: "context",
    header: "Context",
    cell: ({ getValue }) => formatCompact(getValue()),
    meta: { numeric: true, title: "Input tokens the model reads at most" },
  }),
  helper.accessor((model) => model.price?.input ?? -1, {
    id: "input",
    header: "In $/M",
    cell: ({ row }) => formatPerMillion(row.original.price?.input),
    meta: { numeric: true, title: "USD per million input tokens" },
  }),
  helper.accessor((model) => model.price?.output ?? -1, {
    id: "output",
    header: "Out $/M",
    cell: ({ row }) => formatPerMillion(row.original.price?.output),
    meta: { numeric: true, title: "USD per million output tokens" },
  }),
  helper.accessor((model) => model.efforts.join(" "), {
    id: "efforts",
    header: "Efforts",
    enableSorting: false,
    cell: ({ getValue }) => getValue() || "none",
    meta: { className: "text-muted-foreground text-[11px]" },
  }),
  helper.display({
    id: "notes",
    header: "Notes",
    cell: ({ row }) => {
      const { structuredOutputs, jsonMode, retiring } = row.original;
      return (
        <span className="flex flex-col text-[11px]">
          {structuredOutputs || !jsonMode ? null : (
            <span
              className="text-trust-contested"
              title="The provider does not enforce the schema: it is asked for in JSON mode and checked after"
            >
              JSON mode
            </span>
          )}
          {structuredOutputs || jsonMode ? null : (
            <span className="text-trust-doubtful">No JSON output</span>
          )}
          {retiring ? (
            <span className="text-trust-contested">
              Retiring {retiring.slice(0, 10)}
            </span>
          ) : null}
        </span>
      );
    },
  }),
]);

const matches = (model: CatalogModel, words: string[]) => {
  const text = `${model.name} ${model.id}`.toLowerCase();
  return words.every((word) => text.includes(word));
};

const ProbeOutcome = ({ result }: { result: ProbeResult }) => (
  <div className="space-y-2 border-t pt-3 text-xs">
    {result.answer ? (
      <p>
        <span className="text-muted-foreground">Answered </span>
        <span className="font-medium">{result.answer.city}</span>
        <span className="text-muted-foreground"> · quote </span>
        <span
          className={cn(
            "font-medium",
            result.verbatim ? "text-trust-confirmed" : "text-trust-doubtful"
          )}
        >
          {result.verbatim ? "verbatim" : "not verbatim"}
        </span>
        <span className="text-muted-foreground block italic">
          “{result.answer.quote}”
        </span>
      </p>
    ) : (
      <p className="text-trust-doubtful">{result.error}</p>
    )}
    {result.calls.length > 0 ? (
      <CallTable calls={result.calls} showRef={false} />
    ) : null}
  </div>
);

interface CatalogFilter {
  query: string;
  provider: (typeof providers)[number];
  freeOnly: boolean;
  structuredOnly: boolean;
}

const filterModels = (models: CatalogModel[], filter: CatalogFilter) => {
  const words = filter.query.toLowerCase().split(/\s+/u).filter(Boolean);
  return models
    .filter(
      (model) =>
        (filter.provider === "all" || model.provider === filter.provider) &&
        (!filter.freeOnly || model.free) &&
        (!filter.structuredOnly || answersJson(model)) &&
        matches(model, words)
    )
    .slice(0, MAX_ROWS);
};

const CatalogFilters = ({
  filter,
  onChange,
}: {
  filter: CatalogFilter;
  onChange: (next: CatalogFilter) => void;
}) => {
  const id = useId();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Search" htmlFor={`${id}-q`} className="min-w-56 flex-1">
        <Input
          id={`${id}-q`}
          value={filter.query}
          onChange={(event) =>
            onChange({ ...filter, query: event.target.value })
          }
          placeholder="haiku, qwen, deepseek…"
        />
      </Field>
      <Field label="Provider" htmlFor={`${id}-provider`}>
        <NativeSelect
          id={`${id}-provider`}
          value={filter.provider}
          onChange={(event) =>
            onChange({
              ...filter,
              provider: oneOf(providers, event.target.value) ?? filter.provider,
            })
          }
          className="w-36"
        >
          <option value="all">Both</option>
          <option value="anthropic">Anthropic</option>
          <option value="openrouter">OpenRouter</option>
        </NativeSelect>
      </Field>
      <label
        htmlFor={`${id}-free`}
        className="flex h-8 items-center gap-1.5 text-xs"
      >
        <Checkbox
          id={`${id}-free`}
          checked={filter.freeOnly}
          onCheckedChange={(freeOnly) => onChange({ ...filter, freeOnly })}
        />
        Free only
      </label>
      <label
        htmlFor={`${id}-structured`}
        className="flex h-8 items-center gap-1.5 text-xs"
        title="Every stage answers in a JSON schema; a model without it cannot run one"
      >
        <Checkbox
          id={`${id}-structured`}
          checked={filter.structuredOnly}
          onCheckedChange={(structuredOnly) =>
            onChange({ ...filter, structuredOnly })
          }
        />
        Structured output
      </label>
    </div>
  );
};

const CatalogList = ({
  models,
  filter,
  picked,
  onPick,
}: {
  models: CatalogModel[];
  filter: CatalogFilter;
  picked: string | null;
  onPick: (key: string | null) => void;
}) => {
  const shown = useMemo(() => filterModels(models, filter), [models, filter]);
  const rowSelection = useMemo<RowSelectionState>(
    () => (picked ? { [picked]: true } : {}),
    [picked]
  );
  const table = useDataTable({
    columns: catalogColumns,
    data: shown,
    getRowId: modelKey,
    enableMultiRowSelection: false,
    state: { rowSelection },
    onRowSelectionChange: (updater) => {
      const next = functionalUpdate(updater, rowSelection);
      onPick(Object.keys(next).find((key) => next[key]) ?? null);
    },
  });
  return (
    <div className="max-h-96 overflow-y-auto border">
      <DataTable table={table} />
      {shown.length === MAX_ROWS ? (
        <p className="text-muted-foreground px-2 py-1.5 text-[11px]">
          The first {MAX_ROWS} matches, newest first; search to narrow.
        </p>
      ) : null}
    </div>
  );
};

const EffortSelect = ({
  model,
  effort,
  defaultEffort,
  onChange,
}: {
  model: CatalogModel;
  effort: Effort | null;
  defaultEffort: Effort | null;
  onChange: (effort: Effort | null) => void;
}) => {
  const id = useId();
  const offered = efforts.filter((level) => model.efforts.includes(level));
  if (offered.length === 0) {
    return (
      <p className="text-muted-foreground pb-2 text-[11px]">
        It takes no reasoning effort and is sent none.
      </p>
    );
  }
  return (
    <Field label="Effort" htmlFor={id}>
      <NativeSelect
        id={id}
        value={effort ?? ""}
        onChange={(event) =>
          onChange(oneOf(efforts, event.target.value) ?? null)
        }
        className="w-40"
      >
        <option value="">
          {defaultEffort
            ? `Stage’s own (${defaultEffort})`
            : "Each stage’s own"}
        </option>
        {offered.map((level) => (
          <option key={level} value={level}>
            {level}
          </option>
        ))}
      </NativeSelect>
    </Field>
  );
};

const PickedModel = ({
  model,
  fallback,
}: {
  model: CatalogModel | null;
  fallback: string;
}) => (
  <p className="min-w-56 flex-1 pb-2 text-xs">
    {model ? (
      <>
        <span className="font-medium">{model.name}</span>{" "}
        <span className="text-muted-foreground">
          via {providerNames[model.provider]} ·{" "}
          {formatPerMillion(model.price?.input)} in,{" "}
          {formatPerMillion(model.price?.output)} out per M
        </span>
      </>
    ) : (
      <span className="text-muted-foreground">Nothing picked: {fallback}.</span>
    )}
  </p>
);

/**
 * Chooses a model from both providers' live lists, with the effort it runs at, and tries it on
 * one short structured request before it is saved.
 */
export const ModelPicker = ({
  current,
  fallback,
  defaultEffort,
  saving,
  onSave,
}: {
  current: ModelChoice | null;
  // What runs when nothing is picked here, said in a few words.
  fallback: string;
  // The stage's own effort; null where each stage keeps its own.
  defaultEffort: Effort | null;
  saving: boolean;
  onSave: (choice: ModelChoice | null) => void;
}) => {
  const catalog = useModelCatalog();
  const [filter, setFilter] = useState<CatalogFilter>({
    query: "",
    provider: "all",
    freeOnly: false,
    structuredOnly: true,
  });
  const [picked, setPicked] = useState<string | null>(
    current ? modelKey({ provider: current.provider, id: current.model }) : null
  );
  const [effort, setEffort] = useState<Effort | null>(current?.effort ?? null);
  const probe = useMutation(orpc.admin.versions.probe.mutationOptions());

  const models = catalog.data?.models;
  const chosen = models?.find((model) => modelKey(model) === picked) ?? null;
  const choice = chosen ? choiceOf(chosen, effort) : null;
  const test = () => {
    if (choice) {
      probe.mutate({
        ...choice,
        effort: fitEffort(effort ?? defaultEffort ?? "low", choice.efforts),
      });
    }
  };

  return (
    <div className="space-y-3 p-3">
      <CatalogFilters filter={filter} onChange={setFilter} />
      {catalog.isPending ? (
        <p className="text-muted-foreground text-xs">
          Reading both providers’ model lists…
        </p>
      ) : null}
      {catalog.data?.errors.map((error) => (
        <p key={error} className="text-trust-doubtful text-xs">
          {error}
        </p>
      ))}
      {models ? (
        <CatalogList
          models={models}
          filter={filter}
          picked={picked}
          onPick={(key) => {
            setPicked(key);
            probe.reset();
          }}
        />
      ) : null}
      <div className="flex flex-wrap items-end gap-3">
        <PickedModel model={chosen} fallback={fallback} />
        {chosen ? (
          <EffortSelect
            model={chosen}
            effort={effort}
            defaultEffort={defaultEffort}
            onChange={setEffort}
          />
        ) : null}
        <Button
          size="sm"
          variant="outline"
          disabled={!choice || probe.isPending}
          onClick={test}
          title="One short structured request through the gateway, recorded as a probe call"
        >
          {probe.isPending ? "Testing…" : "Test"}
        </Button>
        <Button
          size="sm"
          disabled={!choice || saving}
          onClick={() => choice && onSave(choice)}
        >
          Save
        </Button>
        {current ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={saving}
            onClick={() => onSave(null)}
          >
            Clear
          </Button>
        ) : null}
      </div>
      {probe.error ? (
        <p className="text-trust-doubtful text-xs">{probe.error.message}</p>
      ) : null}
      {probe.data ? <ProbeOutcome result={probe.data} /> : null}
    </div>
  );
};
