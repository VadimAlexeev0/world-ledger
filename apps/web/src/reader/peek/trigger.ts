import { usePrefetchPeek } from "../data/views";
import { apiTarget, usePeek } from "./peek";
import type { PeekTarget } from "./peek";

/**
 * Hover, focus and tap handlers that open a peek on any element, loading it on approach. A tap's
 * click is taken by the peek: the sheet it opens goes on to the page. A long press fires no click,
 * so it keeps the browser's text selection.
 */
export const usePeekTrigger = (target: PeekTarget) => {
  const { show, hide, tap, touching } = usePeek();
  const prefetch = usePrefetchPeek();
  return {
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse") {
        prefetch(apiTarget(target));
        show(target, e.currentTarget);
      }
    },
    onPointerLeave: hide,
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      // A tap focuses its target too, and closing a sheet hands focus back to it; the tap's own
      // sheet answers both.
      if (!touching()) {
        prefetch(apiTarget(target));
        show(target, e.currentTarget);
      }
    },
    onBlur: hide,
    onClick: (e: React.MouseEvent<HTMLElement>) => {
      if (touching()) {
        e.preventDefault();
        prefetch(apiTarget(target));
        tap(target, e.currentTarget);
      }
    },
  };
};
