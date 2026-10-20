import { Link } from "@tanstack/react-router";
import type { Ref } from "@world-ledger/reader/views/base";
import { cn } from "@world-ledger/ui/lib/utils";
import type { ReactNode } from "react";

import { usePeek, usePeekTrigger } from "./peek";

/**
 * Where a reference leads: its own page, or its anchor on the story page that holds it. A
 * relation opens the graph around its subject, focused on it.
 */
export const linkProps = (ref: Ref) => {
  switch (ref.type) {
    case "entity": {
      return { to: "/entities/$id", params: { id: ref.id } } as const;
    }
    case "story": {
      return { to: "/stories/$id", params: { id: ref.id } } as const;
    }
    case "event": {
      return {
        to: "/stories/$id",
        params: { id: ref.storyId },
        hash: ref.id,
      } as const;
    }
    case "claim": {
      return {
        to: "/stories/$id",
        params: { id: ref.storyId },
        hash: ref.eventId,
      } as const;
    }
    default: {
      return {
        to: "/graph",
        search: { center: ref.subjectId, relation: ref.id },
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
