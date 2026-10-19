import { useQuery } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { cn } from "@world-ledger/ui/lib/utils";
import { ChevronDownIcon } from "lucide-react";

import { AssertionItem } from "@/components/assertion";
import AssessmentHistory from "@/components/assessment-history";
import { ClaimParties, HighImpactFlag } from "@/components/claim-list";
import EmptyState, { ErrorState } from "@/components/empty-state";
import EventCard from "@/components/event-card";
import FoldedText from "@/components/folded-text";
import LabelOverride from "@/components/label-override";
import MarkerNotices from "@/components/marker-notice";
import { MetaLine, Page, PageHeader, Section } from "@/components/page";
import { ShowMore, useFirstFew } from "@/components/show-more";
import { ArticleSkeleton } from "@/components/skeletons";
import { TrustBadge } from "@/components/trust-badge";
import type { AssertionRow, ClaimDetail, Stance } from "@/lib/api-types";
import { formatStamp, plural } from "@/lib/format";
import {
  PENDING_MEANING,
  modalityNames,
  relationNames,
  stanceOrder,
  thesisRelationNames,
  trustLabelMeanings,
} from "@/lib/labels";
import { labelReasons } from "@/lib/reasons";
import { useIsAdmin } from "@/lib/use-is-admin";
import { orpc } from "@/utils/orpc";

const stanceHeadings: Record<Stance, string> = {
  asserts: "Asserted by",
  supports: "Supported by",
  denies: "Denied by",
  contextualizes: "Put in context by",
};

/** The claim's label, what it means, and why the evidence puts it there. */
const Standing = ({ detail }: { detail: ClaimDetail }) => {
  const { claim } = detail;
  const [latest] = detail.assessments;
  // A rules rederivation keeps the assessor's reasoning from its last judgement.
  const judged = detail.assessments.find((a) => a.model !== "rules");
  const reasons = labelReasons(latest?.dimensions);
  return (
    <section
      aria-labelledby="standing-title"
      className="bg-muted/30 border p-4 sm:p-5"
    >
      <h2 id="standing-title" className="sr-only">
        Standing
      </h2>
      <div className="flex flex-wrap items-center gap-3">
        <TrustBadge label={claim.trustLabel} size="lg" />
        <p className="text-sm">
          {claim.trustLabel
            ? trustLabelMeanings[claim.trustLabel]
            : PENDING_MEANING}
        </p>
      </div>
      {reasons.length > 0 ? (
        <ul className="mt-4 space-y-1.5 text-sm">
          {reasons.map((reason) => (
            <li key={reason} className="flex gap-2">
              <span aria-hidden="true" className="text-muted-foreground">
                –
              </span>
              {reason}
            </li>
          ))}
        </ul>
      ) : null}
      {judged ? (
        <div className="mt-4 border-t pt-3">
          <h3 className="smallcaps text-muted-foreground mb-1 text-[10px]">
            The assessor&apos;s reasoning
          </h3>
          <FoldedText
            text={judged.rationale}
            more="Read the reasoning"
            className="font-display text-[15px] leading-relaxed"
          />
        </div>
      ) : null}
      <p className="text-muted-foreground mt-3 text-xs">
        Labels follow fixed rules from the evidence.{" "}
        <Link to="/method" className="underline underline-offset-2">
          How labels work
        </Link>
      </p>
    </section>
  );
};

const QUOTES_SHOWN = 3;

// One stance's quotes, the first few open: a widely reported claim has dozens.
const StanceGroup = ({
  stance,
  assertions,
}: {
  stance: Stance;
  assertions: AssertionRow[];
}) => {
  const { visible, hidden, showAll } = useFirstFew(assertions, QUOTES_SHOWN);
  if (assertions.length === 0) {
    return null;
  }
  return (
    <div>
      <h3 className="font-display mb-2 text-base font-semibold">
        {stanceHeadings[stance]}{" "}
        <span className="text-muted-foreground font-mono text-[11px]">
          {assertions.length}
        </span>
      </h3>
      <ol className="space-y-4">
        {visible.map((a) => (
          <AssertionItem key={a.id} assertion={a} />
        ))}
      </ol>
      <ShowMore hidden={hidden} noun="quote" onClick={showAll} />
    </div>
  );
};

