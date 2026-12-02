import { describe, expect, it } from "vitest";

import { CONNECTION_QUERY_KEYS } from "@/hooks/use-connection-refresh";
import { chaveDasOpcoesDaCorrecao, estadoDaPrevia, SEM_ESTILO } from "@/hooks/use-linha-do-tempo";

describe("opções do Mudar um detalhe", () => {
  it("são relidas ao voltar à aba (conectou o Replicate noutra aba, a tela mostra o estado de agora)", () => {
    const chave = chaveDasOpcoesDaCorrecao("j", { id: "c1", estado: "pronta", pronta: "p.mp4" });
    expect(CONNECTION_QUERY_KEYS.map((k) => k.join("/"))).toContain(chave[0]);
  });
});

describe("estadoDaPrevia", () => {
  it("sem referência: sem estilo", () => {
    expect(estadoDaPrevia(false, undefined, false)).toBe(SEM_ESTILO);
  });

  it("com referência e a cena ainda sem dados (modelos carregando): montando, nunca sem estilo", () => {
    expect(estadoDaPrevia(true, undefined, false)).toEqual({
      texto: "",
      fora: [],
      estado: "montando",
    });
  });

  it("com referência: a resposta, ou a falha", () => {
    const resposta = { texto: "luz de fim de tarde", fora: [] };
    expect(estadoDaPrevia(true, resposta, false)).toBe(resposta);
    expect(estadoDaPrevia(true, undefined, true).estado).toBe("falhou");
  });
});
