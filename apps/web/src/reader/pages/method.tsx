import { useQuery } from "@tanstack/react-query";
import { plural } from "@world-ledger/reader/format";
import { standingMeanings, standingNames } from "@world-ledger/reader/standing";
import type { MethodView } from "@world-ledger/reader/views/method";
import { blocName } from "@world-ledger/reader/vocabulary";

import { orpc } from "@/utils/orpc";

import { Row, Rows } from "../detail";
import { Part } from "../fold";
import { StandingGlyph } from "../marks";
import { RefLink } from "../peek/ref-link";
import { SkeletonLines, ViewState } from "../states";
import { useVisit } from "../trail";
import { openWhy } from "../why/open";

// How verification works (UI milestone 6, DESIGN.md §6 Method): the standings with the ledger's
// own numbers and a recent claim of each, what the editor judges, the rules that turn its answers
// into a standing, blocs, and what a track record means.

const LINK = "rd-focus rounded hover:underline";

const JUDGED: { name: string; says: string }[] = [
  {
    name: "Kind of claim",
    says: "Whether the claim is about the world, or that a party itself said or did something.",
  },
  {
    name: "Independent support",
    says: "Whether sources that did not copy one another back it, and whether they sit in one bloc or in several.",
  },
  {
    name: "Evidence",
    says: "How close the source is to what happened: the record or act itself, a witness, an official account, or second-hand.",
  },
  {
    name: "The speaker’s interest",
    says: "Whether the party saying it gains by it, loses by it, or neither.",
  },
  {
    name: "Dispute",
    says: "Whether credible accounts conflict, and how much.",
  },
  {
    name: "Specificity and plausibility",
    says: "How precise the claim is, and how likely on what is already known.",
  },
  {
    name: "Chain of sources",
    says: "Whether the claim can be traced from its speaker to the outlet. Code checks this; the editor does not.",
  },
];

const RULES: string[] = [
  "A claim whose chain of sources is broken is not yet corroborated, whatever else is true of it.",
  "It is doubtful when its speaker gains by it, it is implausible and nothing across blocs supports it; or when a party with reason to agree contradicts it.",
  "It is disputed when credible accounts materially conflict.",
  "It is established when independent sources in more than one bloc support it, or when a party placed to know admits it against its own interest.",
  "It is within one bloc when independent sources support it but all of them sit in one bloc.",
  "Otherwise it is not yet corroborated: one origin so far.",
];

const Standings = ({ view }: { view: MethodView }) => (
  <Rows>
    {view.standings.map((s) => (
      <Row
        key={s.standing}
        wide
        lead={
          <span className="rd-label inline-flex items-center gap-1.5">
            <StandingGlyph standing={s.standing} size={10} labelled={false} />
            {standingNames[s.standing]}
          </span>
        }
      >
        <p className="rd-callout text-rd-ink">{standingMeanings[s.standing]}</p>
        <p className="rd-footnote text-rd-ink-3 rd-num mt-1">
          {plural(s.claims, "claim", "claims")} in the ledger
        </p>
        {s.example && (
          <div className="bg-rd-tile mt-3 rounded-2xl p-4">
            <RefLink
              target={{
                type: "claim",
                id: s.example.claimId,
                storyId: s.example.storyId,
                eventId: s.example.eventId,
              }}
              plain
              className={`rd-callout text-rd-ink ${LINK}`}
            >
              {s.example.proposition}
            </RefLink>
            <button
              type="button"
              onClick={() => openWhy(s.example?.claimId ?? "")}
              className="rd-footnote rd-focus text-rd-accent mt-2 block rounded hover:underline"
            >
              Why this label
            </button>
          </div>
        )}
      </Row>
    ))}
  </Rows>
);

const MethodBody = ({ view }: { view: MethodView }) => (
  <div className="mt-14">
    <Part label="The five standings" note="A recent claim of each">
      <Standings view={view} />
    </Part>
    <Part
      label="What the editor judges"
      note="The same questions of every claim"
    >
      <Rows>
        {JUDGED.map((j) => (
          <Row
            key={j.name}
            wide
            lead={<span className="rd-label">{j.name}</span>}
          >
            <p className="rd-callout text-rd-ink">{j.says}</p>
          </Row>
        ))}
      </Rows>
    </Part>
    <Part
      label="From answers to a standing"
      note={`Fixed rules, applied in order (${view.rulesVersion})`}
    >
      <ol className="rd-body text-rd-ink list-decimal space-y-3 pl-5">
        {RULES.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ol>
      <p className="rd-body text-rd-ink-2 mt-6">
        That a party said or did something counts as established only through
        independent reporters who carried it. A party’s own statement is the
        best evidence that it was made, and no evidence that it is true.
      </p>
    </Part>
    <Part label="Blocs" note="Where the sources sit">
      <p className="rd-body text-rd-ink-2">
        Each source belongs to a bloc: outlets that answer to the same state or
        camp. Agreement inside one bloc is shown as such, because one camp
        repeating itself is not independent support.
      </p>
      {view.blocs.length > 0 && (
        <ul className="rd-callout text-rd-ink rd-num mt-6 flex flex-wrap gap-x-6 gap-y-2">
          {view.blocs.map((b) => (
            <li key={b.bloc}>
              {blocName(b.bloc)}{" "}
              <span className="text-rd-ink-3">
                {plural(b.sources, "source", "sources")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Part>
    <Part label="Track records">
      <p className="rd-body text-rd-ink-2">
        A person’s or an organisation’s track record counts the claims it made
        by how they stand now. It says how independent reporting has treated
        those claims, not whether the speaker is truthful: a claim not yet
        corroborated may simply be new.
      </p>
    </Part>
  </div>
);

/** How verification works, for any reader. */
export const MethodPage = () => {
  useVisit("/method", "How verification works");
  const query = useQuery(orpc.reader.method.queryOptions());
  return (
    <div className="rd-page pb-24">
      <h1 className="rd-display tablet:pt-10 pt-6">How verification works</h1>
      <p className="rd-lede text-rd-ink-2 mt-6 max-w-[42rem] text-pretty">
        Every claim carries a standing: how far the record lets us trust it. An
        editor answers the same questions of each claim, and fixed rules, not
        the editor, turn the answers into its standing.
      </p>
      <ViewState
        query={query}
        what="method"
        skeleton={<SkeletonLines lines={6} className="rd-body mt-14" />}
        notFound={{ title: "Not found", sentence: "There is no page here." }}
      >
        {(view) => <MethodBody view={view} />}
      </ViewState>
    </div>
  );
};
