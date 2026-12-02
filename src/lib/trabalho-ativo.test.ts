import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AVISO_LOCAL_MS,
  CARENCIA_MS,
  avisarTrabalho,
  caixaTemTrabalho,
  definirFonte,
  haTrabalho,
  ouvirTrabalho,
  zerarTrabalho,
} from "./trabalho-ativo";

beforeEach(() => {
  vi.useFakeTimers();
  zerarTrabalho();
});
afterEach(() => {
  zerarTrabalho();
  vi.useRealTimers();
});

describe("trabalho em andamento", () => {
  it("parado, nada liga", () => {
    expect(haTrabalho()).toBe(false);
  });

  it("uma fonte liga; desligada, solta só depois da carência", () => {
    const avisos = vi.fn();
    ouvirTrabalho(avisos);
    definirFonte("motor", true);
    expect(haTrabalho()).toBe(true);
    definirFonte("motor", false);
    expect(haTrabalho()).toBe(true);
    vi.advanceTimersByTime(CARENCIA_MS + 10);
    expect(haTrabalho()).toBe(false);
    expect(avisos).toHaveBeenCalledTimes(2);
  });

  it("outra fonte ligada segura o todo", () => {
    definirFonte("motor", true);
    definirFonte("caixa", true);
    definirFonte("motor", false);
    vi.advanceTimersByTime(CARENCIA_MS + 10);
    expect(haTrabalho()).toBe(true);
  });

  it("aviso local liga na hora e vence sozinho", () => {
    avisarTrabalho();
    expect(haTrabalho()).toBe(true);
    vi.advanceTimersByTime(AVISO_LOCAL_MS + CARENCIA_MS + 100);
    expect(haTrabalho()).toBe(false);
  });

  it("sino com peça, vídeo ou roteiro andando conta como trabalho", () => {
    const vazio = { pieces: [], videos: [], roteiros: [] };
    expect(caixaTemTrabalho(vazio)).toBe(false);
    expect(caixaTemTrabalho({ ...vazio, pieces: [{ status: "generating" }] })).toBe(true);
    expect(caixaTemTrabalho({ ...vazio, pieces: [{ status: "awaiting_review" }] })).toBe(false);
    expect(caixaTemTrabalho({ ...vazio, videos: [{ status: "keyframes" }] })).toBe(true);
    expect(caixaTemTrabalho({ ...vazio, videos: [{ status: "done" }] })).toBe(false);
    expect(caixaTemTrabalho({ ...vazio, roteiros: [{ status: "aberto" }] })).toBe(true);
  });
});
