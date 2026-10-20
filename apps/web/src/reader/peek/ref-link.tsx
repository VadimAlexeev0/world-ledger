import { Link } from "@tanstack/react-router";
import type { Ref } from "@world-ledger/reader/views/base";
import { cn } from "@world-ledger/ui/lib/utils";
import type { ReactNode } from "react";

import { linkProps } from "./links";
import { usePeek } from "./peek";
import { usePeekTrigger } from "./trigger";

/**
 * A reference: peeks on hover or focus and opens its page on click. On touch, the first tap peeks
 * (as a bottom sheet), and the sheet's button or a second tap on the name goes on to the page.
 */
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
  const { onClick, ...trigger } = usePeekTrigger(target);
  const { close } = usePeek();
  return (
    <Link
      {...linkProps(target)}
      {...trigger}
      onClick={(e) => {
        onClick(e);
        if (!e.defaultPrevented) {
          close();
        }
      }}
      className={cn(plain ? "rd-focus" : "rd-ref", className)}
    >
      {children}
    </Link>
  );
};
