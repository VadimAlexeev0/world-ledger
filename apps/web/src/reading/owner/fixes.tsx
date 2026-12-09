import { entityTypes, trustLabels } from "@world-ledger/domain/vocabulary";
import type {
  EntityType,
  FaultKind,
  TrustLabel,
} from "@world-ledger/domain/vocabulary";
import { cn } from "@world-ledger/ui/lib/utils";
import { useId, useState } from "react";
import type { ReactNode } from "react";

import { COST_PER_STORY } from "@/console/audit";
import { CONTROL } from "@/console/ui";
import { WhySheet } from "@/console/why";
import type { Why, WhyMode } from "@/console/why";

import {
  useCorrect,
  useEditAgain,
  useFix,
  useRedo,
  useStartAudit,
} from "../data/console";
import { ListPick, SearchPick } from "./pickers";
import type { Option } from "./pickers";
import { useOwnerStory } from "./story-context";
import type { OwnerSentence } from "./story-context";

// The owner's corrections on a record (learning.md §4), each one sheet: the choice it needs,
// then the why (design.md §15.1). Hide and delete can be undone; a merge or a move cannot, and the
// sheet says so before it goes through.

export type CorrectableKind =
  | "story"
  | "event"
  | "claim"
  | "assertion"
  | "entity"
  | "relation"
  | "topic";

export type FixKey =
  | "hide"
  | "delete"
  | "edit"
  | "audit"
  | "merge"
  | "move"
  | "prose"
  | "retype"
  | "line"
  | "rejudge"
  | "speaker"
  | "redo";

/** The record a fix is about, and what the page knows of it. */
export interface FixTarget {
  kind: CorrectableKind;
  id: string;
  what: string;
  // An entity's type and line, a claim's event, an assertion's speaker.
  entityType?: string;
  line?: string;
  eventId?: string;
  speaker?: string;
}

// One story editor run, as the dry runs measured it (findings.md §5).
const COST_PER_EDIT = "$0.02";

const LABEL_WORDS: Record<TrustLabel, string> = {
  confirmed: "Confirmed",
  corroborated: "Corroborated",
  one_bloc: "Within one bloc",
  contested: "Contested",
  unverified: "Not yet corroborated",
  doubtful: "Doubtful",
};

const TYPE_WORDS: Record<EntityType, string> = {
  person: "Person",
  organization: "Organisation",
  state: "State",
  armed_group: "Armed group",
  place: "Place",
  instrument: "Treaty, law or agreement",
};

/** The menu's items for a kind of record, in the order the menu shows them. */
export const fixesOf = (kind: CorrectableKind): FixKey[] => {
  switch (kind) {
    case "story": {
      return ["redo", "edit", "audit", "prose", "merge", "hide", "delete"];
    }
    case "event": {
      return ["merge", "hide", "delete"];
    }
    case "claim": {
      return ["rejudge", "move", "merge", "hide", "delete"];
    }
    case "entity": {
      return ["redo", "line", "retype", "merge", "hide", "delete"];
    }
    case "assertion": {
      return ["speaker", "hide", "delete"];
    }
    default: {
      return ["hide", "delete"];
    }
  }
};

export const ITEM_WORDS: Record<FixKey, { label: string; hint?: string }> = {
  hide: { label: "Hide…" },
  delete: { label: "Delete…" },
  edit: { label: "Edit again…", hint: "The editor rewrites the story now" },
  audit: { label: "Audit this…", hint: "The auditor rereads the story" },
  merge: { label: "Merge into another…", hint: "It is the same as another" },
  move: { label: "Move to another event…" },
  prose: { label: "Fix a sentence…", hint: "Rewrite or drop one" },
  retype: { label: "Change its type…" },
  line: { label: "Change its line…", hint: "The words under its name" },
  rejudge: { label: "Re-judge its standing…" },
  speaker: { label: "Fix who said it…" },
  redo: {
    label: "Redo with my note…",
    hint: "The editor runs again with your reason",
  },
};

