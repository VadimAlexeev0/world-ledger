import { useState } from "react";

import { Select } from "../ui";
import { useRevisionText } from "./data";
import type { Revision } from "./data";
import { PartsDifference } from "./prompt-diff";

// Two revisions side by side (design.md §14.4): what changed from one to the other, part by part.

const label = (r: Revision) => `r${r.n} · ${r.title}`;

export const Compare = ({
  revisions,
  live,
}: {
  revisions: Revision[];
  live: Revision;
}) => {
  const other = revisions.find((r) => r.id !== live.id) ?? live;
  const [from, setFrom] = useState(other.id);
  const [to, setTo] = useState(live.id);
  const before = useRevisionText(from, true);
  const after = useRevisionText(to, true);
  const options = revisions.map((r) => ({ value: r.id, label: label(r) }));
  return (
    <div className="border-rd-hair space-y-2 border-t pt-3">
      <div className="text-rd-ink-3 flex flex-wrap items-center gap-2 text-[12px]">
        From
        <Select
          label="Compare from"
          value={from}
          onChange={setFrom}
          options={options}
        />
        to
        <Select
          label="Compare to"
          value={to}
          onChange={setTo}
          options={options}
        />
      </div>
      {before.data && after.data ? (
        <PartsDifference before={before.data.parts} after={after.data.parts} />
      ) : (
        <p className="text-rd-ink-3 text-[12px]">Loading the text…</p>
      )}
    </div>
  );
};
