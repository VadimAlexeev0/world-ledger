import { formatWhen } from "@world-ledger/reader/format";
import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { Row, Rows, StandingMark } from "../detail";
import { SeriesChart, SeriesLegend } from "../tiles/series";
import { Lead } from "./parts";
import type { Detail } from "./parts";

/** The chart at full size, and its table: every point, who gives it, and how it stands. */
export const seriesDetail = (
  block: BlockOf<"figures_over_time">,
  now: number
): Detail => ({
  title: block.caption,
  note: block.measure,
  keyed: true,
  body: (
    <>
      <SeriesLegend content={block} />
      <div className="bg-rd-tile mt-3 flex h-72 flex-col rounded-2xl p-5">
        <SeriesChart content={block} detailed />
      </div>
      <Rows className="mt-8">
        {block.series.flatMap((s) =>
          s.points.map((p) => (
            <Row
              key={`${s.name}${p.claimId}`}
              lead={
                <Lead sub={s.name}>
                  {formatWhen({ at: p.at, precision: "day" }, now)}
                </Lead>
              }
            >
              <div className="flex items-baseline justify-between gap-6">
                <span className="rd-figure text-rd-ink text-figure-xs">
                  {p.value.toLocaleString("en-GB")}
                </span>
                <span className="rd-footnote">
                  <StandingMark standing={p.standing} spelled />
                </span>
              </div>
            </Row>
          ))
        )}
      </Rows>
    </>
  ),
});
