import { describe, expect, it } from "vitest";

import { getLanguageName } from "./lang.helper";

describe("getLanguageName", () => {
  it("names a language in that language, whatever the case of the code", () => {
    expect(getLanguageName("FR")).toBe("Français");
    expect(getLanguageName("en")).toBe("English");
  });

  it("falls back to the code when it is not a language", () => {
    expect(getLanguageName("x")).toBe("X");
  });
});
