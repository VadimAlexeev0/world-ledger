import { useRef } from "react";
import type { PointerEvent } from "react";

// How far a finger drags a sheet's grabber down before the sheet closes.
const DISMISS_PX = 64;

/**
 * The bar at the top of a sheet on a phone (DESIGN.md §9): it says the sheet can be pulled away,
 * and a downward swipe on it closes the sheet. Pointer only; × and Escape close it from the
 * keyboard, so the bar itself is hidden from assistive technology.
 */
export const Grabber = ({ onClose }: { onClose: () => void }) => {
  const start = useRef<number | null>(null);
  const handleDown = (e: PointerEvent<HTMLDivElement>) => {
    start.current = e.pointerType === "mouse" ? null : e.clientY;
  };
  const handleUp = (e: PointerEvent<HTMLDivElement>) => {
    if (start.current !== null && e.clientY - start.current > DISMISS_PX) {
      onClose();
    }
    start.current = null;
  };
  return (
    <div
      aria-hidden="true"
      onPointerDown={handleDown}
      onPointerUp={handleUp}
      onPointerCancel={() => {
        start.current = null;
      }}
      className="tablet:hidden bg-rd-bg sticky top-0 z-10 flex h-7 touch-none justify-center pt-2.5"
    >
      <span className="bg-rd-hair-2 h-1 w-9 rounded-full" />
    </div>
  );
};
