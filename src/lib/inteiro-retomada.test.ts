// A parada por cota da criação dos slides como imagem, do servidor à tela (16/11/2026).
// O limite real de imagens não é testado na tela agora: este arquivo cobre o caminho
// sem rede. O job é montado como o servidor monta (comParada com `volta_em`), lido
// como a tela lê (inteiroJobDaPeca) e passado a retomadaSozinha, fraseDaParada e
// andamentoDosInteiros. Fica de fora o que inteiro.test.ts já cobre (a chave e o
// `quando` com e sem `volta_em` num job feito à mão, a frase "a partir das HH:MM" por
// padrão e o "continuando" depois da hora). Aqui: a hora exata da frase, a liberação
// no instante do `volta_em`, a chave estável (sem laço) e as reservas sem `volta_em`.

import { describe, expect, it } from "vitest";

import {
  comBatida,
  comExecucaoNova,
  comParada,
  comSlideFeito,
  FRASE_DA_PARADA,
  jobNovo,
} from "../../supabase/functions/_shared/slide-inteiro-job";

import {
  andamentoDosInteiros,
  fraseDaParada,
  inteiroJobDaPeca,
  NAO_CONTINUOU,
  retomadaSozinha,
  type InteiroJob,
} from "./inteiro";

const EXECUCAO = "11111111-1111-4111-8111-111111111111";
const POR = "33333333-3333-4333-8333-333333333333";
const INICIO = new Date("2026-11-16T11:50:00.000Z");
const PAROU = new Date("2026-11-16T12:00:00.000Z");
/** 47 minutos depois da parada: o HH:MM é outro que o de PAROU + 15 minutos em qualquer fuso. */
const VOLTA = "2026-11-16T12:47:00.000Z";
const QUINZE_MIN = 15 * 60_000;

/** A hora como a tela mostra (pt-BR, HH:MM, no fuso de quem roda o teste). */
function hora(quando: string | number): string {
  return new Date(quando).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
}

/** A cadeia de 8 slides como o servidor grava: 2 viraram imagem, 1 na reserva, a cota acabou no 4º. */
function paradaPelaCota(voltaEm?: string, agora: Date = PAROU): InteiroJob {
  let job = jobNovo([0, 1, 2, 3, 4, 5, 6, 7], {
    execucao: EXECUCAO,
    por: POR,
    agora: INICIO,
    provider: "lovable-gateway",
    model: "google/gemini-3-pro-image-preview",
    statusDaPeca: "draft",
  });
  job = comSlideFeito(job, 0, "feito", INICIO);
  job = comSlideFeito(job, 1, "feito", INICIO);
  job = comSlideFeito(job, 2, "reserva", INICIO);
  job = comBatida(job, 3, 2, new Date(agora.getTime() - 5_000));
  return comParada(job, "cota", FRASE_DA_PARADA.cota, agora, voltaEm);
}

/** O job como chega à tela: gravado no banco (JSON) e conferido por lerInteiroJob. */
function daPeca(job: unknown): InteiroJob {
  const lido = inteiroJobDaPeca({
    adapted_content: { inteiro_job: JSON.parse(JSON.stringify(job)) },
  });
  if (!lido) throw new Error("o job da peça não foi lido");
  return lido;
}

/**
 * A retomada está liberada? A mesma condição de use-retomar-inteiros.ts: há uma
 * retomada e o relógio da tela chegou na hora dela (`agora < quando` espera).
 */
function liberada(job: InteiroJob, agora: number): boolean {
  const r = retomadaSozinha(job, agora, { capaz: true });
  return r !== null && agora >= r.quando;
}

