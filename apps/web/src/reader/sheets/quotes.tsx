import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { Avatar } from "../avatar";
import { QuoteLine, Row, Rows } from "../detail";
import type { Detail } from "./parts";

export const quotesDetail = (block: BlockOf<"quotes">): Detail => ({
  title: block.caption,
  keyed: false,
  body: (
    <Rows>
      {block.quotes.map((q) => (
        <Row
          key={q.assertionId}
          wide
          lead={
            <div className="flex items-start gap-3">
              <Avatar name={q.party.label} image={q.party.image} size={32} />
              <div className="rd-label text-rd-ink pt-1.5">{q.party.label}</div>
            </div>
          }
        >
          <QuoteLine evidence={q} showSpeaker={false} />
        </Row>
      ))}
    </Rows>
  ),
});
