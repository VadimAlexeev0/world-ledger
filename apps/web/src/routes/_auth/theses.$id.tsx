import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";

import AssessmentHistory from "@/components/assessment-history";
import EmptyState, { ErrorState } from "@/components/empty-state";
import LabelOverride from "@/components/label-override";
import MarkerNotices from "@/components/marker-notice";
import { MetaLine, Page, PageHeader, Section } from "@/components/page";
import { ArticleSkeleton } from "@/components/skeletons";
import { TrustBadge } from "@/components/trust-badge";
import type { ThesisDetail, ThesisRelation } from "@/lib/api-types";
import { formatDate, formatStamp, plural } from "@/lib/format";
import { thesisRelationNames, thesisRelationOrder } from "@/lib/labels";
import { useIsAdmin } from "@/lib/use-is-admin";
import { orpc } from "@/utils/orpc";

const relationRule: Record<ThesisRelation, string> = {
  supports: "border-trust-confirmed",
  challenges: "border-trust-doubtful",
  contextualizes: "border-border",
};

const Evidence = ({
  evidence,
  relation,
}: {
  evidence: ThesisDetail["evidence"];
  relation: ThesisRelation;
}) => {
  const list = evidence.filter((e) => e.relation === relation);
  if (list.length === 0) {
    return null;
  }
  return (
    <div>
      <h3 className="font-display mb-3 text-base font-semibold">
        {thesisRelationNames[relation]}{" "}
        <span className="text-muted-foreground font-mono text-[11px]">
          {list.length}
        </span>
      </h3>
      <ol className={cn("space-y-4 border-l-2 pl-4", relationRule[relation])}>
        {list.map((item) => (
          <li key={item.claimId}>
            <p className="text-muted-foreground font-mono text-[11px]">
              <time dateTime={item.eventTime.toISOString()}>
                {formatDate(item.eventTime)}
              </time>
              {" · "}
              <Link
                to="/events/$id"
                params={{ id: item.eventId }}
                className="hover:text-foreground hover:underline"
              >
                {item.eventTitle}
              </Link>
            </p>
            <Link
              to="/claims/$id"
              params={{ id: item.claimId }}
              className="font-display mt-1 block text-[15px] leading-snug hover:underline"
            >
              {item.proposition}
            </Link>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <TrustBadge label={item.trustLabel} />
              <span className="text-muted-foreground text-[11px]">
                {item.rationale}
              </span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
};

const ThesisPage = () => {
  const { id } = Route.useParams();
  const query = useQuery(orpc.ledger.thesis.queryOptions({ input: { id } }));
  const isAdmin = useIsAdmin();
  if (query.isPending) {
    return <ArticleSkeleton />;
  }
  if (query.isError) {
    return (
      <Page>
        <ErrorState error={query.error} name="Thesis" />
      </Page>
    );
  }
  const { thesis, evidence, assessments, markers, override } = query.data;
  return (
    <Page>
      <PageHeader
        kicker="Thesis"
        title={thesis.proposition}
        meta={
          <div className="flex flex-wrap items-center gap-3">
            <TrustBadge label={thesis.trustLabel} size="lg" />
            <MetaLine
              items={[
                plural(thesis.claimCount, "claim"),
                thesis.lastEvidenceAt
                  ? `last evidence ${formatStamp(thesis.lastEvidenceAt)}`
                  : null,
                thesis.labelChangedAt
                  ? `label changed ${formatStamp(thesis.labelChangedAt)}`
                  : null,
              ]}
            />
          </div>
        }
      />
      <MarkerNotices markers={markers} />
      <Section title="Evidence">
        {evidence.length === 0 ? (
          <EmptyState title="No evidence yet" />
        ) : (
          <div className="grid gap-8 md:grid-cols-2">
            {thesisRelationOrder.map((relation) => (
              <Evidence
                key={relation}
                evidence={evidence}
                relation={relation}
              />
            ))}
          </div>
        )}
      </Section>
      {/* Folded, as on the claim page: the current assessment is already above. */}
      <details className="group mt-12">
        <summary className="smallcaps border-rule flex cursor-pointer list-none items-center justify-between border-b pb-1">
          Assessment record · {assessments.length}
          <ChevronDownIcon
            aria-hidden="true"
            className="size-4 transition-transform group-open:rotate-180"
          />
        </summary>
        <AssessmentHistory assessments={assessments} />
      </details>
      {isAdmin ? (
        <Section title="Override label">
          <div className="max-w-xs">
            <LabelOverride
              targetType="thesis"
              targetId={thesis.id}
              override={override}
            />
          </div>
        </Section>
      ) : null}
    </Page>
  );
};

export const Route = createFileRoute("/_auth/theses/$id")({
  component: ThesisPage,
});
