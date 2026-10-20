import { formatWhen, plural } from "@world-ledger/reader/format";
import { ftsQuery } from "@world-ledger/reader/search";
import type {
  SearchHit,
  SearchKind,
  SearchView,
} from "@world-ledger/reader/views/search";
import { SearchIcon } from "lucide-react";
import { useEffect, useId, useState } from "react";

import { Avatar } from "../avatar";
import { useNow } from "../data/now";
import { useSearchView } from "../data/views";
import { MetaLine, Row, Rows } from "../detail";
import { RefLink } from "../peek/ref-link";
import { EmptyLine, ErrorState, SkeletonLines } from "../states";
import { useVisit } from "../trail";

// The full results page (DESIGN.md §5.2): stories, people and places, events and claims, each
// group with its best matches as rows, the same rows as sheets.

const GROUP_NAMES: Record<SearchKind, string> = {
  story: "Stories",
  entity: "People, places and organisations",
  event: "Events",
  claim: "Claims",
};

const TYPE_DELAY_MS = 250;

const HitRow = ({ hit }: { hit: SearchHit }) => {
  const now = useNow();
  const when =
    hit.at === null ? null : formatWhen({ at: hit.at, precision: "day" }, now);
  return (
    <Row
      lead={
        hit.ref.type === "entity" ? (
          <Avatar name={hit.title} image={hit.image} size={36} />
        ) : (
          <span className="rd-footnote text-rd-ink-3">{when}</span>
        )
      }
    >
      <RefLink
        target={hit.ref}
        plain
        className={
          hit.ref.type === "claim"
            ? "rd-callout text-rd-ink hover:underline"
            : "rd-headline text-rd-ink hover:underline"
        }
      >
        {hit.title}
      </RefLink>
      {hit.standing ? (
        <MetaLine
          standing={hit.standing}
          parts={[hit.subtitle]}
          className="mt-1"
        />
      ) : (
        <p className="rd-footnote text-rd-ink-3 mt-1 first-letter:uppercase">
          {hit.subtitle}
        </p>
      )}
    </Row>
  );
};

const Results = ({ view }: { view: SearchView }) =>
  view.groups.length === 0 ? (
    <EmptyLine>Nothing in the ledger matches “{view.query}”.</EmptyLine>
  ) : (
    <div className="space-y-14">
      {view.groups.map((group) => (
        <section key={group.kind} aria-label={GROUP_NAMES[group.kind]}>
          <h2 className="rd-title-3 mb-3 flex items-baseline gap-2">
            {GROUP_NAMES[group.kind]}
            <span className="rd-footnote text-rd-ink-3 font-normal">
              {group.total > group.hits.length
                ? `best ${group.hits.length} of ${group.total}`
                : plural(group.total, "match", "matches")}
            </span>
          </h2>
          <Rows>
            {group.hits.map((hit) => (
              <HitRow key={`${hit.ref.type}${hit.ref.id}`} hit={hit} />
            ))}
          </Rows>
        </section>
      ))}
    </div>
  );

/** Search results for a query kept in the address, so a search can be shared and returned to. */
export const SearchPage = ({
  q,
  onQuery,
}: {
  q: string;
  onQuery: (q: string) => void;
}) => {
  const [text, setText] = useState(q);
  // A query that arrives in the address from elsewhere, such as the palette, fills the field.
  const [shownQ, setShownQ] = useState(q);
  if (q !== shownQ) {
    setShownQ(q);
    setText(q);
  }
  const inputId = useId();
  useVisit(`/search?q=${encodeURIComponent(q)}`, q ? `Search: ${q}` : "Search");
  // Typing settles before the address and the results follow it.
  useEffect(() => {
    if (text === q) {
      return;
    }
    const timer = setTimeout(() => onQuery(text), TYPE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text, q, onQuery]);
  const query = useSearchView(q, true);
  const searchable = ftsQuery(q) !== null;
  return (
    <div className="rd-page pb-24">
      <header className="tablet:pt-12 max-w-[42.5rem] pt-8 pb-10">
        <h1 className="rd-display">Search</h1>
        <label
          htmlFor={inputId}
          className="bg-rd-tile rounded-rd-panel mt-6 flex items-center gap-3 px-4"
        >
          <SearchIcon
            className="text-rd-ink-3 size-5 shrink-0"
            aria-hidden="true"
          />
          <span className="sr-only">
            Search stories, people, places and claims
          </span>
          <input
            id={inputId}
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Stories, people, places, claims"
            className="placeholder:text-rd-ink-3 rd-title-3 h-14 min-w-0 flex-1 bg-transparent font-normal outline-none"
          />
        </label>
      </header>
      <div className="max-w-[56rem]">
        {!searchable && (
          <EmptyLine>Type a word or two: every word must appear.</EmptyLine>
        )}
        {searchable && query.error && (
          <ErrorState
            what="results"
            onRetry={() => {
              query.refetch();
            }}
          />
        )}
        {searchable && !query.error && query.data && (
          <Results view={query.data} />
        )}
        {searchable && !(query.error || query.data) && (
          <div aria-busy="true">
            <output className="sr-only">Searching</output>
            <SkeletonLines lines={4} className="rd-headline" />
          </div>
        )}
      </div>
    </div>
  );
};
