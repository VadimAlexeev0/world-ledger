import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { ClaimMeta, QuoteLine, Row, Rows } from "../detail";
import { Lead } from "./parts";
import type { Detail } from "./parts";

export const rivalsDetail = (block: BlockOf<"rival_accounts">): Detail => ({
  title: block.caption,
  keyed: true,
  body: (
    <div className="space-y-12">
      {block.disputes.map((dispute) => (
        <section key={dispute.question}>
          <h3 className="rd-title-3 mb-4">{dispute.question}</h3>
          <Rows>
            {dispute.accounts.map((a) => (
              <Row key={a.claim.id} lead={<Lead>{a.party}</Lead>}>
                <p className="rd-body text-rd-ink">{a.claim.proposition}</p>
                <ClaimMeta claim={a.claim} className="mt-1.5" />
                {a.claim.evidence[0] && (
                  <QuoteLine evidence={a.claim.evidence[0]} className="mt-4" />
                )}
              </Row>
            ))}
          </Rows>
        </section>
      ))}
    </div>
  ),
});
