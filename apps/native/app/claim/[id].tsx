import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import { AssertionItem, speakersOf } from "@/components/assertion";
import { AssessmentHistory } from "@/components/assessment";
import { ReadMore } from "@/components/disclosure";
import { EventCard } from "@/components/event-card";
import { LinkRow } from "@/components/link-row";
import { Markers } from "@/components/markers";
import { Failed, Loading, Screen, TextButton } from "@/components/screen";
import { TrustBadge, asTrustLabel, useTrustColor } from "@/components/trust";
import { Body, Kicker, Section, Serif } from "@/components/type";
import { joinMeta, listOf, plural, sentence } from "@/lib/format";
import {
  SELF_ATTESTED_NOTE,
  labelMeaning,
  modalityNames,
  relationPhrase,
  stanceNames,
  stanceOrder,
  thesisRelationNames,
} from "@/lib/labels";
import type { Assertion, ClaimPage, Stance } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const TINT_ALPHA = "12";

/** Who takes one stance, then the first quote; the rest open on request. */
const StanceGroup = ({
  stance,
  group,
}: {
  stance: Stance;
  group: Assertion[];
}) => {
  const [all, setAll] = useState(false);
  const [first, ...rest] = group;
  return (
    <View className="pt-6">
      <Kicker accessibilityRole="header" className="text-foreground">
        {stanceNames[stance]} · {group.length}
      </Kicker>
      <Body className="mt-1 text-base leading-6">
        {listOf(speakersOf(group))}
      </Body>
      {(all ? group : [first]).map((assertion) =>
        assertion ? (
          <AssertionItem key={assertion.id} assertion={assertion} />
        ) : null
      )}
      {rest.length > 0 && !all ? (
        <TextButton
          label={`Show ${plural(rest.length, "more quote")}`}
          onPress={() => setAll(true)}
        />
      ) : null}
    </View>
  );
};

/** The label, large, with what it means in plain words. */
const LabelBlock = ({ data }: { data: ClaimPage }) => {
  const label = asTrustLabel(data.claim.trustLabel);
  const color = useTrustColor(label);
  return (
    <View
      className="mt-5 gap-2 rounded-md border p-4"
      style={{ borderColor: color, backgroundColor: `${color}${TINT_ALPHA}` }}
    >
      <TrustBadge label={label} size="lg" />
      <Body className="text-[15px] leading-6">{labelMeaning(label)}</Body>
      {data.claim.selfAttested ? (
        <Body className="text-muted text-[13px] leading-5">
          {SELF_ATTESTED_NOTE}
        </Body>
      ) : null}
    </View>
  );
};

const ClaimDetail = ({ data }: { data: ClaimPage }) => {
  const [method, setMethod] = useState(false);
  const { claim, assertions } = data;
  const relatedById = new Map(data.related.map((r) => [r.id, r]));
  const [latest] = data.assessments;

  return (
    <>
      <Kicker>
        {joinMeta([
          claim.modality === "fact" ? "Claim" : modalityNames[claim.modality],
          claim.highImpact ? sentence(claim.highImpact) : null,
        ])}
      </Kicker>
      <Serif
        accessibilityRole="header"
        className="mt-2 text-[26px] leading-9 font-semibold"
        selectable
      >
        {claim.proposition}
      </Serif>

      <LabelBlock data={data} />

      {latest ? (
        <Section title="Why this label">
          <ReadMore text={latest.rationale} more="Read the reasoning" />
        </Section>
      ) : null}

      {assertions.length > 0 ? (
        <Section
          title="Who says it"
          note="Statements on this claim, verbatim, with who made and relayed them."
        >
          {stanceOrder.map((stance) => {
            const group = assertions.filter((a) => a.stance === stance);
            return group.length > 0 ? (
              <StanceGroup key={stance} stance={stance} group={group} />
            ) : null;
          })}
        </Section>
      ) : null}

      {data.event ? (
        <Section title="The event">
          <EventCard event={data.event} />
        </Section>
      ) : null}

      {data.relations.length > 0 ? (
        <Section title="Related claims">
          {data.relations.map((relation) => {
            const outgoing = relation.claimId === claim.id;
            const other = relatedById.get(
              outgoing ? relation.otherClaimId : relation.claimId
            );
            if (!other) {
              return null;
            }
            const phrase =
              relationPhrase[relation.kind][outgoing ? "outgoing" : "incoming"];
            return (
              <View
                key={`${relation.claimId}:${relation.otherClaimId}:${relation.kind}`}
              >
                <LinkRow
                  href={`/claim/${other.id}`}
                  label={`${phrase}: ${other.proposition}`}
                >
                  <View className="gap-2 py-4">
                    <Kicker className="text-foreground">{phrase}</Kicker>
                    <Serif className="text-base leading-6">
                      {other.proposition}
                    </Serif>
                    <TrustBadge label={other.trustLabel} />
                    <Body className="text-muted text-sm leading-5">
                      {relation.rationale}
                    </Body>
                  </View>
                </LinkRow>
              </View>
            );
          })}
        </Section>
      ) : null}

      {data.theses.length > 0 ? (
        <Section
          title="Theses"
          note="Durable propositions this claim bears on, across events."
        >
          {data.theses.map((thesis) => (
            <View key={thesis.id}>
              <LinkRow
                href={`/thesis/${thesis.id}`}
                label={`Thesis: ${thesis.proposition}`}
              >
                <View className="gap-2 py-4">
                  <Kicker className="text-foreground">
                    {thesisRelationNames[thesis.relation]}
                  </Kicker>
                  <Serif className="text-base leading-6">
                    {thesis.proposition}
                  </Serif>
                  <TrustBadge label={thesis.trustLabel} />
                  <Body className="text-muted text-sm leading-5">
                    {thesis.rationale}
                  </Body>
                </View>
              </LinkRow>
            </View>
          ))}
        </Section>
      ) : null}

      <Markers markers={data.markers} />

      {data.assessments.length > 0 ? (
        <View className="mt-10">
          <TextButton
            label={
              method ? "Hide the assessment" : "How this label was reached"
            }
            expanded={method}
            onPress={() => setMethod(!method)}
          />
          {method ? <AssessmentHistory assessments={data.assessments} /> : null}
        </View>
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
