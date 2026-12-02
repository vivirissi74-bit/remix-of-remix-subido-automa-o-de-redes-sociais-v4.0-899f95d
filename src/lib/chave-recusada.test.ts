import { afterEach, describe, expect, it, vi } from "vitest";

import {
  AVISO_INTERVALO_MS,
  AVISO_MESMA_MENSAGEM_MS,
  avisarChaveRecusada,
  chaveRecusadaNoStatus,
  estadoDaChaveSalva,
  ouvirChaveRecusada,
  reiniciarAvisoDaChave,
  trocaAChave,
} from "./chave-recusada";
import { falhaDasFotos, humanizeError } from "./humanize-error";

// Relato de 24/11/2026: OpenAI "Conectado" em Ajustes, "Melhorar legenda" com o GPT
// voltava 401 expired_secret_key e a tela dizia só "A IA do texto recusou a chave".
const RELATO_CRU =
  'Erro do provider de IA (openai, HTTP 401): {"error":{"message":"Your API key has expired. Create a new API key to continue.","type":"invalid_request_error","code":"expired_secret_key"}}';

describe("chave de IA recusada: a tela traduz pelo código", () => {
  afterEach(() => {
    reiniciarAvisoDaChave();
    vi.useRealTimers();
  });

  it.each([
    [
      "Erro do provider de IA (openai, HTTP 401): chave_expirada",
      "A sua chave da OpenAI expirou. Crie uma chave nova no painel da OpenAI e cole em Ajustes › IA.",
    ],
    [
      "Erro do provider de IA (openai, HTTP 401): chave_invalida",
      "A sua chave da OpenAI foi recusada: ela é inválida ou foi revogada. Crie uma chave nova no painel da OpenAI e cole em Ajustes › IA.",
    ],
    [
      "Erro do provider de IA (anthropic, HTTP 403): sem_permissao",
      "A sua chave de API do Claude não tem permissão para gerar: é uma chave restrita. Crie uma chave com acesso completo na Claude Platform e cole em Ajustes › IA.",
    ],
    [
      "Erro do provider de IA (openai, HTTP 404): sem_acesso_ao_modelo (modelo: gpt-6.1-sol)",
      "A sua chave da OpenAI não tem acesso ao modelo gpt-6.1-sol. Escolha outro em Ajustes › IA ou libere o modelo no painel da OpenAI.",
    ],
    [
      "Erro do provider de IA (xai, HTTP 400): chave_invalida",
      "A sua chave da xAI foi recusada: ela é inválida ou foi revogada. Crie uma chave nova no console da xAI e cole em Ajustes › IA.",
    ],
  ])("%s", (mensagem, frase) => {
    expect(humanizeError(mensagem)).toBe(frase);
  });

  it("o erro do relato (servidor de antes, texto cru) diz que a chave da OpenAI expirou", () => {
    const frase = humanizeError(RELATO_CRU);
    expect(frase).toBe(
      "A sua chave da OpenAI expirou. Crie uma chave nova no painel da OpenAI e cole em Ajustes › IA.",
    );
    expect(frase).not.toContain("expired_secret_key");
  });

  it("guardado na geração (dentro de 'Erro inesperado') vale o mesmo", () => {
    expect(
      humanizeError(
        "Erro inesperado na geração: Erro do provider de IA (openai, HTTP 401): chave_expirada",
      ),
    ).toContain("A sua chave da OpenAI expirou.");
  });

  it("o motivo de chave leva o botão Trocar a chave; o de modelo, não", () => {
    expect(trocaAChave({ provedor: "openai", motivo: "chave_expirada" })).toBe("openai");
    expect(trocaAChave({ provedor: "anthropic", motivo: "sem_permissao" })).toBe("anthropic");
    expect(trocaAChave({ provedor: "openai", motivo: "sem_acesso_ao_modelo" })).toBeNull();
    expect(trocaAChave(null)).toBeNull();
  });

  it("lote de fotos parado pela chave: a frase da chave e o próximo passo", () => {
    expect(
      falhaDasFotos(
        "Falha ao gerar 3 de 5 fotos",
        "Erro do provider de IA (openai, HTTP 401): chave_expirada | detalhe",
      ),
    ).toBe(
      "A sua chave da OpenAI expirou. Crie uma chave nova no painel da OpenAI e cole em Ajustes › IA. Próximo: troque a chave e clique em Tentar de novo.",
    );
    expect(
      falhaDasFotos(
        "Falha ao gerar 1 de 5 fotos",
        "Erro do provider de IA (openai, HTTP 403): sem_acesso_ao_modelo (modelo: gpt-image-2.6-flare)",
        { semProximo: true },
      ),
    ).toBe(
      "A sua chave da OpenAI não tem acesso ao modelo gpt-image-2.6-flare. Escolha outro em Ajustes › IA ou libere o modelo no painel da OpenAI.",
    );
  });

  it("traduzir uma chave vencida avisa quem mostra a conexão (uma vez por janela, fora da renderização)", () => {
    vi.useFakeTimers();
    const ouvinte = vi.fn();
    const parar = ouvirChaveRecusada(ouvinte);
    humanizeError("Erro do provider de IA (openai, HTTP 401): chave_expirada");
    humanizeError("Erro do provider de IA (openai, HTTP 401): chave_expirada");
    // adiado: nada durante a tradução
    expect(ouvinte).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(ouvinte).toHaveBeenCalledTimes(1);
    // modelo fora do alcance não muda a conexão
    reiniciarAvisoDaChave();
    humanizeError("Erro do provider de IA (openai, HTTP 404): sem_acesso_ao_modelo");
    vi.runAllTimers();
    expect(ouvinte).toHaveBeenCalledTimes(1);
    parar();
    expect(avisarChaveRecusada({ provedor: "openai", motivo: "chave_expirada" })).toBe(false);
  });

  it("um erro antigo que fica na tela não relê o carimbo a cada renderização", () => {
    vi.useFakeTimers();
    const ouvinte = vi.fn();
    const parar = ouvirChaveRecusada(ouvinte);
    const recusa = { provedor: "openai" as const, motivo: "chave_expirada" as const };
    const t = 1_000_000;
    const msg = "Erro do provider de IA (openai, HTTP 401): chave_expirada";
    expect(avisarChaveRecusada(recusa, msg, t)).toBe(true);
    // passada a janela global, a MESMA mensagem segue calada por 5 min
    expect(avisarChaveRecusada(recusa, msg, t + AVISO_INTERVALO_MS + 1)).toBe(false);
    expect(avisarChaveRecusada(recusa, msg, t + AVISO_MESMA_MENSAGEM_MS + 1)).toBe(true);
    // outra mensagem (erro novo) avisa depois da janela global
    expect(
      avisarChaveRecusada(
        recusa,
        `${msg} (outro)`,
        t + AVISO_MESMA_MENSAGEM_MS + AVISO_INTERVALO_MS + 2,
      ),
    ).toBe(true);
    vi.runAllTimers();
    expect(ouvinte).toHaveBeenCalledTimes(3);
    parar();
  });
});

describe("estado da conexão com a chave recusada", () => {
  const carimbos: Record<string, { motivo: "chave_expirada" | "chave_invalida"; em: string }> = {
    OPENAI_API_KEY: { motivo: "chave_expirada", em: "2026-11-24T12:00:00.000Z" },
    ANTHROPIC_API_KEY: { motivo: "chave_invalida", em: "2026-11-24T12:00:00.000Z" },
  };
  const carimboDe = (segredo: string) => carimbos[segredo] ?? null;

  it("chave salva e recusada: Chave expirada ou Chave recusada, nunca Conectado", () => {
    expect(estadoDaChaveSalva(["OPENAI_API_KEY"], carimboDe)).toBe("expirada");
    expect(estadoDaChaveSalva(["ANTHROPIC_API_KEY"], carimboDe)).toBe("recusada");
    expect(estadoDaChaveSalva(["ZERNIO_API_KEY"], carimboDe)).toBeNull();
    expect(chaveRecusadaNoStatus("expirada")).toBe(true);
    expect(chaveRecusadaNoStatus("recusada")).toBe(true);
    expect(chaveRecusadaNoStatus("on")).toBe(false);
  });
});
