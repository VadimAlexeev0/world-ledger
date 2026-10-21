import { formatClock, plural } from "@world-ledger/reader/format";
import { useState } from "react";

import { Ago } from "../ago";
import { useReadNow } from "../data/console";
import type { ConsoleData } from "../data/console";
import { Row, Rows } from "../detail";
import { EmptyLine } from "../states";
import { ConfirmButton } from "./console-audit";

// "Read now" (owner, 21 Oct 2026): while the switch is off, the owner picks captured documents and
// has them read at once, through the pipeline that runs live. The editors follow what they file for
// three hours, within the day's budget.

// At most this many in one go, as the server holds; and what one costs, reader and editors, as the
// dry runs measured it (FINDINGS.md).
const MAX_PICKED = 20;
const COST_PER_DOCUMENT = 0.03;

const NONE: ReadonlySet<string> = new Set();

const documents = (n: number) => plural(n, "document", "documents");

/** The documents waiting for a reader, to pick from, and the one action that reads them. */
export const ReadNowPanel = ({
  readNow,
}: {
  readNow: ConsoleData["readNow"];
}) => {
  const read = useReadNow();
  const [picked, setPicked] = useState<ReadonlySet<string>>(NONE);
  const toggle = (id: string) =>
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(id)) {
        next.add(id);
      }
      return next;
    });
  const n = picked.size;
  const full = n >= MAX_PICKED;
  return (
    <div className="space-y-5">
      <p className="rd-body text-rd-ink">
        {readNow.until
          ? `Editors follow your last reading until ${formatClock(readNow.until)}. `
          : ""}
        {readNow.waiting === 0
          ? "Nothing captured in the last day waits for a reader."
          : `${documents(readNow.waiting)} captured in the last day ${readNow.waiting === 1 ? "waits" : "wait"} for a reader. Pick up to ${MAX_PICKED} to read now.`}
      </p>
      {readNow.documents.length > 0 ? (
        <Rows>
          {readNow.documents.map((d) => (
            <Row key={d.id}>
              <div className="flex items-start gap-3">
                <input
                  id={`read-${d.id}`}
                  type="checkbox"
                  checked={picked.has(d.id)}
                  disabled={full && !picked.has(d.id)}
                  onChange={() => toggle(d.id)}
                  className="accent-rd-ink rd-focus mt-1 size-4 shrink-0"
                />
                <label
                  htmlFor={`read-${d.id}`}
                  className="min-w-0 cursor-pointer"
                >
                  <span className="rd-callout text-rd-ink block font-medium">
                    {d.title ?? d.url}
                  </span>
                  <span className="rd-footnote text-rd-ink-3 mt-1 block">
                    {d.source} · {d.bloc} ·{" "}
                    <Ago at={d.publishedAt ?? d.fetchedAt} />
                  </span>
                </label>
              </div>
            </Row>
          ))}
        </Rows>
      ) : (
        <EmptyLine>No documents to pick.</EmptyLine>
      )}
      {readNow.documents.length > 0 && (
        <div className="flex flex-wrap items-center gap-4">
          <ConfirmButton
            label={
              n === 0 ? "Pick documents to read" : `Read ${documents(n)} now…`
            }
            question={`Reads ${documents(n)} now, about $${(n * COST_PER_DOCUMENT).toFixed(2)} with their editors, within the day’s budget. The editors follow what they file for three hours. Read ${n === 1 ? "it" : "them"}?`}
            confirm="Read now"
            pending={n === 0 || read.isPending}
            onConfirm={() =>
              read.mutate(
                { ids: [...picked] },
                { onSuccess: () => setPicked(NONE) }
              )
            }
          />
          {n > 0 && (
            <button
              type="button"
              onClick={() => setPicked(NONE)}
              className="rd-footnote rd-focus text-rd-accent rounded hover:underline"
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
};
