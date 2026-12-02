import { describe, expect, it } from "vitest";

import { isUuid } from "./uuid";

describe("isUuid", () => {
  it("aceita o id do banco", () => {
    expect(isUuid("3f9a1c2e-0b7d-4e5f-9a8b-1c2d3e4f5a6b")).toBe(true);
    expect(isUuid("3F9A1C2E-0B7D-4E5F-9A8B-1C2D3E4F5A6B")).toBe(true);
  });
  it("recusa link quebrado", () => {
    expect(isUuid("abc")).toBe(false);
    expect(isUuid("3f9a1c2e-0b7d-4e5f-9a8b-1c2d3e4f5a6")).toBe(false);
    expect(isUuid("")).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
});
