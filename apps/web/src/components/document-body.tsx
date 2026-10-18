import { cn } from "@world-ledger/ui/lib/utils";

/** Source text with assertion spans highlighted. */
const DocumentBody = ({
  body,
  ranges,
  lang,
  className,
}: {
  body: string;
  ranges: [number, number][];
  lang?: string | null;
  className?: string;
}) => {
  const parts: { text: string; mark: boolean; at: number }[] = [];
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start >= cursor) {
      if (start > cursor) {
        parts.push({
          text: body.slice(cursor, start),
          mark: false,
          at: cursor,
        });
      }
      parts.push({ text: body.slice(start, end), mark: true, at: start });
      cursor = end;
    }
  }
  if (cursor < body.length) {
    parts.push({ text: body.slice(cursor), mark: false, at: cursor });
  }
  return (
    <div
      lang={lang ?? undefined}
      dir="auto"
      className={cn(
        "font-display text-[15px] leading-relaxed whitespace-pre-wrap",
        className
      )}
    >
      {parts.map((part) =>
        part.mark ? (
          <mark
            key={part.at}
            className="bg-press/15 text-foreground decoration-press/60 underline decoration-1 underline-offset-2"
          >
            {part.text}
          </mark>
        ) : (
          <span key={part.at}>{part.text}</span>
        )
      )}
    </div>
  );
};

export default DocumentBody;
