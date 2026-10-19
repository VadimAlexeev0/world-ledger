import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { Textarea } from "@world-ledger/ui/components/textarea";
import { ArrowUpRightIcon } from "lucide-react";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { Quote, StanceMark } from "@/components/assertion";
import EmptyState, { ErrorState } from "@/components/empty-state";
import EntityPicker from "@/components/entity-picker";
import type { PickedEntity } from "@/components/entity-picker";
import EventCard from "@/components/event-card";
import Field from "@/components/field";
import MarkerNotices from "@/components/marker-notice";
import { MetaLine, Page, PageHeader, Section } from "@/components/page";
import { ShowMore, useFirstFew } from "@/components/show-more";
import { ArticleSkeleton } from "@/components/skeletons";
import { TrustBadge } from "@/components/trust-badge";
import type { EntityDetail } from "@/lib/api-types";
import { countryName, formatStamp, humanize, plural } from "@/lib/format";
import { roleOrder, roleTags } from "@/lib/labels";
import { useIsAdmin } from "@/lib/use-is-admin";
import { orpc } from "@/utils/orpc";

const QID = /^Q\d+$/u;

const EntityFix = ({ entity }: { entity: EntityDetail["entity"] }) => {
  const id = useId();
  const queryClient = useQueryClient();
  const [name, setName] = useState(entity.name);
  const [description, setDescription] = useState(entity.description ?? "");
  const [qid, setQid] = useState(entity.qid ?? "");
  const [mergeInto, setMergeInto] = useState<PickedEntity | null>(null);
  const [note, setNote] = useState("");
  const fix = useMutation(
    orpc.admin.corrections.fixEntity.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: orpc.ledger.key() });
        toast.success(
          mergeInto ? `Merged into ${mergeInto.name}` : "Entity fixed"
        );
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const qidValid = qid === "" || QID.test(qid);
  let submitLabel = mergeInto ? "Merge" : "Save";
  if (fix.isPending) {
    submitLabel = "Saving";
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!qidValid) {
          return;
        }
        fix.mutate({
          entityId: entity.id,
          name: name.trim() === entity.name ? null : name.trim() || null,
          description:
            description.trim() === (entity.description ?? "")
              ? null
              : description.trim(),
          qid: qid === (entity.qid ?? "") || qid === "" ? null : qid,
          mergeIntoEntityId: mergeInto?.id ?? null,
          note: note.trim() || null,
        });
      }}
    >
      <Field label="Name" htmlFor={`${id}-name`}>
        <Input
          id={`${id}-name`}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field label="Description" htmlFor={`${id}-description`}>
        <Textarea
          id={`${id}-description`}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Field>
      <Field label="QID" htmlFor={`${id}-qid`}>
        <Input
          id={`${id}-qid`}
          value={qid}
          onChange={(e) => setQid(e.target.value.trim().toUpperCase())}
          aria-invalid={!qidValid}
          className="font-mono"
        />
      </Field>
      <Field label="Merge into" htmlFor={`${id}-merge`}>
        <EntityPicker
          id={`${id}-merge`}
          excludeId={entity.id}
          value={mergeInto}
          onChange={setMergeInto}
        />
      </Field>
      <Field label="Note" htmlFor={`${id}-note`}>
        <Input
          id={`${id}-note`}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <Button
        type="submit"
        size="sm"
        className="w-full"
        disabled={fix.isPending || !qidValid}
      >
        {submitLabel}
      </Button>
    </form>
  );
};

const EVENTS_SHOWN = 10;

/** The entity's events once each, newest first, tagged with the roles it plays in them. */
const EntityEvents = ({ events }: { events: EntityDetail["events"] }) => {
  const [all, setAll] = useState(false);
  const roles = new Map<string, Set<EntityDetail["events"][number]["role"]>>();
  const unique: EntityDetail["events"] = [];
  for (const e of events) {
    const seen = roles.get(e.id);
    if (seen) {
      seen.add(e.role);
    } else {
      roles.set(e.id, new Set([e.role]));
      unique.push(e);
    }
  }
  if (unique.length === 0) {
    return <EmptyState title="No events" />;
  }
  const sorted = unique.toSorted(
    (a, b) => b.timeStart.getTime() - a.timeStart.getTime()
  );
  const shown = all ? sorted : sorted.slice(0, EVENTS_SHOWN);
  return (
    <>
      <ol className="divide-y">
        {shown.map((e) => (
          <li key={e.id} className="py-3 first:pt-0">
            <EventCard
              event={e}
              headingLevel="h3"
              extra={
                <span className="smallcaps text-muted-foreground text-[10px]">
                  {roleOrder
                    .filter((role) => roles.get(e.id)?.has(role))
                    .map((role) => roleTags[role])
                    .join(" · ")}
                </span>
              }
            />
          </li>
        ))}
      </ol>
      {sorted.length > shown.length ? (
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => setAll(true)}
        >
          Show {plural(sorted.length - shown.length, "earlier event")}
        </Button>
      ) : null}
    </>
  );
};

