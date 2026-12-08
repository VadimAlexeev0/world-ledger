import type { Outputs } from "./data";
import { plainText } from "./text";

// What a column's reader filed (design.md §14.3): claims grouped by occurrence, each with its
// modality and every assertion's party and stance; then the entities, new or matched, and the
// relations between them.

type Filed = NonNullable<Outputs["filed"]>;

const DECISION: Record<string, string> = {
  new: "new",
  existing: "matched",
  attach: "joined",
  same_as: "same as",
};

const words = (key: string) => key.replaceAll("_", " ");

const Occurrences = ({ filed }: { filed: Filed }) => {
  const occurrenceDecision = new Map(
    filed.file.occurrences.map((d) => [d.key, d.decision])
  );
  const claimDecision = new Map(
    filed.file.claims.map((d) => [d.key, d.decision])
  );
  return (
    <ol className="space-y-3">
      {filed.read.occurrences.map((o) => {
        const claims = filed.read.claims.filter((c) => c.occurrence === o.key);
        const decision = occurrenceDecision.get(o.key);
        return (
          <li key={o.key}>
            <p className="text-rd-ink text-[13px] font-semibold">
              {o.headline}
            </p>
            <p className="text-rd-ink-3 text-[11px]">
              {words(o.type)}
              {o.when?.date ? ` · ${o.when.date}` : ""}
              {o.background ? " · background" : ""}
              {decision ? ` · ${DECISION[decision] ?? words(decision)}` : ""}
            </p>
            <ul className="mt-1 space-y-1.5">
              {claims.map((c) => (
                <li key={c.key} className="text-[13px]">
                  <span className="text-rd-ink">
                    {plainText(c.proposition)}
                  </span>
                  <span className="text-rd-ink-3 block text-[11px]">
                    {c.key} · {c.modality}
                    {c.central ? " · central" : ""}
                    {claimDecision.get(c.key)
                      ? ` · ${DECISION[claimDecision.get(c.key) ?? ""] ?? words(claimDecision.get(c.key) ?? "")}`
                      : ""}
                    {" · "}
                    {c.assertions
                      .map((a) => `${a.actor_label} ${a.stance}`)
                      .join("; ")}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        );
      })}
    </ol>
  );
};

export const FiledView = ({ filed }: { filed: Outputs["filed"] }) => {
  if (!filed) {
    return (
      <p className="text-rd-ink-3 text-[13px]">
        The reader did not file this document.
      </p>
    );
  }
  const entityDecision = new Map(
    filed.file.entities.map((d) => [d.key, d.decision])
  );
  const names = new Map(filed.read.entities.map((e) => [e.key, e.name]));
  return (
    <div className="space-y-4">
      <Occurrences filed={filed} />
      <section>
        <h5 className="text-rd-ink-3 mb-1 text-[12px] font-medium">
          Entities · {filed.read.entities.length}
        </h5>
        <ul className="flex flex-wrap gap-1.5">
          {filed.read.entities.map((e) => (
            <li
              key={e.key}
              className="bg-rd-bg text-rd-ink rounded-md px-2 py-0.5 text-[12px]"
            >
              {e.name}{" "}
              <span className="text-rd-ink-3">
                {words(e.type)},{" "}
                {DECISION[entityDecision.get(e.key) ?? ""] ?? "unfiled"}
              </span>
            </li>
          ))}
        </ul>
      </section>
      {filed.read.relations.length > 0 && (
        <section>
          <h5 className="text-rd-ink-3 mb-1 text-[12px] font-medium">
            Relations · {filed.read.relations.length}
          </h5>
          <ul className="space-y-0.5 text-[13px]">
            {filed.read.relations.map((r, i) => (
              // oxlint-disable-next-line react/no-array-index-key -- relations are filed in order
              <li key={i} className="text-rd-ink">
                {names.get(r.subject) ?? r.subject}{" "}
                <span className="text-rd-ink-3">{words(r.type)}</span>{" "}
                {names.get(r.object) ?? r.object}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};
