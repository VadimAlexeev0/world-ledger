import { cn } from "@world-ledger/ui/lib/utils";
import type { TileSize } from "@world-ledger/views/contract";
import { ArrowRightIcon, PlusIcon } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";

export interface TileProps<C> {
  content: C;
  size: TileSize;
  // Drawn as a still picture, as on a story's card: nothing inside responds to the pointer.
  still?: boolean;
  // On a phone's two columns a size covers half the width it covers on four: show less.
  compact?: boolean;
}

// What pressing a tile does: open its detail in place, or go to another page.
export type TileAction = "open" | "go";

/**
 * The press mark: a small round button in the tile's bottom-right corner, "+" to open in place,
 * "→" to go to a page. It is a picture of the action; the whole tile is the hit target.
 */
export const Notch = ({ action }: { action: TileAction }) => (
  <span aria-hidden="true" className="rd-notch" data-action={action}>
    {action === "open" ? (
      <PlusIcon className="size-3.5" strokeWidth={2.25} />
    ) : (
      <ArrowRightIcon className="size-3.5" strokeWidth={2.25} />
    )}
  </span>
);

/**
 * A tile: a flat rounded surface the whole of which opens its detail. Links and peeks inside it
 * stay usable above the opening button.
 */
export const TileFrame = ({
  label,
  onOpen,
  action,
  className,
  style,
  children,
}: {
  label: string;
  onOpen?: () => void;
  // Shows the notch for a tile pressed through an enclosing link, such as a story card's cover.
  action?: TileAction;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) => {
  const notch = onOpen ? "open" : action;
  return (
    <div
      className={cn(
        "rd-tile group/tile relative isolate",
        onOpen && "rd-tile-openable",
        notch && "rd-has-notch",
        className
      )}
      style={style}
    >
      {onOpen && (
        <button
          type="button"
          onClick={onOpen}
          aria-label={`Open ${label}`}
          className="rd-focus absolute inset-0 z-0 rounded-[inherit]"
        />
      )}
      {notch && <Notch action={notch} />}
      <div className="pointer-events-none relative z-10 h-full [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
        {children}
      </div>
    </div>
  );
};

export const TileTitle = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <div className={cn("rd-label text-rd-ink-2 line-clamp-1", className)}>
    {children}
  </div>
);

/** The padded column most tiles lay out in: title, body, footer pinned to the bottom. */
export const TileBody = ({
  title,
  footer,
  footerLines = 1,
  className,
  children,
}: {
  title?: ReactNode;
  footer?: ReactNode;
  footerLines?: 1 | 2;
  className?: string;
  children: ReactNode;
}) => (
  <div className={cn("flex h-full flex-col p-5", className)}>
    {title && <TileTitle className="mb-2">{title}</TileTitle>}
    <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    {footer && (
      <div
        className={cn(
          "rd-tile-foot rd-footnote text-rd-ink-3 mt-3 shrink-0",
          footerLines === 2 ? "line-clamp-2" : "line-clamp-1"
        )}
      >
        {footer}
      </div>
    )}
  </div>
);
