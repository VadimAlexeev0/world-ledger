import { Link } from "@tanstack/react-router";
import type { Check } from "@world-ledger/reader/contract";
import type { Standing } from "@world-ledger/reader/standing";
import type { Ref } from "@world-ledger/reader/views";
import { cn } from "@world-ledger/ui/lib/utils";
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

import { reader } from "./data";

// What a peek shows: a record by reference, or the claims behind one sentence with its self-check.
export type PeekTarget =
  | Ref
  | { type: "sentence"; claimIds: string[]; standing: Standing; check: Check };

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
const CARD_WIDTH = 360;
// The card's text lines up with the trigger's: its padding hangs to the left.
const PAD = 20;
const EDGE = 12;
const GAP = 8;

export const usePeek = (): PeekApi => {
  const api = use(PeekContext);
  if (!api) {
    throw new Error("usePeek outside PeekProvider");
  }
  return api;
};

/** Hover, focus and pointer handlers that open a peek on any element. */
export const usePeekTrigger = (target: PeekTarget) => {
  const { show, hide } = usePeek();
  return {
    onPointerEnter: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === "mouse") {
        show(target, e.currentTarget);
      }
    },
    onPointerLeave: hide,
    onFocus: (e: React.FocusEvent<HTMLElement>) =>
      show(target, e.currentTarget),
    onBlur: hide,
  };
};

interface Placement {
  top: number;
  left: number;
  maxHeight: number;
  origin: string;
}

// On whichever side of the trigger has room, below by preference. A card taller than that side
// scrolls inside itself rather than covering what it describes.
const placeCard = (rect: DOMRect, height: number): Placement => {
  const left = Math.min(
    Math.max(EDGE, rect.left - PAD),
    window.innerWidth - CARD_WIDTH - EDGE
  );
  const roomBelow = window.innerHeight - EDGE - (rect.bottom + GAP);
  const roomAbove = rect.top - GAP - EDGE;
  if (height <= roomBelow || roomBelow >= roomAbove) {
    return {
      top: rect.bottom + GAP,
      left,
      maxHeight: roomBelow,
      origin: "top left",
    };
  }
  const shown = Math.min(height, roomAbove);
  return {
    top: rect.top - GAP - shown,
    left,
    maxHeight: roomAbove,
    origin: "bottom left",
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
  const [placement, setPlacement] = useState<Placement | null>(null);
  // Measured before paint, so the card lands where it fits on its first frame.
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) {
      setPlacement(placeCard(state.rect, el.offsetHeight));
    }
  }, [state]);
  const style: CSSProperties = placement
    ? ({
        top: placement.top,
        left: placement.left,
        width: CARD_WIDTH,
        maxHeight: placement.maxHeight,
        "--peek-origin": placement.origin,
      } as CSSProperties)
    : { top: 0, left: 0, width: CARD_WIDTH, visibility: "hidden" };
  const handleKeep = api.keep;
  const handleHide = api.hide;
  return createPortal(
    <aside
      ref={ref}
      aria-label="Preview"
      className="reader rd-peek fixed z-50 overflow-y-auto overscroll-contain rounded-[1.125rem] p-5"
      style={style}
      data-instant={state.instant ? "" : undefined}
      onPointerEnter={handleKeep}
      onPointerLeave={handleHide}
    >
      {render(state.target)}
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

export const linkProps = (ref: Ref) => {
  switch (ref.type) {
    case "entity": {
      return { to: "/next/entities/$id", params: { id: ref.id } } as const;
    }
    case "story": {
      return { to: "/next/stories/$id", params: { id: ref.id } } as const;
    }
    case "event": {
      return {
        to: "/next/stories/$id",
        params: { id: reader.storyOfEvent(ref.id) ?? "" },
        hash: ref.id,
      } as const;
    }
    default: {
      const claim = reader.claim(ref.id);
      return {
        to: "/next/stories/$id",
        params: { id: claim?.storyId ?? "" },
        hash: claim?.eventId ?? "",
      } as const;
    }
  }
};

/** A reference: peeks on hover or focus, opens its page on click. */
export const RefLink = ({
  target,
  children,
  className,
  plain = false,
}: {
  target: Ref;
  children: ReactNode;
  className?: string;
  plain?: boolean;
}) => {
  const trigger = usePeekTrigger(target);
  const { hide } = usePeek();
  return (
    <Link
      {...linkProps(target)}
      {...trigger}
      onClick={hide}
      className={cn(plain ? "rd-focus" : "rd-ref", className)}
    >
      {children}
    </Link>
  );
};
