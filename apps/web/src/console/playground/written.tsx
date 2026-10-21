import { useState } from "react";

import type { Outputs } from "./data";
import { plainText } from "./text";

// What a column wrote (DESIGN.md §14.3): each story's edition as the story page reads it, and each
// entity's profile. A sentence its agent revised in the check is marked, its earlier text a click
// away.

type Written = Outputs["stories"][number];
type Sentence = NonNullable<Written["edition"]>["body"]["standfirst"][number];

const SentenceText = ({ sentence }: { sentence: Sentence }) => {
  const [before, setBefore] = useState(false);
  const revised = sentence.check?.status === "revised";
  return (
    <span>
      {plainText(sentence.text)}
      {revised && (
        <>
          {" "}
          <button
            type="button"
            aria-expanded={before}
            onClick={() => setBefore((b) => !b)}
            className="rd-focus text-rd-accent rounded text-[11px] font-medium hover:underline"
          >
            revised
          </button>
          {before && (
            <span className="bg-rd-bg text-rd-ink-2 mt-1 block rounded-md px-2 py-1 text-[12px]">
              Was: <del>{plainText(sentence.check?.before ?? "")}</del>
              {sentence.check?.reason ? ` — ${sentence.check.reason}` : ""}
            </span>
          )}
        </>
      )}{" "}
    </span>
  );
};

const Paragraph = ({ sentences }: { sentences: Sentence[] }) => (
  <p className="text-rd-ink text-[14px] leading-relaxed">
    {sentences.map((s, i) => (
      // oxlint-disable-next-line react/no-array-index-key -- sentences have no identity of their own
      <SentenceText key={i} sentence={s} />
    ))}
  </p>
);

const StoryEdition = ({ story }: { story: Written }) => {
  const body = story.edition?.body;
  if (!body) {
    return (
      <p className="text-rd-ink-3 text-[13px]">
        {story.name ?? story.id}: no edition written.
      </p>
    );
  }
  return (
    <article className="space-y-3">
      <h4 className="text-rd-ink text-[17px] leading-snug font-semibold tracking-[-0.01em]">
        {body.title ?? story.name}
      </h4>
      {body.standfirst.length > 0 && (
        <div className="text-rd-ink-2">
          <Paragraph sentences={body.standfirst} />
        </div>
      )}
      {body.blocks.map((block, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- blocks are in edition order
        <section key={i}>
          {block.title && (
            <h5 className="text-rd-ink-3 mb-1 text-[12px] font-medium">
              {block.title}
            </h5>
          )}
          <Paragraph sentences={block.sentences} />
        </section>
      ))}
      <p className="text-rd-ink-3 text-[11px]">
        Edition {story.edition?.revision} · {story.id}
      </p>
    </article>
  );
};

const EntityProfile = ({ entity }: { entity: Written }) => {
  const body = entity.edition?.body;
  return (
    <article>
      <h4 className="text-rd-ink text-[14px] font-semibold">
        {entity.name ?? entity.id}
      </h4>
      {body && body.profile.length > 0 ? (
        <Paragraph sentences={body.profile} />
      ) : (
        <p className="text-rd-ink-3 text-[13px]">No profile written.</p>
      )}
    </article>
  );
};

export const WrittenView = ({ outputs }: { outputs: Outputs }) => {
  const profiles = outputs.entities.filter((e) => e.edition);
  const without = outputs.entities.length - profiles.length;
  return (
    <div className="space-y-5">
      {outputs.stories.map((s) => (
        <StoryEdition key={s.id} story={s} />
      ))}
      {profiles.length > 0 && (
        <div className="border-rd-hair space-y-3 border-t pt-3">
          {profiles.map((e) => (
            <EntityProfile key={e.id} entity={e} />
          ))}
        </div>
      )}
      {without > 0 && (
        <p className="text-rd-ink-3 text-[12px]">
          {without === 1
            ? "1 more entity was looked at and left without a profile."
            : `${without} more entities were looked at and left without a profile.`}
        </p>
      )}
      {outputs.stories.length === 0 && outputs.entities.length === 0 && (
        <p className="text-rd-ink-3 text-[13px]">Nothing written.</p>
      )}
    </div>
  );
};
