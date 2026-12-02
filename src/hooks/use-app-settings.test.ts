import { describe, expect, it } from "vitest";

import {
  comModelosVigentes,
  modelsFor,
  trocarIa,
  type AiProviders,
} from "@/hooks/use-app-settings";

const atual: AiProviders = {
  router: { driver: "lovable-gateway", model: "google/gemini-2.5-flash" },
  generator: { driver: "lovable-gateway", model: "google/gemini-2.5-pro" },
  judge: { driver: "lovable-gateway", model: "google/gemini-2.5-pro" },
  image: { driver: "lovable-gateway", model: "google/gemini-2.5-flash-image" },
};

describe("trocarIa", () => {
  it("trocar o Texto leva o planejamento e a revisão junto", () => {
    const novo = trocarIa(atual, "generator", { driver: "anthropic", model: "claude-opus-5-5" });
    expect(novo.generator?.model).toBe("claude-opus-5-5");
    expect(novo.router).toEqual({ driver: "anthropic", model: "claude-opus-5-5" });
    expect(novo.judge).toEqual({ driver: "anthropic", model: "claude-opus-5-5" });
    expect(novo.image).toEqual(atual.image);
  });

  it("modelo que não planeja (Fable): o planejamento fica no primeiro do mesmo provedor", () => {
    const novo = trocarIa(atual, "generator", { driver: "anthropic", model: "claude-fable-5-2" });
    expect(novo.router?.driver).toBe("anthropic");
    expect(novo.router?.model).not.toBe("claude-fable-5-2");
    expect(novo.judge?.model).toBe("claude-fable-5-2");
  });

  it("trocar outro papel mexe só nele", () => {
    const novo = trocarIa(atual, "judge", { driver: "anthropic", model: "claude-haiku-5-5" });
    expect(novo.judge?.model).toBe("claude-haiku-5-5");
    expect(novo.router).toEqual(atual.router);
    expect(novo.generator).toEqual(atual.generator);
  });
});

describe("modelos de imagem da OpenAI", () => {
  it("o GPT Image 2.6 Flare está na lista, com o nome curto que a tela mostra", async () => {
    const { modelsFor } = await import("./use-app-settings");
    const flare = modelsFor("openai", "image").find((m) => m.value === "gpt-image-2.6-flare");
    expect(flare?.label.split(" — ")[0]).toBe("GPT Image 2.6 Flare");
    // modelo de imagem não aparece nos papéis de texto
    expect(modelsFor("openai", "generator").some((m) => m.value.startsWith("gpt-image"))).toBe(
      false,
    );
  });

  it("o GPT Image 1, desligado pela OpenAI, saiu da lista e quem o tem salvo vê o aviso", async () => {
    const { modelsFor, avisoDeModeloDesligado } = await import("./use-app-settings");
    expect(modelsFor("openai", "image").some((m) => m.value === "gpt-image-1")).toBe(false);
    expect(avisoDeModeloDesligado({ driver: "openai", model: "gpt-image-1" })).toBe(
      "A OpenAI desligou este modelo; escolha outro.",
    );
    expect(avisoDeModeloDesligado({ driver: "openai", model: "gpt-image-2.6-flare" })).toBeNull();
    expect(avisoDeModeloDesligado({ driver: "lovable-gateway", model: "" })).toBeNull();
    expect(avisoDeModeloDesligado(undefined)).toBeNull();
  });
});

describe("modelos de texto da OpenAI", () => {
  it("quem conecta a chave do GPT tem modelo de texto para escolher, sem digitar", async () => {
    const { modelsFor } = await import("./use-app-settings");
    const texto = modelsFor("openai", "generator").map((m) => m.value);
    expect(texto).toEqual(["gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-luna", "gpt-6-astra"]);
    // o mais caro não planeja: o primeiro que serve ao Planejador é o padrão
    expect(modelsFor("openai", "router").map((m) => m.value)).toEqual([
      "gpt-6.1-sol",
      "gpt-6.1-terra",
      "gpt-6-luna",
    ]);
    // modelo de texto não aparece na Imagem
    expect(modelsFor("openai", "image").map((m) => m.value)).toEqual(["gpt-image-2.6-flare"]);
  });

  it("trocar o Texto para o GPT leva o Planejador e o Avaliador junto", async () => {
    const { trocarIa } = await import("./use-app-settings");
    const novo = trocarIa({}, "generator", { driver: "openai", model: "gpt-6-astra" });
    expect(novo.generator).toEqual({ driver: "openai", model: "gpt-6-astra" });
    expect(novo.router).toEqual({ driver: "openai", model: "gpt-6.1-sol" });
    expect(novo.judge).toEqual({ driver: "openai", model: "gpt-6-astra" });
  });

  it("ID digitado em Outro modelo vale no Texto, no planejamento e na revisão", async () => {
    const { trocarIa } = await import("./use-app-settings");
    const novo = trocarIa({}, "generator", { driver: "openai", model: "gpt-modelo-novo" });
    expect(novo.router).toEqual({ driver: "openai", model: "gpt-modelo-novo" });
    expect(novo.judge).toEqual({ driver: "openai", model: "gpt-modelo-novo" });
    const claude = trocarIa({}, "generator", { driver: "anthropic", model: "claude-modelo-novo" });
    expect(claude.router?.model).toBe("claude-modelo-novo");
  });

  it("os modelos de texto servem ao Extrator de voz e não à Busca no Contexto", async () => {
    const { modelsFor } = await import("./use-app-settings");
    expect(modelsFor("openai", "voice_extractor")).toHaveLength(4);
    expect(modelsFor("openai", "embeddings")).toEqual([]);
  });
});

describe("IA inclusa com nome que o gateway aposentou", () => {
  it("a tela lê o nome vigente; chave da pessoa e papéis vazios ficam como estão", () => {
    const salvo = {
      router: { driver: "lovable-gateway", model: "google/gemini-2.5-flash" },
      generator: { driver: "lovable-gateway", model: "google/gemini-2.5-pro", temperature: 0.4 },
      judge: { driver: "openai", model: "gpt-6.1-sol" },
      image: { driver: "lovable-gateway", model: "google/gemini-3-pro-image-preview" },
      embeddings: { driver: "lovable-gateway", model: "google/gemini-embedding-001" },
      voice_extractor: null,
    };
    expect(comModelosVigentes(salvo)).toEqual({
      router: { driver: "lovable-gateway", model: "google/gemini-3.8-flash" },
      generator: { driver: "lovable-gateway", model: "google/gemini-3.8-flash", temperature: 0.4 },
      judge: { driver: "openai", model: "gpt-6.1-sol" },
      image: { driver: "lovable-gateway", model: "google/gemini-3-pro-image" },
      embeddings: { driver: "lovable-gateway", model: "google/gemini-embedding-001" },
      voice_extractor: null,
    });
    expect(comModelosVigentes(null)).toBeNull();
    expect(comModelosVigentes("x")).toBe("x");
  });

  it("o nome vigente está na lista de escolha, nos papéis de texto e de imagem", () => {
    const texto = modelsFor("lovable-gateway", "generator").map((m) => m.value);
    expect(texto).toContain("google/gemini-3.8-flash");
    expect(texto).not.toContain("google/gemini-2.5-pro");
    expect(modelsFor("lovable-gateway", "router").map((m) => m.value)).toEqual([
      "google/gemini-3.8-flash",
    ]);
    const imagem = modelsFor("lovable-gateway", "image").map((m) => m.value);
    expect(imagem).toEqual(
      expect.arrayContaining(["google/gemini-2.5-flash-image", "google/gemini-3-pro-image"]),
    );
  });
});
