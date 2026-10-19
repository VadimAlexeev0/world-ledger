import { cn } from "@world-ledger/ui/lib/utils";

import type { DocumentStatus } from "@/lib/api-types";
import { documentStatusNames } from "@/lib/labels";

const tone: Record<DocumentStatus, string> = {
  discovered: "text-muted-foreground",
  fetched: "text-trust-corroborated",
  queued: "text-trust-unverified",
  scrape_failed: "text-trust-doubtful",
  processing: "text-trust-contested",
  processed: "text-trust-confirmed",
  skipped: "text-muted-foreground",
  failed: "text-trust-doubtful",
};

export const statusTone = tone;

const StatusMark = ({ status }: { status: DocumentStatus }) => (
  <span className={cn("smallcaps text-[10px] whitespace-nowrap", tone[status])}>
    {documentStatusNames[status]}
  </span>
);

export default StatusMark;
