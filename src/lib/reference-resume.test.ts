import { describe, expect, it } from "vitest";

import { humanizeError } from "@/lib/humanize-error";
import {
  EXHAUSTED_ERROR,
  UNREADABLE_ERROR,
  LEGACY_STALE_MS,
  READS_KEEP_MS,
  RUN_MAX_MS,
  WATCH_ASK_MAX,
  WATCH_MAX_MS,
  afterAsk,
  readsExpired,
  retryCycle,
  needsPrintsAgain,
  resumeCycle,
  MAX_AUTO_RESUMES,
  RESUME_AFTER_MS,
  isStale,
  leituraOf,
  progressLabel,
  resumeDecision,
  watchDecision,
} from "../../supabase/functions/_shared/reference-resume";

const NOW = Date.parse("2026-11-14T12:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const leitura = (over: Record<string, unknown> = {}) => ({
  leitura: { execucao: "aaaaaaaaaaaa", ciclo: "bbbbbbbbbbbb", retomadas: 0, ...over },
});

describe("retomada da leitura do modelo", () => {
  it("lê o andamento e recusa o que não é andamento", () => {
    expect(leituraOf(leitura({ total: 11, feitos: 4 }))).toEqual({
      execucao: "aaaaaaaaaaaa",
      ciclo: "bbbbbbbbbbbb",
      retomadas: 0,
      total: 11,
      feitos: 4,
    });
    expect(leituraOf({})).toBeNull();
    expect(leituraOf(null)).toBeNull();
    expect(leituraOf({ leitura: { execucao: "x y", ciclo: "b" } })).toBeNull();
    // contagem maior que o total não passa do total
    expect(leituraOf(leitura({ total: 3, feitos: 9 }))?.feitos).toBe(3);
  });

  it("leitura com batida para depois de 50 s sem sinal; a antiga, só depois de 5 min", () => {
    const viva = {
      status: "interpreting",
      updated_at: ago(RESUME_AFTER_MS - 1000),
      analysis: leitura(),
    };
    const parada = { ...viva, updated_at: ago(RESUME_AFTER_MS + 1000) };
    expect(isStale(viva, NOW)).toBe(false);
    expect(isStale(parada, NOW)).toBe(true);
    const antiga = {
      status: "interpreting",
      updated_at: ago(RESUME_AFTER_MS + 1000),
      analysis: {},
    };
    expect(isStale(antiga, NOW)).toBe(false);
    expect(isStale({ ...antiga, updated_at: ago(LEGACY_STALE_MS + 1000) }, NOW)).toBe(true);
    // pronto ou com falha nunca é leitura parada
    expect(isStale({ ...parada, status: "ready" }, NOW)).toBe(false);
    expect(isStale({ ...parada, status: "failed" }, NOW)).toBe(false);
  });

  it("retoma no máximo duas vezes; depois, falha gravada", () => {
    const parada = (retomadas: number) => ({
      status: "interpreting",
      updated_at: ago(RESUME_AFTER_MS + 1000),
      analysis: leitura({ retomadas }),
    });
    expect(resumeDecision(parada(0), NOW)).toBe("resume");
    expect(resumeDecision(parada(MAX_AUTO_RESUMES - 1), NOW)).toBe("resume");
    expect(resumeDecision(parada(MAX_AUTO_RESUMES), NOW)).toBe("exhausted");
    expect(resumeDecision({ ...parada(0), updated_at: ago(1000) }, NOW)).toBe("alive");
    expect(resumeDecision({ ...parada(0), status: "ready" }, NOW)).toBe("not_running");
  });

  it("o vigia só age na execução dele: para se o modelo terminou, sumiu ou mudou de execução", () => {
    const row = { status: "interpreting", updated_at: ago(1000), analysis: leitura() };
    expect(watchDecision(row, "aaaaaaaaaaaa", NOW)).toBe("wait");
    expect(
      watchDecision({ ...row, updated_at: ago(RESUME_AFTER_MS + 1) }, "aaaaaaaaaaaa", NOW),
    ).toBe("resume");
    expect(
      watchDecision({ ...row, updated_at: ago(RESUME_AFTER_MS + 1) }, "cccccccccccc", NOW),
    ).toBe("stop");
    expect(watchDecision({ ...row, status: "ready" }, "aaaaaaaaaaaa", NOW)).toBe("stop");
    expect(watchDecision({ ...row, status: "failed" }, "aaaaaaaaaaaa", NOW)).toBe("stop");
    expect(watchDecision(null, "aaaaaaaaaaaa", NOW)).toBe("stop");
  });

  it("andamento em palavras", () => {
    expect(progressLabel(leitura({ total: 11, feitos: 4 }))).toBe("4 de 11 slides lidos");
    expect(progressLabel(leitura({ total: 1, feitos: 0 }))).toBe("0 de 1 slide lido");
    expect(progressLabel(leitura())).toBe("");
    expect(progressLabel({})).toBe("");
  });
});

