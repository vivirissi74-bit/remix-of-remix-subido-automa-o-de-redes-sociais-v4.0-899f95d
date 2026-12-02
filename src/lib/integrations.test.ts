import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  AI_INTEGRATION_IDS,
  INTEGRATION_BY_ID,
  INTEGRATION_GROUPS,
  INTEGRATION_IDS_NA_TELA,
  resumoDasIntegracoes,
  statusDoHiggsfield,
} from "@/lib/integrations";

// Integrações que saíram da tela (decisão do Samuel de 19/11/2026: fora do
// onboarding, sai do app). Nenhum cartão, seletor ou contagem as mostra. O
// "Claude · editor de vídeo" era inclusa de fachada e repetia o bloco do conector.
const FORA_DA_TELA = ["tavily", "firecrawl", "claude_editor"];

describe("integrações na tela", () => {
  it("a grade e Ajustes › IA não mostram as que saíram", () => {
    for (const id of FORA_DA_TELA) {
      expect(INTEGRATION_IDS_NA_TELA as string[]).not.toContain(id);
      expect(AI_INTEGRATION_IDS as string[]).not.toContain(id);
      expect(Object.keys(INTEGRATION_BY_ID)).not.toContain(id);
    }
  });

  it("nenhum grupo fica vazio nem repete cartão", () => {
    for (const group of INTEGRATION_GROUPS)
      expect(group.ids.length, group.title).toBeGreaterThan(0);
    expect(new Set(INTEGRATION_IDS_NA_TELA).size).toBe(INTEGRATION_IDS_NA_TELA.length);
    expect(INTEGRATION_GROUPS.map((group) => group.title)).toEqual([
      "Inteligência",
      "Vídeo e voz",
      "Publicação",
    ]);
  });

  it("a contagem “N de X” conta os cartões da grade", () => {
    const cartoes = INTEGRATION_GROUPS.reduce((soma, group) => soma + group.ids.length, 0);
    const tudoDesligado = resumoDasIntegracoes((item) =>
      item.kind === "builtin" ? "builtin" : "off",
    );
    expect(tudoDesligado.total).toBe(cartoes);
    // "N de 9": Inteligência 4 (Gemini, OpenAI, Claude pela chave, Treg),
    // Vídeo e voz 4 (Higgsfield, ElevenLabs, Replicate, HeyGen), Publicação 1 (Zernio)
    expect(INTEGRATION_GROUPS.map((group) => group.ids.length)).toEqual([4, 4, 1]);
    expect(tudoDesligado.total).toBe(9);
    // só a inclusa (Gemini) vem pronta: nenhum cartão fica "Ativo" sem ler nada
    expect(tudoDesligado.prontas).toBe(1);
    expect(tudoDesligado.carregando).toBe(false);

    const tudoLigado = resumoDasIntegracoes((item) => (item.kind === "builtin" ? "builtin" : "on"));
    expect(tudoLigado.prontas).toBe(cartoes);
  });

  it("chave recusada não conta como pronta; conferindo vira carregando", () => {
    const recusada = resumoDasIntegracoes((item) =>
      item.id === "openai" ? "recusada" : item.kind === "builtin" ? "builtin" : "on",
    );
    expect(recusada.prontas).toBe(recusada.total - 1);
    const conferindo = resumoDasIntegracoes((item) => (item.id === "zernio" ? "loading" : "on"));
    expect(conferindo.carregando).toBe(true);
  });
});

describe("Higgsfield: o cartão lê o mesmo status de Vídeos", () => {
  const consulta = (data: { connected: boolean; via?: "key" | "login" } | null) => ({
    isLoading: false,
    isError: false,
    data,
  });

  it("conectado só pelo login antigo é conectado, como em Vídeos › Novo", () => {
    expect(statusDoHiggsfield(consulta({ connected: true, via: "login" }), null)).toBe("on");
    // o carimbo de chave recusada não vale para o login
    expect(statusDoHiggsfield(consulta({ connected: true, via: "login" }), "recusada")).toBe("on");
  });

  it("pela chave, a chave recusada não é conectado; sem conexão é desligado", () => {
    expect(statusDoHiggsfield(consulta({ connected: true, via: "key" }), null)).toBe("on");
    expect(statusDoHiggsfield(consulta({ connected: true, via: "key" }), "expirada")).toBe(
      "expirada",
    );
    expect(statusDoHiggsfield(consulta({ connected: false }), null)).toBe("off");
    expect(statusDoHiggsfield(consulta(null), null)).toBe("off");
  });

  it("conferindo e erro seguem a consulta", () => {
    expect(statusDoHiggsfield({ isLoading: true, isError: false, data: undefined }, null)).toBe(
      "loading",
    );
    expect(statusDoHiggsfield({ isLoading: false, isError: true, data: undefined }, null)).toBe(
      "unknown",
    );
  });

  it("a contagem 'N de 9 prontas' conta o Higgsfield pelo login", () => {
    const status = statusDoHiggsfield(consulta({ connected: true, via: "login" }), null);
    const resumo = resumoDasIntegracoes((item) =>
      item.id === "higgsfield" ? status : item.kind === "builtin" ? "builtin" : "off",
    );
    expect(resumo.prontas).toBe(2);
  });
});

describe("assistente", () => {
  it("só abre as integrações que aparecem na tela", () => {
    const fonte = readFileSync(
      fileURLToPath(new URL("../../supabase/functions/assistant-chat/index.ts", import.meta.url)),
      "utf-8",
    );
    const lista = fonte.match(/export const INTEGRACOES = \[([^\]]*)\]/)?.[1] ?? "";
    const ids = [...lista.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect([...ids].sort()).toEqual([...INTEGRATION_IDS_NA_TELA].sort());
  });
});
