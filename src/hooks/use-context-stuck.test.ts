import { describe, expect, it } from "vitest";

import { processingState, STUCK_AFTER_MINUTES, waitLabel } from "./use-context-stuck";

const NOW = Date.parse("2026-11-12T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

describe("item do Contexto preso em Processando", () => {
  it("item pronto ou com falha nunca está parado", () => {
    expect(processingState({ status: "ready", updated_at: ago(600) }, NOW).stuck).toBe(false);
    expect(processingState({ status: "error", updated_at: ago(600) }, NOW).stuck).toBe(false);
  });

  it("processando há pouco: espera normal", () => {
    const state = processingState({ status: "processing", updated_at: ago(1) }, NOW);
    expect(state).toEqual({ stuck: false, minutes: 1 });
  });

  it("processando além do limite: parado, e libera o reprocesso", () => {
    const state = processingState(
      { status: "processing", updated_at: ago(STUCK_AFTER_MINUTES) },
      NOW,
    );
    expect(state.stuck).toBe(true);
    expect(state.minutes).toBe(STUCK_AFTER_MINUTES);
  });

  it("usa a criação quando não há data de atualização", () => {
    const state = processingState({ status: "processing", created_at: ago(40) }, NOW);
    expect(state).toEqual({ stuck: true, minutes: 40 });
  });

  it("data ilegível ou no futuro não vira parado", () => {
    expect(processingState({ status: "processing", updated_at: "x" }, NOW).stuck).toBe(false);
    expect(processingState({ status: "processing", updated_at: ago(-5) }, NOW)).toEqual({
      stuck: false,
      minutes: 0,
    });
  });

  it("escreve a espera em minutos, horas e dias", () => {
    expect(waitLabel(1)).toBe("há 1 minuto");
    expect(waitLabel(12)).toBe("há 12 minutos");
    expect(waitLabel(60)).toBe("há 1 hora");
    expect(waitLabel(150)).toBe("há 2 horas");
    expect(waitLabel(60 * 72)).toBe("há 3 dias");
  });
});
