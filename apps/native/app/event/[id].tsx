import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { Text, View } from "react-native";

import {
  AccountsDiffer,
  AllClaims,
  WhatWeKnow,
  differing,
  orderClaims,
  standingMark,
} from "@/components/claim-list";
import { BlocMap, WhoIsReporting } from "@/components/coverage";
import { Capped, ReadMore } from "@/components/disclosure";
import { MetaLine, eventTimeText } from "@/components/event-card";
import { Figures } from "@/components/figures";
import { ChipRow, LinkChip, LinkRow } from "@/components/link-row";
import { Markers } from "@/components/markers";
import { Failed, Loading, Screen, TextButton } from "@/components/screen";
import { TrustLegend, TrustMark, asTrustLabel } from "@/components/trust";
import { Body, Kicker, Mono, Rule, Section, Serif } from "@/components/type";
import { useFamilyLabel } from "@/hooks/use-meta";
import {
  dateTime,
  dayKey,
  eventTime,
  joinMeta,
  placeOf,
  plural,
  sentence,
  since,
} from "@/lib/format";
import {
  ANALYSIS_NOTE,
  linkPhrase,
  roleNames,
  roleOrder,
  sortBlocs,
  standingOf,
  standings,
  updateKindNames,
} from "@/lib/labels";
import type {
  Assertion,
  ClaimRow,
  EventCardData,
  EventLink,
  EventPage,
} from "@/lib/types";
import { orpc } from "@/utils/orpc";

const SHOWN_CONNECTIONS = 3;
const SHOWN_UPDATES = 4;
const confidenceRank = { low: 0, medium: 1, high: 2 } as const;

const Cell = ({ label, children }: { label: string; children: ReactNode }) => (
  <View className="flex-1 gap-1">
    <Kicker>{label}</Kicker>
    {children}
  </View>
);

/** Who reports it, how its claims stand, and how fresh it is, side by side. */
const AtAGlance = ({ data }: { data: EventPage }) => {
  const { event, claims } = data;
  const blocs = sortBlocs(data.reports.map((r) => r.bloc));
  const origins = new Set(data.reports.map((r) => r.originGroup)).size;
  const counts = standings.flatMap((standing) => {
    const count = claims.filter(
      (c) => standingOf(asTrustLabel(c.trustLabel)) === standing.id
    ).length;
    return count > 0 ? [{ id: standing.id, name: standing.name, count }] : [];
  });
  const updatedAt = event.lastMaterialAt ?? event.updatedAt;
  const material = data.updates.filter((u) => u.material).length;
  return (
    <View className="bg-surface mt-6 flex-row gap-3 rounded-md p-4">
      <Cell label="Reported by">
        <BlocMap blocs={blocs} />
        <Body className="text-[13px] leading-5">
          {plural(origins, "independent source")} in{" "}
          {plural(blocs.length, "bloc")}
        </Body>
      </Cell>
      <Cell label="Claims">
        {counts.map((standing) => (
          <View key={standing.id} className="flex-row gap-1.5">
            <View className="h-5 justify-center">
              <TrustMark label={standingMark[standing.id]} />
            </View>
            <Body className="flex-1 text-[13px] leading-5">
              {standing.count} {standing.name.toLowerCase()}
            </Body>
          </View>
        ))}
      </Cell>
      <Cell label="Updated">
        <Body className="text-[13px] leading-5">
          {sentence(since(updatedAt))}
        </Body>
        <Body className="text-muted text-[13px] leading-5">
          {plural(material, "update")}
        </Body>
      </Cell>
    </View>
  );
};

/** One row per other event, the most confident link kept, oldest first. */
const connections = (data: EventPage) => {
  const own = new Set([data.event.id, ...data.merged.map((m) => m.id)]);
  const linked = new Map(data.linkedEvents.map((e) => [e.id, e]));
  const best = new Map<
    string,
    { link: EventLink; other: EventCardData; outgoing: boolean }
  >();
  for (const link of data.links) {
    const outgoing = own.has(link.fromEventId);
    const other = linked.get(outgoing ? link.toEventId : link.fromEventId);
    const current = other ? best.get(other.id) : undefined;
    if (
      other &&
      (!current ||
        confidenceRank[link.confidence] >
          confidenceRank[current.link.confidence])
    ) {
      best.set(other.id, { link, other, outgoing });
    }
  }
  return [...best.values()].toSorted(
    (a, b) => a.other.timeStart.getTime() - b.other.timeStart.getTime()
  );
};

