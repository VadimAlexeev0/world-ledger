import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button } from "@world-ledger/ui/components/button";
import { Input } from "@world-ledger/ui/components/input";
import { NativeSelect } from "@world-ledger/ui/components/native-select";
import { Textarea } from "@world-ledger/ui/components/textarea";
import { cn } from "@world-ledger/ui/lib/utils";
import { Trash2Icon } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import DocumentBody from "@/components/document-body";
import EmptyState, { ErrorState } from "@/components/empty-state";
import { MetaLine } from "@/components/page";
import { ArticleSkeleton } from "@/components/skeletons";
import type { LabelStatus } from "@/lib/api-types";
import type {
  Extraction,
  LabelAssertion,
  LabelClaim,
  LabelMention,
} from "@/lib/extraction";
import { asExtraction, spanRanges } from "@/lib/extraction";
import { formatStamp, languageName, oneOf } from "@/lib/format";
import {
  entityTypeNames,
  entityTypeOrder,
  modalityNames,
  modalityOrder,
  stanceNames,
  stanceOrder,
  trustLabelNames,
  trustLabelOrder,
} from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const QID = /^Q\d+$/u;

const small = "smallcaps text-[10px] text-muted-foreground";

const AssertionEditor = ({
  assertion,
  onChange,
  onDelete,
}: {
  assertion: LabelAssertion;
  onChange: (patch: Partial<LabelAssertion>) => void;
  onDelete: () => void;
}) => {
  const id = useId();
  return (
    <li className="space-y-2 border-l-2 pl-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-stance`} className={small}>
            Stance
          </label>
          <NativeSelect
            id={`${id}-stance`}
            value={assertion.stance}
            onChange={(e) =>
              onChange({
                stance: oneOf(stanceOrder, e.target.value) ?? assertion.stance,
              })
            }
            className="w-36"
          >
            {stanceOrder.map((s) => (
              <option key={s} value={s}>
                {stanceNames[s]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex min-w-40 flex-1 flex-col gap-1">
          <label htmlFor={`${id}-actor`} className={small}>
            Actor
          </label>
          <Input
            id={`${id}-actor`}
            value={assertion.actor_label}
            onChange={(e) => onChange({ actor_label: e.target.value })}
          />
        </div>
        <div className="flex w-24 flex-col gap-1">
          <label htmlFor={`${id}-mention`} className={small}>
            Mention
          </label>
          <Input
            id={`${id}-mention`}
            value={assertion.actor_mention ?? ""}
            onChange={(e) =>
              onChange({ actor_mention: e.target.value || null })
            }
            className="font-mono"
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Delete assertion"
          onClick={onDelete}
        >
          <Trash2Icon aria-hidden="true" />
        </Button>
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-relay`} className={small}>
          Relay chain
        </label>
        <Input
          id={`${id}-relay`}
          value={assertion.relay_chain.join(" > ")}
          onChange={(e) =>
            onChange({
              relay_chain: e.target.value
                .split(">")
                .map((hop) => hop.trim())
                .filter(Boolean),
            })
          }
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-span`} className={small}>
          Span
        </label>
        <Textarea
          id={`${id}-span`}
          value={assertion.span}
          onChange={(e) => onChange({ span: e.target.value })}
          className="font-display text-sm"
        />
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-english`} className={small}>
          English
        </label>
        <Textarea
          id={`${id}-english`}
          value={assertion.span_english ?? ""}
          onChange={(e) => onChange({ span_english: e.target.value || null })}
          className="font-display text-sm"
        />
      </div>
    </li>
  );
};

const ClaimEditor = ({
  claim,
  onChange,
  onDelete,
}: {
  claim: LabelClaim;
  onChange: (next: LabelClaim) => void;
  onDelete: () => void;
}) => {
  const id = useId();
  return (
    <li className="border-rule space-y-3 border-t-2 pt-3">
      <div className="flex items-start gap-2">
        <div className="flex flex-1 flex-col gap-1">
          <label htmlFor={`${id}-prop`} className={small}>
            Claim {claim.key} · {claim.occurrence}
          </label>
          <Textarea
            id={`${id}-prop`}
            value={claim.proposition}
            onChange={(e) =>
              onChange({ ...claim, proposition: e.target.value })
            }
            className="font-display text-[15px]"
          />
        </div>
        <Button
          type="button"
          variant="destructive"
          size="icon-sm"
          aria-label={`Delete claim ${claim.key}`}
          onClick={onDelete}
        >
          <Trash2Icon aria-hidden="true" />
        </Button>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-modality`} className={small}>
            Modality
          </label>
          <NativeSelect
            id={`${id}-modality`}
            value={claim.modality}
            onChange={(e) =>
              onChange({
                ...claim,
                modality:
                  oneOf(modalityOrder, e.target.value) ?? claim.modality,
              })
            }
            className="w-36"
          >
            {modalityOrder.map((m) => (
              <option key={m} value={m}>
                {modalityNames[m]}
              </option>
            ))}
          </NativeSelect>
        </div>
        <label className="flex items-center gap-1.5 pb-1.5 text-xs">
          <input
            type="checkbox"
            checked={claim.durable}
            onChange={(e) => onChange({ ...claim, durable: e.target.checked })}
            className="accent-foreground size-4"
          />
          Durable
        </label>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-expected`} className={small}>
            Expected label
          </label>
          <NativeSelect
            id={`${id}-expected`}
            value={claim.trust_label ?? ""}
            onChange={(e) =>
              onChange({
                ...claim,
                trust_label: oneOf(trustLabelOrder, e.target.value) ?? null,
              })
            }
            className="w-36"
          >
            <option value="">–</option>
            {trustLabelOrder.map((label) => (
              <option key={label} value={label}>
                {trustLabelNames[label]}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>
      <ol className="space-y-4">
        {claim.assertions.map((assertion, index) => (
          <AssertionEditor
            // oxlint-disable-next-line react/no-array-index-key -- assertions have no id; position is their identity while editing
            key={index}
            assertion={assertion}
            onChange={(patch) =>
              onChange({
                ...claim,
                assertions: claim.assertions.map((a, i) =>
                  i === index ? { ...a, ...patch } : a
                ),
              })
            }
            onDelete={() =>
              onChange({
                ...claim,
                assertions: claim.assertions.filter((_, i) => i !== index),
              })
            }
          />
        ))}
      </ol>
    </li>
  );
};

const MentionEditor = ({
  mention,
  onChange,
}: {
  mention: LabelMention;
  onChange: (patch: Partial<LabelMention>) => void;
}) => {
  const id = useId();
  const qidInvalid = Boolean(mention.qid) && !QID.test(mention.qid ?? "");
  return (
    <li className="grid grid-cols-2 gap-2 border-b py-2 sm:grid-cols-[3rem_1fr_8rem_6rem]">
      <span className="text-muted-foreground pt-2 font-mono text-[11px]">
        {mention.key}
      </span>
      <div className="flex flex-col gap-1">
        <label htmlFor={`${id}-name`} className="sr-only">
          Name of {mention.key}
        </label>
        <Input
          id={`${id}-name`}
          value={mention.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </div>
      <div>
        <label htmlFor={`${id}-type`} className="sr-only">
          Type of {mention.key}
        </label>
        <NativeSelect
          id={`${id}-type`}
          value={mention.type}
          onChange={(e) => onChange({ type: e.target.value })}
          className="w-full"
        >
          {entityTypeOrder.map((t) => (
            <option key={t} value={t}>
              {entityTypeNames[t]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div>
        <label htmlFor={`${id}-qid`} className="sr-only">
          QID of {mention.key}
        </label>
        <Input
          id={`${id}-qid`}
          value={mention.qid ?? ""}
          placeholder="QID"
          aria-invalid={qidInvalid}
          onChange={(e) =>
            onChange({ qid: e.target.value.trim().toUpperCase() || null })
          }
          className="font-mono"
        />
      </div>
      <div className="col-span-2 sm:col-span-3 sm:col-start-2">
        <label htmlFor={`${id}-description`} className="sr-only">
          Description of {mention.key}
        </label>
        <Input
          id={`${id}-description`}
          value={mention.description}
          onChange={(e) => onChange({ description: e.target.value })}
          className="text-muted-foreground"
        />
      </div>
    </li>
  );
};

const JsonFallback = ({
  label,
  onApply,
}: {
  label: Extraction;
  onApply: (next: Extraction) => void;
}) => {
  const id = useId();
  const [text, setText] = useState("");
  return (
    <details
      className="border-t pt-3"
      onToggle={(e) => {
        if (e.currentTarget.open) {
          setText(JSON.stringify(label, null, 2));
        }
      }}
    >
      <summary className="smallcaps text-muted-foreground cursor-pointer text-[10px]">
        JSON
      </summary>
      <label htmlFor={`${id}-json`} className="sr-only">
        Label JSON
      </label>
      <Textarea
        id={`${id}-json`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        spellCheck={false}
        className="mt-2 max-h-[60vh] min-h-64 font-mono text-[11px]"
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="mt-2"
        onClick={() => {
          try {
            const next = asExtraction(JSON.parse(text));
            if (!next) {
              toast.error("Needs mentions, occurrences and claims arrays");
              return;
            }
            onApply(next);
            toast.success("JSON applied");
          } catch {
            toast.error("Invalid JSON");
          }
        }}
      >
        Apply JSON
      </Button>
    </details>
  );
};

const LabelWorkspace = ({
  documentId,
  initial,
  draft,
  status,
  body,
  lang,
}: {
  documentId: string;
  initial: Extraction;
  draft: Extraction | null;
  status: LabelStatus;
  body: string | null;
  lang: string | null;
}) => {
  const queryClient = useQueryClient();
  const [label, setLabel] = useState<Extraction>(() =>
    structuredClone(initial)
  );
  const [dirty, setDirty] = useState(false);
  const update = (next: Extraction) => {
    setLabel(next);
    setDirty(true);
  };
  const save = useMutation(
    orpc.admin.evals.saveLabel.mutationOptions({
      onSuccess: async (_, input) => {
        setDirty(false);
        toast.success(input.status === "approved" ? "Approved" : "Saved");
        await queryClient.invalidateQueries({
          queryKey: orpc.admin.evals.key(),
        });
      },
      onError: (error) => toast.error(error.message),
    })
  );
  const invalidQid = label.mentions.some((m) => m.qid && !QID.test(m.qid));
  const submit = (next: LabelStatus) =>
    save.mutate({
      documentId,
      corrected: { ...label },
      status: next,
    });

  return (
    <div className="grid gap-8 lg:grid-cols-2">
      <section
        aria-label="Document body"
        className="min-w-0 lg:sticky lg:top-16 lg:max-h-[calc(100svh-5rem)] lg:self-start lg:overflow-y-auto lg:pr-3"
      >
        {body ? (
          <DocumentBody
            body={body}
            ranges={spanRanges(body, label)}
            lang={lang}
          />
        ) : (
          <EmptyState title="No body text" />
        )}
      </section>
      <div className="min-w-0 space-y-8">
        <div className="bg-background/95 sticky top-14 z-20 flex flex-wrap items-center gap-2 border-b py-2">
          <span
            className={cn(
              "smallcaps text-[10px]",
              dirty ? "text-press" : "text-muted-foreground"
            )}
          >
            {dirty ? "Unsaved" : status}
          </span>
          <span className="flex-1" />
          {draft ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => update(structuredClone(draft))}
            >
              Reset to draft
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={save.isPending || invalidQid}
            onClick={() => submit("corrected")}
          >
            Save corrected
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={save.isPending || invalidQid}
            onClick={() => submit("approved")}
          >
            Approve
          </Button>
        </div>
        <section aria-labelledby="label-claims">
          <h2 id="label-claims" className="smallcaps mb-3">
            Claims · {label.claims.length}
          </h2>
          {label.claims.length === 0 ? (
            <EmptyState title="No claims" />
          ) : (
            <ol className="space-y-6">
              {label.claims.map((claim, index) => (
                <ClaimEditor
                  key={claim.key}
                  claim={claim}
                  onChange={(next) =>
                    update({
                      ...label,
                      claims: label.claims.map((c, i) =>
                        i === index ? next : c
                      ),
                    })
                  }
                  onDelete={() =>
                    update({
                      ...label,
                      claims: label.claims.filter((_, i) => i !== index),
                    })
                  }
                />
              ))}
            </ol>
          )}
        </section>
        <section aria-labelledby="label-mentions">
          <h2 id="label-mentions" className="smallcaps mb-1">
            Mentions · {label.mentions.length}
          </h2>
          <ul>
            {label.mentions.map((mention, index) => (
              <MentionEditor
                key={mention.key}
                mention={mention}
                onChange={(patch) =>
                  update({
                    ...label,
                    mentions: label.mentions.map((m, i) =>
                      i === index ? { ...m, ...patch } : m
                    ),
                  })
                }
              />
            ))}
          </ul>
        </section>
        <section aria-labelledby="label-occurrences">
          <h2 id="label-occurrences" className="smallcaps mb-1">
            Occurrences · {label.occurrences.length}
          </h2>
          <ul className="divide-y">
            {label.occurrences.map((o) => (
              <li key={o.key} className="py-2 text-xs">
                <span className="text-muted-foreground mr-2 font-mono">
                  {o.key}
                </span>
                {o.summary}
                <MetaLine
                  items={[
                    o.type,
                    o.place,
                    o.country,
                    `${o.time_start} (${o.time_precision})`,
                  ]}
                />
              </li>
            ))}
          </ul>
        </section>
        <JsonFallback label={label} onApply={update} />
      </div>
    </div>
  );
};

const LabelPage = () => {
  const { documentId } = Route.useParams();
  const query = useQuery(
    orpc.admin.evals.label.queryOptions({ input: { documentId } })
  );
  if (query.isPending) {
    return <ArticleSkeleton width="wide" />;
  }
  if (query.isError) {
    return <ErrorState error={query.error} name="Document" />;
  }
  const { document: doc, sourceName, label, body } = query.data;
  const draft = asExtraction(label?.draft);
  const initial = asExtraction(label?.corrected) ?? draft;

  return (
    <>
      <AdminTitle
        title={doc.title ?? "Untitled document"}
        actions={
          <Link
            to="/admin/documents/$id"
            params={{ id: doc.id }}
            className="font-mono text-[11px] hover:underline"
          >
            {doc.id}
          </Link>
        }
      />
      <MetaLine
        className="mb-4"
        items={[
          sourceName,
          languageName(doc.language),
          doc.publishedAt ? formatStamp(doc.publishedAt) : null,
          label ? `updated ${formatStamp(label.updatedAt)}` : null,
        ]}
      />
      {label && initial ? (
        <LabelWorkspace
          key={label.updatedAt.getTime()}
          documentId={doc.id}
          initial={initial}
          draft={draft}
          status={label.status}
          body={body}
          lang={doc.language}
        />
      ) : (
        <EmptyState title="No draft label" />
      )}
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/evals/label/$documentId")({
  component: LabelPage,
});
