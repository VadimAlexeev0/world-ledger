import { TriangleAlertIcon } from "lucide-react";

import type { MarkerRow } from "@/lib/api-types";
import { markerKindNames } from "@/lib/labels";

/** Open uncertainty markers, shown quietly: the system proceeded but was unsure. */
const MarkerNotices = ({ markers }: { markers: MarkerRow[] }) => {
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
            {marker.message}
          </span>
        </p>
      ))}
    </aside>
  );
};

export default MarkerNotices;