const TimelineRow = ({
  kicker,
  title,
  current = false,
}: {
  kicker: string;
  title: string;
  current?: boolean;
}) => (
  <View className="flex-row gap-3 py-2.5">
    <View className="items-center pt-1.5">
      <View
        className={
          current ? "bg-foreground size-2.5" : "bg-muted size-2 rounded-full"
        }
      />
    </View>
    <View className="flex-1 gap-0.5">
      <Kicker className={current ? "text-foreground" : undefined}>
        {kicker}
      </Kicker>
      <Serif
        className={
          current
            ? "text-[17px] leading-6 font-semibold"
            : "text-[17px] leading-6"
        }
      >
        {title}
      </Serif>
    </View>
  </View>
);

/** Linked events as a short timeline, this event placed among them; earlier ones on request. */
const Connections = ({ data }: { data: EventPage }) => {
  const [all, setAll] = useState(false);
  const rows = connections(data);
  if (rows.length === 0) {
    return null;
  }
  const shown = all ? rows : rows.slice(-SHOWN_CONNECTIONS);
  const after = shown.findIndex(
    (r) => r.other.timeStart.getTime() > data.event.timeStart.getTime()
  );
  const position = after === -1 ? shown.length : after;
  const here = (
    <TimelineRow
      key="this"
      kicker="This event"
      title={data.event.title}
      current
    />
  );
  return (
    <Section title="How this connects">
      {rows.length > shown.length ? (
        <TextButton
          label={`Show ${plural(rows.length - shown.length, "earlier connection")}`}
          onPress={() => setAll(true)}
        />
      ) : null}
      {shown.flatMap(({ link, other, outgoing }, index) => {
        const phrase =
          linkPhrase[link.type][outgoing ? "outgoing" : "incoming"];
        const row = (
          <LinkRow
            key={other.id}
            href={`/event/${other.id}`}
            label={`${phrase}: ${other.title}`}
          >
            <TimelineRow
              kicker={joinMeta([
                phrase,
                eventTime(other.timeStart, other.timePrecision),
              ])}
              title={other.title}
            />
          </LinkRow>
        );
        return index === position ? [here, row] : [row];
      })}
      {position === shown.length ? here : null}
    </Section>
  );
};

const PeopleAndPlaces = ({ entities }: { entities: EventPage["entities"] }) => {
  const groups = roleOrder.flatMap((role) => {
    const group = [
      ...new Map(
        entities.filter((e) => e.role === role).map((e) => [e.id, e])
      ).values(),
    ];
    return group.length > 0 ? [{ role, group }] : [];
  });
  if (groups.length === 0) {
    return null;
  }
  return (
    <Section title="People and places">
      {groups.map(({ role, group }) => (
        <View key={role} className="pt-3">
          <Kicker>{roleNames[role]}</Kicker>
          <ChipRow>
            {group.map((entity) => (
              <LinkChip
                key={entity.id}
                href={`/entity/${entity.id}`}
                label={entity.name}
              />
            ))}
          </ChipRow>
        </View>
      ))}
    </Section>
  );
};

const History = ({ updates }: { updates: EventPage["updates"] }) => (
  <Section title="History" note="Every change to this record, newest first.">
    <Capped items={updates} shown={SHOWN_UPDATES} noun="changes">
      {(update) => (
        <View key={update.id} className="flex-row gap-3 py-2.5">
          <View
            className={
              update.material
                ? "bg-foreground mt-1.5 size-2 rounded-full"
                : "border-muted mt-1.5 size-2 rounded-full border"
            }
          />
          <View className="flex-1 gap-0.5">
            <Mono>
              {joinMeta([
                dateTime(update.createdAt),
                updateKindNames[update.kind],
              ])}
            </Mono>
            <Body
              className={
                update.material
                  ? "text-[15px] leading-[22px]"
                  : "text-muted text-[15px] leading-[22px]"
              }
            >
              {update.headline}
            </Body>
          </View>
        </View>
      )}
    </Capped>
  </Section>
);

