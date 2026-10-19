import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";

import AdminTitle from "@/components/admin-title";
import EmptyState from "@/components/empty-state";
import { ListSkeleton } from "@/components/skeletons";
import TargetLink from "@/components/target-link";
import { formatStamp, humanize, isRecord } from "@/lib/format";
import { correctionKindNames } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const Payload = ({ payload }: { payload: unknown }) => {
  if (!isRecord(payload)) {
    return null;
  }
  const entries = Object.entries(payload).filter(
    ([, value]) => value !== null && value !== undefined
  );
  return (
    <dl className="text-muted-foreground mt-1 flex flex-wrap gap-x-4 gap-y-0.5 font-mono text-[10px]">
      {entries.map(([key, value]) => (
        <div key={key} className="flex gap-1">
          <dt>{humanize(key)}</dt>
          <dd className="text-foreground">
            {typeof value === "string" ? value : JSON.stringify(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
};

const CorrectionsPage = () => {
  const corrections = useQuery(orpc.admin.corrections.list.queryOptions());
  return (
    <>
      <AdminTitle title="Corrections" />
      {corrections.isPending ? <ListSkeleton /> : null}
      {corrections.isError ? (
        <EmptyState title="Corrections unavailable" />
      ) : null}
      {corrections.data?.items.length === 0 ? (
        <EmptyState title="No corrections" />
      ) : null}
      <ol className="divide-y">
        {corrections.data?.items.map((c) => (
          <li
            key={c.id}
            className="grid gap-x-4 py-3 sm:grid-cols-[8rem_minmax(0,1fr)]"
          >
            <time
              dateTime={c.createdAt.toISOString()}
              className="text-muted-foreground font-mono text-[11px]"
            >
              {formatStamp(c.createdAt)}
            </time>
            <div className="min-w-0">
              <p className="flex flex-wrap items-baseline gap-x-3">
                <span className="smallcaps text-[10px]">
                  {correctionKindNames[c.kind]}
                </span>
                <TargetLink
                  type={c.targetType}
                  id={c.targetId}
                  title={corrections.data.titles[c.targetId]}
                />
              </p>
              {c.note ? (
                <p className="font-display mt-1 text-sm italic">{c.note}</p>
              ) : null}
              <Payload payload={c.payload} />
            </div>
          </li>
        ))}
      </ol>
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/corrections")({
  component: CorrectionsPage,
});
