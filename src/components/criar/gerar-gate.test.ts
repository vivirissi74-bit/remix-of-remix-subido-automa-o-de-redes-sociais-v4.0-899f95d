import { describe, expect, it } from "vitest";

import {
  SO_ADMIN_CONECTOR,
  avisoSemSlidesInteiros,
  conectorBloqueio,
  custoDoCriar,
  custoDosSlidesInteiros,
  erroAoSalvarIa,
  gerarGate,
  modeloPronto,
  slidesDoModeloDeImagem,
  slidesSaemComoImagem,
  type GerarGateInput,
} from "./gerar-gate";

const base: GerarGateInput = {
  ready: true,
  theme: "3 erros de quem começa a investir",
  pending: false,
  esperandoConector: false,
  viaConector: false,
  promptLength: 34,
  maxChars: 4000,
  requiredSecret: null,
  secretsLoading: false,
  secretsError: false,
  secrets: [],
};

describe("conectorBloqueio", () => {
  it("quem não é admin vê a opção bloqueada, mesmo só com carrossel", () => {
    expect(conectorBloqueio({ isAdmin: false, comModelo: false, soCarrossel: true })).toBe(
      SO_ADMIN_CONECTOR,
    );
  });

  it("admin com só carrossel pode usar o conector", () => {
    expect(conectorBloqueio({ isAdmin: true, comModelo: false, soCarrossel: true })).toBeNull();
  });

  it("admin com modelo ou outro formato vê o motivo", () => {
    const comModelo = conectorBloqueio({ isAdmin: true, comModelo: true, soCarrossel: true });
    expect(comModelo).toMatch(/modelo/);
    // quem escreve com modelo é a IA de Texto escolhida (pode ser pela chave), não "a IA inclusa"
    expect(comModelo).toContain("IA de Texto de Ajustes › IA");
    expect(comModelo).not.toMatch(/inclusa/);
    expect(conectorBloqueio({ isAdmin: true, comModelo: false, soCarrossel: false })).toMatch(
      /só carrossel/,
    );
  });
});

describe("gerarGate", () => {
  it("Gemini incluso não espera as chaves", () => {
    expect(gerarGate({ ...base, secretsLoading: true }).canSubmit).toBe(true);
  });

  it("Claude pela chave de API sem a chave salva bloqueia e diz qual falta", () => {
    const gate = gerarGate({ ...base, requiredSecret: "ANTHROPIC_API_KEY", secrets: [] });
    expect(gate.canSubmit).toBe(false);
    expect(gate.missingSecret).toBe("ANTHROPIC_API_KEY");
  });

  it("GPT com a chave salva libera", () => {
    const gate = gerarGate({
      ...base,
      requiredSecret: "OPENAI_API_KEY",
      secrets: ["OPENAI_API_KEY"],
    });
    expect(gate.canSubmit).toBe(true);
    expect(gate.missingSecret).toBeNull();
  });

  it("enquanto o status das chaves carrega, o Gerar espera", () => {
    const gate = gerarGate({ ...base, requiredSecret: "OPENAI_API_KEY", secretsLoading: true });
    expect(gate.canSubmit).toBe(false);
    expect(gate.checkingKey).toBe(true);
    expect(gate.missingSecret).toBeNull();
  });

  it("enquanto a escolha de IA carrega, o Gerar espera", () => {
    expect(gerarGate({ ...base, requiredSecret: undefined }).canSubmit).toBe(false);
  });

  it("pelo conector, a chave da IA do Texto não importa", () => {
    const gate = gerarGate({ ...base, viaConector: true, requiredSecret: "ANTHROPIC_API_KEY" });
    expect(gate.canSubmit).toBe(true);
  });

  it("falha ao ler as chaves não trava: o servidor responde", () => {
    const gate = gerarGate({ ...base, requiredSecret: "OPENAI_API_KEY", secretsError: true });
    expect(gate.canSubmit).toBe(true);
  });

  it("tema acima do limite bloqueia", () => {
    const gate = gerarGate({ ...base, promptLength: 4500 });
    expect(gate.tooLong).toBe(true);
    expect(gate.canSubmit).toBe(false);
    expect(gerarGate({ ...base, promptLength: 4000 }).canSubmit).toBe(true);
  });

  it("esperando o conector (ou o papel) não libera", () => {
    expect(gerarGate({ ...base, esperandoConector: true }).canSubmit).toBe(false);
  });
});

