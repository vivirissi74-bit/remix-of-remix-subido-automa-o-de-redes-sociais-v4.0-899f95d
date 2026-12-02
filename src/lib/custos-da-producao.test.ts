import { describe, expect, it } from "vitest";

import { custoDaPeca, custoDoVideo, custosDaProducao } from "./custos-da-producao";

const agora = new Date(2026, 10, 19, 15, 0);
const hoje = new Date(2026, 10, 19, 9, 0).toISOString();
const ontem = new Date(2026, 10, 18, 9, 0).toISOString();
const mesPassado = new Date(2026, 9, 30, 9, 0).toISOString();
// Sonnet 5.5: US$ 2 / US$ 10 por 1M → 10k entrada + 8k saída = US$ 0,10
const SONNET = {
  provider: "anthropic",
  model: "claude-sonnet-5-5",
  input_tokens: 10_000,
  output_tokens: 8_000,
};
const GEMINI = {
  provider: "lovable-gateway",
  model: "google/gemini-3.8-flash",
  input_tokens: 1000,
  output_tokens: 500,
};
const SEM_PRECO = {
  provider: "openai",
  model: "gpt-7-preview",
  input_tokens: 1000,
  output_tokens: 500,
};

describe("custo de cada item", () => {
  it("peça: valor pela chave, créditos da inclusa, sem estimativa sem preço", () => {
    const base = { id: "p", prompt: "x", status: "awaiting_review", created_at: hoje };
    const v = custoDaPeca({ ...base, etapas: { generating: SONNET, classifying: GEMINI } });
    expect(v.tipo).toBe("valor");
    expect(v.tipo === "valor" && v.usd).toBeCloseTo(0.1);
    expect(v.incluso).toBe(true);
    expect(custoDaPeca({ ...base, etapas: { generating: GEMINI } }).tipo).toBe("creditos");
    expect(custoDaPeca({ ...base, etapas: { judging: SEM_PRECO } }).tipo).toBe("sem_estimativa");
    expect(custoDaPeca({ ...base, etapas: { generating: null } }).tipo).toBe("nada");
    const parcial = custoDaPeca({ ...base, etapas: { generating: SONNET, judging: SEM_PRECO } });
    expect(parcial.tipo === "valor" && parcial.parcial).toBe(true);
  });

  it("vídeo: Replicate + HeyGen em dólar; Higgsfield em créditos", () => {
    const base = { id: "v", status: "done", created_at: hoje, titulo: "V" };
    expect(custoDoVideo({ ...base, costs: { replicate_usd_est: 3, heygen_usd_est: 1 } })).toEqual({
      tipo: "valor",
      usd: 4,
      parcial: false,
    });
    expect(
      custoDoVideo({ ...base, costs: { hf_credits_spent: 70.4, replicate_usd_est: 0.5 } }),
    ).toEqual({
      tipo: "higgsfield",
      creditos: 70,
      usd: 0.5,
    });
  });
});

describe("custosDaProducao", () => {
  it("soma hoje e mês, ignora o mês passado e conta edições só no valor", () => {
    const r = custosDaProducao({
      agora,
      pecas: [
        {
          id: "a",
          prompt: "Peça A\nresto",
          status: "awaiting_review",
          created_at: hoje,
          etapas: { generating: SONNET },
        },
        {
          id: "b",
          prompt: "B",
          status: "generating",
          created_at: ontem,
          etapas: { generating: GEMINI },
        },
        {
          id: "c",
          prompt: "C",
          status: "approved",
          created_at: mesPassado,
          etapas: { generating: SONNET },
        },
      ],
      videos: [
        {
          id: "v",
          status: "done",
          created_at: ontem,
          titulo: "Vídeo",
          costs: { replicate_usd_est: 2 },
        },
      ],
      edicoes: [{ created_at: hoje, cost_usd: "0.5" }],
    });
    expect(r.hoje.usd).toBeCloseTo(0.6);
    expect(r.hoje.conteudos).toBe(1);
    expect(r.mes.usd).toBeCloseTo(2.6);
    expect(r.mes.conteudos).toBe(3);
    expect(r.incluso).toBe(true);
    expect(r.parcial).toBe(false);
    expect(r.itens.map((i) => i.id)).toEqual(["a", "b", "v"]);
    expect(r.itens[0].titulo).toBe("Peça A");
    expect(r.itens[1].andando).toBe(true);
  });

  it("parte sem preço marca o total como parcial", () => {
    const r = custosDaProducao({
      agora,
      pecas: [
        {
          id: "a",
          prompt: "A",
          status: "awaiting_review",
          created_at: hoje,
          etapas: { generating: SONNET, judging: SEM_PRECO },
        },
      ],
      videos: [],
      edicoes: [],
    });
    expect(r.parcial).toBe(true);
  });

  it("cada período diz o que houve: inclusa, sem estimativa e Higgsfield só no seu dia", () => {
    const r = custosDaProducao({
      agora,
      pecas: [
        {
          id: "a",
          prompt: "A",
          status: "awaiting_review",
          created_at: ontem,
          etapas: { generating: GEMINI },
        },
        {
          id: "b",
          prompt: "B",
          status: "awaiting_review",
          created_at: hoje,
          etapas: { judging: SEM_PRECO },
        },
      ],
      videos: [
        {
          id: "v",
          status: "done",
          created_at: ontem,
          titulo: "V",
          costs: { hf_credits_spent: 120 },
        },
      ],
      edicoes: [],
    });
    expect(r.hoje).toMatchObject({
      usd: 0,
      conteudos: 1,
      incluso: false,
      semEstimativa: true,
      creditosHiggsfield: 0,
    });
    expect(r.mes).toMatchObject({
      conteudos: 3,
      incluso: true,
      semEstimativa: true,
      creditosHiggsfield: 120,
    });
  });

  it("cancelada sem gasto some; esperando a pessoa não é andamento; amostra não conta", () => {
    const r = custosDaProducao({
      agora,
      pecas: [
        { id: "c", prompt: "C", status: "cancelled", created_at: hoje, etapas: {} },
        {
          id: "a",
          prompt: "A",
          status: "awaiting_angle",
          created_at: hoje,
          etapas: { classifying: GEMINI },
        },
        {
          id: "s",
          prompt: "S",
          status: "done",
          created_at: hoje,
          etapas: { generating: SONNET },
          amostra: true,
        },
      ],
      videos: [
        {
          id: "v",
          status: "awaiting_keyframe_approval",
          created_at: hoje,
          titulo: "V",
          costs: null,
        },
      ],
      edicoes: [],
    });
    expect(r.itens.map((i) => [i.id, i.andando])).toEqual([
      ["a", false],
      ["v", false],
    ]);
    expect(r.hoje.conteudos).toBe(2);
    expect(r.hoje.usd).toBeCloseTo(0.1);
  });
});
