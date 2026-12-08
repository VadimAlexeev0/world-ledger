import { describe, expect, it } from "vitest";

import { namesAreNear } from "../src/entity-names";

const words = (...w: string[]) => new Set(w);

describe("names put to the registry's race check", () => {
  it("are near when most of the shorter name is shared", () => {
    expect(
      namesAreNear(
        words("abdel", "fatteh", "sisi"),
        words("abdel", "fatah", "sisi")
      )
    ).toBe(true);
    expect(namesAreNear(words("reuters"), words("thomson", "reuters"))).toBe(
      true
    );
  });

  it("are not near on a shared given name or one common word", () => {
    expect(
      namesAreNear(words("sergey", "shoigu"), words("sergey", "galuzin"))
    ).toBe(false);
    expect(
      namesAreNear(
        words("lithuanian"),
        words("federal", "laboratory", "agricultural", "paulo")
      )
    ).toBe(false);
  });
});
