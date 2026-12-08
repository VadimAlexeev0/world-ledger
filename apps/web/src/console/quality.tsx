import { createColumnHelper, useTable } from "@tanstack/react-table";
import { useState } from "react";

import { Ago } from "@/reading/ago";
import { useCorrect, useQuality } from "@/reading/data/console";
import type { QualityData } from "@/reading/data/console";

import {
  AuditPanel,
  DiffView,
  ProposalRows,
  RefName,
  labelOf,
  reasonText,
} from "./audit";
import { DataTable, consoleFeatures } from "./data-table";
import { FlagActions } from "./flag-actions";
import { count } from "./format";
import { LINK, Nothing, Pager, Panel } from "./ui";
import { WhySheet } from "./why";

// The Quality tab (design.md §13.3): audits and their scores, the auditor's proposals to decide,
// what the agents flagged for a second look, and every correction with Undo where it stands.

const PAGE_SIZE = 50;

type Correction = QualityData["corrections"]["rows"][number];
type Marker = QualityData["markers"]["rows"][number];

const CORRECTABLE = [
  "story",
  "event",
  "claim",
  "assertion",
  "entity",
  "relation",
  "topic",
] as const;
type Correctable = (typeof CORRECTABLE)[number];
const isCorrectable = (kind: string): kind is Correctable =>
  CORRECTABLE.some((k) => k === kind);

const ACTION: Record<string, string> = {
  hide: "Hidden",
  delete: "Deleted",
  undo: "Undone",
  audit_edit: "Audit edit",
  rename: "Renamed",
};

const actionOf = (c: Correction) => {
  if (c.status === "rejected") {
    return "Rejected";
  }
  // The owner's precise corrections are written as the auditor's edits are.
  if (c.action === "audit_edit" && !c.agent) {
    return "Corrected";
  }
  return ACTION[c.action] ?? labelOf(c.action);
};

const UndoButton = ({ correction }: { correction: Correction }) => {
  const correct = useCorrect();
  const [asking, setAsking] = useState(false);
  const { kind, id } = correction.subject;
  if (!correction.undoable || !isCorrectable(kind)) {
    return correction.undone ? (
      <span className="text-rd-ink-3 text-[12px]">Undone since</span>
    ) : null;
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setAsking(true)}
        className={`${LINK} text-[13px] disabled:opacity-50`}
      >
        Undo…
      </button>
      {asking && (
        <WhySheet
          title={`Undo: ${actionOf(correction).toLowerCase()} ${kind}`}
          note="The record goes back to how it was before this correction."
          action="Undo"
          mode="operational"
          pending={correct.isPending}
          error={correct.error?.message ?? null}
          onSubmit={(why) =>
            correct.mutate(
              { kind, id, action: "undo", why },
              { onSuccess: () => setAsking(false) }
            )
          }
          onCancel={() => setAsking(false)}
        />
      )}
    </>
  );
};

const ChangeCell = ({ correction }: { correction: Correction }) => {
  const { diff, reason } = correction;
  const shown = diff && diff.kind !== "hide" ? diff : null;
  return (
    <div className="min-w-0">
      {reason && (
        <p className="text-rd-ink-2 line-clamp-2 text-[13px]">
          {reasonText(reason)}
        </p>
      )}
      {shown && (
        <details className="mt-0.5">
          <summary className="rd-focus text-rd-accent cursor-pointer rounded text-[12px]">
            What changed
          </summary>
          <DiffView diff={shown} applied />
        </details>
      )}
      {!(reason || shown) && <span className="text-rd-ink-3">—</span>}
    </div>
  );
};

const corrections = createColumnHelper<typeof consoleFeatures, Correction>();
const correctionColumns = corrections.columns([
  corrections.accessor("at", {
    header: "When",
    enableSorting: false,
    cell: (c) => (
      <span className="whitespace-nowrap">
        <Ago at={c.getValue()} />
      </span>
    ),
  }),
  corrections.accessor(actionOf, {
    id: "action",
    header: "Action",
    enableSorting: false,
    cell: (c) => <span className="whitespace-nowrap">{c.getValue()}</span>,
  }),
  corrections.accessor((r) => (r.agent ? labelOf(r.agent) : "Owner"), {
    id: "by",
    header: "By",
    enableSorting: false,
    cell: (c) => <span className="whitespace-nowrap">{c.getValue()}</span>,
  }),
  corrections.accessor("subject", {
    header: "Record",
    enableSorting: false,
    meta: { width: "min-w-56" },
    cell: (c) => (
      <span className="line-clamp-2">
        <span className="text-rd-ink-3">{labelOf(c.getValue().kind)} · </span>
        <RefName subject={c.getValue()} />
      </span>
    ),
  }),
  corrections.display({
    id: "change",
    header: "Reason and change",
    meta: { width: "min-w-72" },
    cell: (c) => <ChangeCell correction={c.row.original} />,
  }),
  corrections.display({
    id: "undo",
    header: () => <span className="sr-only">Undo</span>,
    meta: { align: "right" },
    cell: (c) => <UndoButton correction={c.row.original} />,
  }),
]);

