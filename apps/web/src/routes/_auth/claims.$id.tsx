import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";

import { AssertionItem } from "@/components/assertion";
import AssessmentHistory from "@/components/assessment-history";
import { ClaimMeta } from "@/components/claim-list";
import EmptyState, { ErrorState } from "@/components/empty-state";
import EventCard from "@/components/event-card";
import LabelOverride from "@/components/label-override";
import MarkerNotices from "@/components/marker-notice";
import { MetaLine, Page, PageHeader, Section } from "@/components/page";
import { ArticleSkeleton } from "@/components/skeletons";
import { TrustBadge } from "@/components/trust-badge";
import type { ClaimDetail } from "@/lib/api-types";
import { formatStamp } from "@/lib/format";
import { stanceNames, stanceOrder, thesisRelationNames } from "@/lib/labels";
import { useIsAdmin } from "@/lib/use-is-admin";
import { orpc } from "@/utils/orpc";

const ClaimView = ({ detail }: { detail: ClaimDetail }) => {
  const { claim } = detail;
  const isAdmin = useIsAdmin();
  const related = new Map(detail.related.map((r) => [r.id, r]));

  return (
    <Page width="wide">
      <PageHeader
        kicker="Claim"
        title={claim.proposition}
        meta={
          <div className="space-y-2">
            <ClaimMeta claim={claim} />
            <MetaLine
              items={[
                claim.durable ? "durable" : null,
                claim.labelChangedAt
                  ? `label changed ${formatStamp(claim.labelChangedAt)}`
                  : null,
                `first seen ${formatStamp(claim.createdAt)}`,
                claim.id,
              ]}
            />
          </div>
        }
      />
      <MarkerNotices markers={detail.markers} />
      <div className="mt-6 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          {detail.event ? (
            <div className="border-rule border-l-2 pl-3">
              <EventCard event={detail.event} headingLevel="h2" />
            </div>
          ) : null}
          <Section title={`Assertions · ${detail.assertions.length}`}>
            {detail.assertions.length === 0 ? (
              <EmptyState title="No assertions" />
            ) : (
              <div className="space-y-6">
                {stanceOrder.map((stance) => {
                  const list = detail.assertions.filter(
                    (a) => a.stance === stance
                  );
                  if (list.length === 0) {
                    return null;
                  }
                  return (
                    <div key={stance}>
                      <h3 className="font-display mb-2 text-base font-semibold">
                        {stanceNames[stance]}{" "}
                        <span className="text-muted-foreground font-mono text-[11px]">
                          {list.length}
                        </span>
                      </h3>
                      <ol className="space-y-4">
                        {list.map((a) => (
                          <AssertionItem key={a.id} assertion={a} />
                        ))}
                      </ol>
                    </div>
                  );
                })}
              </div>
            )}
          </Section>
          <Section title="Assessment history">
            <AssessmentHistory assessments={detail.assessments} />
          </Section>
        </div>
        <aside className="space-y-8" aria-label="Claim context">
          {isAdmin ? (
            <div>
              <h2 className="smallcaps border-rule mb-3 border-b pb-1 text-[10px]">
                Override label
              </h2>
              <LabelOverride
                targetType="claim"
                targetId={claim.id}
                current={claim.trustLabel}
              />
            </div>
          ) : null}
          <div>
            <h2 className="smallcaps border-rule mb-2 border-b pb-1 text-[10px]">
              Related claims
            </h2>
            {detail.relations.length === 0 ? (
              <p className="font-display text-muted-foreground text-sm italic">
                None
              </p>
            ) : (
              <ul className="divide-y">
                {detail.relations.map((relation) => {
                  const otherId =
                    relation.claimId === claim.id
                      ? relation.otherClaimId
                      : relation.claimId;
                  const other = related.get(otherId);
                  return (
                    <li
                      key={`${relation.claimId}-${relation.otherClaimId}-${relation.kind}`}
                      className="py-2"
                    >
                      <p className="smallcaps text-trust-contested text-[10px]">
                        {relation.kind}
                      </p>
                      <Link
                        to="/claims/$id"
                        params={{ id: otherId }}
                        className="font-display text-sm hover:underline"
                      >
                        {other?.proposition ?? otherId}
                      </Link>
                      <div className="mt-1">
                        <TrustBadge label={other?.trustLabel} />
                      </div>
                      <p className="text-muted-foreground mt-1 text-[11px]">
                        {relation.rationale}
                      </p>
                    </li>
                  );
                })}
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
                    <p className="smallcaps text-muted-foreground text-[10px]">
                      {thesisRelationNames[t.relation]}
                    </p>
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
        </aside>
      </div>
    </Page>
  );
};

const ClaimPage = () => {
  const { id } = Route.useParams();
  const query = useQuery(orpc.ledger.claim.queryOptions({ input: { id } }));
  if (query.isPending) {
    return <ArticleSkeleton width="wide" />;
  }
  if (query.isError) {
    return (
      <Page>
        <ErrorState error={query.error} name="Claim" />
      </Page>
    );
  }
  return <ClaimView key={id} detail={query.data} />;
};

export const Route = createFileRoute("/_auth/claims/$id")({
  component: ClaimPage,
});
