import { useState } from "react";
import { Pressable, useWindowDimensions, View } from "react-native";

import { speakersOf } from "@/components/assertion";
import { LinkRow } from "@/components/link-row";
import { TrustBadge, TrustMark, asTrustLabel } from "@/components/trust";
import { Body, Kicker, Mono, Serif } from "@/components/type";
import { dayKey, eventTime, listOf, plural } from "@/lib/format";
import {
  relationPhrase,
  standingOf,
  standings,
  trustLabelNames,
} from "@/lib/labels";
import type { Standing, TrustLabel } from "@/lib/labels";
import type { Assertion, ClaimRow, Relation } from "@/lib/types";

const SHOWN_SPEAKERS = 3;
const SIDE_BY_SIDE_WIDTH = 700;

/** The mark that stands for each standing, echoing the label marks. */
export const standingMark: Record<Standing, TrustLabel> = {
  established: "corroborated",
  disputed: "contested",
  single: "unverified",
  doubtful: "doubtful",
};

const standingName = (id: Standing): string =>
  standings.find((s) => s.id === id)?.name ?? "";

/** "A, B, C and 3 others". */
const speakerList = (speakers: string[]): string =>
  speakers.length > SHOWN_SPEAKERS
    ? `${speakers.slice(0, SHOWN_SPEAKERS).join(", ")} and ${plural(speakers.length - SHOWN_SPEAKERS, "other")}`
    : listOf(speakers);

/** Who makes a claim and who denies it, from its assertions. */
export const Speakers = ({ assertions }: { assertions: Assertion[] }) => {
  const backers = speakersOf(
    assertions.filter((a) => a.stance === "asserts" || a.stance === "supports")
  );
  const deniers = speakersOf(assertions.filter((a) => a.stance === "denies"));
  return (
    <>
      {backers.length > 0 ? (
        <Body className="text-muted text-sm leading-5">
          According to {speakerList(backers)}
        </Body>
      ) : null}
      {deniers.length > 0 ? (
        <Body className="text-sm leading-5">
          Denied by {speakerList(deniers)}
        </Body>
      ) : null}
    </>
  );
};

const claimStanding = (claim: ClaimRow): Standing =>
  standingOf(asTrustLabel(claim.trustLabel));

/** Claims in reading order: by standing, then by how much is said about them. */
export const orderClaims = (claims: ClaimRow[]): ClaimRow[] =>
  standings.flatMap((standing) =>
    claims.filter((claim) => claimStanding(claim) === standing.id)
  );

/** The claim's own date, when it is about another day than the event's. */
const claimDate = (claim: ClaimRow, eventDay?: string): string | null =>
  eventDay && claim.timeStart && dayKey(claim.timeStart) !== eventDay
    ? eventTime(claim.timeStart, claim.timePrecision ?? "day")
    : null;

/** One claim per row: its label, proposition and who makes it; the row opens the claim and its quotes. */
export const ClaimLine = ({
  claim,
  assertions,
  eventDay,
}: {
  claim: ClaimRow;
  assertions?: Assertion[];
  /** The event's day; a claim about another day shows its own date. */
  eventDay?: string;
}) => {
  const label = asTrustLabel(claim.trustLabel);
  const date = claimDate(claim, eventDay);
  return (
    <LinkRow
      href={`/claim/${claim.id}`}
      label={`${label ? trustLabelNames[label] : "Pending"}: ${claim.proposition}${date ? ` (${date})` : ""}`}
    >
      <View className="gap-1.5 py-3">
        <View className="flex-row flex-wrap items-center gap-x-2 gap-y-1">
          <TrustBadge label={label} />
          {date ? <Mono className="text-[11px]">{date}</Mono> : null}
        </View>
        <Body className="text-base leading-6">{claim.proposition}</Body>
        {assertions ? <Speakers assertions={assertions} /> : null}
      </View>
    </LinkRow>
  );
};

/** Every claim, grouped by standing, one row each. */
export const AllClaims = ({
  claims,
  assertionsOf,
  eventDay,
}: {
  claims: ClaimRow[];
  assertionsOf: (claimId: string) => Assertion[];
  eventDay: string;
}) => (
  <>
    {standings.map((standing) => {
      const group = claims.filter(
        (claim) => claimStanding(claim) === standing.id
      );
      return group.length > 0 ? (
        <View key={standing.id} className="pt-4">
          <Kicker accessibilityRole="header">
            {standing.name} · {group.length}
          </Kicker>
          {group.map((claim) => (
            <ClaimLine
              key={claim.id}
              claim={claim}
              assertions={assertionsOf(claim.id)}
              eventDay={eventDay}
            />
          ))}
        </View>
      ) : null;
    })}
  </>
);

