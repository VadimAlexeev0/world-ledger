import { View } from "react-native";

import { Speakers } from "@/components/claim-list";
import { LinkRow } from "@/components/link-row";
import { TrustMark, asTrustLabel, useTrustColor } from "@/components/trust";
import { Body, Kicker, Mono, Rule, Serif } from "@/components/type";
import { dayKey, eventTime, formatQuantity } from "@/lib/format";
import { trustLabelNames } from "@/lib/labels";
import type { Assertion, ClaimQuantity, ClaimRow } from "@/lib/types";

interface Counted {
  claim: ClaimRow;
  quantity: ClaimQuantity;
}

const dayOf = ({ claim }: Counted) =>
  claim.timeStart ? dayKey(claim.timeStart) : null;

/** The figures in one measure, in time order; differing figures for one day are rival accounts. */
const groupFigures = (claims: ClaimRow[]) => {
  const groups = new Map<string, Counted[]>();
  for (const claim of claims) {
    if (claim.quantity) {
      const key = claim.quantity.measure.trim().toLowerCase();
      const group = groups.get(key) ?? [];
      group.push({ claim, quantity: claim.quantity });
      groups.set(key, group);
    }
  }
  return [...groups.entries()].map(([measure, list]) => {
    const sorted = list.toSorted(
      (a, b) =>
        (a.claim.timeStart?.getTime() ?? 0) -
        (b.claim.timeStart?.getTime() ?? 0)
    );
    const days = new Set(sorted.map(dayOf));
    const differ = sorted.some((a, index) =>
      sorted
        .slice(index + 1)
        .some(
          (b) =>
            dayOf(a) === dayOf(b) &&
            formatQuantity(a.quantity) !== formatQuantity(b.quantity)
        )
    );
    return { measure, figures: sorted, dated: days.size > 1, differ };
  });
};

/** One figure with its label's mark and who gives it; the row opens the claim and its quotes. */
const Figure = ({
  figure: { claim, quantity },
  measure,
  dated,
  assertions,
}: {
  figure: Counted;
  measure: string;
  dated: boolean;
  assertions: Assertion[];
}) => {
  const label = asTrustLabel(claim.trustLabel);
  const amount = formatQuantity(quantity);
  const date =
    dated && claim.timeStart
      ? eventTime(claim.timeStart, claim.timePrecision ?? "day")
      : null;
  return (
    <LinkRow
      href={`/claim/${claim.id}`}
      label={`${amount} ${measure}${date ? `, ${date}` : ""}. ${label ? trustLabelNames[label] : "Pending"}`}
    >
      <View className="gap-0.5 py-1.5">
        <View className="flex-row flex-wrap items-center gap-x-2">
          {label ? <TrustMark label={label} /> : null}
          <Serif className="text-[19px] leading-[26px]">{amount}</Serif>
          {date ? <Mono className="text-[11px]">{date}</Mono> : null}
        </View>
        <Speakers assertions={assertions} />
      </View>
    </LinkRow>
  );
};

/** What the reports count, and who gives each figure: successive figures in order, rival ones flagged. */
export const Figures = ({
  claims,
  assertionsOf,
}: {
  claims: ClaimRow[];
  assertionsOf: (claimId: string) => Assertion[];
}) => {
  const contested = useTrustColor("contested");
  const groups = groupFigures(claims);
  if (groups.length === 0) {
    return null;
  }
  return (
    <View>
      {groups.map(({ measure, figures, dated, differ }, index) => (
        <View key={measure}>
          {index > 0 ? <Rule /> : null}
          <View className="gap-1 py-3">
            <View className="flex-row flex-wrap items-center gap-x-3">
              <Kicker accessibilityRole="header">{measure}</Kicker>
              {differ ? (
                <Body
                  className="text-[13px] leading-5"
                  style={{ color: contested }}
                >
                  Accounts differ
                </Body>
              ) : null}
            </View>
            {figures.map((figure) => (
              <Figure
                key={figure.claim.id}
                figure={figure}
                measure={measure}
                dated={dated}
                assertions={assertionsOf(figure.claim.id)}
              />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
};
