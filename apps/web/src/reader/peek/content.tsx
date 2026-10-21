import { formatDay, plural } from "@world-ledger/reader/format";
import { standingNames } from "@world-ledger/reader/standing";
import type { ClaimView } from "@world-ledger/reader/views/base";
import { CheckIcon, PencilLineIcon } from "lucide-react";

import { usePeekView } from "../data/views";
import { StandingGlyph } from "../marks";
import { RetryButton } from "../states";
import { ClaimRows, Foot, Head, PeekSkeleton, SHOWN_CLAIMS } from "./parts";
import type { PeekTarget } from "./peek";
import { apiTarget } from "./peek";
import {
  ClaimPeek,
  EntityPeek,
  EventPeek,
  RelationPeek,
  StoryPeek,
} from "./record-peeks";

const SentencePeek = ({
  target,
  claims,
}: {
  target: Extract<PeekTarget, { type: "sentence" }>;
  claims: ClaimView[];
}) => {
  const outlets = new Set(claims.flatMap((c) => c.sources.map((s) => s.id)))
    .size;
  const { check } = target;
  return (
    <>
      <Head
        eyebrow="Behind this sentence"
        title={
          <span className="inline-flex items-center gap-2">
            <StandingGlyph
              standing={target.standing}
              size={10}
              labelled={false}
            />
            {standingNames[target.standing]}
          </span>
        }
        sub={`${plural(claims.length, "claim", "claims")} from ${plural(outlets, "outlet", "outlets")}`}
      />
      <ClaimRows
        claims={claims.slice(0, SHOWN_CLAIMS)}
        more={claims.length - SHOWN_CLAIMS}
      />
      {check.status === "confirmed" ? (
        <Foot>
          <CheckIcon className="size-3.5" aria-hidden="true" />
          Checked against its sources before publishing
        </Foot>
      ) : (
        <Foot>
          <div>
            <div className="text-rd-ink-2 flex items-center gap-1.5 font-medium">
              <PencilLineIcon className="size-3.5" aria-hidden="true" />
              {check.status === "corrected"
                ? `Corrected on ${formatDay(check.at)}`
                : "Revised on review"}
            </div>
            <p className="text-rd-ink-2 mt-1">{check.reason}</p>
            <p className="mt-1 line-through decoration-1">{check.before}</p>
          </div>
        </Foot>
      )}
    </>
  );
};

/** A peek's card: loaded on approach, drawn by kind, and saying so inside the card if it fails. */
export const PeekContent = ({ target }: { target: PeekTarget }) => {
  const query = usePeekView(apiTarget(target));
  if (query.error) {
    return (
      <div role="alert">
        <p className="rd-callout text-rd-ink-2">
          This preview could not be loaded.
        </p>
        <div className="mt-3">
          <RetryButton
            onRetry={() => {
              query.refetch();
            }}
          />
        </div>
      </div>
    );
  }
  const peek = query.data;
  if (!peek) {
    return <PeekSkeleton />;
  }
  switch (peek.type) {
    case "sentence": {
      return target.type === "sentence" ? (
        <SentencePeek target={target} claims={peek.claims} />
      ) : null;
    }
    case "entity": {
      return <EntityPeek peek={peek} />;
    }
    case "story": {
      return <StoryPeek peek={peek} />;
    }
    case "event": {
      return <EventPeek peek={peek} />;
    }
    case "claim": {
      return <ClaimPeek peek={peek} />;
    }
    default: {
      return <RelationPeek peek={peek} />;
    }
  }
};
