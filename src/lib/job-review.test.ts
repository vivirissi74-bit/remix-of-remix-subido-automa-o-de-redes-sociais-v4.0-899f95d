import { describe, expect, it } from "vitest";

import {
  destinoDaRevisao,
  jobEsperaRevisao,
  mostraRevisaoPendente,
  pecaEsperaRevisao,
  statusDasPecasPorJob,
} from "./job-review";

describe("geração pendente de revisão olha as peças, não só o job", () => {
  it("job em awaiting_review com peça em rascunho é pendência", () => {
    expect(jobEsperaRevisao("awaiting_review", ["draft"])).toBe(true);
    expect(jobEsperaRevisao("awaiting_review", ["approved", "draft"])).toBe(true);
  });

  it("todas as peças já decididas: não é pendência", () => {
    for (const status of ["approved", "published", "rejected", "archived"]) {
      expect(jobEsperaRevisao("awaiting_review", [status])).toBe(false);
    }
    expect(
      jobEsperaRevisao("awaiting_review", ["approved", "published", "rejected", "archived"]),
    ).toBe(false);
  });

  it("job sem peça sobrando (excluídas) não tem o que revisar", () => {
    expect(jobEsperaRevisao("awaiting_review", [])).toBe(false);
  });

  it("peças ainda não lidas: mantém a pendência em vez de esconder", () => {
    expect(jobEsperaRevisao("awaiting_review", undefined)).toBe(true);
  });

  it("outros status do job nunca são revisão pendente", () => {
    for (const status of ["done", "failed", "adapting", "awaiting_angle", "cancelled"]) {
      expect(jobEsperaRevisao(status, ["draft"])).toBe(false);
    }
  });

  it("só rascunho espera decisão", () => {
    expect(pecaEsperaRevisao("draft")).toBe(true);
    expect(pecaEsperaRevisao("approved")).toBe(false);
  });
});

describe("linha em revisão no Início", () => {
  it("não aparece enquanto o status das peças é relido", () => {
    expect(mostraRevisaoPendente("awaiting_review", ["draft"], true)).toBe(false);
    expect(mostraRevisaoPendente("awaiting_review", undefined, true)).toBe(false);
  });
  it("com a leitura em dia segue as peças", () => {
    expect(mostraRevisaoPendente("awaiting_review", ["draft"], false)).toBe(true);
    expect(mostraRevisaoPendente("awaiting_review", ["approved"], false)).toBe(false);
    expect(mostraRevisaoPendente("adapting", ["draft"], false)).toBe(false);
  });
});

describe("destino da etapa Revisão", () => {
  it("esperando revisão leva aos rascunhos", () => {
    expect(destinoDaRevisao(false, [{ id: "p1" }])).toEqual({
      to: "/biblioteca",
      search: { status: "draft" },
      titulo: "Revisar na Biblioteca",
    });
  });
  it("já revisada nunca leva ao filtro de rascunho", () => {
    const uma = destinoDaRevisao(true, [{ id: "p1" }]);
    expect(uma).toEqual({
      to: "/biblioteca/$pieceId",
      params: { pieceId: "p1" },
      titulo: "Abrir a peça",
    });
    for (const pieces of [[], [{ id: "p1" }, { id: "p2" }]]) {
      const destino = destinoDaRevisao(true, pieces);
      expect(destino.to).toBe("/biblioteca");
      expect(destino.search).toBeUndefined();
      expect(destino.titulo).not.toMatch(/Revisar/);
    }
  });
});

describe("status das peças por job", () => {
  it("agrupa por job e inclui o job sem peça", () => {
    expect(
      statusDasPecasPorJob(
        ["a", "b", "c"],
        [
          { job_id: "a", status: "approved" },
          { job_id: "a", status: "draft" },
          { job_id: "b", status: "published" },
          { job_id: "z", status: "draft" },
          { job_id: null, status: "draft" },
        ],
      ),
    ).toEqual({ a: ["approved", "draft"], b: ["published"], c: [] });
  });
});
