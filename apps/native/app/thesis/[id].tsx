import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { AssessmentView } from "@/components/assessment";
import { LinkRow } from "@/components/link-row";
import { Failed, Loading, Screen } from "@/components/screen";
import { TrustBadge } from "@/components/trust";
import { Body, Mono, Rule, Section, Serif } from "@/components/type";
import { eventTime, joinMeta, plural, timeAgo } from "@/lib/format";
import { orpc } from "@/utils/orpc";

const relationOrder = ["supports", "challenges", "contextualizes"] as const;

const ThesisScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery(orpc.ledger.thesis.queryOptions({ input: { id } }));

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }

  const { thesis, evidence, assessments } = query.data;
  const [latest] = assessments;

  return (
    <Screen refetch={query.refetch}>
      <Serif accessibilityRole="header" className="text-2xl leading-8">
        {thesis.proposition}
      </Serif>
      <View className="mt-3 flex-row items-center gap-3">
        <TrustBadge label={thesis.trustLabel} />
        <Mono>
          {joinMeta([
            plural(thesis.claimCount, "claim"),
            thesis.lastEvidenceAt ? timeAgo(thesis.lastEvidenceAt) : null,
          ])}
        </Mono>
      </View>

      {relationOrder.map((relation) => {
        const group = evidence.filter((e) => e.relation === relation);
        if (group.length === 0) {
          return null;
        }
        return (
          <Section key={relation} title={`${relation} · ${group.length}`}>
            {group.map((item) => (
              <View key={item.claimId}>
                <LinkRow
                  href={`/claim/${item.claimId}`}
                  label={`Claim: ${item.proposition}`}
                >
                  <View className="gap-2 py-4">
                    <Serif className="text-base leading-6">
                      {item.proposition}
                    </Serif>
                    <View className="flex-row flex-wrap items-center gap-3">
                      <TrustBadge label={item.trustLabel} />
                      <Mono className="flex-1">
                        {joinMeta([
                          item.eventTitle,
                          eventTime(item.eventTime, "day"),
                        ])}
                      </Mono>
                    </View>
                    <Body className="text-muted text-sm leading-5">
                      {item.rationale}
                    </Body>
                  </View>
                </LinkRow>
                <Rule />
              </View>
            ))}
          </Section>
        );
      })}

      {latest ? (
        <Section title="Assessment">
          <AssessmentView assessment={latest} />
        </Section>
      ) : null}
    </Screen>
  );
};

export default ThesisScreen;