/** Interpretation, kept apart from the record and folded until asked for. */
const Analysis = ({ text }: { text: string }) => (
  <View className="border-foreground bg-surface-secondary mt-12 gap-1 border-l-2 px-5 py-4">
    <View className="flex-row flex-wrap items-baseline justify-between gap-x-3">
      <Serif
        accessibilityRole="header"
        className="text-[22px] leading-7 font-semibold"
      >
        Analysis
      </Serif>
      <LinkRow href="/method" label="How analysis works">
        <Body className="text-muted py-1 text-[13px] leading-5 underline">
          How analysis works
        </Body>
      </LinkRow>
    </View>
    <Body className="text-muted text-[13px] leading-5">{ANALYSIS_NOTE}</Body>
    <View className="mt-3">
      <ReadMore text={text} more="Read the analysis" serif />
    </View>
  </View>
);

/** The broader happening this event is one part of, named above its title. */
const PartOf = ({ data }: { data: EventPage }) => {
  const own = new Set([data.event.id, ...data.merged.map((m) => m.id)]);
  const link = data.links.find(
    (l) => l.type === "part_of" && own.has(l.fromEventId)
  );
  const parent = link
    ? data.linkedEvents.find((e) => e.id === link.toEventId)
    : undefined;
  if (!parent) {
    return null;
  }
  return (
    <LinkRow href={`/event/${parent.id}`} label={`Part of ${parent.title}`}>
      <Body className="text-muted mt-1.5 text-[13px] leading-5">
        Part of{" "}
        <Text className="text-foreground underline">{parent.title}</Text>
      </Body>
    </LinkRow>
  );
};

interface ClaimSplit {
  folds: boolean;
  keyClaims: ClaimRow[];
  detailClaims: ClaimRow[];
}

/**
 * The claims reports led with come first; the rest is detail, folded until asked for. When no
 * claim (or every claim) is central there is nothing to fold and all are shown alike.
 */
const splitClaims = (claims: ClaimRow[]): ClaimSplit => {
  const central = claims.filter((claim) => claim.central);
  const folds = central.length > 0 && central.length < claims.length;
  return {
    folds,
    keyClaims: orderClaims(folds ? central : claims),
    detailClaims: folds
      ? orderClaims(claims.filter((claim) => !claim.central))
      : [],
  };
};

/** Key claims by standing, then the further detail on request; or every claim when none leads. */
const Claims = ({
  split: { folds, keyClaims, detailClaims },
  assertionsOf,
  eventDay,
}: {
  split: ClaimSplit;
  assertionsOf: (claimId: string) => Assertion[];
  eventDay: string;
}) => {
  const [showDetail, setShowDetail] = useState(false);
  return (
    <Section
      title={
        folds
          ? `Key claims · ${keyClaims.length}`
          : `All claims · ${keyClaims.length}`
      }
      note={
        folds
          ? "What the reports lead with, who makes each claim and how far it holds up. Open one for its quotes."
          : "Each claim with who makes it and how far it holds up. Open one for its quotes."
      }
    >
      {keyClaims.length > 0 ? (
        <AllClaims
          claims={keyClaims}
          assertionsOf={assertionsOf}
          eventDay={eventDay}
        />
      ) : (
        <Body className="text-muted text-base leading-6">No claims yet.</Body>
      )}
      {detailClaims.length > 0 && showDetail ? (
        <View className="mt-8">
          <Kicker accessibilityRole="header" className="text-foreground pb-1">
            Further detail · {detailClaims.length}
          </Kicker>
          <Rule />
          <AllClaims
            claims={detailClaims}
            assertionsOf={assertionsOf}
            eventDay={eventDay}
          />
        </View>
      ) : null}
      {detailClaims.length > 0 && !showDetail ? (
        <View className="mt-3">
          <TextButton
            label={`Show ${plural(detailClaims.length, "more claim")}`}
            expanded={false}
            onPress={() => setShowDetail(true)}
          />
        </View>
      ) : null}
    </Section>
  );
};

