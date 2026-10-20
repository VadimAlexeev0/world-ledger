import { Link } from "@tanstack/react-router";
import { hitsAny } from "@world-ledger/reader/geometry/peek";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";

import { Grabber } from "../grabber";
import { linkProps, openLabel } from "./links";
import type { PeekTarget } from "./peek";

const PILL =
  "rd-press rd-focus rd-callout inline-flex h-11 items-center justify-center rounded-full px-5 font-medium";

/**
 * A peek opened by a tap (DESIGN.md §4.2): the same card as a sheet from the bottom, with a way on
 * to where the record lives. A second tap on the name that opened it goes there too; a tap
 * anywhere else outside closes it. A link inside it peeks in its place.
 */
export const PeekSheet = ({
  target,
  trigger,
  render,
  onClose,
}: {
  target: PeekTarget;
  trigger: HTMLElement;
  render: (target: PeekTarget) => ReactNode;
  onClose: () => void;
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const onward = useRef<HTMLAnchorElement>(null);
  // Opened once; unmounting removes it, and a new target only changes what it shows.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);
  const record = target.type === "sentence" ? null : target;
  return createPortal(
    // A tap on the backdrop lands on the dialog itself; Escape closes it natively.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- a backdrop tap mirrors Escape
    <dialog
      ref={ref}
      aria-label="Preview"
      onClose={onClose}
      onClick={(e) => {
        if (e.target !== e.currentTarget) {
          return;
        }
        const again = hitsAny(trigger.getClientRects(), e.clientX, e.clientY);
        if (again && onward.current) {
          onward.current.click();
        } else {
          onClose();
        }
      }}
      className="reader rd-sheet rounded-t-rd-sheet tablet:m-auto tablet:w-[var(--rd-peek-width)] tablet:rounded-rd-sheet m-0 mt-auto max-h-[85svh] w-full max-w-none overflow-y-auto overscroll-contain p-0"
    >
      <Grabber onClose={onClose} />
      <div className="tablet:pt-6 px-5 pb-5">{render(target)}</div>
      <footer className="bg-rd-bg border-rd-hair sticky bottom-0 flex gap-2 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {record && (
          <Link
            ref={onward}
            {...linkProps(record)}
            onClick={onClose}
            className={`${PILL} bg-rd-ink text-rd-bg flex-1`}
          >
            {openLabel(record)}
          </Link>
        )}
        <button
          type="button"
          onClick={onClose}
          className={`${PILL} bg-rd-tile hover:bg-rd-tile-hover text-rd-ink ${record ? "" : "flex-1"}`}
        >
          Close
        </button>
      </footer>
    </dialog>,
    document.body
  );
};
