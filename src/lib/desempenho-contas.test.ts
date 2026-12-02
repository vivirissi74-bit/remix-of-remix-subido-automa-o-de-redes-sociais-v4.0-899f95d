import { describe, expect, it } from "vitest";

import { contaDoEscopo, naOrdemDeContas } from "@/lib/desempenho-contas";

// Desempenho: uma conta por vez, abre na primeira da lista (decisão revista em 23/11/2026).

const A = { accountId: "a", platform: "instagram", username: "lojaa" };
const B = { accountId: "b", platform: "instagram", username: "lojab" };

describe("desempenho com várias contas", () => {
  it("abre na primeira conta da lista", () => {
    expect(contaDoEscopo([A, B], null)).toBe(A);
  });

  it("a escolhida (salva ou pelo link de Contas) vale enquanto ainda é medida", () => {
    expect(contaDoEscopo([A, B], "b")).toBe(B);
  });

  it("conta escolhida que saiu (desconectada ou fora do plano) volta para a primeira", () => {
    expect(contaDoEscopo([A, B], "removida")).toBe(A);
    expect(contaDoEscopo([A], "b")).toBe(A);
  });

  it("a ordem é a de Contas: redes que publicam peças primeiro, ordem do Zernio no grupo", () => {
    const T = { accountId: "t", platform: "tiktok", username: "lojat" };
    const ordem = naOrdemDeContas([T, A, B], ["instagram", "linkedin"]);
    expect(ordem.map((c) => c.accountId)).toEqual(["a", "b", "t"]);
    expect(contaDoEscopo(ordem, null)).toBe(A);
  });

  it("com uma conta, ela; sem conta medida, nenhuma", () => {
    expect(contaDoEscopo([A], null)).toBe(A);
    expect(contaDoEscopo([], "a")).toBeNull();
  });
});
