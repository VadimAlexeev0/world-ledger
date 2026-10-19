import { Button } from "@world-ledger/ui/components/button";
import { useState } from "react";

import { plural } from "@/lib/format";

/** The first few items of a long list, and the rest on request: pages lead with a sample. */
export const useFirstFew = <T,>(items: readonly T[], shown: number) => {
  const [all, setAll] = useState(false);
  return {
    visible: all ? items : items.slice(0, shown),
    hidden: all ? 0 : Math.max(0, items.length - shown),
    showAll: () => setAll(true),
  };
};

export const ShowMore = ({
  hidden,
  noun,
  onClick,
}: {
  hidden: number;
  noun: string;
  onClick: () => void;
}) =>
  hidden > 0 ? (
    <Button variant="ghost" size="sm" className="mt-2" onClick={onClick}>
      Show {plural(hidden, noun)} more
    </Button>
  ) : null;