describe("parada por cota: com volta_em no futuro", () => {
  const job = daPeca(paradaPelaCota(VOLTA));
  const quando = Date.parse(VOLTA);

  it("o job lido pela tela guarda a parada, a frase da lista e a hora em que volta", () => {
    expect(job.status).toBe("error");
    expect(job.parada).toBe("cota");
    expect(job.erro).toBe(FRASE_DA_PARADA.cota);
    expect(job.volta_em).toBe(VOLTA);
    expect(job.ended_at).toBe(PAROU.toISOString());
  });

  it("retomadaSozinha devolve `quando` = a hora de volta_em", () => {
    expect(retomadaSozinha(job, PAROU.getTime(), { capaz: true })).toEqual({
      chave: `3:cota:${VOLTA}`,
      quando,
    });
  });

  it("a frase diz que continua sozinha a partir da hora de volta_em, não de outra", () => {
    const frase = fraseDaParada(job, { agora: PAROU.getTime() });
    expect(frase).toBe(
      `${FRASE_DA_PARADA.cota} A criação continua sozinha a partir das ${hora(VOLTA)}, com a peça aberta.`,
    );
    // nem a hora da parada, nem a reserva de 15 minutos
    expect(hora(VOLTA)).not.toBe(hora(PAROU.getTime() + QUINZE_MIN));
    expect(frase).not.toContain(hora(PAROU.getTime() + QUINZE_MIN));
    expect(frase).not.toContain(hora(PAROU.getTime()));
  });

  it("o andamento mostra a mesma frase, parado e sem spinner", () => {
    const a = andamentoDosInteiros(job, PAROU.getTime());
    expect(a?.estado).toBe("parou");
    expect(a?.trabalhando).toBe(false);
    expect(a?.texto).toBe(
      `A criação parou · 3 de 8 prontos. ${fraseDaParada(job, { agora: PAROU.getTime() })}`,
    );
    // a hora certa também com a pessoa sem ser administradora
    expect(andamentoDosInteiros(job, PAROU.getTime(), { admin: false })?.texto).toContain(
      `a partir das ${hora(VOLTA)}`,
    );
  });
});

describe("parada por cota: passado o volta_em, a retomada está liberada", () => {
  const job = daPeca(paradaPelaCota(VOLTA));
  const quando = Date.parse(VOLTA);

  it("antes da hora espera; no instante exato e depois, liberada", () => {
    expect(liberada(job, PAROU.getTime())).toBe(false);
    expect(liberada(job, quando - 1)).toBe(false);
    expect(liberada(job, quando)).toBe(true);
    expect(liberada(job, quando + 1)).toBe(true);
    expect(liberada(job, quando + 24 * 60 * 60_000)).toBe(true);
  });

  it("a frase acompanha: a hora até ela chegar; depois, continuando, com spinner", () => {
    expect(fraseDaParada(job, { agora: quando - 1 })).toContain(`a partir das ${hora(VOLTA)}`);
    for (const agora of [quando, quando + 60_000]) {
      expect(fraseDaParada(job, { agora })).toBe("O limite já voltou: continuando…");
      const a = andamentoDosInteiros(job, agora);
      expect(a?.trabalhando).toBe(true);
      expect(a?.texto).toBe("A criação parou · 3 de 8 prontos. O limite já voltou: continuando…");
    }
  });
});

