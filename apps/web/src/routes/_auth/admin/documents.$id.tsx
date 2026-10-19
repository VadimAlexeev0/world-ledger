import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, createFileRoute } from "@tanstack/react-router";
import { Button, buttonVariants } from "@world-ledger/ui/components/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@world-ledger/ui/components/table";
import { ArrowUpRightIcon, PlayIcon, RotateCcwIcon } from "lucide-react";
import { toast } from "sonner";

import AdminTitle from "@/components/admin-title";
import { StanceMark } from "@/components/assertion";
import DocumentBody from "@/components/document-body";
import EmptyState, { ErrorState } from "@/components/empty-state";
import { MetaLine, Section } from "@/components/page";
import { ArticleSkeleton } from "@/components/skeletons";
import StatusMark from "@/components/status-mark";
import type { Extraction } from "@/lib/extraction";
import { asExtraction, spanRanges } from "@/lib/extraction";
import {
  formatCount,
  formatStamp,
  formatUsdPrecise,
  humanize,
  languageName,
} from "@/lib/format";
import { modalityNames } from "@/lib/labels";
import { orpc } from "@/utils/orpc";

const ExtractionView = ({ extraction }: { extraction: Extraction }) => (
  <div className="space-y-6">
    <div>
      <h3 className="smallcaps text-muted-foreground mb-2 text-[10px]">
        Mentions · {extraction.mentions.length}
      </h3>
      <ul className="flex flex-wrap gap-1.5">
        {extraction.mentions.map((m) => (
          <li
            key={m.key}
            className="border px-1.5 py-0.5 text-[11px]"
            title={m.description}
          >
            {m.name}
            <span className="text-muted-foreground ml-1 font-mono text-[10px]">
              {m.key} · {humanize(m.type)}
            </span>
          </li>
        ))}
      </ul>
    </div>
    <div>
      <h3 className="smallcaps text-muted-foreground mb-2 text-[10px]">
        Occurrences · {extraction.occurrences.length}
      </h3>
      <ul className="divide-y">
        {extraction.occurrences.map((o) => (
          <li key={o.key} className="py-2">
            <p className="text-sm">{o.summary}</p>
            <MetaLine
              items={[
                o.key,
                o.type,
                [o.place, o.country].filter(Boolean).join(", "),
                `${o.time_start} (${o.time_precision})`,
                o.background ? "background" : "news",
              ]}
            />
            {o.participants.length > 0 ? (
              <p className="text-muted-foreground mt-0.5 font-mono text-[10px]">
                {o.participants.map((p) => `${p.mention}:${p.role}`).join("  ")}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
    <div>
      <h3 className="smallcaps text-muted-foreground mb-2 text-[10px]">
        Claims · {extraction.claims.length}
      </h3>
      <ol className="divide-y">
        {extraction.claims.map((c) => (
          <li key={c.key} className="py-2">
            <p className="font-display text-[15px]">{c.proposition}</p>
            <MetaLine
              items={[
                c.key,
                c.occurrence,
                modalityNames[c.modality] ?? c.modality,
                c.high_impact,
                c.durable ? "durable" : null,
              ]}
            />
            <ul className="mt-1.5 space-y-1.5">
              {c.assertions.map((a) => (
                <li
                  key={`${a.span}-${a.span_start ?? 0}`}
                  className="border-l-2 pl-2 text-xs"
                >
                  <StanceMark stance={a.stance} />{" "}
                  <span className="font-medium">{a.actor_label}</span>
                  {a.relay_chain.length > 0 ? (
                    <span className="text-muted-foreground">
                      {" "}
                      via {a.relay_chain.join(" → ")}
                    </span>
                  ) : null}
                  <p className="font-display mt-0.5 italic">“{a.span}”</p>
                  {a.span_english && a.span_english !== a.span ? (
                    <p className="font-display text-muted-foreground">
                      {a.span_english}
                    </p>
                  ) : null}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  </div>
);

const DocumentPage = () => {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const query = useQuery(
    orpc.admin.documents.get.queryOptions({ input: { id } })
  );
  const reprocess = useMutation(
    orpc.admin.documents.reprocess.mutationOptions({
      onSuccess: () => {
        toast.success("Reprocessing");
        queryClient.invalidateQueries({ queryKey: orpc.admin.documents.key() });
      },
      onError: (error) => toast.error(error.message),
    })
  );

  const processDoc = useMutation(
    orpc.admin.documents.process.mutationOptions({
      onSuccess: ({ started, reason }) => {
        if (started > 0) {
          toast.success("Processing");
        } else {
          toast.error(reason ?? "Not started");
        }
        queryClient.invalidateQueries({ queryKey: orpc.admin.documents.key() });
      },
      onError: (error) => toast.error(error.message),
    })
  );

  if (query.isPending) {
    return <ArticleSkeleton width="wide" />;
  }
  if (query.isError) {
    return <ErrorState error={query.error} name="Document" />;
  }
  const {
    document: doc,
    sourceName,
    extraction,
    events,
    calls,
    body,
  } = query.data;
  const output = asExtraction(extraction?.output);
  const { triage } = doc;

  return (
    <>
      <AdminTitle
        title={doc.title ?? "Untitled document"}
        actions={
          <>
            <a
              href={doc.url}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Original
              <ArrowUpRightIcon aria-hidden="true" />
            </a>
            {doc.status === "fetched" ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => processDoc.mutate({ documentIds: [doc.id] })}
                disabled={processDoc.isPending}
              >
                <PlayIcon aria-hidden="true" />
                Process
              </Button>
            ) : null}
            {/* Only a document that ended short of the ledger can run again (§6.8). */}
            {(doc.status === "failed" || doc.status === "skipped") &&
            doc.bodyKey ? (
              <Button
                size="sm"
                onClick={() => reprocess.mutate({ documentId: doc.id })}
                disabled={reprocess.isPending}
              >
                <RotateCcwIcon aria-hidden="true" />
                Reprocess
              </Button>
            ) : null}
          </>
        }
      />
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <StatusMark status={doc.status} />
        <MetaLine
          items={[
            sourceName,
            languageName(doc.language),
            doc.publishedAt
              ? `published ${formatStamp(doc.publishedAt)}`
              : null,
            `discovered ${formatStamp(doc.discoveredAt)}`,
            doc.bodyChars ? `${formatCount(doc.bodyChars)} chars` : null,
            `${doc.fetchAttempts} fetches`,
            doc.id,
          ]}
        />
      </div>
      {doc.failureReason ? (
        <p className="text-trust-doubtful mb-4 font-mono text-xs">
          {doc.failureReason}
        </p>
      ) : null}
      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Section title="Triage" className="mt-0">
            {triage ? (
              <div className="space-y-1">
                <p className="flex flex-wrap gap-x-3 font-mono text-[11px]">
                  <span
                    className={
                      triage.newsworthy
                        ? "text-trust-confirmed"
                        : "text-muted-foreground"
                    }
                  >
                    {triage.newsworthy ? "newsworthy" : "not newsworthy"}
                  </span>
                  <span>{triage.family}</span>
                  <span>{triage.impact} impact</span>
                </p>
                <p className="text-muted-foreground text-sm">{triage.reason}</p>
              </div>
            ) : (
              <p className="font-display text-muted-foreground text-sm italic">
                None
              </p>
            )}
          </Section>
          <Section title="Events">
            {events.length === 0 ? (
              <p className="font-display text-muted-foreground text-sm italic">
                None
              </p>
            ) : (
              <ul className="divide-y">
                {events.map((e) => (
                  <li key={`${e.id}-${e.occurrenceKey}`} className="py-2">
                    <Link
                      to="/events/$id"
                      params={{ id: e.id }}
                      className="font-display hover:underline"
                    >
                      {e.title}
                    </Link>
                    <MetaLine
                      items={[
                        e.occurrenceKey,
                        `${e.matchConfidence} match`,
                        e.integratedAt
                          ? `integrated ${formatStamp(e.integratedAt)}`
                          : "pending integration",
                      ]}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section
            title="Extraction"
            actions={
              extraction ? (
                <span className="text-muted-foreground font-mono text-[10px]">
                  {extraction.model} · {extraction.promptVersion} ·{" "}
                  {extraction.spansDropped}/{extraction.spansTotal} spans
                  dropped
                </span>
              ) : null
            }
          >
            {output ? (
              <ExtractionView extraction={output} />
            ) : (
              <p className="font-display text-muted-foreground text-sm italic">
                None
              </p>
            )}
          </Section>
          <Section title={`LLM calls · ${calls.length}`}>
            {calls.length === 0 ? (
              <p className="font-display text-muted-foreground text-sm italic">
                None
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Stage</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead className="text-right">Tokens</TableHead>
                    <TableHead className="text-right">ms</TableHead>
                    <TableHead className="text-right">Cost</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="font-mono text-[11px]">
                  {calls.map((call) => (
                    <TableRow key={call.id}>
                      <TableCell>
                        {call.stage}
                        {call.error ? (
                          <div className="text-trust-doubtful">
                            {call.error}
                          </div>
                        ) : null}
                        {call.stopReason && call.stopReason !== "end_turn" ? (
                          <div className="text-trust-contested">
                            {call.stopReason}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {call.model}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(call.inputTokens)}/
                        {formatCount(call.outputTokens)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatCount(call.latencyMs)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatUsdPrecise(call.costUsd)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Section>
        </div>
        <Section title="Body" className="mt-0 min-w-0">
          {body ? (
            <DocumentBody
              body={body}
              ranges={spanRanges(body, output)}
              lang={doc.language}
              className="max-h-[80vh] overflow-y-auto pr-2"
            />
          ) : (
            <EmptyState title="No body text" />
          )}
        </Section>
      </div>
    </>
  );
};

export const Route = createFileRoute("/_auth/admin/documents/$id")({
  component: DocumentPage,
});