const STATEMENTS_SHOWN = 8;

// What the entity said, newest first, in its own words with the English beneath.
const Statements = ({
  statements,
}: {
  statements: EntityDetail["statements"];
}) => {
  const { visible, hidden, showAll } = useFirstFew(
    statements,
    STATEMENTS_SHOWN
  );
  return (
    <>
      <ol className="divide-y">
        {visible.map((s) => (
          <li key={`${s.claimId}-${s.at.getTime()}`} className="py-3">
            <Quote
              span={s.span}
              spanEnglish={s.spanEnglish}
              spanLanguage={s.spanLanguage}
            />
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
              <StanceMark stance={s.stance} />
              <Link
                to="/claims/$id"
                params={{ id: s.claimId }}
                className="hover:underline"
              >
                {s.proposition}
              </Link>
              <TrustBadge label={s.trustLabel} />
              <span className="text-muted-foreground font-mono text-[10px]">
                {s.sourceName} · {formatStamp(s.at)}
              </span>
            </div>
          </li>
        ))}
      </ol>
      <ShowMore hidden={hidden} noun="statement" onClick={showAll} />
    </>
  );
};

const EntityView = ({ detail }: { detail: EntityDetail }) => {
  const { entity } = detail;
  const isAdmin = useIsAdmin();
  // Readers see the Wikidata link when there is one; only admins are told it is missing.
  let wikidata: ReactNode = isAdmin ? "No Wikidata link" : null;
  if (entity.qid) {
    wikidata = (
      <a
        key="qid"
        href={`https://www.wikidata.org/wiki/${entity.qid}`}
        target="_blank"
        rel="noopener noreferrer"
        className="hover:text-foreground inline-flex items-center gap-0.5 hover:underline"
      >
        {entity.qid}
        <ArrowUpRightIcon aria-hidden="true" className="size-3" />
      </a>
    );
  }
  return (
    <Page width="wide">
      <PageHeader
        kicker={humanize(entity.type)}
        title={entity.name}
        actions={
          <Button
            variant="outline"
            size="sm"
            render={<Link to="/" search={{ entity: entity.id }} />}
          >
            In stream
          </Button>
        }
        meta={
          <div className="space-y-2">
            {entity.description ? (
              <p className="font-display text-muted-foreground text-lg">
                {entity.description}
              </p>
            ) : null}
            <MetaLine
              items={[
                wikidata,
                countryName(entity.country),
                `updated ${formatStamp(entity.updatedAt)}`,
              ]}
            />
          </div>
        }
      />
      <MarkerNotices markers={detail.markers} />
      <div className="mt-6 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          <Section title="Events" className="mt-0">
            <EntityEvents events={detail.events} />
          </Section>
          <Section title="Statements">
            {detail.statements.length === 0 ? (
              <EmptyState title="No statements" />
            ) : (
              <Statements statements={detail.statements} />
            )}
          </Section>
        </div>
        <aside className="space-y-8" aria-label="Entity context">
          <div>
            <h2 className="smallcaps border-rule mb-2 border-b pb-1 text-[10px]">
              Aliases
            </h2>
            {detail.aliases.length === 0 ? (
              <p className="font-display text-muted-foreground text-sm italic">
                None
              </p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {detail.aliases.map((alias) => (
                  <li key={alias} className="border px-1.5 py-0.5 text-[11px]">
                    {alias}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h2 className="smallcaps border-rule mb-2 border-b pb-1 text-[10px]">
              Theses
            </h2>
            {detail.theses.length === 0 ? (
              <p className="font-display text-muted-foreground text-sm italic">
                None
              </p>
            ) : (
              <ul className="divide-y">
                {detail.theses.map((t) => (
                  <li key={t.id} className="py-2">
                    <Link
                      to="/theses/$id"
                      params={{ id: t.id }}
                      className="font-display text-sm hover:underline"
                    >
                      {t.proposition}
                    </Link>
                    <div className="mt-1">
                      <TrustBadge label={t.trustLabel} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {isAdmin ? (
            <div>
              <h2 className="smallcaps border-rule mb-3 border-b pb-1 text-[10px]">
                Fix entity
              </h2>
              <EntityFix key={entity.updatedAt.getTime()} entity={entity} />
            </div>
          ) : null}
        </aside>
      </div>
    </Page>
  );
};

const EntityPage = () => {
  const { id } = Route.useParams();
  const query = useQuery(orpc.ledger.entity.queryOptions({ input: { id } }));
  if (query.isPending) {
    return <ArticleSkeleton width="wide" />;
  }
  if (query.isError) {
    return (
      <Page>
        <ErrorState error={query.error} name="Entity" />
      </Page>
    );
  }
  return <EntityView key={id} detail={query.data} />;
};

export const Route = createFileRoute("/_auth/entities/$id")({
  component: EntityPage,
});
