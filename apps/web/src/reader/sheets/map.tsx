import { plural } from "@world-ledger/reader/format";
import type { BlockOf } from "@world-ledger/reader/views/blocks";

import { MetaLine, Row, Rows } from "../detail";
import { RefLink } from "../peek/ref-link";
import { PlacesMap } from "../tiles/map";
import { Lead, NAME_LINK, Visual } from "./parts";
import type { Detail } from "./parts";

const ALL_LABELS = 20;

/** The map at full size, and a row per place. */
export const mapDetail = (block: BlockOf<"map">): Detail => ({
  title: block.caption,
  keyed: true,
  body: (
    <>
      <Visual>
        <PlacesMap places={block.places} maxLabels={ALL_LABELS} />
      </Visual>
      <Rows className="mt-8">
        {block.places.map((p) => (
          <Row key={p.entityId} lead={<Lead>{p.label}</Lead>}>
            <div className="flex items-baseline justify-between gap-4">
              <MetaLine
                standing={p.standing}
                parts={[plural(p.eventIds.length, "event", "events")]}
              />
              <RefLink
                target={{ type: "entity", id: p.entityId }}
                plain
                className={`rd-footnote text-rd-ink-3 ${NAME_LINK}`}
              >
                About {p.label}
              </RefLink>
            </div>
          </Row>
        ))}
      </Rows>
    </>
  ),
});
