import { describe, expect, it } from "vitest";

import { createWikidata } from "../src/wikidata/search";

// A citizenship with no end, as Wikidata gives a Russian official's Soviet one.
const citizenship = (qid: string) => ({
  rank: "normal",
  mainsnak: {
    snaktype: "value",
    datavalue: { type: "wikibase-entityid", value: { id: qid } },
  },
});

const ISO: Record<string, string> = { Q15180: "SU", Q159: "RU" };

const fakeFetch = ((url: string | URL | Request) => {
  const params = new URL(String(url)).searchParams;
  if (params.get("action") === "wbgetclaims") {
    const code = ISO[params.get("entity") ?? ""];
    const claims = code
      ? {
          P297: [
            {
              rank: "normal",
              mainsnak: {
                snaktype: "value",
                datavalue: { type: "string", value: code },
              },
            },
          ],
        }
      : {};
    return Promise.resolve(Response.json({ claims }));
  }
  const ids = (params.get("ids") ?? "").split("|");
  const entities = Object.fromEntries(
    ids.map((id) => [
      id,
      id === "Q312"
        ? {
            id,
            labels: { en: { value: "Anton Siluanov" } },
            descriptions: { en: { value: "Russian economist" } },
            claims: { P27: [citizenship("Q15180"), citizenship("Q159")] },
          }
        : { id, labels: { en: { value: id } } },
    ])
  );
  return Promise.resolve(Response.json({ entities }));
}) as typeof fetch;

describe("an item's country", () => {
  it("passes over a country that no longer exists", async () => {
    const wikidata = createWikidata({
      fetch: fakeFetch,
      userAgent: "test",
      wait: () => Promise.resolve(),
      spacingMs: 0,
    });
    const item = await wikidata.item("Q312");
    expect(item?.country).toBe("RU");
  });
});
