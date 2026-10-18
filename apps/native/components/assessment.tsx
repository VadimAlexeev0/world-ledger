import { View } from "react-native";

import { TrustBadge } from "@/components/trust";
import { Body, Mono, Rule, Section } from "@/components/type";
import { dateTime, humanize, sentence } from "@/lib/format";
import type { Assessment } from "@/lib/types";

const dimensionOrder = [
  "self_attested",
  "independent_corroboration",
  "evidence_proximity",
  "incentive_alignment",
  "contestation",
  "specificity",
  "plausibility",
  "provenance_health",
  "contradicted_against_interest",
] as const;

interface Incentive {
  party: string;
  interest: string;
  alignment: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isIncentive = (value: unknown): value is Incentive =>
  isRecord(value) &&
  typeof value.party === "string" &&
  typeof value.interest === "string" &&
  typeof value.alignment === "string";

const dimensionValue = (value: unknown): string | null => {
  if (typeof value === "string") {
    return humanize(value);
  }
  if (typeof value === "boolean") {
    return value ? "yes" : "no";
  }
  return null;
};

export const AssessmentView = ({ assessment }: { assessment: Assessment }) => {
  const dimensions = isRecord(assessment.dimensions)
    ? assessment.dimensions
    : {};
  const incentives = Array.isArray(assessment.incentives)
    ? assessment.incentives.filter(isIncentive)
    : [];
  const rows = dimensionOrder.flatMap((key) => {
    const value = dimensionValue(dimensions[key]);
    return value ? [{ key, value }] : [];
  });

  return (
    <View className="gap-4 pt-3">
      <View className="flex-row items-center gap-3">
        <TrustBadge label={assessment.label} />
        <Mono>{dateTime(assessment.createdAt)}</Mono>
      </View>
      {rows.length > 0 ? (
        <View>
          {rows.map((row) => (
            <View key={row.key}>
              <View className="flex-row justify-between gap-4 py-2">
                <Body className="text-muted flex-1 text-sm leading-5">
                  {sentence(row.key)}
                </Body>
                <Body className="text-sm leading-5 font-semibold">
                  {row.value}
                </Body>
              </View>
              <Rule />
            </View>
          ))}
        </View>
      ) : null}
      {incentives.map((incentive) => (
        <View key={incentive.party} className="gap-1">
          <Body className="text-sm leading-5 font-semibold">
            {incentive.party} · {humanize(incentive.alignment)}
          </Body>
          <Body className="text-sm leading-5">{incentive.interest}</Body>
        </View>
      ))}
      <Body>{assessment.rationale}</Body>
    </View>
  );
};

/** Append-only assessments: the latest in full, earlier ones as a trail of label changes. */
export const AssessmentHistory = ({
  assessments,
}: {
  assessments: Assessment[];
}) => {
  // The API returns them latest first.
  const [latest, ...rest] = assessments;
  const earlier = rest.filter(
    (assessment, index) => assessment.label !== rest[index + 1]?.label
  );
  if (!latest) {
    return null;
  }
  return (
    <>
      <Section
        title="Assessment"
        note="The judgement the label rules were applied to, and each party's interest."
      >
        <AssessmentView assessment={latest} />
      </Section>
      {earlier.length > 0 ? (
        <Section title="Earlier assessments">
          {earlier.map((assessment) => (
            <View key={assessment.id} className="gap-2 py-3">
              <View className="flex-row items-center gap-3">
                <TrustBadge label={assessment.label} />
                <Mono>{dateTime(assessment.createdAt)}</Mono>
              </View>
              <Body className="text-sm leading-5">{assessment.rationale}</Body>
            </View>
          ))}
        </Section>
      ) : null}
    </>
  );
};