describe("vigia, nova tentativa e limpeza", () => {
  it("o vigia vive a execução inteira mais o tempo de ver a parada do fim da janela", () => {
    expect(WATCH_MAX_MS).toBeGreaterThanOrEqual(RUN_MAX_MS + RESUME_AFTER_MS + 15_000);
  });

  it("retomada recusada ou pedido que não chegou: segue vigiando, com teto de pedidos", () => {
    expect(afterAsk(202, 1)).toBe("done");
    expect(afterAsk(200, 1)).toBe("done"); // falha gravada (retomadas esgotadas)
    expect(afterAsk(409, 1)).toBe("keep"); // a leitura voltou a dar sinal
    expect(afterAsk(null, 1)).toBe("keep"); // erro ou tempo esgotado no pedido
    expect(afterAsk(500, WATCH_ASK_MAX - 1)).toBe("keep");
    expect(afterAsk(409, WATCH_ASK_MAX)).toBe("give_up");
    expect(afterAsk(null, WATCH_ASK_MAX)).toBe("give_up");
  });

  it("tentar de novo reaproveita as leituras uma vez; na segunda falha seguida, lê tudo outra vez", () => {
    const base = { execucao: "aaaaaaaaaaaa", ciclo: "bbbbbbbbbbbb", retomadas: 2 };
    expect(retryCycle(base)).toEqual({ ciclo: "bbbbbbbbbbbb", reusos: 1 });
    expect(retryCycle({ ...base, reusos: 1 })).toEqual({ ciclo: null, reusos: 0 });
    expect(retryCycle(null)).toEqual({ ciclo: null, reusos: 0 });
    // o contador sobrevive à leitura da linha
    expect(leituraOf({ leitura: { ...base, reusos: 1 } })?.reusos).toBe(1);
  });

  it("retomada automática entre duas tentativas não apaga o contador: a segunda falha seguida abre ciclo novo", () => {
    const falhou = { execucao: "aaaaaaaaaaaa", ciclo: "bbbbbbbbbbbb", retomadas: 2 };
    // 1ª vez em "Tentar de novo": reaproveita
    const primeira = { ...falhou, retomadas: 0, ...retryCycle(falhou) } as typeof falhou & {
      reusos: number;
    };
    expect(primeira).toMatchObject({ ciclo: "bbbbbbbbbbbb", reusos: 1 });
    // a leitura para e é retomada duas vezes: mesmo ciclo, contador preservado
    const r1 = resumeCycle(primeira);
    expect(r1).toEqual({ ciclo: "bbbbbbbbbbbb", retomadas: 1, reusos: 1 });
    const r2 = resumeCycle({ ...primeira, retomadas: r1.retomadas, reusos: r1.reusos });
    expect(r2).toEqual({ ciclo: "bbbbbbbbbbbb", retomadas: 2, reusos: 1 });
    // esgotou e falhou de novo: o 2º "Tentar de novo" lê tudo outra vez
    expect(retryCycle({ ...primeira, retomadas: 2, reusos: r2.reusos })).toEqual({
      ciclo: null,
      reusos: 0,
    });
    // leitura de antes das batidas: começa do zero
    expect(resumeCycle(null)).toEqual({ ciclo: null, retomadas: 1, reusos: 0 });
    // a falha gravada não promete reaproveitamento (não vale em ciclo novo nem depois da limpeza)
    expect(EXHAUSTED_ERROR).not.toMatch(/reaproveitad|sem novo custo/);
    expect(EXHAUSTED_ERROR).toContain("Próximo:");
  });

  it("leitura que não descreveu os slides: o próximo passo existe na tela (nada de 'use o Claude')", () => {
    expect(UNREADABLE_ERROR).toContain("Próximo: clique em “Tentar de novo”");
    expect(UNREADABLE_ERROR).toContain("crie o modelo com outro post no Criar");
    // vale para link e para prints: não fala em link
    expect(UNREADABLE_ERROR).not.toMatch(/link/i);
    expect(UNREADABLE_ERROR).not.toMatch(/Claude/i);
    // a tela mostra a frase como veio: ela já traz o próximo passo e não ganha outro
    expect(humanizeError(UNREADABLE_ERROR)).toBe(UNREADABLE_ERROR);
  });

  it("prints sem imagem guardada: o próximo passo é enviar de novo, não tentar de novo", () => {
    expect(needsPrintsAgain({ platform: "upload", slide_paths: [] })).toBe(true);
    expect(needsPrintsAgain({ platform: "upload", slide_paths: null })).toBe(true);
    expect(needsPrintsAgain({ platform: "upload", slide_paths: ["a.jpg"] })).toBe(false);
    // link que ainda não guardou imagem lê a rede de novo: tentar de novo vale
    expect(needsPrintsAgain({ platform: "instagram", slide_paths: [] })).toBe(false);
  });

  it("leituras guardadas de modelo com falha saem depois de 24 h", () => {
    const failed = { status: "failed", updated_at: ago(READS_KEEP_MS + 1000), analysis: leitura() };
    expect(readsExpired(failed, NOW)).toBe(true);
    expect(readsExpired({ ...failed, updated_at: ago(READS_KEEP_MS - 1000) }, NOW)).toBe(false);
    expect(readsExpired({ ...failed, status: "interpreting" }, NOW)).toBe(false);
    expect(readsExpired({ ...failed, analysis: {} }, NOW)).toBe(false);
  });
});
