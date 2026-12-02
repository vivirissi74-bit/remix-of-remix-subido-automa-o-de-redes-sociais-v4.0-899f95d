import { describe, expect, it } from "vitest";

import { precisaRetomar, RETOMADA_APOS_MS } from "./retomada-automatica";

const agora = Date.parse("2026-11-12T22:45:00Z");
const job = (status: string, minutos: number, timings: Record<string, unknown> | null = {}) =>
  ({
    status,
    updated_at: new Date(agora - minutos * 60_000).toISOString(),
    timings,
  }) as never;

describe("precisaRetomar", () => {
  it("geração parada há mais de 9 min em processamento é retomada", () => {
    expect(precisaRetomar(job("adapting", 10), agora)).toBe(true);
    expect(precisaRetomar(job("generating", 30), agora)).toBe(true);
  });
  it("antes de 9 min o processo antigo ainda pode estar vivo: não retoma", () => {
    expect(precisaRetomar(job("adapting", 6), agora)).toBe(false);
  });
  it("amostra do teste de tom e nova versão ficam com o vigia", () => {
    expect(precisaRetomar(job("adapting", 30, { sample: true }), agora)).toBe(false);
    expect(
      precisaRetomar(job("adapting", 30, { regenerated_from: { piece_id: "x" } }), agora),
    ).toBe(false);
  });
  it("geração andando, terminada ou esperando a pessoa não é", () => {
    expect(precisaRetomar(job("adapting", 8), agora)).toBe(false);
    expect(precisaRetomar(job("awaiting_review", 30), agora)).toBe(false);
    expect(precisaRetomar(job("awaiting_angle", 30), agora)).toBe(false);
    expect(precisaRetomar(job("failed", 30), agora)).toBe(false);
    expect(precisaRetomar(job("cancelled", 30), agora)).toBe(false);
  });
  it("pedido ao Claude pelo conector espera o Claude, não é retomado", () => {
    expect(precisaRetomar(job("created", 30, { pedido_claude: { origem: "criar" } }), agora)).toBe(
      false,
    );
  });
  it("o limite é 9 minutos (8 no servidor + 1 de folga de relógio)", () => {
    expect(RETOMADA_APOS_MS).toBe(540_000);
  });
});
