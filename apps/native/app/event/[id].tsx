import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AssertionItem } from "@/components/assertion";
import { EventCard } from "@/components/event-card";
import { ChipRow, LinkChip, LinkRow } from "@/components/link-row";
import { Markers } from "@/components/markers";
import { Failed, Loading, Screen } from "@/components/screen";
import { TrustBadge, TrustSummary } from "@/components/trust";
import { Body, Mono, Rule, Section, Serif } from "@/components/type";
import { useFamilyLabel } from "@/hooks/use-meta";
import { dateTime, eventTime, humanize, joinMeta, plural } from "@/lib/format";
import type { Assertion, EventPage } from "@/lib/types";
import { orpc } from "@/utils/orpc";

const PREVIEW_ASSERTIONS = 2;

type Claim = EventPage["claims"][number];
type Relation = EventPage["relations"][number];

const ClaimBlock = ({
  claim,
  number,
  assertions,
  relations,
  numberOf,
}: {
  claim: Claim;
  number: number;
  assertions: Assertion[];
  relations: Relation[];
  numberOf: (claimId: string) => number | undefined;
}) => {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? assertions : assertions.slice(0, PREVIEW_ASSERTIONS);
  const hidden = assertions.length - shown.length;
  const related = relations.flatMap((relation) => {
    const other =
      relation.claimId === claim.id ? relation.otherClaimId : relation.claimId;
    const otherNumber = numberOf(other);
    return otherNumber ? [`${humanize(relation.kind)} ${otherNumber}`] : [];
  });

  return (
    <View className="py-4">
      <LinkRow
        href={`/claim/${claim.id}`}
        label={`Claim: ${claim.proposition}`}
      >
        <View className="gap-2">
          <View className="flex-row gap-3">
            <Mono className="text-foreground pt-1">{number}</Mono>
            <Serif className="flex-1 text-lg leading-6">
              {claim.proposition}
            </Serif>
          </View>
          <View className="flex-row flex-wrap items-center gap-3 pl-6">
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
          {related.length > 0 ? (
            <Mono className="pl-6">{related.join(" · ")}</Mono>
          ) : null}
        </View>
      </LinkRow>
      <View className="pl-6">
        {shown.map((assertion) => (
          <AssertionItem key={assertion.id} assertion={assertion} />
        ))}
        {hidden > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Show ${hidden} more assertions`}
            onPress={() => setExpanded(true)}
            className="py-2 active:opacity-60"
          >
            <Mono className="text-foreground underline">
              {plural(hidden, "more assertion")}
            </Mono>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
};

const EventDetail = ({ data }: { data: EventPage }) => {
  const familyLabel = useFamilyLabel();
  const { event, claims, assertions, relations } = data;
  const { understanding } = event;
  const ownIds = new Set([event.id, ...data.merged.map((m) => m.id)]);
  const numbers = new Map(claims.map((claim, index) => [claim.id, index + 1]));
  const numberOf = (claimId: string) => numbers.get(claimId);
  const linkedById = new Map(data.linkedEvents.map((e) => [e.id, e]));
  const entities = [
    ...new Map(data.entities.map((e) => [`${e.id}:${e.role}`, e])).values(),
  ];

  return (
    <>
      <Serif accessibilityRole="header" className="text-2xl leading-8">
        {event.title}
      </Serif>
      <Mono className="mt-2">
        {joinMeta([
          eventTime(event.timeStart, event.timePrecision),
          event.placeName,
          event.country,
          familyLabel(event.family),
          `${event.impact} impact`,
          `boundary ${event.boundaryConfidence}`,
        ])}
      </Mono>
      <View className="mt-3 gap-2">
        <TrustSummary summary={event.trustSummary} />
        <Mono>
          {joinMeta([
            plural(event.documentCount, "document"),
            plural(event.originGroupCount, "origin"),
            data.merged.length > 0
              ? plural(data.merged.length, "merged event")
              : null,
          ])}
        </Mono>
      </View>
      {event.mergedInto ? (
        <ChipRow>
          <LinkChip href={`/event/${event.mergedInto}`} label="Merged into" />
        </ChipRow>
      ) : null}
      <Body className="mt-5">{event.summary}</Body>

      <Markers
        markers={data.markers}
        targetOf={(marker) => {
          if (marker.targetType !== "claim") {
            return null;
          }
          const claimNumber = numberOf(marker.targetId);
          return claimNumber ? `claim ${claimNumber}` : null;
        }}
      />

      {understanding ? (
        <Section title="Current understanding">
          {understanding.statements.map((statement) => {
            const refs = statement.claimIds
              .map(numberOf)
              .filter((n) => n !== undefined);
            return (
              <View key={statement.text} className="gap-1 py-3">
                <Body>{statement.text}</Body>
                {refs.length > 0 ? <Mono>claims {refs.join(", ")}</Mono> : null}
              </View>
            );
          })}
          {understanding.openQuestions.length > 0 ? (
            <View className="gap-2 pt-3">
              <Mono className="tracking-wider uppercase">Open questions</Mono>
              {understanding.openQuestions.map((question) => (
                <Body key={question} className="text-muted">
                  {question}
                </Body>
              ))}
            </View>
          ) : null}
          {understanding.analysis ? (
            <View className="gap-2 pt-5">
              <Mono className="tracking-wider uppercase">Analysis</Mono>
              <Body>{understanding.analysis}</Body>
            </View>
          ) : null}
        </Section>
      ) : null}

      <Section title={`Claims · ${claims.length}`}>
        {claims.map((claim) => (
          <View key={claim.id}>
            <ClaimBlock
              claim={claim}
              number={numberOf(claim.id) ?? 0}
              assertions={assertions.filter((a) => a.claimId === claim.id)}
              relations={relations.filter(
                (r) => r.claimId === claim.id || r.otherClaimId === claim.id
              )}
              numberOf={numberOf}
            />
            <Rule />
          </View>
        ))}
      </Section>

      {data.links.length > 0 ? (
        <Section title="Linked events">
          {data.links.map((link) => {
            const outgoing = ownIds.has(link.fromEventId);
            const other = linkedById.get(
              outgoing ? link.toEventId : link.fromEventId
            );
            if (!other) {
              return null;
            }
            return (
              <View key={link.id} className="gap-2 py-4">
                <Mono className="tracking-wider uppercase">
                  {outgoing
                    ? `This ${humanize(link.type)}`
                    : `${humanize(link.type)} this`}
                  {` · ${link.confidence}`}
                </Mono>
                <EventCard event={other} />
                <Body className="text-muted text-sm leading-5">
                  {link.rationale}
                </Body>
              </View>
            );
          })}
        </Section>
      ) : null}

      {entities.length > 0 ? (
        <Section title="Entities">
          <ChipRow>
            {entities.map((entity) => (
              <LinkChip
                key={`${entity.id}:${entity.role}`}
                href={`/entity/${entity.id}`}
                label={entity.name}
                detail={entity.role}
              />
            ))}
          </ChipRow>
        </Section>
      ) : null}

      {data.topics.length > 0 ? (
        <Section title="Topics">
          <ChipRow>
            {data.topics.map((topic) => (
              <LinkChip
                key={topic.id}
                href={`/topic/${topic.slug}`}
                label={topic.name}
              />
            ))}
          </ChipRow>
        </Section>
      ) : null}

      <Section title="Timeline">
        {data.updates.map((update) => (
          <View key={update.id} className="flex-row gap-3 py-3">
            <View
              className={
                update.material
                  ? "bg-foreground mt-1.5 size-1.5 rounded-full"
                  : "border-muted mt-1.5 size-1.5 rounded-full border"
              }
            />
            <View className="flex-1 gap-0.5">
              <Mono>
                {joinMeta([dateTime(update.createdAt), humanize(update.kind)])}
              </Mono>
              <Body className="text-sm leading-5">{update.headline}</Body>
            </View>
          </View>
        ))}
      </Section>
    </>
  );
};

const EventScreen = () => {
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useQuery(orpc.ledger.event.queryOptions({ input: { id } }));

  if (query.isPending) {
    return <Loading />;
  }
  if (query.isError) {
    return <Failed error={query.error} retry={query.refetch} />;
  }
  return (
    <Screen refetch={query.refetch}>
      <EventDetail data={query.data} />
    </Screen>
  );
};

export default EventScreen;