const Chips = <T extends string>({
  legend,
  options,
  names,
  value,
  onChange,
}: {
  legend: string;
  options: readonly T[];
  names: Record<T, string>;
  value: T | null;
  onChange: (value: T) => void;
}) => (
  <fieldset>
    <legend className="text-rd-ink-3 mb-1 text-[12px]">{legend}</legend>
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          aria-pressed={value === o}
          onClick={() => onChange(o)}
          className={cn(
            "rd-focus h-7 rounded-full border px-2.5 text-[12px]",
            value === o
              ? "bg-rd-ink text-rd-bg border-transparent"
              : "border-rd-ink-3/35 text-rd-ink-2 hover:bg-rd-tile-hover"
          )}
        >
          {names[o]}
        </button>
      ))}
    </div>
  </fieldset>
);

interface Sheet {
  title: string;
  note: string;
  action: string;
  mode: WhyMode;
  fault?: FaultKind;
}

const SHEETS: Record<FixKey, (t: FixTarget) => Sheet> = {
  hide: (t) => ({
    title: `Hide this ${t.what}`,
    note: "Readers stop seeing it; it still counts, and you see it dimmed, with an undo.",
    action: "Hide",
    mode: "fault",
  }),
  delete: (t) => ({
    title: `Delete this ${t.what}`,
    note: "It leaves every count; you still see it dimmed, with an undo in the console.",
    action: "Delete",
    mode: "fault",
  }),
  edit: () => ({
    title: "Edit this story again",
    note: `The editor rewrites the story now, about ${COST_PER_EDIT}, within the day’s budget.`,
    action: "Start the editor",
    mode: "operational",
  }),
  audit: () => ({
    title: "Audit this story",
    note: `The auditor rereads the story on tier 1, ${COST_PER_STORY}.`,
    action: "Start the audit",
    mode: "operational",
  }),
  merge: (t) => ({
    title: `Merge this ${t.what} into another`,
    note: `Everything this ${t.what} holds joins the other, which keeps its own name. A merge cannot be undone.`,
    action: "Merge",
    mode: "fault",
    fault: "duplicate",
  }),
  move: () => ({
    title: "Move this claim to another event",
    note: "The claim and its reports join the other event. A move cannot be undone.",
    action: "Move",
    mode: "fault",
    fault: "wrong_link",
  }),
  prose: () => ({
    title: "Fix a sentence of this story",
    note: "Readers see the sentence corrected, with your reason as its correction line.",
    action: "Correct it",
    mode: "fault",
    fault: "prose",
  }),
  line: () => ({
    title: "Change the line under this entity's name",
    note: "The entity editor keeps your line until you undo it in the console.",
    action: "Change it",
    mode: "fault",
    fault: "wrong_name",
  }),
  retype: () => ({
    title: "Change this entity's type",
    note: "The console can undo it.",
    action: "Change it",
    mode: "fault",
    fault: "wrong_name",
  }),
  rejudge: () => ({
    title: "Re-judge this claim's standing",
    note: "Your label is kept as your own judgement; the editor keeps it until new reporting changes the claim.",
    action: "Re-judge",
    mode: "fault",
    fault: "wrong_standing",
  }),
  redo: (t) => ({
    title: `Redo this ${t.what} with your note`,
    note: `Its editor runs again now, about ${COST_PER_EDIT}, with what you write as its instruction. The rules still hold.`,
    action: "Redo",
    mode: "fault",
  }),
  speaker: () => ({
    title: "Fix who said it",
    note: "The claim is judged again with its right speaker. The console can undo it.",
    action: "Fix it",
    mode: "fault",
    fault: "misattributed",
  }),
};

