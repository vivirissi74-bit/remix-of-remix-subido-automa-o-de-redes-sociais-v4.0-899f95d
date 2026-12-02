import { describe, expect, it } from "vitest";

import {
  BATIMENTO_ATIVO_MS,
  BATIMENTO_OCIOSO_MS,
  esperaDoBatimento,
  haQuanto,
  podeBater,
  videosParados,
} from "./rotinas";

const AGORA = Date.parse("2026-11-12T12:00:00Z");
const ha = (min: number) => new Date(AGORA - min * 60_000).toISOString();

describe("batimento", () => {
  it("bate por minuto com trabalho e mais devagar sem", () => {
    expect(esperaDoBatimento(true)).toBe(BATIMENTO_ATIVO_MS);
    expect(esperaDoBatimento(false)).toBe(BATIMENTO_OCIOSO_MS);
  });

  it("não bate com a aba escondida, em curso ou antes do intervalo", () => {
    const base = { visivel: true, emCurso: false, ultimaMs: 0, agoraMs: 61_000, esperaMs: 60_000 };
    expect(podeBater(base)).toBe(true);
    expect(podeBater({ ...base, visivel: false })).toBe(false);
    expect(podeBater({ ...base, emCurso: true })).toBe(false);
    expect(podeBater({ ...base, agoraMs: 30_000 })).toBe(false);
  });
});

describe("videosParados", () => {
  const aberto = AGORA - 10 * 60_000;
  const job = (minSemSinal: number) => ({
    status: "tts",
    created_at: ha(120),
    updated_at: ha(minSemSinal),
    claimed_at: ha(minSemSinal),
  });

  it("acusa só o vídeo sem andar há mais de 15 min", () => {
    const parado = job(20);
    expect(videosParados([parado, job(5)], AGORA, aberto)).toEqual([parado]);
  });

  it("com o app recém-aberto não acusa (o motor ainda vai pegar)", () => {
    expect(videosParados([job(60)], AGORA, AGORA - 60_000)).toEqual([]);
  });

  it("com muitos vídeos ativos o prazo cresce com o rodízio", () => {
    const fila = Array.from({ length: 20 }, () => job(18));
    // 20 ativos: cada um recebe a vez a cada ~21 min; 18 min ainda é fila
    expect(videosParados(fila, AGORA, aberto)).toEqual([]);
  });

  it("vídeo sem nenhuma data não é acusado", () => {
    expect(videosParados([{ status: "tts", created_at: "x" }], AGORA, aberto)).toEqual([]);
  });

  it("haQuanto", () => {
    expect(haQuanto(AGORA - 20 * 60_000, AGORA)).toBe("há 20 min");
    expect(haQuanto(AGORA - 3 * 3600_000, AGORA)).toBe("há 3 h");
  });
});
