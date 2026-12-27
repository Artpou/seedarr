import { describe, expect, it } from "vitest";

import { hasPointerMoved } from "./use-still-hover-open";

describe("hasPointerMoved", () => {
  it("ignores jitter under the stillness threshold", () => {
    expect(hasPointerMoved({ x: 10, y: 10 }, { x: 14, y: 13 })).toBe(false);
  });

  it("detects a real cursor move", () => {
    expect(hasPointerMoved({ x: 10, y: 10 }, { x: 20, y: 10 })).toBe(true);
  });
});
