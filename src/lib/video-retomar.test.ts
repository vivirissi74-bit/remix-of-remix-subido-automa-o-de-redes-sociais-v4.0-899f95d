import { describe, expect, it } from "vitest";

import { buscaParaGerarDeNovo, erroPedeVideoNovo } from "./video-retomar";

describe("erroPedeVideoNovo", () => {
  it("fala que não cabe na cena pede vídeo novo", () => {
    expect(
      erroPedeVideoNovo({
        error:
          "A fala da cena 2 tem 14 s e o modelo faz cenas de até 10 s: o fim seria cortado. Encurte essa fala ou escolha um modelo com cenas mais longas e crie o vídeo de novo.",
      }),
    ).toBe(true);
  });
  it("erro de provedor continua retomável", () => {
    expect(erroPedeVideoNovo({ error: "Replicate: sem crédito na conta." })).toBe(false);
    expect(erroPedeVideoNovo({ error: null })).toBe(false);
  });
  it("o motor pode marcar direto", () => {
    expect(
      erroPedeVideoNovo({ error: "x", artifacts: { nao_retomavel: { codigo: "fala_nao_cabe" } } }),
    ).toBe(true);
  });
});

describe("buscaParaGerarDeNovo", () => {
  it("vídeo de cenas volta com a ideia", () => {
    expect(buscaParaGerarDeNovo({ brief: { smp: " Banho sem pressa " } })).toEqual({
      rota: "scenes",
      brief: "Banho sem pressa",
    });
  });
  it("com apresentador, volta na rota dele", () => {
    expect(buscaParaGerarDeNovo({ brief: { smp: "x", identity_id: "a1" } }).rota).toBe("presenter");
  });
  it("cada estúdio volta ao seu caminho", () => {
    expect(buscaParaGerarDeNovo({ config: { mode: "remake" } })).toEqual({ modo: "melhorar" });
    expect(buscaParaGerarDeNovo({ config: { mode: "avatar_video" } })).toEqual({ rota: "avatar" });
    expect(buscaParaGerarDeNovo({ config: { mode: "video_agent" } })).toEqual({ rota: "agent" });
  });
});