describe("custoDoCriar", () => {
  it("com modelo e IA paga, diz que ela também redesenha cada slide", () => {
    expect(
      custoDoCriar({
        viaConector: false,
        textIncluded: false,
        imageIncluded: true,
        texto: "GPT 6.1 Sol",
        desenhaModelo: true,
      }),
    ).toBe(
      "Sem estimativa: GPT 6.1 Sol planeja, escreve, revisa e redesenha cada slide no estilo do modelo, cobrado na sua chave do provedor",
    );
  });

  it("Gemini incluso diz que usa os créditos de IA do Lovable", () => {
    expect(custoDoCriar({ viaConector: false, textIncluded: true, imageIncluded: true })).toBe(
      "Gemini incluso · usa os créditos de IA do Lovable",
    );
  });

  it("chave própria diz sem estimativa", () => {
    expect(custoDoCriar({ viaConector: false, textIncluded: false, imageIncluded: true })).toMatch(
      /^Sem estimativa/,
    );
  });

  it("chave própria diz quem planeja, escreve, revisa e ilustra", () => {
    const linha = custoDoCriar({
      viaConector: false,
      textIncluded: false,
      imageIncluded: false,
      texto: "Claude Opus 5.5",
      imagem: "GPT Image 1",
    });
    expect(linha).toMatch(/^Sem estimativa/);
    expect(linha).toContain("Claude Opus 5.5 planeja, escreve e revisa");
    // a primeira leva de fotos é da IA inclusa: a linha não promete o modelo pago para elas
    expect(linha).not.toContain("cria as imagens");
    expect(linha).toContain(
      "As primeiras fotos saem pela IA inclusa; GPT Image 1 entra quando você troca uma foto.",
    );
  });

  it("texto incluso e imagem pela chave: créditos do Lovable na criação, e diz quando o modelo pago entra", () => {
    expect(
      custoDoCriar({
        viaConector: false,
        textIncluded: true,
        imageIncluded: false,
        imagem: "GPT Image 2.6 Flare",
      }),
    ).toBe(
      "Gemini incluso · usa os créditos de IA do Lovable. As primeiras fotos saem pela IA inclusa; GPT Image 2.6 Flare entra quando você troca uma foto.",
    );
  });

  it("só o texto pela chave: a linha de antes, sem falar de foto", () => {
    expect(
      custoDoCriar({
        viaConector: false,
        textIncluded: false,
        imageIncluded: true,
        texto: "Claude Opus 5.5",
      }),
    ).toBe(
      "Sem estimativa: Claude Opus 5.5 planeja, escreve e revisa, cobrado na sua chave do provedor",
    );
  });

  it("conector diz que escreve pela assinatura, sem chave de API", () => {
    expect(custoDoCriar({ viaConector: true, textIncluded: false, imageIncluded: false })).toMatch(
      /pela sua assinatura, sem chave de API/,
    );
  });
});

