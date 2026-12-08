import { createColumnHelper, useTable } from "@tanstack/react-table";
import { cn } from "@world-ledger/ui/lib/utils";
import { createContext, use, useId, useMemo, useState } from "react";

import { useChooseModel, useModels } from "@/reading/data/console";
import type { JobRow, ModelsPage } from "@/reading/data/console";

import { DataTable, consoleFeatures } from "./data-table";
import { AGENT_NAMES, count, usd } from "./format";
import { BUTTON, CONTROL, Nothing, Panel, ToneIcon } from "./ui";
import { WhyButton, WhySheet } from "./why";

// The Models tab (design.md §13.6): every job, the model it runs on and what it did over the last
// week, so a model can be chosen for each job and judged by its numbers (owner, 8 Dec 2026). The
// pipeline checks a choice against its catalogue and this stage's keys before it is saved.

// The efforts the API takes, lowest first.
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
type Effort = (typeof EFFORTS)[number];
const isEffort = (value: string): value is Effort =>
  EFFORTS.some((e) => e === value);

const EFFORT_NAMES: Record<Effort, string> = {
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

const effortName = (effort: string): string =>
  isEffort(effort) ? EFFORT_NAMES[effort] : effort;

const isAgent = (agent: string): agent is keyof typeof AGENT_NAMES =>
  agent in AGENT_NAMES;

/** "Reader · read": the agent as the console names it, then its phase. */
const jobName = (job: JobRow): string =>
  `${isAgent(job.agent) ? AGENT_NAMES[job.agent] : job.agent} · ${job.phase.replaceAll("_", " ")}`;

// The catalogue, for names: a model's label and a provider's.
interface Catalogue {
  page: ModelsPage;
  modelLabel: (provider: string, model: string) => string;
  providerLabel: (provider: string) => string;
}
const CatalogueContext = createContext<Catalogue | null>(null);

const useCatalogue = (page: ModelsPage | undefined): Catalogue | null =>
  useMemo(() => {
    if (!page) {
      return null;
    }
    const models = new Map(
      page.models.map((m) => [`${m.provider}/${m.model}`, m.label] as const)
    );
    // A model the turns ran on is named by its ID alone: any provider's label for it will do.
    const anyProvider = new Map(
      page.models.map((m) => [m.model, m.label] as const)
    );
    const providers = new Map(page.providers.map((p) => [p.id, p.label]));
    return {
      page,
      modelLabel: (provider, model) =>
        models.get(`${provider}/${model}`) ?? anyProvider.get(model) ?? model,
      providerLabel: (provider) => providers.get(provider) ?? provider,
    };
  }, [page]);

const ModelCell = ({ job }: { job: JobRow }) => {
  const catalogue = use(CatalogueContext);
  const { provider, model } = job.current;
  return (
    <span className="flex flex-col leading-snug whitespace-nowrap">
      <span className="font-medium">
        {catalogue?.modelLabel(provider, model) ?? model}
      </span>
      <span className="text-rd-ink-3 text-[12px]">
        {catalogue?.providerLabel(provider) ?? provider}
      </span>
    </span>
  );
};

const UsedCell = ({ job }: { job: JobRow }) => {
  const catalogue = use(CatalogueContext);
  if (job.week.models.length === 0) {
    return <span className="text-rd-ink-3">—</span>;
  }
  return (
    <span className="text-rd-ink-2 text-[13px]">
      {/* One model reached through two providers reads once. */}
      {[
        ...new Set(
          job.week.models.map((m) => catalogue?.modelLabel("", m) ?? m)
        ),
      ].join(", ")}
    </span>
  );
};

const FIELD_LABEL = "text-rd-ink-2 block text-[12px]";

/** The sheet behind "Change": provider, model, effort and token guard, then the reason (§15). */
const ChangeSheet = ({ job, onDone }: { job: JobRow; onDone: () => void }) => {
  const catalogue = use(CatalogueContext);
  const choose = useChooseModel();
  const id = useId();
  const configured = (catalogue?.page.providers ?? []).filter(
    (p) => p.configured
  );
  const startProvider = configured.some((p) => p.id === job.current.provider)
    ? job.current.provider
    : (configured[0]?.id ?? "");
  const [provider, setProvider] = useState(startProvider);
  const offered = (catalogue?.page.models ?? []).filter(
    (m) => m.provider === provider
  );
  const [model, setModel] = useState(
    offered.some((m) => m.model === job.current.model)
      ? job.current.model
      : (offered[0]?.model ?? "")
  );
  const [effort, setEffort] = useState<Effort>(
    isEffort(job.current.effort) ? job.current.effort : "medium"
  );
  const [maxTokens, setMaxTokens] = useState(String(job.current.maxTokens));
  const tokens = Number(maxTokens);
  const tokensOk = Number.isInteger(tokens) && tokens > 0;
  const pickProvider = (next: string) => {
    setProvider(next);
    const first = (catalogue?.page.models ?? []).find(
      (m) => m.provider === next
    );
    setModel(first?.model ?? "");
  };
  return (
    <WhySheet
      title={`Change the model for ${jobName(job)}`}
      note="Its next session runs on the new model. The pipeline checks it before it is saved."
      action="Save"
      mode="decision"
      blocked={!provider || !model || !tokensOk}
      pending={choose.isPending}
      error={choose.error?.message ?? null}
      onSubmit={(why) =>
        choose.mutate(
          {
            job: job.key,
            choice: { provider, model, effort, maxTokens: tokens },
            why,
          },
          { onSuccess: onDone }
        )
      }
      onCancel={onDone}
    >
      {configured.length === 0 ? (
        <p className="text-rd-ink-2 text-[13px]">
          This stage holds no provider’s key, so there is nothing to choose.
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${id}-provider`} className={FIELD_LABEL}>
              Provider
            </label>
            <select
              id={`${id}-provider`}
              value={provider}
              onChange={(e) => pickProvider(e.target.value)}
              className={cn(CONTROL, "mt-1 w-full pr-7")}
            >
              {configured.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-model`} className={FIELD_LABEL}>
              Model
            </label>
            <select
              id={`${id}-model`}
              value={model}
              onChange={(e) => setModel(e.target.value)}
              disabled={offered.length === 0}
              className={cn(CONTROL, "mt-1 w-full pr-7")}
            >
              {offered.length === 0 && <option value="">No model</option>}
              {offered.map((m) => (
                <option key={m.model} value={m.model}>
                  {m.label}
                  {m.priced ? "" : " (no price)"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-effort`} className={FIELD_LABEL}>
              Effort
            </label>
            <select
              id={`${id}-effort`}
              value={effort}
              onChange={(e) => {
                if (isEffort(e.target.value)) {
                  setEffort(e.target.value);
                }
              }}
              className={cn(CONTROL, "mt-1 w-full pr-7")}
            >
              {EFFORTS.map((e) => (
                <option key={e} value={e}>
                  {EFFORT_NAMES[e]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-tokens`} className={FIELD_LABEL}>
              Most tokens out
            </label>
            <input
              id={`${id}-tokens`}
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={maxTokens}
              onChange={(e) => setMaxTokens(e.target.value)}
              aria-invalid={!tokensOk}
              className={cn(CONTROL, "mt-1 w-full tabular-nums")}
            />
          </div>
        </div>
      )}
    </WhySheet>
  );
};

const Actions = ({ job }: { job: JobRow }) => {
  const [changing, setChanging] = useState(false);
  const choose = useChooseModel();
  return (
    <span className="flex items-center justify-end gap-2">
      {job.chosen && (
        <WhyButton
          label="Use default"
          title={`Put ${jobName(job)} back on its default`}
          note="Its next session runs on the model its tier ships with."
          action="Use default"
          mode="decision"
          pending={choose.isPending}
          error={choose.error?.message ?? null}
          onSubmit={(why, done) =>
            choose.mutate(
              { job: job.key, choice: null, why },
              { onSuccess: done }
            )
          }
        />
      )}
      <button
        type="button"
        onClick={() => setChanging(true)}
        className={BUTTON}
      >
        Change…
      </button>
      {changing && <ChangeSheet job={job} onDone={() => setChanging(false)} />}
    </span>
  );
};

const helper = createColumnHelper<typeof consoleFeatures, JobRow>();
const columns = helper.columns([
  helper.accessor((j) => jobName(j), {
    id: "job",
    header: "Job",
    sortFn: "text",
    cell: (c) => (
      <span className="font-medium whitespace-nowrap">{c.getValue()}</span>
    ),
  }),
  helper.accessor((j) => j.current.model, {
    id: "model",
    header: "Model",
    sortFn: "text",
    cell: (c) => <ModelCell job={c.row.original} />,
  }),
  helper.accessor((j) => j.current.effort, {
    id: "effort",
    header: "Effort",
    sortFn: "text",
    cell: (c) => effortName(c.getValue()),
  }),
  helper.accessor((j) => j.current.maxTokens, {
    id: "maxTokens",
    header: "Most tokens out",
    sortFn: "basic",
    meta: { align: "right" },
    cell: (c) => count(c.getValue()),
  }),
  helper.accessor((j) => (j.chosen ? 0 : 1), {
    id: "chosen",
    header: "Set by",
    sortFn: "basic",
    cell: (c) =>
      c.row.original.chosen ? (
        <span className="font-medium whitespace-nowrap">Your choice</span>
      ) : (
        <span className="text-rd-ink-2">Default</span>
      ),
  }),
  helper.accessor((j) => j.week.sessions, {
    id: "sessions",
    header: "Sessions, 7d",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => count(c.getValue()),
  }),
  helper.accessor((j) => j.week.turns, {
    id: "turns",
    header: "Turns, 7d",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => count(c.getValue()),
  }),
  helper.accessor((j) => j.week.costUsd, {
    id: "cost",
    header: "Cost, 7d",
    sortFn: "basic",
    sortDescFirst: true,
    meta: { align: "right" },
    cell: (c) => usd(c.getValue()),
  }),
  helper.display({
    id: "used",
    header: "Ran on, 7d",
    meta: { width: "min-w-48" },
    cell: (c) => <UsedCell job={c.row.original} />,
  }),
  helper.display({
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    cell: (c) => <Actions job={c.row.original} />,
  }),
]);

const NONE: JobRow[] = [];

const Providers = ({ page }: { page: ModelsPage | undefined }) => (
  <Panel title="Providers">
    {page ? (
      <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
        {page.providers.map((p) => (
          <li key={p.id} className="inline-flex items-center gap-2">
            <ToneIcon tone={p.configured ? "good" : "neutral"} />
            <span className="font-medium">{p.label}</span>
            <span className="text-rd-ink-3">
              {p.configured ? "Key set" : "No key"}
            </span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-rd-ink-3 text-[13px]">Loading providers…</p>
    )}
  </Panel>
);

export const ModelsTab = () => {
  const query = useModels();
  const catalogue = useCatalogue(query.data);
  const table = useTable({
    features: consoleFeatures,
    columns,
    data: query.data?.jobs ?? NONE,
  });
  if (query.error) {
    return (
      <Panel title="Models">
        <p className="text-rd-ink-2 flex items-center gap-2 text-[13px]">
          <ToneIcon tone="critical" />
          Could not load the models: {query.error.message}
        </p>
      </Panel>
    );
  }
  const chosen = query.data?.jobs.filter((j) => j.chosen).length ?? 0;
  return (
    <div className="space-y-4">
      <Providers page={query.data} />
      <Panel
        title={`Jobs · ${count(query.data?.jobs.length ?? 0)}${chosen > 0 ? ` · ${count(chosen)} your choice` : ""}`}
        flush
      >
        <CatalogueContext value={catalogue}>
          <DataTable
            table={table}
            label="Jobs and their models"
            empty={
              <Nothing>
                {query.isPending ? "Loading the jobs…" : "No job is listed."}
              </Nothing>
            }
          />
        </CatalogueContext>
      </Panel>
    </div>
  );
};
