import { formatPartialDate, relationName } from "@world-ledger/reader/format";
import type { RelationView } from "@world-ledger/reader/views/base";
import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { MetaLine, Row, Rows } from "../detail";
import { RefLink } from "../peek/ref-link";
import { Network } from "../tiles/network";
import { Lead, NAME_LINK, Visual } from "./parts";
import type { Detail } from "./parts";

const SHEET_INSETS = { top: 56, right: 96, bottom: 48, left: 96 };

/** A relation as a sentence, both parties linked, its type a way to the claims behind it. */
export const RelationSentence = ({ relation }: { relation: RelationView }) => (
  <p className="rd-callout text-rd-ink">
    <RefLink
      target={{ type: "entity", id: relation.subject.id }}
      plain
      className={NAME_LINK}
    >
      {relation.subject.name}
    </RefLink>{" "}
    <RefLink
      target={{
        type: "relation",
        id: relation.id,
        subjectId: relation.subject.id,
      }}
      plain
      className={`text-rd-ink-3 ${NAME_LINK}`}
    >
      {relationName(relation.type)}
    </RefLink>{" "}
    <RefLink
      target={{ type: "entity", id: relation.object.id }}
      plain
      className={NAME_LINK}
    >
      {relation.object.name}
    </RefLink>
  </p>
);

/** The web at full size with every relation named, and a row per relation. */
export const actorsDetail = (block: BlockOf<"actors">): Detail => ({
  title: block.caption,
  keyed: true,
  body: (
    <>
      <Visual>
        <Network
          nodes={block.nodes}
          edges={block.edges}
          center={block.center}
          avatar={40}
          labelled
          insets={SHEET_INSETS}
        />
      </Visual>
      <Rows className="mt-8">
        {block.edges.map((r) => (
          <Row
            key={r.id}
            lead={
              <Lead
                sub={
                  r.validFrom
                    ? `since ${formatPartialDate(r.validFrom)}`
                    : undefined
                }
              >
                {relationName(r.type)}
              </Lead>
            }
          >
            <RelationSentence relation={r} />
            <MetaLine
              standing={r.standing}
              parts={[
                r.proposed ? "new relation type, flagged for review" : null,
              ]}
              className="mt-1"
            />
          </Row>
        ))}
      </Rows>
    </>
  ),
});