describe("slides como imagem antes do Gerar (lote 4)", () => {
  const PRO = { driver: "lovable-gateway", model: "google/gemini-3-pro-image-preview" };
  const FLASH = { driver: "lovable-gateway", model: "google/gemini-2.5-flash-image" };
  const HOJE = new Date("2026-11-16T12:00:00Z");

  it("Gemini 3 Pro Image incluso: quantos slides, até 6 imagens por slide e os créditos do Lovable", () => {
    expect(
      custoDosSlidesInteiros({ cfg: PRO, nome: "Gemini 3 Pro Image", slides: 8, agora: HOJE }),
    ).toBe(
      "Slides como imagem: Gemini 3 Pro Image incluso · 8 slides, até 6 imagens por slide (até 48 da cota) · usa os créditos de IA do Lovable",
    );
    expect(
      custoDosSlidesInteiros({ cfg: PRO, nome: "Gemini 3 Pro Image", slides: 1, agora: HOJE }),
    ).toContain("1 slide, até 6 imagens por slide (até 6 da cota)");
  });

  it("sem o número de slides do modelo, a linha não some: só o teto por slide", () => {
    expect(custoDosSlidesInteiros({ cfg: PRO, nome: "Gemini 3 Pro Image", agora: HOJE })).toBe(
      "Slides como imagem: Gemini 3 Pro Image incluso · até 6 imagens por slide · usa os créditos de IA do Lovable",
    );
  });

  it("toda IA de imagem que cria a partir de outra imagem tem a linha; a que não cria, não (a tela mostra o aviso)", () => {
    // 24/11/2026: o portão é a capacidade (aceita imagem de referência), não o nome
    expect(
      custoDosSlidesInteiros({
        cfg: FLASH,
        nome: "Gemini 2.5 Flash Image",
        slides: 7,
        agora: HOJE,
      }),
    ).toBe(
      "Slides como imagem: Gemini 2.5 Flash Image incluso · 7 slides, até 6 imagens por slide (até 42 da cota) · usa os créditos de IA do Lovable",
    );
    // pela chave da OpenAI: sem preço cadastrado, "Sem estimativa", sem sumir a linha
    expect(
      custoDosSlidesInteiros({
        cfg: { driver: "openai", model: "gpt-image-2" },
        nome: "GPT Image 2",
        slides: 7,
        agora: HOJE,
      }),
    ).toBe(
      "Slides como imagem: GPT Image 2 · 7 slides, até 6 imagens por slide (até 42 da cota) · Sem estimativa: é cobrado na sua conta do provedor",
    );
    expect(
      custoDosSlidesInteiros({
        cfg: { driver: "xai", model: "grok-imagine-image" },
        nome: "Grok Imagine",
        slides: 7,
        agora: HOJE,
      }),
    ).toBeNull();
    // sem escolha em Ajustes › IA vale o padrão do servidor (um Gemini de imagem)
    expect(slidesSaemComoImagem(null, HOJE)).toBe(true);
    expect(slidesSaemComoImagem({ driver: "lovable-gateway", model: "" }, HOJE)).toBe(true);
    expect(slidesSaemComoImagem(PRO, HOJE)).toBe(true);
    expect(slidesSaemComoImagem({ driver: "openai", model: "dall-e-3" }, HOJE)).toBe(false);
  });

  it("Ajustes › IA diz, em cada modelo de imagem, se ele cria os slides como imagem", () => {
    for (const cfg of [PRO, FLASH, { driver: "openai", model: "gpt-image-2" }]) {
      expect(slidesDoModeloDeImagem(cfg, HOJE)).toBe(
        "Cria cada slide de um post salvo como imagem, no estilo do original.",
      );
    }
    expect(slidesDoModeloDeImagem({ driver: "openai", model: "dall-e-3" }, HOJE)).toMatch(
      /não como imagem\.$/,
    );
  });

  it("o aviso diz como a peça sai e o próximo passo, para admin e para os outros", () => {
    expect(avisoSemSlidesInteiros(true)).toBe(
      "A IA de imagem escolhida não cria o slide inteiro no estilo do post salvo, e a peça sai pelo desenho simples. Próximo: troque em “IA desta peça” para uma IA de imagem que crie a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI).",
    );
    expect(avisoSemSlidesInteiros(false)).toContain(
      "Próximo: peça a um administrador para trocar para uma IA de imagem que crie a partir de outra imagem (Gemini, incluso, ou GPT Image, pela chave da OpenAI).",
    );
    // "modelo" num sentido só: a frase fala da IA de imagem e do post salvo
    for (const admin of [true, false]) expect(avisoSemSlidesInteiros(admin)).not.toMatch(/modelo/);
  });

  it("com slides como imagem e IA de Texto paga: ela redesenha os slides que não virarem imagem", () => {
    expect(
      custoDoCriar({
        viaConector: false,
        textIncluded: false,
        imageIncluded: true,
        texto: "Claude Opus 5.5",
        redesenhaReservas: true,
      }),
    ).toBe(
      "Sem estimativa: Claude Opus 5.5 planeja, escreve, revisa e redesenha no estilo do modelo os slides que não virarem imagem, cobrado na sua chave do provedor",
    );
    // texto incluso: nada na chave do provedor, usa os créditos de IA do Lovable
    expect(
      custoDoCriar({
        viaConector: false,
        textIncluded: true,
        imageIncluded: true,
        redesenhaReservas: true,
      }),
    ).toBe("Gemini incluso · usa os créditos de IA do Lovable");
  });
});

describe("modeloPronto", () => {
  const models = [
    { id: "a", status: "ready" },
    { id: "b", status: "reading" },
  ];
  it("só devolve modelo pronto", () => {
    expect(modeloPronto(models, "a")?.id).toBe("a");
    expect(modeloPronto(models, "b")).toBeNull();
  });
  it("modelo que sumiu ou nenhum escolhido é null", () => {
    expect(modeloPronto(models, "c")).toBeNull();
    expect(modeloPronto(models, null)).toBeNull();
    expect(modeloPronto(undefined, "a")).toBeNull();
  });
});

describe("erroAoSalvarIa", () => {
  it("troca o texto de bastidor pelo que a pessoa faz", () => {
    const texto = erroAoSalvarIa(
      "Não foi possível salvar. Confira se seu usuário é administrador; se for, esta configuração não existe nesta instância e precisa ser criada por quem a mantém.",
      (raw) => raw,
    );
    expect(texto).not.toMatch(/instância|quem a mantém/);
    expect(texto).toMatch(/administrador/);
  });
  it("outros erros passam pelo tradutor", () => {
    expect(erroAoSalvarIa("permission denied", () => "traduzido")).toBe("traduzido");
  });
});
