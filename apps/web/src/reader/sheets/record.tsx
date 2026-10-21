import { plural } from "@world-ledger/reader/format";
import {
  standingMeanings,
  standingNames,
  standings,
} from "@world-ledger/reader/standing";
import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { Row, Rows } from "../detail";
import { StandingGlyph } from "../marks";
import { RefLink } from "../peek/ref-link";
import { NAME_LINK } from "./parts";
import type { Detail } from "./parts";

/**
 * The track record in full: each count with the newest claims behind it, and what the counts do
 * and don't mean (AGENT-LOOP-PLAN.md §3.4).
 */
export const recordDetail = (block: BlockOf<"record">): Detail => {
  const { record } = block;
  return {
    title: `${block.name}’s track record`,
    note: `${plural(record.total, "claim", "claims")} ${block.name} made, by how they stand now`,
    keyed: false,
    body: (
      <>
        <Rows>
          {standings
            .filter((s) => record.counts[s] > 0)
            .map((s) => (
              <Row
                key={s}
                lead={
                  <>
                    <div className="rd-figure text-rd-ink text-figure-s">
                      {record.counts[s]}
                    </div>
                    <div className="rd-footnote text-rd-ink-3 mt-1 inline-flex items-center gap-1.5">
                      <StandingGlyph standing={s} size={8} labelled={false} />
                      {standingNames[s]}
                    </div>
                  </>
                }
              >
                <p className="rd-footnote text-rd-ink-3">
                  {standingMeanings[s]}
                </p>
                <ul className="mt-3 space-y-2">
                  {record.examples[s].map((c) => (
                    <li key={c.id}>
                      <RefLink
                        target={{
                          type: "claim",
                          id: c.id,
                          storyId: c.storyId,
                          eventId: c.eventId,
                        }}
                        plain
                        className={`rd-callout text-rd-ink ${NAME_LINK}`}
                      >
                        {c.proposition}
                      </RefLink>
                    </li>
                  ))}
                </ul>
              </Row>
            ))}
        </Rows>
        <p className="rd-footnote text-rd-ink-3 mt-8 max-w-[38rem]">
          Counted from the claims the ledger has judged that {block.name} itself
          asserted. A count says how independent reporting has since treated
          those claims, not whether {block.name} is truthful: a claim not yet
          corroborated may simply be new.
        </p>
      </>
    ),
  };
};
