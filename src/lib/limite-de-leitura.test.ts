import { describe, expect, it } from "vitest";

import {
  avisoDoLimite,
  esperaDoLimite,
  horaCurta,
  LimiteDeLeitura,
  limiteNaTela,
  mensagemDoLimite,
  minutosAte,
} from "@/lib/limite-de-leitura";

// hora local fixa: o aviso mostra a hora de quem está na tela
const as1504 = new Date(2026, 10, 30, 15, 4).getTime();
const agora = as1504 + 2 * 60_000;
const limite = (espera: number | null = 480) => new LimiteDeLeitura("limite", espera);

describe("cota de leituras das redes no Desempenho", () => {
  it("lê a espera do 429 do servidor", () => {
    expect(esperaDoLimite({ action: "zernio-analytics", retry_after_seconds: 479.2 })).toBe(480);
    expect(esperaDoLimite({ retry_after_seconds: null })).toBeNull();
    expect(esperaDoLimite(null)).toBeNull();
    expect(esperaDoLimite("x")).toBeNull();
  });

  it("nenhuma leitura no limite: sem aviso", () => {
    expect(
      limiteNaTela([
        { data: [1], error: null, dataUpdatedAt: as1504, errorUpdatedAt: 0 },
        {
          data: undefined,
          error: new Error("outro erro"),
          dataUpdatedAt: 0,
          errorUpdatedAt: agora,
        },
      ]),
    ).toBeNull();
  });

  it("releitura no limite com dado na tela: os números ficam, com a hora deles", () => {
    const l = limiteNaTela([
      { data: { posts: [] }, error: limite(480), dataUpdatedAt: as1504, errorUpdatedAt: agora },
      // a mais nova não muda a hora: o aviso fala da leitura mais antiga que não atualizou
      {
        data: [],
        error: limite(60),
        dataUpdatedAt: as1504 + 60_000,
        errorUpdatedAt: agora,
      },
      { data: [1], error: null, dataUpdatedAt: agora, errorUpdatedAt: 0 },
    ]);
    expect(l).toEqual({ numerosDe: as1504, faltaDado: false, liberaEm: agora + 480_000 });
    expect(avisoDoLimite(l!, agora)).toBe("Os números são de 15:04; atualiza de novo em 8 min.");
    // o relógio anda: o número de minutos acompanha
    expect(avisoDoLimite(l!, agora + 5 * 60_000)).toBe(
      "Os números são de 15:04; atualiza de novo em 3 min.",
    );
  });

  it("leitura no limite sem dado nenhum: diz que parte não chegou", () => {
    const l = limiteNaTela([
      { data: undefined, error: limite(null), dataUpdatedAt: 0, errorUpdatedAt: agora },
    ]);
    expect(l?.faltaDado).toBe(true);
    // sem a espera na resposta: um minuto
    expect(l?.liberaEm).toBe(agora + 60_000);
    expect(avisoDoLimite(l!, agora)).toBe(
      "Parte dos números não chegou: muitas leituras das redes em pouco tempo. A tela atualiza de novo em 1 min.",
    );
  });

  it("sem dado para a área inteira: a mensagem com quando tentar", () => {
    expect(mensagemDoLimite(limite(479), agora, agora)).toBe(
      "Muitas leituras das redes em pouco tempo. Tente de novo em 8 min.",
    );
  });

  it("minutos e hora curtos", () => {
    expect(minutosAte(agora, agora)).toBe(1);
    expect(minutosAte(agora + 61_000, agora)).toBe(2);
    expect(horaCurta(new Date(2026, 0, 2, 9, 5).getTime())).toBe("09:05");
  });
});
