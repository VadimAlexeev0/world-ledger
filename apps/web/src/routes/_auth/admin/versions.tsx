import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { Switch } from "@world-ledger/ui/components/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useMemo, useState } from "react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import {
  DataTable,
  ExpandButton,
  dataColumns,
  useDataTable,
} from "@/components/data-table";
import type { DataRow } from "@/components/data-table";
import { ErrorState } from "@/components/empty-state";
import Field from "@/components/field";
import {
  ModelPicker,
  fitEffort,
  formatPerMillion,
  modelKey,
  providerNames,
  useModelCatalog,
} from "@/components/model-picker";
import type { Effort } from "@/components/model-picker";
import { Section } from "@/components/page";
import { TableSkeleton } from "@/components/skeletons";
import type {
  CatalogModel,
  ModelChoice,
  ModelProfile,
  VersionList,
  VersionRow,
} from "@/lib/api-types";
import {
  formatCompact,
  formatCount,
  formatDate,
  formatStamp,
  formatUsd,
  humanize,
  oneOf,
} from "@/lib/format";
import { orpc } from "@/utils/orpc";

const REFRESH_MS = 30_000;
const PRIMARY_SLOT = "a";
const pipelines = ["classic", "agentic"] as const;
const pipelineNames = {
  classic: "Classic",
  agentic: "Agentic",
} as const;

// How far the copy from the core has reached; the primary reads the core itself.
const copiedLabel = (version: VersionRow) => {
  if (version.slot === PRIMARY_SLOT) {
    return "Core";
  }
  return version.copiedAt > 0
    ? formatStamp(new Date(version.copiedAt))
    : "Not yet";
};

const todayInput = () => new Date().toISOString().slice(0, 10);

