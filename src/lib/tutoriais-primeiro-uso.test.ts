import { describe, expect, it } from "vitest";

import {
  chaveNoMetadado,
  dadoDoVisto,
  ehRotaDeEntrada,
  lerVisto,
  mostrarSozinho,
  type SinaisDoPrimeiroUso,
} from "@/lib/tutoriais-primeiro-uso";

const NOVO: SinaisDoPrimeiroUso = {
  logado: true,
  admin: true,
  usou: false,
  visto: false,
  caminho: "/criar",
};

describe("vídeos de primeiro uso", () => {
  it("abre sozinho para o admin que nunca usou nem viu, na tela de entrada", () => {
    expect(mostrarSozinho("modelo-de-referencia", NOVO)).toBe(true);
    expect(mostrarSozinho("video-com-ia", { ...NOVO, caminho: "/videos" })).toBe(true);
    expect(mostrarSozinho("video-com-ia", { ...NOVO, caminho: "/videos/novo/" })).toBe(true);
  });

  it("quem não é admin nunca vê", () => {
    expect(mostrarSozinho("modelo-de-referencia", { ...NOVO, admin: false })).toBe(false);
  });

  it("sinal desconhecido não abre (fail-closed)", () => {
    expect(mostrarSozinho("modelo-de-referencia", { ...NOVO, admin: undefined })).toBe(false);
    expect(mostrarSozinho("modelo-de-referencia", { ...NOVO, usou: undefined })).toBe(false);
    expect(mostrarSozinho("modelo-de-referencia", { ...NOVO, logado: false })).toBe(false);
    expect(mostrarSozinho("modelo-de-referencia", { ...NOVO, visto: undefined })).toBe(false);
  });

  it("quem já usou ou já viu não vê de novo", () => {
    expect(mostrarSozinho("modelo-de-referencia", { ...NOVO, usou: true })).toBe(false);
    expect(mostrarSozinho("modelo-de-referencia", { ...NOVO, visto: true })).toBe(false);
  });

  it("só nas telas de entrada; o onboarding e o acompanhamento do Criar ficam de fora", () => {
    expect(ehRotaDeEntrada("modelo-de-referencia", "/criar")).toBe(true);
    expect(ehRotaDeEntrada("modelo-de-referencia", "/criar/abc-123")).toBe(false);
    expect(ehRotaDeEntrada("modelo-de-referencia", "/onboarding")).toBe(false);
    expect(ehRotaDeEntrada("video-com-ia", "/videos/abc-123")).toBe(false);
    expect(ehRotaDeEntrada("video-com-ia", "/criar")).toBe(false);
  });

  it("cada vídeo tem a própria chave: marcar um não marca o outro", () => {
    const dado = dadoDoVisto("modelo-de-referencia", "pulou", new Date("2026-11-20T12:00:00Z"));
    expect(dado).toEqual({
      "tutorial_modelo-de-referencia": { visto_em: "2026-11-20T12:00:00.000Z", como: "pulou" },
    });
    expect(lerVisto(dado, "modelo-de-referencia")).toEqual({
      visto_em: "2026-11-20T12:00:00.000Z",
      como: "pulou",
    });
    expect(lerVisto(dado, "video-com-ia")).toBeNull();
    expect(chaveNoMetadado("video-com-ia")).toBe("tutorial_video-com-ia");
  });

  it("lê o metadado sem confiar no formato", () => {
    expect(lerVisto(null, "video-com-ia")).toBeNull();
    expect(lerVisto({ "tutorial_video-com-ia": "x" }, "video-com-ia")).toBeNull();
    expect(lerVisto({ "tutorial_video-com-ia": { visto_em: 7 } }, "video-com-ia")).toBeNull();
    expect(
      lerVisto({ "tutorial_video-com-ia": { visto_em: "2026-11-20", como: "?" } }, "video-com-ia"),
    ).toEqual({ visto_em: "2026-11-20", como: "assistiu" });
  });
});