/** The other event or claim of this story, for a merge or a move. */
const useStoryOptions = (target: FixTarget): Option[] => {
  const story = useOwnerStory();
  if (!story) {
    return [];
  }
  if (target.kind === "event") {
    return story.events
      .filter((e) => e.id !== target.id)
      .map((e) => ({ id: e.id, label: e.headline }));
  }
  if (target.kind === "claim") {
    return story.events.flatMap((e) =>
      e.claims
        .filter((c) => c.id !== target.id)
        .map((c) => ({ id: c.id, label: c.proposition, sub: e.headline }))
    );
  }
  return [];
};

const MergePick = ({
  target,
  value,
  onChange,
}: {
  target: FixTarget;
  value: string | null;
  onChange: (option: Option) => void;
}) => {
  const options = useStoryOptions(target);
  if (target.kind === "story" || target.kind === "entity") {
    return (
      <SearchPick
        label={`The ${target.what} it is the same as`}
        kind={target.kind}
        exclude={target.id}
        value={value}
        onChange={onChange}
      />
    );
  }
  return (
    <ListPick
      label={`The ${target.what} it is the same as`}
      options={options}
      value={value}
      onChange={onChange}
    />
  );
};

const MovePick = ({
  target,
  value,
  onChange,
}: {
  target: FixTarget;
  value: string | null;
  onChange: (option: Option) => void;
}) => {
  const story = useOwnerStory();
  const options =
    story?.events
      .filter((e) => e.id !== target.eventId)
      .map((e) => ({ id: e.id, label: e.headline })) ?? [];
  return (
    <ListPick
      label="The event it belongs to"
      options={options}
      value={value}
      onChange={onChange}
    />
  );
};

const sentenceKey = (s: OwnerSentence) =>
  `${s.place.list}:${s.place.block}:${s.place.index}`;

const ProseEdit = ({
  sentence,
  onSentence,
  text,
  onText,
}: {
  sentence: OwnerSentence | null;
  onSentence: (sentence: OwnerSentence | null) => void;
  text: string | null;
  onText: (text: string | null) => void;
}) => {
  const story = useOwnerStory();
  const field = useId();
  const sentences = story?.sentences ?? [];
  return (
    <div className="space-y-2">
      {sentence ? (
        <div className="space-y-1">
          <p className="text-rd-ink-3 text-[12px]">The sentence</p>
          <p className="bg-rd-bg text-rd-ink rounded-lg px-2.5 py-1.5 text-[13px]">
            {sentence.plain}
          </p>
          <button
            type="button"
            onClick={() => onSentence(null)}
            className="rd-focus text-rd-accent rounded text-[12px] hover:underline"
          >
            Choose another sentence
          </button>
        </div>
      ) : (
        <ListPick
          label="The sentence"
          options={sentences.map((s) => ({
            id: sentenceKey(s),
            label: s.plain,
          }))}
          value={sentence ? sentenceKey(sentence) : null}
          onChange={(o) => {
            const picked = sentences.find((s) => sentenceKey(s) === o.id);
            if (picked) {
              onSentence(picked);
              onText(picked.markup);
            }
          }}
        />
      )}
      {sentence && (
        <div className="space-y-1">
          <label htmlFor={field} className="text-rd-ink-3 block text-[12px]">
            As it should read; names in [Name](id) stay links
          </label>
          <textarea
            id={field}
            value={text ?? ""}
            disabled={text === null}
            onChange={(e) => onText(e.target.value)}
            rows={3}
            className={cn(CONTROL, "h-auto w-full py-2 leading-relaxed")}
          />
          <label className="text-rd-ink-2 flex items-center gap-2 text-[12px]">
            <input
              type="checkbox"
              checked={text === null}
              onChange={(e) =>
                onText(e.target.checked ? null : sentence.markup)
              }
            />
            Drop the sentence instead
          </label>
        </div>
      )}
    </div>
  );
};

// An entity's line is one line under its name, as the entity editor writes it (writing.md §2).
const LINE_MAX = 80;

