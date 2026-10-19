import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { BlocMap } from "@/components/coverage";
import { Page, PageHeader } from "@/components/page";
import { StandingMark, TrustBadge } from "@/components/trust-badge";
import { countryName, languageName } from "@/lib/format";
import {
  PENDING_MEANING,
  SELF_ATTESTED_NOTE,
  blocName,
  blocOrder,
  sortBlocs,
  sourceKindNames,
  standingNotes,
  standings,
  trustLabelMeanings,
  trustLabelNames,
  trustLabelOrder,
} from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-t pt-6">
    <h2 className="font-display mb-3 text-xl font-semibold">{title}</h2>
    <div className="space-y-3 text-[15px] leading-relaxed text-pretty">
      {children}
    </div>
  </section>
);

/** Every outlet read, by bloc, with its kind, country and language. */
const Sources = () => {
  const { data } = useQuery(orpc.ledger.sources.queryOptions());
  if (!data) {
    return null;
  }
  return (
    <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
      {sortBlocs(data.map((s) => s.bloc)).map((bloc) => (
        <div key={bloc}>
          <h3 className="smallcaps text-muted-foreground mb-1.5 text-[10px]">
            {blocName(bloc)}
          </h3>
          <ul className="space-y-1">
            {data
              .filter((s) => s.bloc === bloc)
              .map((s) => (
                <li key={s.id} className="text-sm leading-snug">
                  <a
                    href={s.homepage}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-medium underline-offset-2 hover:underline"
                  >
                    {s.name}
                  </a>{" "}
                  <span className="text-muted-foreground text-xs">
                    {[
                      sourceKindNames[s.kind],
                      countryName(s.country),
                      s.language === "en" ? null : languageName(s.language),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </li>
              ))}
          </ul>
        </div>
      ))}
    </div>
  );
};

const MethodPage = () => (
  <Page width="narrow">
    <PageHeader
      kicker="Method"
      title="How to read World Ledger"
      meta={
        <p className="font-display text-muted-foreground text-lg leading-relaxed">
          A record of what the world&apos;s outlets report, who says what, and
          how far each claim holds up, so you can weigh it yourself.
        </p>
      }
    />
    <div className="space-y-8">
      <Part title="Events, claims and quotes">
        <p>
          World Ledger reads outlets across the world&apos;s rival blocs, state
          media from every bloc included, and what governments and international
          bodies say in their own words. It records what they report as{" "}
          <strong>claims</strong>, each attributed to whoever made it, and
          gathers the claims about one happening into an <strong>event</strong>.
          Nothing is stated as fact on World Ledger&apos;s own authority.
        </p>
        <p>
          Every claim carries the <strong>verbatim quotes</strong> it rests on,
          in the original language with an English translation, checked by code
          against the source text, and a link to the original article. Each
          quote shows who said it and through whom: the speaker, any
          intermediary, then the outlet that carried it.
        </p>
      </Part>

      <Part title="Trust labels">
        <p>
          Fixed rules derive each claim&apos;s label from its evidence: how many
          independent sources back it and from which blocs, how close they are
          to what happened, and whether a party able to know disputes it. A
          label is never a score, and how often a claim is repeated does not
          count.
        </p>
        <dl className="divide-y border-y">
          {trustLabelOrder.map((label) => (
            <div
              key={label}
              className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4"
            >
              <dt>
                <TrustBadge label={label} />
              </dt>
              <dd className="text-sm">{trustLabelMeanings[label]}</dd>
            </div>
          ))}
          <div className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4">
            <dt>
              <TrustBadge label={null} />
            </dt>
            <dd className="text-sm">{PENDING_MEANING}</dd>
          </div>
        </dl>
        <p className="text-muted-foreground text-sm">{SELF_ATTESTED_NOTE}</p>
        <p>
          An event groups its claims by <strong>standing</strong>, and marks
          each statement of what we know by the standing of the claims it cites:
          disputed if any of them is, established only if all are.
        </p>
        <dl className="divide-y border-y">
          {standings.map((standing) => (
            <div
              key={standing.id}
              className="grid gap-1 py-3 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-4"
            >
              <dt className="inline-flex items-center gap-1.5 text-sm font-medium">
                <StandingMark standing={standing.id} />
                {standing.name}
              </dt>
              <dd className="text-sm">
                {standingNotes[standing.id]}{" "}
                <span className="text-muted-foreground">
                  {standing.labels
                    .map((label) =>
                      label ? trustLabelNames[label] : "not yet assessed"
                    )
                    .join(", ")}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      </Part>

      <Part title="Blocs and independent sources">
        <p>
          Outlets that share an owner or a state count once, and so do a
          state&apos;s ministries and its media: together they are one{" "}
          <strong>independent source</strong>. Each outlet belongs to a{" "}
          <strong>bloc</strong>, a coarse geopolitical camp. Agreement across
          rival blocs counts for more than agreement within one, because rivals
          have no shared interest in telling the same story.
        </p>
        <p>
          The strip of squares on every story shows which blocs have reported
          it, always in the same order. An empty square means no outlet from
          that bloc has reported it yet; who stays silent is information too.
        </p>
        <figure className="bg-muted/40 border p-3">
          <BlocMap blocs={["west", "gulf", "turkey"]} />
          <figcaption className="text-muted-foreground mt-2 text-xs">
            {blocOrder.map(blocName).join(" · ")}. Here: West, Gulf and Turkey
            have reported; the rest have not.
          </figcaption>
        </figure>
      </Part>

      <Part title="Sources read">
        <p>
          Outlets with their own reporting and full articles, from every bloc,
          state media included. Each is labelled with its kind; none carries a
          credibility score.
        </p>
        <Sources />
      </Part>

      <Part title="Where accounts differ">
        <p>
          When claims compete or contradict each other, both are kept and shown
          side by side with who makes each. The ledger never resolves a dispute
          away; the labels say how far each side is supported.
        </p>
      </Part>

      <Part title="Analysis">
        <p>
          Some events carry a short <strong>analysis</strong>: World
          Ledger&apos;s realist reading of what the event means for the
          parties&apos; power and security. It treats every party&apos;s
          statements as evidence from an interested actor, Western and official
          sources included, and weighs a statement against interest above a
          self-serving one. The analysis is interpretation, kept apart from the
          record: it never changes a claim or its label.
        </p>
      </Part>

      <Part title="What appears in the stream">
        <p>
          The stream shows what changes understanding: new events, new
          developments, competing accounts and label changes. Repeat coverage of
          what an event already holds strengthens its sources quietly instead of
          filling the stream. Top stories rank the last day&apos;s events by
          impact and by how widely they are reported.
        </p>
        <p>
          Earlier happenings that reports recall fill in the record without
          entering the stream, and are marked &ldquo;From later reports&rdquo;.
          Happenings reported as planned, such as an election date, wait under
          Coming up until news arrives that they have begun.
        </p>
        <p>
          When the system is unsure, for example that two events may be the same
          happening or that a high-impact claim rests on one source, the page
          says so.
        </p>
      </Part>
    </div>
  </Page>
);

export const Route = createFileRoute("/_auth/method")({
  component: MethodPage,
});
