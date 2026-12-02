import { describe, expect, it } from "vitest";

import {
  LEGENDA_MAX_PADRAO,
  efeitoNaPecaForaDaRevisao,
  estadoDoSalvar,
  legendaMudou,
  limiteDaLegenda,
  mudancasParaDesfazer,
} from "./caption-edit";

describe("caption-edit", () => {
  it("limite: o da rede, constante (F5: channels.config não muda)", () => {
    expect(limiteDaLegenda(undefined)).toBe(LEGENDA_MAX_PADRAO);
    expect(limiteDaLegenda({ caption_max_chars: 1500 })).toBe(LEGENDA_MAX_PADRAO);
    expect(limiteDaLegenda({ caption_max_chars: "1500" })).toBe(LEGENDA_MAX_PADRAO);
    expect(limiteDaLegenda({ caption_max_chars: 10 })).toBe(LEGENDA_MAX_PADRAO);
  });

  it("espaço nas pontas e quebra do Windows não contam como mudança", () => {
    expect(legendaMudou("  Oi\r\nTudo ", "Oi\nTudo")).toBe(false);
    expect(legendaMudou("Oi, tudo", "Oi\nTudo")).toBe(true);
  });

  it("conta só as legendas guardadas para desfazer", () => {
    expect(mudancasParaDesfazer({ edicoes_legenda: ["a", 2, "b"] })).toBe(2);
    expect(mudancasParaDesfazer({})).toBe(0);
    expect(mudancasParaDesfazer(null)).toBe(0);
  });

  it("salvar só com mudança, sem vazio e dentro do limite", () => {
    expect(estadoDoSalvar("Oi", "Oi", 100)).toEqual({ pode: false });
    expect(estadoDoSalvar("  ", "Oi", 100).motivo).toContain("vazia");
    expect(estadoDoSalvar("a".repeat(101), "Oi", 100).motivo).toContain("101 de 100");
    expect(estadoDoSalvar("Nova", "Oi", 100)).toEqual({ pode: true });
  });

  it("peça publicada: o post publicado não muda", () => {
    expect(efeitoNaPecaForaDaRevisao("published")).toContain("O post publicado não muda");
    expect(efeitoNaPecaForaDaRevisao("approved")).toContain(
      "agendamento segue com a legenda antiga",
    );
  });
});
