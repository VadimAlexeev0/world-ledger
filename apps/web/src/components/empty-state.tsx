import { ORPCError } from "@orpc/client";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@world-ledger/ui/components/empty";
import { cn } from "@world-ledger/ui/lib/utils";
import type { ReactNode } from "react";

/** An empty or failed read: what is missing, why, and what to do about it. */
const EmptyState = ({
  title,
  description,
  action,
  className,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
}) => (
  <Empty
    className={cn(
      "border-border border border-dashed py-10 md:py-12",
      className
    )}
  >
    <EmptyHeader>
      <EmptyTitle className="font-display text-muted-foreground text-base font-normal italic">
        {title}
      </EmptyTitle>
      {description ? <EmptyDescription>{description}</EmptyDescription> : null}
    </EmptyHeader>
    {action ? <EmptyContent>{action}</EmptyContent> : null}
  </Empty>
);

export default EmptyState;

/** A failed read: "not found" for a missing record, "unavailable" with the reason otherwise. */
export const ErrorState = ({ error, name }: { error: Error; name: string }) =>
  error instanceof ORPCError && error.code === "NOT_FOUND" ? (
    <EmptyState title={`${name} not found`} />
  ) : (
    <EmptyState title={`${name} unavailable`} description={error.message} />
  );
