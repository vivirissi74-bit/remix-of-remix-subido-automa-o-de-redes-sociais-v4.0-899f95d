import { describe, expect, it } from "vitest";

import { estimativaDoCriar } from "./gerar-gate";

const GW = { driver: "lovable-gateway", model: "google/gemini-3.8-flash" };
const SONNET = { driver: "anthropic", model: "claude-sonnet-5-5" };
const GROK_IMG = { driver: "xai", model: "grok-imagine-image-2.0" };
const FLARE = { driver: "openai", model: "gpt-image-2.6-flare" };
const cot = { valor: 5.42, data: "2026-11-19" };
const NOMES: Record<string, string> = {
  "claude-sonnet-5-5": "Claude Sonnet 5.5",
  "google/gemini-3.8-flash": "Gemini 3.8 Flash",
};
const base = {
  viaConector: false,
  nomes: {
    texto: (c: { model: string }) => NOMES[c.model] ?? c.model,
    imagem: "Gemini 3 Pro Image",
  },
  slides: 5,
  comModelo: false,
  slidesComoImagem: false,
  cotacao: cot,
};

describe("estimativaDoCriar", () => {
  it("tudo incluso: créditos do Lovable, sem R$ 0", () => {
    const e = estimativaDoCriar({
      ...base,
      papeis: { router: GW, generator: GW, judge: GW },
      imagem: GW,
    });
    expect(e.resumo).toBe("Gemini incluso · usa os créditos de IA do Lovable");
    expect(e.resumo).not.toMatch(/R\$ 0|grátis/);
  });

  it("texto pela chave: faixa em real pelos tokens medidos, fotos pelos créditos", () => {
    const e = estimativaDoCriar({
      ...base,
      papeis: { router: SONNET, generator: SONNET, judge: SONNET },
      imagem: GW,
    });
    // (18.100 × 2 + 6.500 × 10) / 1M = US$ 0,1012 → R$ 0,55; × 1,6 → R$ 0,88
    expect(e.resumo).toBe(
      "≈ R$ 0,55 a R$ 0,88 na sua chave da Anthropic · fotos pelos créditos de IA do Lovable · cotação de 19/11",
    );
    expect(e.linhas).toContainEqual({ rotulo: "Total", valor: "R$ 0,55 a R$ 0,88" });
    expect(e.linhas.at(-1)?.rotulo).toBe("Dólar a R$ 5,42, cotação do Banco Central de 19/11");
  });

  it("sem cotação: em dólar e avisa", () => {
    const e = estimativaDoCriar({
      ...base,
      cotacao: null,
      papeis: { router: SONNET, generator: SONNET, judge: SONNET },
      imagem: GW,
    });
    expect(e.resumo).toMatch(
      /^≈ US\$ 0,10 a US\$ 0,16 .* sem a cotação do dólar de hoje, valor em dólar$/,
    );
  });

  it("modelo sem preço conferido: Sem estimativa, a linha não some", () => {
    const e = estimativaDoCriar({
      ...base,
      papeis: {
        router: SONNET,
        generator: { driver: "openai", model: "gpt-7-preview" },
        judge: SONNET,
      },
      imagem: GW,
    });
    expect(e.resumo).toBe(
      "Sem estimativa: gpt-7-preview ainda não tem preço conferido; é cobrado na sua chave do provedor",
    );
  });

  it("slides como imagem com preço por imagem: N slides × preço + texto", () => {
    const e = estimativaDoCriar({
      ...base,
      slidesComoImagem: true,
      nomes: { ...base.nomes, imagem: "Grok Imagine 2.0" },
      papeis: { router: SONNET, generator: SONNET, judge: SONNET },
      imagem: GROK_IMG,
    });
    // 5 × US$ 0,04 = US$ 0,20 → R$ 1,08; texto R$ 0,55
    expect(e.resumo).toBe(
      "Total ≈ R$ 1,63 · 5 slides × R$ 0,22 + texto ≈ R$ 0,55 · cotação de 19/11",
    );
    expect(e.linhas).toContainEqual({
      rotulo: "Se algum slide precisar refazer (até 6 por slide)",
      valor: "até R$ 6,50",
    });
  });

  it("imagem pela chave sem preço por imagem (GPT Image): fotos pelos créditos, troca sem estimativa", () => {
    const e = estimativaDoCriar({
      ...base,
      nomes: { ...base.nomes, imagem: "GPT Image 2.6 Flare" },
      papeis: { router: GW, generator: GW, judge: GW },
      imagem: FLARE,
    });
    expect(e.resumo).toMatch(
      /^Gemini incluso · usa os créditos de IA do Lovable\. As primeiras fotos/,
    );
    expect(e.linhas).toContainEqual({
      rotulo: "Trocar uma foto · GPT Image 2.6 Flare (fora do total, só quando você trocar)",
      valor: "Sem estimativa",
    });
  });

  it("pelo conector: assinatura, sem detalhe", () => {
    const e = estimativaDoCriar({
      ...base,
      viaConector: true,
      papeis: { router: SONNET, generator: SONNET, judge: SONNET },
      imagem: GW,
    });
    expect(e.linhas).toEqual([]);
    expect(e.resumo).toMatch(/assinatura/);
  });

  it("com modelo e texto pago: o redesenho de cada slide aparece, sem estimativa", () => {
    const e = estimativaDoCriar({
      ...base,
      comModelo: true,
      papeis: { router: SONNET, generator: SONNET, judge: SONNET },
      imagem: GW,
    });
    expect(e.resumo).toMatch(/\+ redesenho dos slides sem estimativa/);
    expect(e.linhas).toContainEqual({
      rotulo:
        "Redesenho de 5 slides no estilo do modelo · Claude Sonnet 5.5, uma chamada por slide",
      valor: "Sem estimativa",
    });
  });

  it("imagem pela chave com preço: a troca de foto em real traz a cotação", () => {
    const e = estimativaDoCriar({
      ...base,
      papeis: { router: GW, generator: GW, judge: GW },
      imagem: GROK_IMG,
    });
    expect(e.linhas).toContainEqual({
      rotulo: "Trocar uma foto · Gemini 3 Pro Image (fora do total, só quando você trocar)",
      valor: "R$ 0,22 cada",
    });
    expect(e.linhas.at(-1)?.rotulo).toMatch(/cotação do Banco Central de 19\/11/);
  });

  it("tudo incluso com slides como imagem: detalhe com slides e a cota", () => {
    const e = estimativaDoCriar({
      ...base,
      comModelo: true,
      slidesComoImagem: true,
      papeis: { router: GW, generator: GW, judge: GW },
      imagem: GW,
    });
    expect(e.linhas).toContainEqual({
      rotulo:
        "Slides como imagem · Gemini 3 Pro Image · 5 slides, até 6 imagens por slide (até 30 da cota)",
      valor: "créditos de IA do Lovable",
    });
  });
});
