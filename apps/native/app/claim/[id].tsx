import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { AssertionItem } from "@/components/assertion";
import { AssessmentView } from "@/components/assessment";
import { EventCard } from "@/components/event-card";
import { LinkRow } from "@/components/link-row";
import { Markers } from "@/components/markers";
import { Failed, Loading, Screen } from "@/components/screen";
import { TrustBadge } from "@/components/trust";
import { Body, Mono, Rule, Section, Serif } from "@/components/type";
import { humanize, joinMeta, plural } from "@/lib/format";
import type { ClaimPage } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const stanceOrder = [
  "asserts",
  "supports",
  "denies",
  "contextualizes",
] as const;

const ClaimDetail = ({ data }: { data: ClaimPage }) => {
  const { claim, assertions } = data;
  const [latest] = data.assessments;
  const relatedById = new Map(data.related.map((r) => [r.id, r]));

  return (
    <>
      <Serif accessibilityRole="header" className="text-2xl leading-8">
        {claim.proposition}
      </Serif>
      <View className="mt-3 flex-row flex-wrap items-center gap-3">
        <TrustBadge label={claim.trustLabel} />
        <Mono>
          {joinMeta([
            claim.modality,
            claim.highImpact ? humanize(claim.highImpact) : null,
            plural(claim.assertionCount, "assertion"),
            plural(claim.originGroupCount, "origin"),
          ])}
        </Mono>
      </View>

      {data.event ? (
        <View className="mt-6">
          <EventCard event={data.event} />
        </View>
      ) : null}

      <Markers markers={data.markers} />

      {stanceOrder.map((stance) => {
        const group = assertions.filter((a) => a.stance === stance);
        if (group.length === 0) {
          return null;
        }
        return (
          <Section key={stance} title={`${stance} · ${group.length}`}>
            {group.map((assertion) => (
              <View key={assertion.id}>
                <AssertionItem assertion={assertion} />
                <Rule />
              </View>
            ))}
          </Section>
        );
      })}

      {data.relations.length > 0 ? (
        <Section title="Related claims">
          {data.relations.map((relation) => {
            const otherId =
              relation.claimId === claim.id
                ? relation.otherClaimId
                : relation.claimId;
            const other = relatedById.get(otherId);
            if (!other) {
              return null;
            }
            return (
              <LinkRow
                key={`${relation.claimId}:${relation.otherClaimId}:${relation.kind}`}
                href={`/claim/${other.id}`}
                label={`${humanize(relation.kind)}: ${other.proposition}`}
              >
                <View className="gap-2 py-4">
                  <Mono className="tracking-wider uppercase">
                    {humanize(relation.kind)}
                  </Mono>
                  <Serif className="text-base leading-6">
                    {other.proposition}
                  </Serif>
                  <TrustBadge label={other.trustLabel} />
                  <Body className="text-muted text-sm leading-5">
                    {relation.rationale}
                  </Body>
                </View>
              </LinkRow>
            );
          })}
        </Section>
      ) : null}

      {data.theses.length > 0 ? (
        <Section title="Theses">
          {data.theses.map((thesis) => (
            <LinkRow
              key={thesis.id}
              href={`/thesis/${thesis.id}`}
              label={`Thesis: ${thesis.proposition}`}
            >
              <View className="gap-2 py-4">
                <Mono className="tracking-wider uppercase">
                  {humanize(thesis.relation)}
                </Mono>
                <Serif className="text-base leading-6">
                  {thesis.proposition}
                </Serif>
                <TrustBadge label={thesis.trustLabel} />
                <Body className="text-muted text-sm leading-5">
                  {thesis.rationale}
                </Body>
              </View>
            </LinkRow>
          ))}
        </Section>
      ) : null}

      {latest ? (
        <Section title="Assessment">
          <AssessmentView assessment={latest} />
        </Section>
      ) : null}
    </>
  );
};

const ClaimScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery(orpc.ledger.claim.queryOptions({ input: { id } }));

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }
  return (
    <Screen refetch={query.refetch}>
      <ClaimDetail data={query.data} />
    </Screen>
  );
};

export default ClaimScreen;
