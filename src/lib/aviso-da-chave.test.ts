import { describe, expect, it } from "vitest";

import { mensagemDaFalhaDoAviso, proximoPassoDoAviso } from "./aviso-da-chave";

const GENERICA = "Não deu para ativar agora. Tente de novo em instantes.";

describe("mensagemDaFalhaDoAviso", () => {
  it.each([
    'Webhook registrado no Zernio, mas falhou ao gravar o secret no Vault: x. Execute "Configurar webhook" de novo.',
    "A produção de vídeo não está ativa neste ambiente. Peça ao responsável técnico para publicar o serviço generate-video e tente de novo.",
    "Falha ao gravar o secret: connection reset",
    "O Replicate não devolveu o secret do webhook.",
    "Grave primeiro o REPLICATE_API_TOKEN em Ajustes › Integrações.",
    "",
  ])("texto de bastidor não chega à tela: %s", (raw) => {
    expect(mensagemDaFalhaDoAviso(new Error(raw))).toBe(GENERICA);
  });

  it("erro que não é Error vira a frase genérica", () => {
    expect(mensagemDaFalhaDoAviso("x")).toBe(GENERICA);
  });

  it("mensagem de tela passa", () => {
    const texto = 'O aviso de publicação não terminou de ativar. Clique em "Tentar de novo".';
    expect(mensagemDaFalhaDoAviso(new Error(texto))).toBe(texto);
  });
});

describe("proximoPassoDoAviso", () => {
  it("diz onde ativar, sem bastidor", () => {
    for (const aviso of ["zernio", "replicate"] as const) {
      const texto = proximoPassoDoAviso(aviso);
      expect(texto).toContain("Ajustes › Integrações");
      expect(texto).not.toMatch(/webhook|vault|secret/i);
    }
  });
});
