import { dateLeaf } from "@world-ledger/reader/format";
import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { MetaLine, Row, Rows } from "../detail";
import { BigLead } from "./parts";
import type { Detail } from "./parts";

export const nextDetail = (block: BlockOf<"whats_next">): Detail => ({
  title: block.caption,
  keyed: true,
  body: (
    <Rows>
      {block.items.map((item) => {
        const [big, small] = dateLeaf(item.at, item.precision);
        return (
          <Row
            key={`${item.at}${item.label}`}
            lead={<BigLead big={big} small={small} />}
          >
            <p className="rd-body text-rd-ink">{item.label}</p>
            <MetaLine standing={item.standing} parts={[]} className="mt-1" />
          </Row>
        );
      })}
    </Rows>
  ),
});
