import { outletsByBloc } from "@world-ledger/reader/coverage";
import { plural } from "@world-ledger/reader/format";
import type { BlockOf } from "@world-ledger/reader/views/blocks";
import { blocName } from "@world-ledger/reader/vocabulary";

import { Row, Rows } from "../detail";
import { Lead } from "./parts";
import type { Detail } from "./parts";

/** Who is reporting, bloc by bloc, and who is silent. */
export const coverageDetail = (
  block: Pick<BlockOf<"sources">, "outlets" | "silentBlocs">
): Detail => {
  const groups = outletsByBloc(block.outlets);
  return {
    title: "Who’s reporting",
    note: `${plural(block.outlets.length, "outlet", "outlets")} in ${plural(groups.length, "region", "regions")}`,
    keyed: false,
    body: (
      <Rows>
        {groups.map(([bloc, outlets]) => (
          <Row key={bloc} lead={<Lead>{blocName(bloc)}</Lead>}>
            <ul className="space-y-1">
              {outlets.map((o) => (
                <li
                  key={o.source.id}
                  className="rd-callout flex justify-between gap-4"
                >
                  <span className="text-rd-ink">{o.source.name}</span>
                  <span className="rd-footnote text-rd-ink-3 rd-num">
                    {plural(o.claims, "claim", "claims")}
                  </span>
                </li>
              ))}
            </ul>
          </Row>
        ))}
        {block.silentBlocs.length > 0 && (
          <Row lead={<Lead>Not heard from</Lead>}>
            <p className="rd-callout text-rd-ink-2">
              {block.silentBlocs.map(blocName).join(", ")}
            </p>
          </Row>
        )}
      </Rows>
    ),
  };
};
