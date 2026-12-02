import { describe, expect, it } from "vitest";

import { ADMIN_ITEMS, NAV_ITEMS } from "@/components/app-nav";

describe("menu", () => {
  it("Vídeos aparece para todo usuário logado (decisão D3)", () => {
    expect(NAV_ITEMS.map((i) => i.to)).toContain("/videos");
    expect(ADMIN_ITEMS.map((i) => i.to)).not.toContain("/videos");
  });

  it("Ajustes continua só de admin", () => {
    expect(ADMIN_ITEMS.map((i) => i.to)).toContain("/config");
    expect(NAV_ITEMS.map((i) => i.to)).not.toContain("/config");
  });
});
