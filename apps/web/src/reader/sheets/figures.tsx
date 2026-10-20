import { figureText } from "@world-ledger/reader/format";
import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { ClaimMeta, QuoteLine, Row, Rows } from "../detail";
import { BigLead } from "./parts";
import type { Detail } from "./parts";

const EVIDENCE_SHOWN = 2;
export const figuresDetail = (block: BlockOf<"key_figures">): Detail => ({
  title: block.caption,
  keyed: true,
  body: (
    <Rows>
      {block.items.map((item) => (
        <Row
          key={item.claim.id}
          wide
          lead={<BigLead big={figureText(item.claim)} small={item.label} />}
        >
          <p className="rd-body text-rd-ink">{item.claim.proposition}</p>
          <ClaimMeta claim={item.claim} className="mt-1.5" />
          <div className="mt-4 space-y-3">
            {item.claim.evidence.slice(0, EVIDENCE_SHOWN).map((e) => (
              <QuoteLine key={e.assertionId} evidence={e} />
            ))}
          </div>
        </Row>
      ))}
    </Rows>
  ),
});
