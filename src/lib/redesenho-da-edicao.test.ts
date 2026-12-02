import { describe, expect, it } from "vitest";

import { CAMADAS_PARADAS_MS } from "./camadas";
import {
  desenhoDoSlideEm,
  ESPERA_DO_REDESENHO_POR_TRAS_MS,
  estadoDoRedesenho,
} from "./redesenho-da-edicao";

const antes = "2026-11-23T18:00:00.000Z";
const depois = "2026-11-23T18:01:00.000Z";

describe("estadoDoRedesenho", () => {
  it("desenho rodando: ainda desenhando", () => {
    expect(
      estadoDoRedesenho(
        { camadas_job: { status: "running" }, camadas: { "2": { gerado_em: antes } } },
        2,
        antes,
      ),
    ).toBe("desenhando");
  });

  it("job terminado com desenho novo do slide: pronto", () => {
    expect(
      estadoDoRedesenho(
        { camadas_job: { status: "done" }, camadas: { "2": { gerado_em: depois } } },
        2,
        antes,
      ),
    ).toBe("pronto");
  });

  it("job terminado, mas o desenho ainda é o de antes (pedido não começou): desenhando", () => {
    expect(
      estadoDoRedesenho(
        { camadas_job: { status: "done" }, camadas: { "2": { gerado_em: antes } } },
        2,
        antes,
      ),
    ).toBe("desenhando");
  });

  it("pendência do slide na fila: desenhando", () => {
    expect(
      estadoDoRedesenho(
        {
          camadas_job: { status: "done" },
          camadas: { "2": { gerado_em: depois } },
          camadas_pendentes: { "2": "x" },
        },
        2,
        antes,
      ),
    ).toBe("desenhando");
  });

  it("slide falhou no desenho: falhou (a planta com o pedido aparece)", () => {
    expect(
      estadoDoRedesenho({ camadas_job: { status: "done", falhas: [2] }, camadas: {} }, 2, antes),
    ).toBe("falhou");
  });

  // ES7 (revisão de 23/11): com a função do servidor caída, o trabalho fica "running" para
  // sempre e a tela dizia "ainda está saindo… aparece sozinho" sem fim
  it("desenho rodando além do prazo (a função caiu): falhou, mesmo com o slide na fila", () => {
    const AGORA = Date.parse("2026-11-23T18:20:00.000Z");
    const velho = { status: "running", started_at: "2026-11-23T18:05:00.000Z" };
    expect(
      estadoDoRedesenho(
        {
          camadas_job: velho,
          camadas: { "2": { gerado_em: antes } },
          camadas_pendentes: { "2": "x" },
        },
        2,
        antes,
        AGORA,
      ),
    ).toBe("falhou");
    // o desenho novo chegou antes de o trabalho cair: pronto
    expect(
      estadoDoRedesenho(
        { camadas_job: velho, camadas: { "2": { gerado_em: depois } } },
        2,
        antes,
        AGORA,
      ),
    ).toBe("pronto");
    // dentro do prazo: ainda desenhando
    expect(
      estadoDoRedesenho(
        { camadas_job: { status: "running", started_at: "2026-11-23T18:15:00.000Z" }, camadas: {} },
        2,
        antes,
        AGORA,
      ),
    ).toBe("desenhando");
  });

  it("trabalho que começou há muito mas gravou agora há pouco segue desenhando", () => {
    const AGORA = Date.parse("2026-11-23T18:20:00.000Z");
    expect(
      estadoDoRedesenho(
        {
          camadas_job: {
            status: "running",
            started_at: "2026-11-23T18:00:00.000Z",
            atualizado_em: "2026-11-23T18:18:00.000Z",
          },
          camadas: { "2": { gerado_em: antes } },
        },
        2,
        antes,
        AGORA,
      ),
    ).toBe("desenhando");
  });

  it("a espera por trás passa do prazo em que o servidor dá o trabalho por morto", () => {
    expect(ESPERA_DO_REDESENHO_POR_TRAS_MS).toBeGreaterThan(CAMADAS_PARADAS_MS);
  });

  it("lê o gerado_em do slide", () => {
    expect(desenhoDoSlideEm({ camadas: { "1": { gerado_em: antes } } }, 1)).toBe(antes);
    expect(desenhoDoSlideEm(null, 1)).toBeNull();
  });
});
