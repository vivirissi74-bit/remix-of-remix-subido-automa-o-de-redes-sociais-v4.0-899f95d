import { describe, expect, it } from "vitest";

import {
  faltaParaMotorParado,
  FILA_PARADA_MS,
  inicioDaContagem,
  MOTOR_PARADO_MS,
  tempoRodando,
} from "./video-elapsed";

const t0 = "2026-11-10T15:00:00.000Z";
const em = (min: number) => new Date(t0).getTime() + min * 60_000;
const iso = (min: number) => new Date(em(min)).toISOString();

describe("tempoRodando", () => {
  it("nada no primeiro minuto", () => {
    expect(tempoRodando(t0, em(0.5))).toBeNull();
  });
  it("tempo normal diz que pode sair da tela", () => {
    expect(tempoRodando(t0, em(12))).toBe(
      "Em produção há 12 min. Pode sair desta tela: o vídeo continua sendo feito.",
    );
  });
  it("demora avisa e diz o que fazer", () => {
    expect(tempoRodando(t0, em(70))).toMatch(/^Em produção há 1 h 10 min, mais que o normal\./);
  });
  it("data inválida não quebra", () => {
    expect(tempoRodando("x", em(5))).toBeNull();
  });
});

describe("inicioDaContagem", () => {
  it("vídeo que nunca parou conta da criação", () => {
    expect(inicioDaContagem({ status: "tts", created_at: t0 })).toBe(t0);
  });
  it("retomada gravada pelo motor vale antes de tudo", () => {
    expect(
      inicioDaContagem({
        status: "videos",
        created_at: t0,
        artifacts: { retomado_em: iso(840), pending_vid: [{ submitted_at: em(10) }] },
      }),
    ).toBe(iso(840));
  });
  it("sem a retomada, conta do envio mais recente ao provedor", () => {
    expect(
      inicioDaContagem({
        status: "videos",
        created_at: t0,
        artifacts: { pending_vid: [{ submitted_at: em(840) }, { submitted_at: em(841) }] },
      }),
    ).toBe(iso(841));
  });
  it("aprovou os quadros horas depois e ainda não há envio: não inventa tempo", () => {
    expect(
      inicioDaContagem({
        status: "videos",
        created_at: t0,
        config: { auto_approve_keyframes: false },
        artifacts: {},
      }),
    ).toBeNull();
  });
  it("antes da parada dos quadros, a criação ainda vale", () => {
    expect(
      inicioDaContagem({
        status: "keyframes",
        created_at: t0,
        config: { auto_approve_keyframes: false },
      }),
    ).toBe(t0);
  });
});

describe("faltaParaMotorParado", () => {
  it("na fila, para em 2 min sem sinal", () => {
    const job = { status: "queued", created_at: t0, updated_at: t0 };
    expect(faltaParaMotorParado(job, em(1))).toBe(FILA_PARADA_MS - 60_000);
    expect(faltaParaMotorParado(job, em(3))).toBeLessThan(0);
  });
  it("em qualquer etapa ativa, a passada do motor renova o prazo", () => {
    const job = { status: "videos", created_at: t0, updated_at: iso(2), claimed_at: iso(20) };
    expect(faltaParaMotorParado(job, em(21))).toBe(MOTOR_PARADO_MS - 60_000);
    expect(faltaParaMotorParado(job, em(30))).toBeLessThan(0);
  });
  it("sem nenhuma data válida, nunca acusa", () => {
    expect(faltaParaMotorParado({ status: "tts", created_at: "x" }, em(99))).toBe(Infinity);
  });

  it("com muitos vídeos ativos o prazo cobre a volta do rodízio", () => {
    const job = { status: "tts", created_at: t0, claimed_at: iso(20) };
    // 1 ativo: parado depois de 6 min; 10 ativos: só depois de 11 min
    expect(faltaParaMotorParado(job, em(27))).toBeLessThan(0);
    expect(faltaParaMotorParado(job, em(27), 10)).toBe(4 * 60_000);
    expect(faltaParaMotorParado(job, em(33), 10)).toBeLessThan(0);
    // na fila também: 2 min sozinho, a volta inteira com fila cheia
    const fila = { status: "queued", created_at: t0 };
    expect(faltaParaMotorParado(fila, em(3), 8)).toBe(6 * 60_000);
  });
});