const useVersionAction = () => {
  const queryClient = useQueryClient();
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: orpc.admin.key() });
  const options = (done: string) => ({
    onSuccess: async () => {
      toast.success(done);
      await refresh();
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return {
    sync: useMutation(
      orpc.admin.versions.sync.mutationOptions(options("Synced"))
    ),
    wipe: useMutation(
      orpc.admin.versions.wipe.mutationOptions(options("Wiped"))
    ),
    release: useMutation(
      orpc.admin.versions.release.mutationOptions(options("Released"))
    ),
    setLive: useMutation(
      orpc.admin.versions.setLive.mutationOptions(options("Saved"))
    ),
    setSite: useMutation(
      orpc.admin.versions.setSite.mutationOptions(options("The site switched"))
    ),
  };
};

type Actions = ReturnType<typeof useVersionAction>;

const confirmed = (message: string) =>
  // oxlint-disable-next-line no-alert -- destructive or spending action
  window.confirm(message);

const SiteSwitch = ({
  list,
  actions,
}: {
  list: VersionList;
  actions: Actions;
}) => {
  const id = useId();
  const current = list.versions.find((v) => v.slot === list.site);
  return (
    <Section
      title="Site shows"
      description="Every page, the console included, reads this version's ledger."
    >
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Version" htmlFor={id}>
          <NativeSelect
            id={id}
            value={list.site}
            disabled={actions.setSite.isPending}
            onChange={(event) => {
              const next = list.versions.find(
                (v) => v.slot === event.target.value
              );
              if (
                next &&
                confirmed(
                  `Show ${next.name} to every reader instead of ${current?.name ?? "the current version"}?`
                )
              ) {
                actions.setSite.mutate({ slot: next.slot });
              }
            }}
            className="w-64"
          >
            {list.versions.map((version) => (
              <option key={version.slot} value={version.slot}>
                {version.slot.toUpperCase()} · {version.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
      </div>
    </Section>
  );
};

const VersionActions = ({
  version,
  actions,
}: {
  version: VersionRow;
  actions: Actions;
}) => {
  if (version.slot === PRIMARY_SLOT) {
    return <span className="text-muted-foreground text-xs">Primary</span>;
  }
  const slot = version.slot === "b" ? "b" : "c";
  const busy =
    actions.sync.isPending ||
    actions.wipe.isPending ||
    actions.release.isPending;
  return (
    <div className="flex justify-end gap-1">
      <Button
        size="xs"
        variant="ghost"
        disabled={busy}
        onClick={() => actions.sync.mutate({ slot })}
      >
        Sync
      </Button>
      <Button
        size="xs"
        variant="ghost"
        disabled={busy}
        onClick={() => {
          if (
            confirmed(
              `Wipe ${version.name}? Its ledger is emptied and rebuilt from the captured documents.`
            )
          ) {
            actions.wipe.mutate({ slot });
          }
        }}
      >
        Wipe
      </Button>
      <Button
        size="xs"
        variant="ghost"
        disabled={busy}
        onClick={() => {
          if (
            confirmed(
              `Release slot ${slot.toUpperCase()}? ${version.name} and its ledger are deleted.`
            )
          ) {
            actions.release.mutate({ slot });
          }
        }}
      >
        Release
      </Button>
    </div>
  );
};

const LiveSwitch = ({
  version,
  actions,
}: {
  version: VersionRow;
  actions: Actions;
}) => (
  <Switch
    checked={version.live}
    disabled={actions.setLive.isPending}
    onCheckedChange={(on) => {
      if (
        !on ||
        confirmed(
          `Process ${version.name} unattended? It spends on its model from now on.`
        )
      ) {
        actions.setLive.mutate({ slot: version.slot, on });
      }
    }}
    aria-label={`Process ${version.name} live`}
  />
);

const VersionTable = ({
  list,
  actions,
}: {
  list: VersionList;
  actions: Actions;
}) => (
  <Section
    title="Versions"
    description="Each version processes the same captured documents into its own ledger. Live is each version's own switch."
  >
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Slot</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Pipeline</TableHead>
          <TableHead>From</TableHead>
          <TableHead>Copied to</TableHead>
          <TableHead className="text-right">Documents</TableHead>
          <TableHead className="text-right">Processed</TableHead>
          <TableHead className="text-right">Events</TableHead>
          <TableHead className="text-right">Claims</TableHead>
          <TableHead className="text-right">Spend 24h</TableHead>
          <TableHead>Live</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {list.versions.map((version) => (
          <TableRow key={version.slot}>
            <TableCell className="font-mono">
              {version.slot.toUpperCase()}
              {version.slot === list.site ? (
                <span className="smallcaps text-press ml-2 text-[10px]">
                  site
                </span>
              ) : null}
            </TableCell>
            <TableCell className="font-medium">{version.name}</TableCell>
            <TableCell>{pipelineNames[version.pipeline]}</TableCell>
            <TableCell className="text-muted-foreground font-mono text-[11px]">
              {version.slot === PRIMARY_SLOT
                ? "All"
                : formatDate(version.startsAt)}
            </TableCell>
            <TableCell className="text-muted-foreground font-mono text-[11px]">
              {copiedLabel(version)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {formatCount(version.counts.documents)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {formatCount(version.counts.processed)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {formatCount(version.counts.events)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {formatCount(version.counts.claims)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {formatUsd(version.counts.usdToday)}
            </TableCell>
            <TableCell>
              <LiveSwitch version={version} actions={actions} />
            </TableCell>
            <TableCell className="text-right">
              <VersionActions version={version} actions={actions} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  </Section>
);

const EVERY_STAGE = "all";

/** One line of a version's models: every stage at once, or one stage. */
interface ModelLine {
  key: string;
  slot: VersionRow["slot"];
  name: string;
  models: ModelProfile;
  // This line's own pick, the one its editor changes.
  own: ModelChoice | null;
  // What actually runs, and where that comes from.
  runs: { model: string; provider: ModelChoice["provider"] };
  from: "own" | "version" | "code";
  // The effort sent; null for a model that takes none, "each" for every stage's own.
  effort: Effort | "each" | null;
  stageEffort: Effort | null;
  entry: CatalogModel | null;
}

const fromNames = {
  own: "Picked",
  version: "Every stage's pick",
  code: "The code's",
} as const;

const linesOf = (
  version: VersionRow,
  stages: VersionList["stages"],
  catalog: Map<string, CatalogModel>
): ModelLine[] => {
  const { all } = version.models;
  const entryOf = (provider: string, id: string) =>
    catalog.get(modelKey({ provider, id })) ?? null;
  const every: ModelLine = {
    key: EVERY_STAGE,
    slot: version.slot,
    name: "Every stage",
    models: version.models,
    own: all ?? null,
    runs: all
      ? { model: all.model, provider: all.provider }
      : { model: "Each stage's own", provider: "anthropic" },
    from: all ? "own" : "code",
    effort: all?.effort ?? "each",
    stageEffort: null,
    entry: all ? entryOf(all.provider, all.model) : null,
  };
  return [
    every,
    ...stages.map((stage): ModelLine => {
      const own = version.models.stages?.[stage.stage] ?? null;
      const choice = own ?? all ?? null;
      let from: ModelLine["from"] = "code";
      if (own) {
        from = "own";
      } else if (all) {
        from = "version";
      }
      const asked = choice?.effort ?? stage.effort;
      return {
        key: stage.stage,
        slot: version.slot,
        name: humanize(stage.stage),
        models: version.models,
        own,
        runs: choice
          ? { model: choice.model, provider: choice.provider }
          : { model: stage.model, provider: "anthropic" },
        from,
        effort: fitEffort(asked, choice?.efforts),
        stageEffort: stage.effort,
        entry: entryOf(
          choice?.provider ?? "anthropic",
          choice?.model ?? stage.model
        ),
      };
    }),
  ];
};

const lineHelper = dataColumns<ModelLine>();

const lineColumns = lineHelper.columns([
  lineHelper.display({
    id: "open",
    header: () => <span className="sr-only">Change</span>,
    cell: ({ row }) => (
      <ExpandButton row={row} label={`Change ${row.original.name}`} />
    ),
    meta: { className: "w-6" },
  }),
  lineHelper.accessor("name", {
    header: "Stage",
    enableSorting: false,
    cell: ({ row }) => (
      <span className={cn(row.original.key === EVERY_STAGE && "font-medium")}>
        {row.original.name}
      </span>
    ),
  }),
  lineHelper.accessor((line) => line.runs.model, {
    id: "runs",
    header: "Runs",
    enableSorting: false,
    cell: ({ row }) => {
      const { runs, entry, key } = row.original;
      if (key === EVERY_STAGE && !row.original.own) {
        return <span className="text-muted-foreground">{runs.model}</span>;
      }
      return (
        <span className="flex flex-col">
          <span>{entry?.name ?? runs.model}</span>
          <span className="text-muted-foreground font-mono text-[10px]">
            {providerNames[runs.provider]} · {runs.model}
          </span>
        </span>
      );
    },
  }),
  lineHelper.accessor("from", {
    header: "From",
    enableSorting: false,
    cell: ({ getValue }) => (
      <span
        className={cn(
          "text-[11px]",
          getValue() === "own" ? "text-foreground" : "text-muted-foreground"
        )}
      >
        {fromNames[getValue()]}
      </span>
    ),
  }),
  lineHelper.accessor((line) => line.effort ?? "", {
    id: "effort",
    header: "Effort",
    enableSorting: false,
    cell: ({ row }) => {
      const { effort } = row.original;
      if (effort === "each") {
        return <span className="text-muted-foreground">Each stage’s own</span>;
      }
      return effort ?? <span className="text-muted-foreground">none</span>;
    },
  }),
  lineHelper.accessor((line) => line.entry?.price?.input ?? -1, {
    id: "input",
    header: "In $/M",
    enableSorting: false,
    cell: ({ row }) => formatPerMillion(row.original.entry?.price?.input),
    meta: { numeric: true, title: "USD per million input tokens" },
  }),
  lineHelper.accessor((line) => line.entry?.price?.output ?? -1, {
    id: "output",
    header: "Out $/M",
    enableSorting: false,
    cell: ({ row }) => formatPerMillion(row.original.entry?.price?.output),
    meta: { numeric: true, title: "USD per million output tokens" },
  }),
  lineHelper.accessor((line) => line.entry?.contextLength ?? 0, {
    id: "context",
    header: "Context",
    enableSorting: false,
    cell: ({ getValue }) => (getValue() ? formatCompact(getValue()) : "–"),
    meta: { numeric: true, title: "Input tokens the model reads at most" },
  }),
]);

const withLine = (
  models: ModelProfile,
  key: string,
  choice: ModelChoice | null
): ModelProfile => {
  if (key === EVERY_STAGE) {
    const { all: _all, ...rest } = models;
    return choice ? { ...rest, all: choice } : rest;
  }
  const { [key]: _old, ...stages } = models.stages ?? {};
  return {
    ...models,
    stages: choice ? { ...stages, [key]: choice } : stages,
  };
};

const LineEditor = ({ line }: { line: ModelLine }) => {
  const queryClient = useQueryClient();
  const save = useMutation(
    orpc.admin.versions.setModels.mutationOptions({
      onSuccess: async () => {
        toast.success("Saved; the next call uses it");
        await queryClient.invalidateQueries({
          queryKey: orpc.admin.versions.key(),
        });
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const fallback =
    line.key === EVERY_STAGE
      ? "each stage runs the code's own model"
      : "it runs every stage's pick, or the code's own model";
  return (
    <ModelPicker
      current={line.own}
      fallback={fallback}
      defaultEffort={line.stageEffort}
      saving={save.isPending}
      onSave={(choice) =>
        save.mutate({
          slot: line.slot,
          models: withLine(line.models, line.key, choice),
        })
      }
    />
  );
};

const lineEditor = (row: DataRow<ModelLine>) => (
  <LineEditor line={row.original} />
);

const ModelLines = ({ lines }: { lines: ModelLine[] }) => {
  const table = useDataTable({
    columns: lineColumns,
    data: lines,
    getRowId: (line) => `${line.slot}:${line.key}`,
    getRowCanExpand: () => true,
  });
  return <DataTable table={table} renderDetail={lineEditor} />;
};

const ModelsSection = ({ list }: { list: VersionList }) => {
  const id = useId();
  const catalog = useModelCatalog();
  const [slot, setSlot] = useState(list.site);
  const version =
    list.versions.find((v) => v.slot === slot) ?? list.versions[0];
  const byKey = useMemo(
    () => new Map((catalog.data?.models ?? []).map((m) => [modelKey(m), m])),
    [catalog.data]
  );
  const lines = useMemo(
    () => (version ? linesOf(version, list.stages, byKey) : []),
    [version, list.stages, byKey]
  );
  if (!version) {
    return null;
  }
  return (
    <Section
      title="Models"
      description="What each stage of a version runs on: one pick for every stage, any stage's own, or the code's tuned models. Picked from Anthropic's and OpenRouter's live lists."
    >
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <Field label="Version" htmlFor={id}>
          <NativeSelect
            id={id}
            value={version.slot}
            onChange={(event) =>
              setSlot(
                list.versions.find((v) => v.slot === event.target.value)
                  ?.slot ?? slot
              )
            }
            className="w-64"
          >
            {list.versions.map((v) => (
              <option key={v.slot} value={v.slot}>
                {v.slot.toUpperCase()} · {v.name}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {catalog.data ? (
          <p className="text-muted-foreground pb-2 text-[11px]">
            {formatCount(catalog.data.models.length)} models listed{" "}
            {formatStamp(new Date(catalog.data.fetchedAt))}
          </p>
        ) : null}
      </div>
      <ModelLines key={version.slot} lines={lines} />
    </Section>
  );
};

const CreateVersion = ({ free }: { free: VersionList["free"] }) => {
  const id = useId();
  const queryClient = useQueryClient();
  const slots = free.filter((slot) => slot !== PRIMARY_SLOT);
  const [slot, setSlot] = useState(slots[0] ?? "b");
  const [name, setName] = useState("");
  const [pipeline, setPipeline] =
    useState<(typeof pipelines)[number]>("classic");
  const [startsAt, setStartsAt] = useState(todayInput);
  const create = useMutation(
    orpc.admin.versions.create.mutationOptions({
      onSuccess: async () => {
        setName("");
        toast.success("Created; its first round copies the documents in");
        await queryClient.invalidateQueries({ queryKey: orpc.admin.key() });
      },
      onError: (error) => toast.error(error.message),
    })
  );
  if (slots.length === 0) {
    return null;
  }
  const chosenSlot = slots.includes(slot) ? slot : slots[0];
  return (
    <Section
      title="New version"
      description="It copies the captured documents discovered from its start date, and processes them once it is live."
    >
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (chosenSlot !== "b" && chosenSlot !== "c") {
            return;
          }
          create.mutate({
            slot: chosenSlot,
            name: name.trim(),
            pipeline,
            startsAt: new Date(`${startsAt}T00:00:00Z`).getTime(),
          });
        }}
      >
        <Field label="Slot" htmlFor={`${id}-slot`}>
          <NativeSelect
            id={`${id}-slot`}
            value={chosenSlot}
            onChange={(e) => setSlot(oneOf(slots, e.target.value) ?? slot)}
            className="w-20"
          >
            {slots.map((s) => (
              <option key={s} value={s}>
                {s.toUpperCase()}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="Name" htmlFor={`${id}-name`} className="min-w-56 flex-1">
          <Input
            id={`${id}-name`}
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            required
          />
        </Field>
        <Field label="Pipeline" htmlFor={`${id}-pipeline`}>
          <NativeSelect
            id={`${id}-pipeline`}
            value={pipeline}
            onChange={(e) =>
              setPipeline(oneOf(pipelines, e.target.value) ?? pipeline)
            }
            className="w-32"
          >
            {pipelines.map((p) => (
              <option key={p} value={p}>
                {pipelineNames[p]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        <Field label="From" htmlFor={`${id}-from`}>
          <Input
            id={`${id}-from`}
            type="date"
            value={startsAt}
            onChange={(e) => setStartsAt(e.target.value)}
            required
            className="w-40"
          />
        </Field>
        <Button type="submit" size="sm" disabled={create.isPending}>
          Create
        </Button>
      </form>
    </Section>
  );
};

const VersionsPage = () => {
  const list = useQuery({
    ...orpc.admin.versions.list.queryOptions(),
    refetchInterval: REFRESH_MS,
  });
  const actions = useVersionAction();
  return (
    <>
      <AdminTitle title="Versions" />
      {list.isPending ? <TableSkeleton rows={3} /> : null}
      {list.isError ? <ErrorState error={list.error} name="Versions" /> : null}
      {list.data ? (
        <>
          <SiteSwitch list={list.data} actions={actions} />
          <VersionTable list={list.data} actions={actions} />
          <ModelsSection list={list.data} />
          <CreateVersion free={list.data.free} />
        </>
      ) : null}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/versions")({
  component: VersionsPage,
});
