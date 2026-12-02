import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { PENDENTES_KEY, temPendentesNoCache } from "./assistant-pendentes";

describe("ponto de peças em revisão (só cache)", () => {
  it("sem dado no cache, sem ponto", () => {
    expect(temPendentesNoCache(new QueryClient())).toBe(false);
  });

  it("lê a contagem do Início", () => {
    const qc = new QueryClient();
    qc.setQueryData(["dashboard", "oldest-draft"], { count: 5, oldestAt: null });
    expect(temPendentesNoCache(qc)).toBe(true);
  });

  it("vale o dado mais novo: aprovou tudo na Biblioteca, o ponto apaga", async () => {
    const qc = new QueryClient();
    qc.setQueryData(PENDENTES_KEY, 3);
    await new Promise((r) => setTimeout(r, 5));
    qc.setQueryData(["piece-stage-counts"], { draft: 0 });
    expect(temPendentesNoCache(qc)).toBe(false);
  });

  it("dado invalidado não conta", async () => {
    const qc = new QueryClient();
    qc.setQueryData(PENDENTES_KEY, 3);
    await qc.invalidateQueries({ queryKey: PENDENTES_KEY, refetchType: "none" });
    expect(temPendentesNoCache(qc)).toBe(false);
  });
});
