import { TriangleAlertIcon } from "lucide-react";

import type { MarkerRow } from "@/lib/api-types";
import { markerKindNames, markerReaderText } from "@/lib/labels";
import { useIsAdmin } from "@/lib/use-is-admin";

import { claimAnchor } from "./claim-list";

/** Open uncertainty markers in plain words: the system proceeded but was unsure. Admins also see its note. */
const MarkerNotices = ({
  markers,
  claimNumbers,
}: {
  markers: MarkerRow[];
  /** On an event page, claim markers link to the numbered claim they concern. */
  claimNumbers?: Map<string, number>;
}) => {
  const isAdmin = useIsAdmin();
  const shown = markers.filter(
    (m) => isAdmin || markerReaderText[m.kind] !== null
  );
  if (shown.length === 0) {
    return null;
  }
  return (
    <ul aria-label="Caveats" className="space-y-2">
      {shown.map((marker) => (
        <li
          key={marker.id}
          className="text-muted-foreground flex items-start gap-2 text-xs leading-snug"
        >
          <TriangleAlertIcon
            aria-hidden="true"
            className="text-trust-contested mt-0.5 size-3.5 shrink-0"
          />
          <span>
            <span className="text-foreground">
              {markerReaderText[marker.kind] ?? markerKindNames[marker.kind]}
            </span>
            {claimNumbers && marker.targetType === "claim" ? (
              <a
                href={`#${claimAnchor(marker.targetId)}`}
                className="text-foreground ml-1.5 font-mono text-[11px] underline-offset-2 hover:underline"
              >
                Claim {claimNumbers.get(marker.targetId) ?? "?"}
              </a>
            ) : null}
            {isAdmin ? (
              <span className="mt-0.5 block">
                <span className="smallcaps text-trust-contested mr-1.5 text-[10px]">
                  {markerKindNames[marker.kind]}
                </span>
                {marker.message}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
};

export default MarkerNotices;