const ClaimView = ({ detail }: { detail: ClaimDetail }) => {
  const { claim } = detail;
  const isAdmin = useIsAdmin();
  const related = new Map(detail.related.map((r) => [r.id, r]));
  const sideHeading = "smallcaps border-rule mb-2 border-b pb-1 text-[10px]";

  return (
    <Page width="wide">
      <PageHeader
        kicker={
          detail.event ? (
            <Link
              to="/events/$id"
              params={{ id: detail.event.id }}
              className="hover:text-foreground"
            >
              Claim · {detail.event.title}
            </Link>
          ) : (
            "Claim"
          )
        }
        title={claim.proposition}
        meta={
          <div className="space-y-2">
            <ClaimParties assertions={detail.assertions} className="text-sm" />
            <MetaLine
              items={[
                claim.modality === "fact"
                  ? null
                  : modalityNames[claim.modality],
                claim.highImpact ? (
                  <HighImpactFlag key="h" kind={claim.highImpact} />
                ) : null,
                `${plural(claim.assertionCount, "report")} · ${plural(claim.originGroupCount, "independent source")}`,
                `first reported ${formatStamp(claim.createdAt)}`,
                claim.labelChangedAt
                  ? `label changed ${formatStamp(claim.labelChangedAt)}`
                  : null,
                isAdmin ? claim.id : null,
              ]}
            />
          </div>
        }
      />
      <div className="grid gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          <Standing detail={detail} />
          <Section title="Who says so">
            {detail.assertions.length === 0 ? (
              <EmptyState title="No reports" />
            ) : (
              <div className="space-y-6">
                {stanceOrder.map((stance) => (
                  <StanceGroup
                    key={stance}
                    stance={stance}
                    assertions={detail.assertions.filter(
                      (a) => a.stance === stance
                    )}
                  />
                ))}
              </div>
            )}
          </Section>
          <details className="group mt-8">
            <summary className="smallcaps border-rule flex cursor-pointer list-none items-center justify-between border-b pb-1">
              Assessment record · {detail.assessments.length}
              <ChevronDownIcon
                aria-hidden="true"
                className="size-4 transition-transform group-open:rotate-180"
              />
            </summary>
            <AssessmentHistory assessments={detail.assessments} />
          </details>
        </div>
        <aside className="space-y-8" aria-label="Claim context">
          {detail.event ? (
            <div>
              <h2 className={sideHeading}>Event</h2>
              <EventCard
                event={detail.event}
                headingLevel="h3"
                size="compact"
              />
            </div>
          ) : null}
          {detail.markers.length > 0 ? (
            <div>
              <h2 className={sideHeading}>Caveats</h2>
              <MarkerNotices markers={detail.markers} />
            </div>
          ) : null}
          {isAdmin ? (
            <div>
              <h2 className={sideHeading}>Override label</h2>
              <LabelOverride
                targetType="claim"
                targetId={claim.id}
                override={detail.override}
              />
            </div>
          ) : null}
          <div>
            <h2 className={sideHeading}>Related claims</h2>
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
                      <p
                        className={cn(
                          "smallcaps text-[10px]",
                          relation.kind === "refines"
                            ? "text-muted-foreground"
                            : "text-trust-contested"
                        )}
                      >
                        {relationNames[relation.kind]}
                      </p>
                      <Link
                        to="/claims/$id"
                        params={{ id: otherId }}
                        className="font-display text-sm hover:underline"
                      >
                        {other?.proposition ??
                          "A claim no longer in the ledger"}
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
          {detail.theses.length > 0 ? (
            <div>
              <h2 className={sideHeading}>Theses</h2>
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
            </div>
          ) : null}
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
