import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { AssessmentHistory } from "@/components/assessment";
import { LinkRow } from "@/components/link-row";
import { Markers } from "@/components/markers";
import { Failed, Loading, Screen } from "@/components/screen";
import { TrustBadge, asTrustLabel } from "@/components/trust";
import { Body, Kicker, Mono, Rule, Section, Serif } from "@/components/type";
import { eventTime, joinMeta, plural, timeAgo } from "@/lib/format";
import {
  labelMeaning,
  thesisRelationNames,
  thesisRelationOrder,
} from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const ThesisScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery(orpc.ledger.thesis.queryOptions({ input: { id } }));

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }

  const { thesis, evidence, assessments, markers } = query.data;

  return (
    <Screen refetch={query.refetch}>
      <Kicker>Thesis</Kicker>
      <Serif
        accessibilityRole="header"
        className="mt-2 text-[26px] leading-9 font-semibold"
      >
        {thesis.proposition}
      </Serif>
      <View className="mt-3 flex-row items-center gap-3">
        <TrustBadge label={thesis.trustLabel} size="lg" />
        <Mono>
          {joinMeta([
            plural(thesis.claimCount, "claim"),
            thesis.lastEvidenceAt ? timeAgo(thesis.lastEvidenceAt) : null,
          ])}
        </Mono>
      </View>
      <Body className="mt-3 text-[15px] leading-6">
        {labelMeaning(asTrustLabel(thesis.trustLabel))}
      </Body>
      <Body className="text-muted mt-2 text-sm leading-5">
        A thesis is a durable proposition that persists across events; its
        evidence is the claims below.
      </Body>

      {thesisRelationOrder.map((relation) => {
        const group = evidence.filter((e) => e.relation === relation);
        if (group.length === 0) {
          return null;
        }
        return (
          <Section
            key={relation}
            title={`${thesisRelationNames[relation]} · ${group.length}`}
          >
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

      <Markers markers={markers} />

      <AssessmentHistory assessments={assessments} />
    </Screen>
  );
};

export default ThesisScreen;