describe("parada por cota: sem laço", () => {
  const job = daPeca(paradaPelaCota(VOLTA));
  const quando = Date.parse(VOLTA);
  const instantes = [
    PAROU.getTime(),
    quando - 1,
    quando,
    quando + 60_000,
    quando + 24 * 60 * 60_000,
  ];

  it("no mesmo ponto, a mesma chave e a mesma hora em todo instante", () => {
    const vistas = instantes.map((agora) => retomadaSozinha(job, agora, { capaz: true }));
    for (const r of vistas) expect(r).toEqual({ chave: `3:cota:${VOLTA}`, quando });
    // reler a peça (Realtime, voltar para a aba) não muda a chave
    expect(retomadaSozinha(daPeca(job), quando, { capaz: true })?.chave).toBe(`3:cota:${VOLTA}`);
  });

  it("a tentativa deste ponto não deu certo (o job ficou igual): a frase manda abrir de novo mais tarde", () => {
    const depois = quando + 60_000;
    expect(fraseDaParada(job, { agora: depois, jaTentou: true })).toBe(
      `${FRASE_DA_PARADA.cota} ${NAO_CONTINUOU}`,
    );
    const a = andamentoDosInteiros(job, depois, { jaTentou: true });
    expect(a?.trabalhando).toBe(false);
    expect(a?.texto).toBe(
      `A criação parou · 3 de 8 prontos. ${FRASE_DA_PARADA.cota} ${NAO_CONTINUOU}`,
    );
  });

  it("a retomada começou (execução nova, batida de agora): nada a retomar enquanto anda", () => {
    const retomou = comExecucaoNova(job, {
      execucao: "22222222-2222-4222-8222-222222222222",
      por: POR,
      agora: new Date(quando),
      provider: "lovable-gateway",
      model: "google/gemini-3-pro-image-preview",
      statusDaPeca: "draft",
    });
    const lido = daPeca(retomou);
    expect(lido.volta_em).toBeUndefined();
    expect(retomadaSozinha(lido, quando + 15_000, { capaz: true })).toBeNull();
  });

  it("parou de novo pela cota: chave nova só se a cadeia andou ou a hora mudou", () => {
    const novaVolta = "2026-11-16T13:47:00.000Z";
    const retomou = comExecucaoNova(job, {
      execucao: "22222222-2222-4222-8222-222222222222",
      por: POR,
      agora: new Date(quando),
      provider: "lovable-gateway",
      model: "google/gemini-3-pro-image-preview",
      statusDaPeca: "draft",
    });
    // barrada de novo antes de qualquer slide: o mesmo ponto, outra hora (uma tentativa nova, na hora nova)
    const deNovo = daPeca(
      comParada(retomou, "cota", FRASE_DA_PARADA.cota, new Date(quando + 1_000), novaVolta),
    );
    expect(retomadaSozinha(deNovo, quando + 2_000, { capaz: true })).toEqual({
      chave: `3:cota:${novaVolta}`,
      quando: Date.parse(novaVolta),
    });
    // andou um slide e parou de novo: outro ponto
    const andou = comSlideFeito(retomou, 3, "feito", new Date(quando + 60_000));
    const parouDeNovo = daPeca(
      comParada(andou, "cota", FRASE_DA_PARADA.cota, new Date(quando + 61_000), novaVolta),
    );
    expect(retomadaSozinha(parouDeNovo, quando + 62_000, { capaz: true })?.chave).toBe(
      `4:cota:${novaVolta}`,
    );
  });
});

describe("parada por cota: sem volta_em", () => {
  it("usa ended_at + 15 minutos, e a frase diz essa hora", () => {
    const job = daPeca(paradaPelaCota(undefined));
    expect(job.volta_em).toBeUndefined();
    const quando = PAROU.getTime() + QUINZE_MIN;
    expect(retomadaSozinha(job, PAROU.getTime(), { capaz: true })).toEqual({
      chave: "3:cota:",
      quando,
    });
    expect(fraseDaParada(job, { agora: PAROU.getTime() })).toBe(
      `${FRASE_DA_PARADA.cota} A criação continua sozinha a partir das ${hora(quando)}, com a peça aberta.`,
    );
    expect(liberada(job, quando - 1)).toBe(false);
    expect(liberada(job, quando)).toBe(true);
  });

  it("volta_em ilegível gravado na peça é descartado na leitura: vale a reserva de 15 minutos", () => {
    const lixo = { ...paradaPelaCota(VOLTA), volta_em: "amanhã cedo" };
    const job = daPeca(lixo);
    expect(job.volta_em).toBeUndefined();
    expect(retomadaSozinha(job, PAROU.getTime(), { capaz: true })).toEqual({
      chave: "3:cota:",
      quando: PAROU.getTime() + QUINZE_MIN,
    });
    // e mesmo sem passar pela leitura, a hora ilegível nunca vira NaN
    expect(retomadaSozinha(lixo, PAROU.getTime(), { capaz: true })?.quando).toBe(
      PAROU.getTime() + QUINZE_MIN,
    );
  });

  it("sem ended_at, conta da última batida", () => {
    const batida = new Date(PAROU.getTime() - 60_000).toISOString();
    const semFim: InteiroJob = {
      ...paradaPelaCota(undefined),
      ended_at: undefined,
      batida_em: batida,
    };
    expect(retomadaSozinha(semFim, PAROU.getTime(), { capaz: true })?.quando).toBe(
      Date.parse(batida) + QUINZE_MIN,
    );
  });
});