const markers = createColumnHelper<typeof consoleFeatures, Marker>();
const markerColumns = markers.columns([
  markers.accessor("priority", {
    header: "Priority",
    enableSorting: false,
    meta: { align: "right", width: "w-20" },
  }),
  markers.accessor("kind", {
    header: "Kind",
    enableSorting: false,
    cell: (c) => (
      <span className="whitespace-nowrap">{labelOf(c.getValue())}</span>
    ),
  }),
  markers.accessor("subject", {
    header: "Record",
    enableSorting: false,
    meta: { width: "min-w-56" },
    cell: (c) => (
      <span className="line-clamp-2">
        <RefName subject={c.getValue()} />
      </span>
    ),
  }),
  markers.accessor("reason", {
    header: "Reason",
    enableSorting: false,
    meta: { width: "min-w-80" },
    cell: (c) => (
      <span className="text-rd-ink-2 line-clamp-2 text-[13px]">
        {c.getValue()}
      </span>
    ),
  }),
  markers.accessor("origin", {
    header: "Raised by",
    enableSorting: false,
    cell: (c) => (
      <span className="whitespace-nowrap">{labelOf(c.getValue())}</span>
    ),
  }),
  markers.accessor("at", {
    header: "When",
    enableSorting: false,
    meta: { align: "right" },
    cell: (c) => <Ago at={c.getValue()} />,
  }),
  markers.display({
    id: "verdict",
    header: "",
    meta: { align: "right" },
    cell: (c) => <FlagActions flag={c.row.original} />,
  }),
]);

const NO_CORRECTIONS: Correction[] = [];
const NO_MARKERS: Marker[] = [];

// One table on the tab, with its pager; a page that is loading stays in view, dimmed.
const PagedPanel = <TData extends object>({
  title,
  rows,
  total,
  page,
  onPage,
  columns,
  label,
  empty,
  dim,
}: {
  title: string;
  rows: TData[];
  total: number;
  page: number;
  onPage: (page: number) => void;
  columns: Parameters<
    typeof useTable<typeof consoleFeatures, TData>
  >[0]["columns"];
  label: string;
  empty: string;
  dim: boolean;
}) => {
  const table = useTable({ features: consoleFeatures, columns, data: rows });
  return (
    <Panel
      title={`${title} · ${count(total)}`}
      flush
      actions={
        <Pager page={page} size={PAGE_SIZE} total={total} onPage={onPage} />
      }
    >
      <div className={dim ? "opacity-60" : undefined}>
        <DataTable
          table={table}
          label={label}
          empty={<Nothing>{empty}</Nothing>}
        />
      </div>
    </Panel>
  );
};

const AuditsAndProposals = ({
  data,
  missing,
}: {
  data: QualityData | undefined;
  missing: string;
}) => (
  <div className="desktop:grid-cols-2 grid items-start gap-3">
    <Panel title="Audits">
      {data ? <AuditPanel audit={data.audit} /> : <Nothing>{missing}</Nothing>}
    </Panel>
    <Panel
      title={
        data && data.proposals.length > 0
          ? `Proposals · ${count(data.proposals.length)}`
          : "Proposals"
      }
      flush
    >
      {data ? (
        <ProposalRows proposals={data.proposals} />
      ) : (
        <Nothing>{missing}</Nothing>
      )}
    </Panel>
  </div>
);

export const QualityTab = () => {
  const [markerPage, setMarkerPage] = useState(0);
  const [correctionPage, setCorrectionPage] = useState(0);
  const query = useQuality({
    markers: { page: markerPage, size: PAGE_SIZE },
    corrections: { page: correctionPage, size: PAGE_SIZE },
  });
  const { data } = query;
  const loading = query.isPending;
  return (
    <div className="space-y-3">
      <AuditsAndProposals
        data={data}
        missing={loading ? "Loading…" : "This did not load."}
      />
      <PagedPanel
        title="Flagged for a look"
        rows={data?.markers.rows ?? NO_MARKERS}
        total={data?.markers.total ?? 0}
        page={markerPage}
        onPage={setMarkerPage}
        columns={markerColumns}
        label="Open flags, most urgent first"
        empty={loading ? "Loading…" : "Nothing flagged."}
        dim={query.isPlaceholderData}
      />
      <PagedPanel
        title="Corrections"
        rows={data?.corrections.rows ?? NO_CORRECTIONS}
        total={data?.corrections.total ?? 0}
        page={correctionPage}
        onPage={setCorrectionPage}
        columns={correctionColumns}
        label="Corrections, newest first"
        empty={loading ? "Loading…" : "Nothing hidden, deleted or edited yet."}
        dim={query.isPlaceholderData}
      />
    </div>
  );
};