const LineEdit = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) => {
  const field = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={field} className="text-rd-ink-3 block text-[12px]">
        The line under its name, in the ledger&rsquo;s plain voice
      </label>
      <input
        id={field}
        value={value}
        maxLength={LINE_MAX}
        onChange={(e) => onChange(e.target.value)}
        className={cn(CONTROL, "w-full")}
      />
    </div>
  );
};

const SpeakerEdit = ({
  label,
  onLabel,
  entity,
  onEntity,
}: {
  label: string;
  onLabel: (label: string) => void;
  entity: Option | null;
  onEntity: (entity: Option | null) => void;
}) => {
  const field = useId();
  return (
    <div className="space-y-2">
      <SearchPick
        label="Who said it, if the ledger knows them"
        kind="entity"
        exclude=""
        value={entity?.id ?? null}
        onChange={(o) => {
          onEntity(o);
          onLabel(o.label);
        }}
      />
      <div className="space-y-1">
        <label htmlFor={field} className="text-rd-ink-3 block text-[12px]">
          As the report names them
        </label>
        <input
          id={field}
          value={label}
          onChange={(e) => onLabel(e.target.value)}
          className={cn(CONTROL, "w-full")}
        />
      </div>
      {entity && (
        <button
          type="button"
          onClick={() => onEntity(null)}
          className="rd-focus text-rd-accent rounded text-[12px] hover:underline"
        >
          Not {entity.label}: no entity
        </button>
      )}
    </div>
  );
};

interface Chosen {
  other: Option | null;
  type: EntityType | null;
  label: TrustLabel | null;
  sentence: OwnerSentence | null;
  text: string | null;
  speaker: string;
  speakerEntity: Option | null;
  line: string;
}

type MergeRecord = "claim" | "event" | "story" | "entity";
const MERGEABLE = new Set<string>(["claim", "event", "story", "entity"]);

/** The fix as the API takes it, from what the sheet chose. */
const fixBody = (fix: FixKey, target: FixTarget, c: Chosen) => {
  switch (fix) {
    case "merge": {
      return c.other && MERGEABLE.has(target.kind)
        ? {
            kind: "merge" as const,
            record: target.kind as MergeRecord,
            fromId: target.id,
            intoId: c.other.id,
          }
        : null;
    }
    case "move": {
      return c.other
        ? { kind: "move" as const, claimId: target.id, eventId: c.other.id }
        : null;
    }
    case "line": {
      return {
        kind: "describe" as const,
        entityId: target.id,
        line: c.line.trim(),
      };
    }
    case "retype": {
      return c.type
        ? { kind: "retype" as const, entityId: target.id, after: c.type }
        : null;
    }
    case "rejudge": {
      return c.label
        ? { kind: "rejudge" as const, claimId: target.id, label: c.label }
        : null;
    }
    case "prose": {
      return c.sentence
        ? {
            kind: "prose" as const,
            storyId: target.id,
            at: c.sentence.place,
            seen: c.sentence.plain,
            text: c.text,
          }
        : null;
    }
    case "speaker": {
      return {
        kind: "attribution" as const,
        assertionId: target.id,
        actorEntityId: c.speakerEntity?.id ?? null,
        actorLabel: c.speaker.trim(),
      };
    }
    default: {
      return null;
    }
  }
};

