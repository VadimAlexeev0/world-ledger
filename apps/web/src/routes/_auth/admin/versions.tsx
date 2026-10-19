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
import { useId, useState } from "react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import { ErrorState } from "@/components/empty-state";
import Field from "@/components/field";
import { Section } from "@/components/page";
import { TableSkeleton } from "@/components/skeletons";
import type { VersionList, VersionRow } from "@/lib/api-types";
import {
  formatCount,
  formatDate,
  formatStamp,
  formatUsd,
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
          <CreateVersion free={list.data.free} />
        </>
      ) : null}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/versions")({
  component: VersionsPage,
});
