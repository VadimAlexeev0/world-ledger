import { describe, expect, it } from "vitest";

import { absoluteDates, relativeDates } from "../src/date-phrases";

// Sunday 18 October 2026, evening.
const published = new Date("2026-10-18T19:00:00Z");
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

describe("absoluteDates", () => {
  it("reads a weekday as the last one, with the next as the alternative", () => {
    const [tuesday] = absoluteDates("On Tuesday, the minister said", published);
    expect(tuesday?.start).toBe(day("2026-10-13"));
    expect(tuesday?.ahead).toBe(day("2026-10-20"));
  });

  it("reads the publication's own weekday as that day", () => {
    const [sunday] = absoluteDates("a closed session on Sunday", published);
    expect(sunday?.start).toBe(day("2026-10-18"));
    expect(sunday?.ahead).toBeUndefined();
  });

  it("reads month and day either way round, in the right year", () => {
    expect(
      absoluteDates("On September 10, Axios reported", published)[0]?.start
    ).toBe(day("2026-09-10"));
    expect(absoluteDates("on 20 September, he met", published)[0]?.start).toBe(
      day("2026-09-20")
    );
    expect(absoluteDates("on 3 December it began", published)[0]?.start).toBe(
      day("2025-12-03")
    );
  });

  it("reads a month alone at month precision", () => {
    const [july] = absoluteDates("In July, the Houthis declared", published);
    expect(july).toMatchObject({
      start: day("2026-07-01"),
      precision: "month",
    });
  });
});

describe("relativeDates", () => {
  it("counts from the date just given", () => {
    expect(
      relativeDates("Five days later, he visited", day("2026-09-10"))[0]?.start
    ).toBe(day("2026-09-15"));
    expect(
      relativeDates("The next day, at the ceremony", day("2026-10-16"))[0]
        ?.start
    ).toBe(day("2026-10-17"));
  });
});
