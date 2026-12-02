import { describe, expect, it } from "vitest";

import {
  bloqueioPorAtivos,
  directorStatusLabel,
  esperaOClaude,
  igEnvioParou,
  LIMITE_PRODUCOES_ATIVAS,
} from "@/hooks/use-director-jobs";

const comPedido = { artifacts: { claude: { tipo: "montagem", pedido_em: 1 } } };

describe("esperaOClaude", () => {
  it("só espera o Claude enquanto o job está na montagem", () => {
    expect(esperaOClaude({ status: "muxing", ...comPedido })).toBe(true);
    expect(esperaOClaude({ status: "failed", ...comPedido })).toBe(false);
    expect(esperaOClaude({ status: "canceled", ...comPedido })).toBe(false);
    expect(esperaOClaude({ status: "muxing", artifacts: {} })).toBe(false);
  });

  it("job falhado com pedido velho não aparece como esperando o Claude", () => {
    const label = directorStatusLabel({ status: "failed", config: {}, ...comPedido });
    expect(label).not.toBe("Esperando o seu Claude");
  });
});

describe("igEnvioParou", () => {
  const NOW = Date.parse("2026-11-06T20:00:00Z");
  it("pending sem post depois de 15 min parou no meio; recente ou com post, não", () => {
    expect(igEnvioParou({ status: "pending", started_at: NOW - 16 * 60_000 }, "", NOW)).toBe(true);
    expect(igEnvioParou({ status: "pending", started_at: NOW - 60_000 }, "", NOW)).toBe(false);
    expect(
      igEnvioParou(
        { status: "pending", started_at: NOW - 16 * 60_000, zernio_post_id: "p" },
        "",
        NOW,
      ),
    ).toBe(false);
    expect(igEnvioParou({ status: "failed" }, "", NOW)).toBe(false);
    expect(
      igEnvioParou({ status: "pending" }, new Date(NOW - 16 * 60_000).toISOString(), NOW),
    ).toBe(true);
  });
});

describe("bloqueioPorAtivos", () => {
  it("libera abaixo do teto e trava no teto, com o próximo passo", () => {
    expect(bloqueioPorAtivos(undefined)).toBeNull();
    expect(bloqueioPorAtivos(2)).toBeNull();
    expect(bloqueioPorAtivos(LIMITE_PRODUCOES_ATIVAS)).toMatch(/o máximo é 3 ao mesmo tempo/);
  });
});