const EventDetail = ({ data }: { data: EventPage }) => {
  const familyLabel = useFamilyLabel();
  const [legend, setLegend] = useState(false);
  const { event, assertions } = data;
  const { understanding } = event;
  const split = splitClaims(data.claims);
  const claims = [...split.keyClaims, ...split.detailClaims];
  const claimById = new Map(claims.map((claim) => [claim.id, claim]));
  const byClaim = new Map<string, Assertion[]>();
  for (const assertion of assertions) {
    byClaim.set(assertion.claimId, [
      ...(byClaim.get(assertion.claimId) ?? []),
      assertion,
    ]);
  }
  const assertionsOf = (claimId: string) => byClaim.get(claimId) ?? [];
  const pairs = differing(data.relations, claimById);
  const type = event.type.split(".").at(-1);

  return (
    <>
      <Kicker>
        {joinMeta([familyLabel(event.family), type ? sentence(type) : null])}
      </Kicker>
      <PartOf data={data} />
      <Serif
        accessibilityRole="header"
        className="mt-2 text-[28px] leading-9 font-semibold"
      >
        {event.title}
      </Serif>
      <View className="mt-2">
        <MetaLine
          time={eventTimeText(event)}
          background={event.background}
          place={placeOf(event)}
          impact={event.impact}
        />
      </View>
      {event.mergedInto ? (
        <LinkRow
          href={`/event/${event.mergedInto}`}
          label="This event was merged into another; open it"
        >
          <Body className="mt-3 text-sm underline">
            This event was merged into another. Open it →
          </Body>
        </LinkRow>
      ) : null}
      <View className="mt-4">
        <ReadMore text={event.summary} serif />
      </View>

      <AtAGlance data={data} />
      <View className="mt-2">
        <TextButton
          label={legend ? "Hide label meanings" : "What the labels mean"}
          expanded={legend}
          onPress={() => setLegend(!legend)}
        />
        {legend ? <TrustLegend /> : null}
      </View>

      {understanding && understanding.statements.length > 0 ? (
        <Section
          title="What we know"
          note="Tap a statement for the claims it rests on."
        >
          <WhatWeKnow
            statements={understanding.statements}
            claimById={claimById}
          />
        </Section>
      ) : null}

      {claims.some((claim) => claim.quantity) ? (
        <Section
          title="Figures"
          note="What the reports count, and who gives each figure."
        >
          <Figures claims={claims} assertionsOf={assertionsOf} />
        </Section>
      ) : null}

      {pairs.length > 0 ? (
        <Section
          title="Where accounts differ"
          note="Competing accounts side by side, each with who makes it."
        >
          <AccountsDiffer
            pairs={pairs}
            claimById={claimById}
            assertionsOf={assertionsOf}
          />
        </Section>
      ) : null}

      <Section title="Who's reporting" note="Tap a bloc for its articles.">
        <WhoIsReporting reports={data.reports} />
      </Section>

      {understanding && understanding.openQuestions.length > 0 ? (
        <Section title="Open questions">
          {understanding.openQuestions.map((question) => (
            <View key={question} className="flex-row gap-3 py-2">
              <Serif className="text-muted text-[17px] leading-[26px]">?</Serif>
              <Body className="flex-1 text-[17px] leading-[26px]">
                {question}
              </Body>
            </View>
          ))}
        </Section>
      ) : null}

      {understanding?.analysis ? (
        <Analysis text={understanding.analysis} />
      ) : null}

      <Claims
        split={split}
        assertionsOf={assertionsOf}
        eventDay={dayKey(event.timeStart)}
      />

      <Connections data={data} />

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

      <PeopleAndPlaces entities={data.entities} />

      <Markers markers={data.markers} />

      {data.updates.length > 0 ? <History updates={data.updates} /> : null}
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
