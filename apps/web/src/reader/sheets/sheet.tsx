import { standingsIn } from "@world-ledger/reader/standing";
import type { BlockView } from "@world-ledger/reader/views/blocks";
import { XIcon } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import type { ReactNode } from "react";

import { useNow } from "../data/now";
import { Eyebrow, StandingKey } from "../detail";
import { Grabber } from "../grabber";
import { actorsDetail } from "./actors";
import { arcDetail } from "./arc";
import { coverageDetail } from "./coverage";
import { figuresDetail } from "./figures";
import { mapDetail } from "./map";
import { newsDetail } from "./news";
import { nextDetail } from "./next";
import type { Detail } from "./parts";
import { quotesDetail } from "./quotes";
import { recordDetail } from "./record";
import { rivalsDetail } from "./rivals";
import { seriesDetail } from "./series";
import { timelineDetail } from "./timeline";

// A sheet is a block in full (DESIGN.md §4.3): a native modal dialog, so focus is trapped and
// Escape works; up to 56rem wide and 88% of the viewport tall, scrolling inside.

/** What a block says in full; prose blocks belong to the reading column and have none. */
export const detailOf = (block: BlockView, now: number): Detail | null => {
  switch (block.kind) {
    case "key_figures": {
      return figuresDetail(block);
    }
    case "figures_over_time": {
      return seriesDetail(block, now);
    }
    case "timeline": {
      return timelineDetail(block, now);
    }
    case "whats_next": {
      return nextDetail(block);
    }
    case "rival_accounts": {
      return rivalsDetail(block);
    }
    case "quotes": {
      return quotesDetail(block);
    }
    case "map": {
      return mapDetail(block);
    }
    case "actors": {
      return actorsDetail(block);
    }
    case "sources": {
      return coverageDetail(block);
    }
    case "arc": {
      return arcDetail(block, now);
    }
    case "news": {
      return newsDetail(block, now);
    }
    case "record": {
      return recordDetail(block);
    }
    default: {
      return null;
    }
  }
};

/** A sheet over the page, titled, with its own close; ×, Escape or a click outside closes it. */
export const SheetFrame = ({
  title,
  eyebrow,
  note,
  onClose,
  children,
}: {
  title: ReactNode;
  // What it belongs to, such as the story's title.
  eyebrow?: string;
  note?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Opened once; unmounting removes it. Closing here would fire `close` and undo a re-run effect.
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }, []);
  return (
    // Escape closes the dialog natively; a click on the backdrop lands on the dialog itself.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/click-events-have-key-events -- backdrop click mirrors Escape
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      aria-labelledby={titleId}
      // On a phone, a card the full height of the screen with a grabber; elsewhere, centred.
      className="reader rd-sheet rounded-t-rd-sheet tablet:m-auto tablet:h-auto tablet:max-h-[88vh] tablet:w-[min(var(--rd-sheet-width),calc(100vw-2rem))] tablet:rounded-rd-sheet m-0 mt-auto h-[calc(100svh-0.75rem)] max-h-none w-full max-w-none overflow-y-auto overscroll-contain p-0"
    >
      <Grabber onClose={onClose} />
      <div className="tablet:px-12 tablet:pt-10 tablet:pb-12 px-5 pt-2 pb-10">
        <header className="mb-8 flex items-start justify-between gap-6">
          <div className="min-w-0">
            {eyebrow && <Eyebrow className="mb-1.5">{eyebrow}</Eyebrow>}
            <h2 id={titleId} className="rd-sheet-title">
              {title}
            </h2>
            {note && <p className="rd-callout text-rd-ink-2 mt-1.5">{note}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rd-press rd-focus bg-rd-tile hover:bg-rd-tile-hover text-rd-ink-2 -mr-2 flex size-9 shrink-0 items-center justify-center rounded-full"
          >
            <XIcon className="size-4" aria-hidden="true" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
};

/** A block opened in full over the page. */
export const BlockSheet = ({
  block,
  context,
  onClose,
}: {
  block: BlockView;
  // What the block belongs to, such as the story's title.
  context?: string;
  onClose: () => void;
}) => {
  const now = useNow();
  const detail = detailOf(block, now);
  if (!detail) {
    return null;
  }
  return (
    <SheetFrame
      title={detail.title}
      eyebrow={context}
      note={detail.note}
      onClose={onClose}
    >
      {detail.body}
      {detail.keyed && (
        <StandingKey
          className="mt-8"
          unjudged={standingsIn(block).has("unjudged")}
        />
      )}
    </SheetFrame>
  );
};
