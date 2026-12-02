import { describe, expect, it } from "vitest";

import { montagemUsd, precoPorExecucao } from "./montagem-custo";

const precos = { util_audio_merge: 0.002, util_concat: 0.002, util_captions: 0.005 };

describe("montagemUsd", () => {
  it("3 cenas: 4 merges + 1 junção + o passo final (legenda e volume)", () => {
    expect(montagemUsd(precos, 3, true)).toBeCloseTo(0.015, 6);
  });
  it("sem legenda o passo final ainda nivela o volume: mesmo custo", () => {
    expect(montagemUsd(precos, 3, false)).toBeCloseTo(0.015, 6);
  });
  it("uma cena não junta nada", () => {
    expect(montagemUsd({ util_audio_merge: 0.002, util_captions: 0.005 }, 1, false)).toBeCloseTo(
      0.009,
      6,
    );
  });
  it("utilitário necessário sem preço: sem estimativa", () => {
    expect(montagemUsd({ util_audio_merge: 0.002, util_concat: 0.002 }, 3, false)).toBeNull();
    expect(montagemUsd({ util_audio_merge: 0.002, util_captions: 0.005 }, 3, true)).toBeNull();
  });
});

describe("precoPorExecucao", () => {
  it("lê só per_run", () => {
    expect(precoPorExecucao({ unit: "per_run", usd: 0.056 })).toBe(0.056);
    expect(precoPorExecucao({ unit: "per_second", usd: 0.1 })).toBeNull();
    expect(precoPorExecucao(null)).toBeNull();
  });
});
