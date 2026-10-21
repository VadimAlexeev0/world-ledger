import { plural } from "@world-ledger/reader/format";
import { useState } from "react";

import { Ago } from "../ago";
import { useConsoleView, useSetLive } from "../data/console";
import type { ConsoleData } from "../data/console";
import { SkeletonLines, ViewState } from "../states";
import { useVisit } from "../trail";
import {
  AuditPanel,
  COST_PER_STORY,
  PILL,
  ProposalRows,
} from "./console-audit";
import {
  CorrectionRows,
  CostTable,
  MarkerRows,
  SourceRows,
} from "./console-parts";
import { ReadNowPanel } from "./console-read-now";

// The owner's console (AGENT-LOOP-PLAN.md §3.12, UI milestone 7): the switch for unattended spend,
// what the models cost, the sources, the corrections made and what the agents flagged.

/** On, with since when, or off; turning it on asks once more, since it starts spending. */
const LiveSwitch = ({ live }: { live: ConsoleData["live"] }) => {
  const setLive = useSetLive();
  const [asking, setAsking] = useState(false);
  if (live.on) {
    return (
      <div className="flex flex-wrap items-center gap-4">
        <p className="rd-body text-rd-ink">
          On
          {live.since ? (
            <>
              {" "}
              since <Ago at={live.since} />
            </>
          ) : null}
          . Readers start on each document captured, within the day’s budget.
        </p>
        <button
          type="button"
          disabled={setLive.isPending}
          onClick={() => setLive.mutate({ on: false })}
          className={`${PILL} bg-rd-tile hover:bg-rd-tile-hover`}
        >
          Turn off
        </button>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <p className="rd-body text-rd-ink">
        Off. Documents are captured, and nothing is read until it is on.
      </p>
      {asking ? (
        <div className="bg-rd-tile rounded-2xl p-5">
          <p className="rd-callout text-rd-ink">
            Turned on, readers start on documents captured from now on, and the
            editors follow, within the day’s budget. Turn it on?
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              disabled={setLive.isPending}
              onClick={() => setLive.mutate({ on: true })}
              className={`${PILL} bg-rd-ink text-rd-bg`}
            >
              Turn on
            </button>
            <button
              type="button"
              onClick={() => setAsking(false)}
              className={`${PILL} bg-rd-bg`}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAsking(true)}
          className={`${PILL} bg-rd-tile hover:bg-rd-tile-hover`}
        >
          Turn on…
        </button>
      )}
    </div>
  );
};

const ConsoleBody = ({ view }: { view: ConsoleData }) => (
  <div className="mt-14">
    <section className="rd-part">
      <div className="rd-part-label">
        <h2 className="rd-title-3">Live processing</h2>
      </div>
      <div className="rd-part-body">
        <LiveSwitch live={view.live} />
      </div>
    </section>
    {!view.live.on && (
      <section className="rd-part">
        <div className="rd-part-label">
          <h2 className="rd-title-3">Read now</h2>
          <p className="rd-footnote text-rd-ink-3 mt-2">
            While processing is off
          </p>
        </div>
        <div className="rd-part-body">
          <ReadNowPanel readNow={view.readNow} />
        </div>
      </section>
    )}
    <section className="rd-part">
      <div className="rd-part-label">
        <h2 className="rd-title-3">Cost and models</h2>
        <p className="rd-footnote text-rd-ink-3 mt-2">Last seven days</p>
      </div>
      <div className="rd-part-body">
        <CostTable rows={view.cost} />
      </div>
    </section>
    <section className="rd-part">
      <div className="rd-part-label">
        <h2 className="rd-title-3">Proposals</h2>
        <p className="rd-footnote text-rd-ink-3 mt-2">
          The auditor’s changes that wait for you
        </p>
      </div>
      <div className="rd-part-body">
        <ProposalRows proposals={view.proposals} />
      </div>
    </section>
    <section className="rd-part">
      <div className="rd-part-label">
        <h2 className="rd-title-3">Audits</h2>
        <p className="rd-footnote text-rd-ink-3 mt-2">
          On tier 1, {COST_PER_STORY}
        </p>
      </div>
      <div className="rd-part-body">
        <AuditPanel audit={view.audit} />
      </div>
    </section>
    <section className="rd-part">
      <div className="rd-part-label">
        <h2 className="rd-title-3">Corrections</h2>
        <p className="rd-footnote text-rd-ink-3 mt-2">Newest first</p>
      </div>
      <div className="rd-part-body">
        <CorrectionRows corrections={view.corrections} />
      </div>
    </section>
    <section className="rd-part">
      <div className="rd-part-label">
        <h2 className="rd-title-3">Flagged for a look</h2>
        <p className="rd-footnote text-rd-ink-3 mt-2">
          Open, most urgent first
        </p>
      </div>
      <div className="rd-part-body">
        <MarkerRows markers={view.markers} />
      </div>
    </section>
    <section className="rd-part">
      <div className="rd-part-label">
        <h2 className="rd-title-3">Sources</h2>
        <p className="rd-footnote text-rd-ink-3 mt-2">
          {plural(view.sources.length, "source", "sources")}; found and read in
          seven days
        </p>
      </div>
      <div className="rd-part-body">
        <SourceRows sources={view.sources} />
      </div>
    </section>
  </div>
);

/** The console, for the owner; anyone else is refused by the server and told so. */
export const ConsolePage = () => {
  useVisit("/console", "Console");
  const query = useConsoleView();
  return (
    <div className="rd-page pb-24">
      <h1 className="rd-display tablet:pt-10 pt-6">Console</h1>
      <ViewState
        query={query}
        what="console"
        skeleton={<SkeletonLines lines={6} className="rd-body mt-14" />}
        notFound={{
          title: "Not found",
          sentence: "There is no page here.",
        }}
      >
        {(view) => <ConsoleBody view={view} />}
      </ViewState>
    </div>
  );
};