/** What a correction's sheet asks besides the why, and whether it is answered. */
const useChoice = (fix: FixKey, target: FixTarget) => {
  const [other, setOther] = useState<Option | null>(null);
  const [type, setType] = useState<EntityType | null>(null);
  const [label, setLabel] = useState<TrustLabel | null>(null);
  const [sentence, setSentence] = useState<OwnerSentence | null>(null);
  const [text, setText] = useState<string | null>(null);
  const [speaker, setSpeaker] = useState(target.speaker ?? "");
  const [speakerEntity, setSpeakerEntity] = useState<Option | null>(null);
  const [line, setLine] = useState(target.line ?? "");

  const choices: Partial<Record<FixKey, { node: ReactNode; ready: boolean }>> =
    {
      merge: {
        node: (
          <MergePick
            target={target}
            value={other?.id ?? null}
            onChange={setOther}
          />
        ),
        ready: other !== null,
      },
      move: {
        node: (
          <MovePick
            target={target}
            value={other?.id ?? null}
            onChange={setOther}
          />
        ),
        ready: other !== null,
      },
      retype: {
        node: (
          <Chips
            legend="It is a"
            options={entityTypes.filter((t) => t !== target.entityType)}
            names={TYPE_WORDS}
            value={type}
            onChange={setType}
          />
        ),
        ready: type !== null,
      },
      line: {
        node: <LineEdit value={line} onChange={setLine} />,
        ready:
          line.trim().length > 0 &&
          line.trim().length <= LINE_MAX &&
          line.trim() !== (target.line ?? ""),
      },
      rejudge: {
        node: (
          <Chips
            legend="Its standing should be"
            options={trustLabels}
            names={LABEL_WORDS}
            value={label}
            onChange={setLabel}
          />
        ),
        ready: label !== null,
      },
      prose: {
        node: (
          <ProseEdit
            sentence={sentence}
            onSentence={setSentence}
            text={text}
            onText={setText}
          />
        ),
        ready:
          sentence !== null &&
          (text === null ||
            (text.trim().length > 0 && text !== sentence.markup)),
      },
      speaker: {
        node: (
          <SpeakerEdit
            label={speaker}
            onLabel={setSpeaker}
            entity={speakerEntity}
            onEntity={setSpeakerEntity}
          />
        ),
        ready: speaker.trim().length > 0 && speaker.trim() !== target.speaker,
      },
    };
  const chosen: Chosen = {
    other,
    type,
    label,
    sentence,
    text,
    speaker,
    speakerEntity,
    line,
  };
  return { chosen, choice: choices[fix] };
};

/** One correction's sheet, from its choice to its why. */
export const FixFlow = ({
  target,
  fix,
  onClose,
}: {
  target: FixTarget;
  fix: FixKey;
  onClose: () => void;
}) => {
  const correct = useCorrect();
  const again = useEditAgain();
  const audit = useStartAudit();
  const precise = useFix();
  const redo = useRedo();
  const { chosen, choice } = useChoice(fix, target);
  const sheet = SHEETS[fix](target);
  const done = { onSuccess: onClose };
  const error =
    correct.error ?? again.error ?? audit.error ?? precise.error ?? redo.error;
  const pending =
    correct.isPending ||
    again.isPending ||
    audit.isPending ||
    precise.isPending ||
    redo.isPending;

  const submit = (why: Why) => {
    switch (fix) {
      case "hide":
      case "delete": {
        correct.mutate(
          { kind: target.kind, id: target.id, action: fix, why },
          done
        );
        return;
      }
      case "edit": {
        again.mutate({ ids: [target.id], why }, done);
        return;
      }
      case "audit": {
        audit.mutate({ mode: "story", storyId: target.id, why }, done);
        return;
      }
      case "redo": {
        if (target.kind === "story" || target.kind === "entity") {
          redo.mutate({ kind: target.kind, id: target.id, why }, done);
        }
        return;
      }
      default: {
        const body = fixBody(fix, target, chosen);
        if (body) {
          precise.mutate({ fix: body, why }, done);
        }
      }
    }
  };

  return (
    <WhySheet
      title={sheet.title}
      note={sheet.note}
      action={sheet.action}
      mode={sheet.mode}
      {...(sheet.fault ? { initialKind: sheet.fault } : {})}
      blocked={choice ? !choice.ready : false}
      pending={pending}
      error={error?.message ?? null}
      onSubmit={submit}
      onCancel={onClose}
    >
      {choice?.node}
    </WhySheet>
  );
};
