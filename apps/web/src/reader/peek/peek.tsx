import type { Check } from "@world-ledger/reader/contract";
import { PEEK_METRICS, placePeek } from "@world-ledger/reader/geometry/peek";
import type { PeekPlacement } from "@world-ledger/reader/geometry/peek";
import type { Standing } from "@world-ledger/reader/standing";
import type { Ref } from "@world-ledger/reader/views/base";
import type { PeekTarget as ApiTarget } from "@world-ledger/reader/views/peek";
import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";

import { usePrefetchPeek } from "../data/views";

// A peek is a preview in place (DESIGN.md §4.2): it opens after a short rest on a name, a mark or
// a row, at once when warm, and closes soon after the pointer leaves both trigger and card.

// What a peek shows: a record by reference, or the claims behind one sentence with its self-check.
export type PeekTarget =
  | Ref
  | { type: "sentence"; claimIds: string[]; standing: Standing; check: Check };

/** What the server is asked for to draw a peek. */
export const apiTarget = (target: PeekTarget): ApiTarget =>
  target.type === "sentence"
    ? { type: "sentence", claimIds: target.claimIds }
    : { type: target.type, id: target.id };

interface PeekState {
  target: PeekTarget;
  rect: DOMRect;
  instant: boolean;
}

interface PeekApi {
  show: (target: PeekTarget, el: HTMLElement) => void;
  hide: () => void;
  keep: () => void;
}

const PeekContext = createContext<PeekApi | null>(null);

const stop = (timer: ReturnType<typeof setTimeout> | null) => {
  if (timer) {
    clearTimeout(timer);
  }
};

const OPEN_DELAY_MS = 320;
const CLOSE_DELAY_MS = 140;
// A second peek soon after the first opens at once: the reader is already scanning.
const WARM_MS = 500;

export const usePeek = (): PeekApi => {
  const api = use(PeekContext);
  if (!api) {
    throw new Error("usePeek outside PeekProvider");
  }
  return api;
};

/** Hover, focus and pointer handlers that open a peek on any element, loading it on approach. */
export const usePeekTrigger = (target: PeekTarget) => {
  const { show, hide } = usePeek();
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
      prefetch(apiTarget(target));
      show(target, e.currentTarget);
    },
    onBlur: hide,
  };
};

const PeekLayer = ({
  state,
  api,
  render,
}: {
  state: PeekState;
  api: PeekApi;
  render: (target: PeekTarget) => ReactNode;
}) => {
  const ref = useRef<HTMLElement>(null);
  const handleKeep = api.keep;
  const handleHide = api.hide;
  const [placement, setPlacement] = useState<PeekPlacement | null>(null);
  const [contentHeight, setContentHeight] = useState(0);
  // Measured before paint, so the card lands where it fits on its first frame, and again when its
  // content arrives and changes its height.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const place = () => {
      setContentHeight(el.scrollHeight);
      setPlacement(
        placePeek(state.rect, el.scrollHeight, {
          width: window.innerWidth,
          height: window.innerHeight,
        })
      );
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el.firstElementChild ?? el);
    return () => observer.disconnect();
  }, [state]);
  const style: CSSProperties = placement
    ? {
        top: placement.top,
        left: placement.left,
        width: PEEK_METRICS.width,
        maxHeight: placement.maxHeight,
        transformOrigin: placement.origin,
      }
    : { top: 0, left: 0, width: PEEK_METRICS.width, visibility: "hidden" };
  return createPortal(
    <aside
      ref={ref}
      aria-label="Preview"
      // A preview does not scroll: whatever does not fit fades out, and the full record is a click
      // away. (A scrolling card could not be scrolled from the keyboard, which never enters it.)
      className="reader rd-peek rounded-rd-peek fixed z-50 overflow-hidden"
      style={style}
      data-instant={state.instant ? "" : undefined}
      data-clipped={
        placement && placement.maxHeight < contentHeight ? "" : undefined
      }
      onPointerEnter={handleKeep}
      onPointerLeave={handleHide}
    >
      <div className="p-5">{render(state.target)}</div>
    </aside>,
    document.body
  );
};

export const PeekProvider = ({
  children,
  render,
}: {
  children: ReactNode;
  render: (target: PeekTarget) => ReactNode;
}) => {
  const [state, setState] = useState<PeekState | null>(null);
  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastOpen = useRef(0);

  const api = useMemo<PeekApi>(
    () => ({
      show: (target, el) => {
        stop(closeTimer.current);
        stop(openTimer.current);
        const warm = Date.now() - lastOpen.current < WARM_MS;
        const open = () => {
          lastOpen.current = Date.now();
          setState({ target, rect: el.getBoundingClientRect(), instant: warm });
        };
        if (warm) {
          open();
        } else {
          openTimer.current = setTimeout(open, OPEN_DELAY_MS);
        }
      },
      hide: () => {
        stop(openTimer.current);
        closeTimer.current = setTimeout(() => {
          setState((current) => {
            if (current) {
              lastOpen.current = Date.now();
            }
            return null;
          });
        }, CLOSE_DELAY_MS);
      },
      keep: () => {
        stop(closeTimer.current);
      },
    }),
    []
  );

  useEffect(() => {
    const close = () => setState(null);
    window.addEventListener("scroll", close, { passive: true });
    return () => window.removeEventListener("scroll", close);
  }, []);

  return (
    <PeekContext value={api}>
      {children}
      {state && <PeekLayer state={state} api={api} render={render} />}
    </PeekContext>
  );
};