/** A statement holds as firmly as its claims together: disputed if any is, established only if all are. */
const statementStanding = (claims: ClaimRow[]): Standing => {
  const cited = claims.map(claimStanding);
  if (cited.includes("disputed")) {
    return "disputed";
  }
  if (cited.length > 0 && cited.every((s) => s === "established")) {
    return "established";
  }
  if (cited.length > 0 && cited.every((s) => s === "doubtful")) {
    return "doubtful";
  }
  return "single";
};

const StandingKey = ({ shown }: { shown: Standing[] }) => (
  <View
    accessible={false}
    importantForAccessibility="no-hide-descendants"
    className="flex-row flex-wrap gap-x-4 gap-y-1 pb-2"
  >
    {standings
      .filter((standing) => shown.includes(standing.id))
      .map((standing) => (
        <View key={standing.id} className="flex-row items-center gap-1.5">
          <TrustMark label={standingMark[standing.id]} />
          <Body className="text-muted text-[13px] leading-5">
            {standing.name}
          </Body>
        </View>
      ))}
  </View>
);

const Known = ({ text, claims }: { text: string; claims: ClaimRow[] }) => {
  const [open, setOpen] = useState(false);
  const standing = statementStanding(claims);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${standingName(standing)}: ${text}`}
        accessibilityHint="Shows the claims this rests on"
        accessibilityState={{ expanded: open }}
        disabled={claims.length === 0}
        onPress={() => setOpen(!open)}
        className="flex-row gap-3 py-2.5 active:opacity-60"
      >
        <View className="h-[26px] justify-center">
          <TrustMark label={standingMark[standing]} size={9} />
        </View>
        <Body className="flex-1 text-[17px] leading-[26px]">{text}</Body>
      </Pressable>
      {open ? (
        <View className="border-border mb-2 ml-6 border-l pl-3">
          {claims.map((claim) => (
            <ClaimLine key={claim.id} claim={claim} />
          ))}
        </View>
      ) : null}
    </View>
  );
};

/** The current understanding as bullets, each led by the standing of the claims it rests on. */
export const WhatWeKnow = ({
  statements,
  claimById,
}: {
  statements: { text: string; claimIds: string[] }[];
  claimById: Map<string, ClaimRow>;
}) => {
  const rows = statements.map((statement) => ({
    text: statement.text,
    claims: statement.claimIds.flatMap((id) => {
      const claim = claimById.get(id);
      return claim ? [claim] : [];
    }),
  }));
  return (
    <>
      <StandingKey shown={rows.map((row) => statementStanding(row.claims))} />
      {rows.map((row) => (
        <Known key={row.text} text={row.text} claims={row.claims} />
      ))}
    </>
  );
};

const Side = ({
  claim,
  assertions,
}: {
  claim: ClaimRow;
  assertions: Assertion[];
}) => (
  <View className="border-border bg-surface flex-1 rounded-md border p-4">
    <LinkRow href={`/claim/${claim.id}`} label={`Claim: ${claim.proposition}`}>
      <View className="gap-2">
        <TrustBadge label={claim.trustLabel} />
        <Serif className="text-[17px] leading-6">{claim.proposition}</Serif>
        <Speakers assertions={assertions} />
      </View>
    </LinkRow>
  </View>
);

const pairKey = (relation: Relation) =>
  [relation.claimId, relation.otherClaimId].toSorted().join("|");

/** Competing and contradicting claims within the event, each pair once. */
export const differing = (
  relations: Relation[],
  claimById: Map<string, ClaimRow>
): Relation[] => [
  ...new Map(
    relations
      .filter(
        (r) =>
          (r.kind === "competes" || r.kind === "contradicts") &&
          claimById.has(r.claimId) &&
          claimById.has(r.otherClaimId)
      )
      .map((r): [string, Relation] => [pairKey(r), r])
  ).values(),
];

/** Each pair of conflicting accounts side by side, with who asserts each. Neither is resolved away. */
export const AccountsDiffer = ({
  pairs,
  claimById,
  assertionsOf,
}: {
  pairs: Relation[];
  claimById: Map<string, ClaimRow>;
  assertionsOf: (claimId: string) => Assertion[];
}) => {
  const { width } = useWindowDimensions();
  const sideBySide = width >= SIDE_BY_SIDE_WIDTH;
  return (
    <View className="gap-6 pt-2">
      {pairs.map((relation) => {
        const first = claimById.get(relation.claimId);
        const second = claimById.get(relation.otherClaimId);
        if (!first || !second) {
          return null;
        }
        return (
          <View
            key={pairKey(relation)}
            className={sideBySide ? "flex-row gap-3" : "gap-2"}
          >
            <Side claim={first} assertions={assertionsOf(first.id)} />
            <Body
              className="text-muted self-center text-[13px] italic"
              accessibilityLabel={relationPhrase[relation.kind].outgoing}
            >
              {relation.kind === "contradicts" ? "contradicted by" : "versus"}
            </Body>
            <Side claim={second} assertions={assertionsOf(second.id)} />
          </View>
        );
      })}
    </View>
  );
};
