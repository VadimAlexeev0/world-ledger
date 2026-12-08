import { describe, expect, it } from "vitest";

import { createCitationChecker } from "../src/citations";
import { numberedText, splitSentences } from "../src/sentences";

const texts = (body: string) => splitSentences(body).map((s) => s.text);

describe("splitSentences", () => {
  it("numbers sentences from 1 with offsets into the body", () => {
    const body = "First one.  Second one!\nThird line?";
    const sentences = splitSentences(body);
    expect(sentences.map((s) => s.n)).toEqual([1, 2, 3]);
    for (const s of sentences) {
      expect(body.slice(s.start, s.end)).toBe(s.text);
    }
    expect(sentences.map((s) => s.paragraph)).toEqual([0, 0, 1]);
  });

  it("does not break after titles, ranks, initials and dotted abbreviations", () => {
    expect(
      texts(
        "The U.S. Army said Mr. Smith left. Gen. Ali Shamkhani met John F. Kennedy Jr. on Monday."
      )
    ).toEqual([
      "The U.S. Army said Mr. Smith left.",
      "Gen. Ali Shamkhani met John F. Kennedy Jr. on Monday.",
    ]);
  });

  it("does not break after a rank's bracketed status", () => {
    expect(
      texts(
        "His seat passes to Col. (res.) Nir Hagbi, who backs the government. The vote is on Thursday."
      )
    ).toEqual([
      "His seat passes to Col. (res.) Nir Hagbi, who backs the government.",
      "The vote is on Thursday.",
    ]);
  });

  it("never joins across a line break", () => {
    expect(
      texts("Andrew Wasike\n20 October 2026\nTigray rebels claimed it.")
    ).toEqual([
      "Andrew Wasike",
      "20 October 2026",
      "Tigray rebels claimed it.",
    ]);
  });

  it("splits Arabic, Chinese and Russian", () => {
    expect(
      texts("قال المتحدث إن الهجوم وقع صباح اليوم. وأضاف أن ثلاثة قتلوا.")
    ).toHaveLength(2);
    expect(texts("据新华社报道，会议于周一举行。双方达成协议。")).toHaveLength(
      2
    );
    expect(texts("Он сказал: «Мы готовы». Затем ушёл.")).toHaveLength(2);
  });

  it("joins a list marker to what follows", () => {
    expect(texts("1. The first point is this.")).toEqual([
      "1. The first point is this.",
    ]);
  });

  it("writes the body for a model with numbers and escaped markup", () => {
    expect(numberedText(splitSentences("A <b> & c.\nNext one."))).toBe(
      "[s1] A &lt;b&gt; &amp; c.\n\n[s2] Next one."
    );
  });
});

describe("createCitationChecker", () => {
  const body =
    "Houthi media say 'Saudi enemy' strikes killed 12 in Yemen. The coalition denied it.\nRiyadh said nothing more.";
  const check = createCitationChecker(body, splitSentences(body));

  it("resolves sentences to verbatim text", () => {
    const result = check({ sentences: [1, 2] });
    expect(result.ok && result.span.text).toBe(
      "Houthi media say 'Saudi enemy' strikes killed 12 in Yemen. The coalition denied it."
    );
  });

  it("cuts a quote from inside the cited sentence, typography aside", () => {
    const result = check({ sentences: [1], quote: "‘Saudi enemy’" });
    expect(result.ok && result.span).toMatchObject({
      text: "'Saudi enemy'",
      quoted: true,
    });
    if (result.ok) {
      expect(body.slice(result.span.start, result.span.end)).toBe(
        result.span.text
      );
    }
  });

  it("forgives quotation marks the sentence does not open with", () => {
    const quoted = 'She said: "It failed. That was the excuse." He left.';
    const result = createCitationChecker(
      quoted,
      splitSentences(quoted)
    )({
      sentences: [2],
      quote: '"That was the excuse."',
    });
    expect(result.ok && result.span.text).toBe("That was the excuse.");
  });

  it("says what a missing sentence is", () => {
    const result = check({ sentences: [9] });
    expect(!result.ok && result.error).toContain("s9 does not exist");
  });

  it("refuses scattered sentences", () => {
    const result = check({ sentences: [1, 3] });
    expect(!result.ok && result.error).toContain("consecutive");
  });

  it("quotes the sentence back when the quote is not in it", () => {
    const result = check({ sentences: [2], quote: "killed 12" });
    expect(!result.ok && result.error).toContain(
      'which reads: "The coalition denied it."'
    );
  });
});
