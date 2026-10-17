import {
  Empty,
  EmptyHeader,
  EmptyTitle,
} from "@world-ledger/ui/components/empty";
import { cn } from "@world-ledger/ui/lib/utils";

const EmptyState = ({
  title,
  className,
}: {
  title: string;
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
    </EmptyHeader>
  </Empty>
);

export default EmptyState;
