import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { formatAgo, formatDay } from "@world-ledger/reader/format";
import { standingMeanings, standingNames } from "@world-ledger/reader/standing";
import type { WhyView } from "@world-ledger/reader/views/why";

import { orpc } from "@/utils/orpc";

import { useNow } from "../data/now";
import { Row, Rows } from "../detail";
import { StandingGlyph } from "../marks";
import { SheetFrame } from "../sheets/sheet";
import { SkeletonLines } from "../states";
import { closeWhy, useOpenWhy } from "./open";

// "Why this label" (UI milestone 6, DESIGN.md §3): one tap from a claim's standing, the rule that
// gave it, what the editor judged and wrote, and what the claim stood at before.

const Section = ({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) => (
  <section className="mt-8 first:mt-0">
    <h3 className="rd-label text-rd-ink mb-3">{title}</h3>
    {children}
  </section>
);

const Judged = ({ why }: { why: WhyView }) => {
  const now = useNow();
  const { judged } = why;
  if (!judged) {
    return (
      <p className="rd-body text-rd-ink-2">
        The editor has not judged this claim yet. Until it does, the claim shows
        as not yet corroborated.
      </p>
    );
  }
  return (
    <>
      <Section title="The rule">
        <p className="rd-body text-rd-ink">{judged.reason}</p>
      </Section>
      <Section title="In the editor’s words">
        <p className="rd-body text-rd-ink-2">{judged.rationale}</p>
      </Section>
      {judged.dimensions.length > 0 && (
        <Section title="What the editor judged">
          <Rows>
            {judged.dimensions.map((d) => (
              <Row
                key={d.key}
                wide
                lead={<span className="rd-label">{d.name}</span>}
              >
                <p className="rd-callout text-rd-ink">{d.value}</p>
              </Row>
            ))}
          </Rows>
        </Section>
      )}
      {judged.incentives.length > 0 && (
        <Section title="Who gains">
          <Rows>
            {judged.incentives.map((i) => (
              <Row
                key={i.party}
                wide
                lead={<span className="rd-label">{i.party}</span>}
              >
                <p className="rd-callout text-rd-ink first-letter:uppercase">
                  {i.gains}
                </p>
              </Row>
            ))}
          </Rows>
        </Section>
      )}
      <p className="rd-footnote text-rd-ink-3 mt-8">
        Judged {formatAgo(judged.at, now)}, under rules{" "}
        {judged.rulesVersion.replace("rules-", "")}.
        {why.earlier.length > 0 &&
          ` Before that: ${why.earlier
            .map(
              (e) =>
                `${standingNames[e.standing].toLowerCase()} (${formatDay(e.at)})`
            )
            .join(", ")}.`}{" "}
        <Link
          to="/method"
          onClick={closeWhy}
          className="rd-focus text-rd-accent rounded hover:underline"
        >
          How verification works
        </Link>
      </p>
    </>
  );
};

const WhyBody = ({ why, failed }: { why?: WhyView; failed: boolean }) => {
  if (why) {
    return (
      <>
        <p className="rd-callout text-rd-ink-2 border-rd-hair mb-8 border-l-2 pl-4">
          {why.proposition}
        </p>
        <Judged why={why} />
      </>
    );
  }
  return failed ? (
    <p className="rd-body text-rd-ink-2">
      This claim could not be loaded. It may have been removed.
    </p>
  ) : (
    <SkeletonLines lines={6} className="rd-body" />
  );
};

const WhySheet = ({ claimId }: { claimId: string }) => {
  const query = useQuery(
    orpc.reader.why.queryOptions({ input: { id: claimId } })
  );
  const why = query.data;
  return (
    <SheetFrame
      eyebrow="Why this label"
      title={
        why ? (
          <span className="inline-flex items-center gap-2.5">
            <StandingGlyph standing={why.standing} size={14} labelled={false} />
            {standingNames[why.standing]}
          </span>
        ) : (
          "Why this label"
        )
      }
      note={why ? standingMeanings[why.standing] : undefined}
      onClose={closeWhy}
    >
      <WhyBody why={why} failed={query.isError} />
    </SheetFrame>
  );
};

/** The one "why this label" sheet, drawn by the shell when a claim's standing is tapped. */
export const WhySheetHost = () => {
  const claimId = useOpenWhy();
  return claimId ? <WhySheet key={claimId} claimId={claimId} /> : null;
};
