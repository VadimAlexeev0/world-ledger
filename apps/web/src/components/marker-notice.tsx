import { TriangleAlertIcon } from "lucide-react";

import type { MarkerRow } from "@/lib/api-types";
import { markerKindNames } from "@/lib/labels";

import { claimAnchor } from "./claim-list";

/** Open uncertainty markers, shown quietly: the system proceeded but was unsure. */
const MarkerNotices = ({
  markers,
  claimNumbers,
}: {
  markers: MarkerRow[];
  /** On an event page, claim markers link to the numbered claim they concern. */
  claimNumbers?: Map<string, number>;
}) => {
  if (markers.length === 0) {
    return null;
  }
  return (
    <aside
      aria-label="Uncertainty markers"
      className="border-trust-contested/40 space-y-1 border-y border-dashed py-2"
    >
      {markers.map((marker) => (
        <p
          key={marker.id}
          className="text-muted-foreground flex items-start gap-2 text-xs"
        >
          <TriangleAlertIcon
            aria-hidden="true"
            className="text-trust-contested mt-0.5 size-3.5 shrink-0"
          />
          <span>
            <span className="smallcaps text-trust-contested mr-1.5 text-[10px]">
              {markerKindNames[marker.kind]}
            </span>
            {claimNumbers && marker.targetType === "claim" ? (
              <a
                href={`#${claimAnchor(marker.targetId)}`}
                className="text-foreground mr-1.5 font-mono text-[11px] underline-offset-2 hover:underline"
              >
                Claim {claimNumbers.get(marker.targetId) ?? "?"}
              </a>
            ) : null}
            {marker.message}
          </span>
        </p>
      ))}
    </aside>
  );
};

export default MarkerNotices;
