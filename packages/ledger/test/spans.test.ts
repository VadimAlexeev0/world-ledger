import { describe, expect, it } from "vitest";

import { createSpanVerifier } from "../src/spans";

const text =
  "Officials said on Monday that “at least 12 people” were killed.\n\nThe ministry—citing local sources—denied it.";

describe("createSpanVerifier", () => {
  const verify = createSpanVerifier(text);

  it("finds spans despite typographic normalization", () => {
    const span = verify(
      'Officials said on Monday that "at least 12 people" were killed.'
    );
    expect(span?.text).toBe(
      "Officials said on Monday that “at least 12 people” were killed."
    );
    expect(span?.start).toBe(0);
  });

  it("collapses whitespace and dashes", () => {
    const span = verify("killed. The ministry-citing local sources-denied it.");
    expect(span?.text).toBe(
      "killed.\n\nThe ministry—citing local sources—denied it."
    );
    expect(text.slice(span?.start, span?.end)).toBe(span?.text);
  });

  it("rejects paraphrases and short spans", () => {
    expect(verify("Officials said twelve people died.")).toBeNull();
    expect(verify("denied it")).toBeNull();
  });

  it("cuts a long quote with a slip or two from the document as written", () => {
    const turkish =
      "Savcılık, şüphelinin İstanbul'a aktarılmasının ardından tutuklanması talebiyle mahkemeye sevk edileceğini açıkladı. Dosya yarın hâkime gönderilecektir.";
    const verifyTurkish = createSpanVerifier(turkish);
    const slipped = verifyTurkish(
      "Savcılık, şüphelinin İstanbul'a aktarılmasının ardındin tutuklanması talebiyle mahkemeye sevk edileceğini açıkladı."
    );
    expect(slipped?.text).toBe(
      "Savcılık, şüphelinin İstanbul'a aktarılmasının ardından tutuklanması talebiyle mahkemeye sevk edileceğini açıkladı."
    );
    expect(turkish.slice(slipped?.start, slipped?.end)).toBe(slipped?.text);
    const dropped = verifyTurkish(
      "talebiyle mahkemeye sevk edileceğini açıkladı. Dosya yarın hâkime gönderilecekti."
    );
    expect(dropped?.text).toBe(
      "talebiyle mahkemeye sevk edileceğini açıkladı. Dosya yarın hâkime gönderilecektir."
    );
  });

  it("does not snap short quotes, rewordings or a quote two passages fit", () => {
    expect(
      verify("Officials said on Monday that at least 13 people")
    ).toBeNull();
    expect(
      verify(
        "Officials said on Monday that at least twelve people had been killed."
      )
    ).toBeNull();
    const twice =
      "The council voted to close the northern bridge on Monday. Later, the council voted to close the southern bridge on Monday.";
    expect(
      createSpanVerifier(twice)(
        "the council voted to close the eastern bridge on Monday."
      )
    ).toBeNull();
  });

  it("handles non-Latin scripts", () => {
    const russian = "Министр заявил: «Мы не наносили удар».";
    const span = createSpanVerifier(russian)(
      'Министр заявил: "Мы не наносили удар".'
    );
    expect(span?.text).toBe(russian);
  });
});
