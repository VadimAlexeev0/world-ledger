import { useQuery } from "@tanstack/react-query";
import { plural } from "@world-ledger/views/format";
import {
  JUDGED,
  METHOD_BLOCS,
  METHOD_INTRO,
  METHOD_PARTY_NOTE,
  METHOD_TRACK_RECORDS,
  RULES,
} from "@world-ledger/views/method-copy";
import { standingMeanings, standingNames } from "@world-ledger/views/standing";
import type { MethodView } from "@world-ledger/views/views/method";
import { blocName } from "@world-ledger/views/vocabulary";

import { orpc } from "@/utils/orpc";

import { Row, Rows } from "../detail";
import { Part } from "../fold";
import { StandingGlyph } from "../marks";
import { RefLink } from "../peek/ref-link";
import { SkeletonLines, ViewState } from "../states";
import { useVisit } from "../trail";
import { openWhy } from "../why/open";

// How verification works (UI milestone 6, design.md §6 Method): the standings with the ledger's
// own numbers and a recent claim of each, what the editor judges, the rules that turn its answers
// into a standing, blocs, and what a track record means.

const LINK = "rd-focus rounded hover:underline";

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
    <Part label="The standings" note="A recent claim of each">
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
      <p className="rd-body text-rd-ink-2 mt-6">{METHOD_PARTY_NOTE}</p>
    </Part>
    <Part label="Blocs" note="Where the sources sit">
      <p className="rd-body text-rd-ink-2">{METHOD_BLOCS}</p>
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
      <p className="rd-body text-rd-ink-2">{METHOD_TRACK_RECORDS}</p>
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
        {METHOD_INTRO}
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
