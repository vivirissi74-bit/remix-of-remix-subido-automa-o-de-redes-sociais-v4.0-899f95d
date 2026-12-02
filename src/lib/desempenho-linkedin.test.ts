import { afterEach, describe, expect, it, vi } from "vitest";

import {
  avisoDaConta,
  avisoDoPerfil,
  CONFERINDO_O_PERFIL,
  CONFERIR_DE_NOVO,
  decisaoDoDiario,
  diarioDaFonte,
  escopoDosNumeros,
  fimNaConta,
  LINKEDIN_RECONECTADO,
  reconexaoSemNumeros,
  releituraTerminou,
} from "@/lib/desempenho-contas";
import {
  funil,
  growth,
  growthSemHistorico,
  impressoesPorDia,
  quality,
  semImpressoesNoPerfil,
  textoDoFunil,
} from "@/lib/desempenho-insights";
import {
  bloqueioDoPerfil,
  comTeto,
  lerPerfilLinkedin,
  normalizePerfilDiario,
  PERFIL_TETO_MS,
  periodoDoPerfil,
  daysAgo,
  isoDate,
  type DailyPoint,
  type FollowerPoint,
} from "@/lib/zernio-analytics";

// Desempenho do perfil pessoal do LinkedIn (23/11/2026): o daily-metrics por conta só
// trazia as publicações feitas pelo Zernio; o perfil inteiro vem do
// linkedin-aggregate-analytics (DAILY), com "date/count pairs" sem nome de campo documentado.

const NOW = new Date(2026, 10, 23, 12, 0, 0);
const PERIODO = { fromDate: "2026-11-20", toDate: "2026-11-24" };

const resposta = (analytics: unknown) => ({
  accountId: "li",
  platform: "linkedin",
  accountType: "personal",
  aggregation: "DAILY",
  analytics,
  skippedMetrics: [],
});

describe("período do pedido do perfil", () => {
  it("toDate é exclusivo: vai amanhã para hoje entrar", () => {
    expect(periodoDoPerfil(30, NOW)).toEqual({ fromDate: "2026-10-25", toDate: "2026-11-24" });
    expect(periodoDoPerfil(1, NOW)).toEqual({ fromDate: "2026-11-23", toDate: "2026-11-24" });
  });

  it("acima de 90 dias, os 90 mais recentes (a regra do diário por conta)", () => {
    expect(periodoDoPerfil(180, NOW)).toEqual({ fromDate: "2026-08-26", toDate: "2026-11-24" });
    expect(periodoDoPerfil(730, NOW)).toEqual(periodoDoPerfil(90, NOW));
  });

  it("virada de mês e de ano no toDate", () => {
    expect(periodoDoPerfil(7, new Date(2026, 11, 31, 9)).toDate).toBe("2027-01-01");
  });
});

describe("resposta DAILY do perfil → dias do Desempenho", () => {
  it("pares {date, count}: reações viram curtidas, sem alcance nem views", () => {
    const daily = normalizePerfilDiario(
      resposta({
        impressions: [
          { date: "2026-11-21", count: 120 },
          { date: "2026-11-22", count: 80 },
        ],
        reactions: [{ date: "2026-11-21", count: 9 }],
        comments: [{ date: "2026-11-21", count: 2 }],
        shares: [{ date: "2026-11-22", count: 1 }],
        saves: [{ date: "2026-11-22", count: 3 }],
        sends: [{ date: "2026-11-22", count: 4 }],
      }),
      PERIODO,
    );
    expect(daily).toEqual([
      {
        date: "2026-11-21",
        reach: null,
        impressions: 120,
        views: null,
        likes: 9,
        comments: 2,
        saves: null,
        shares: null,
        clicks: null,
      },
      {
        date: "2026-11-22",
        reach: null,
        impressions: 80,
        views: null,
        likes: null,
        comments: null,
        saves: 3,
        shares: 1,
        clicks: null,
      },
    ]);
  });

  it("aceita day, value e total, e o dia em ISO completo", () => {
    const daily = normalizePerfilDiario(
      resposta({
        impressions: [
          { day: "2026-11-21", value: 10 },
          { date: "2026-11-22T00:00:00.000Z", total: "15" },
        ],
      }),
      PERIODO,
    );
    expect(daily?.map((d) => [d.date, d.impressions])).toEqual([
      ["2026-11-21", 10],
      ["2026-11-22", 15],
    ]);
  });

  it("aceita a tupla [data, n], o mapa {data: n} e o dia como {year, month, day}", () => {
    const daily = normalizePerfilDiario(
      resposta({
        impressions: [
          ["2026-11-21", 7],
          ["2026-11-22", 5],
        ],
        reactions: { "2026-11-21": 2, "2026-11-22": 1 },
        comments: [{ dateRange: { start: { year: 2026, month: 11, day: 21 } }, count: 4 }],
        shares: [{ year: 2026, month: 11, day: 22, count: 6 }],
      }),
      PERIODO,
    );
    expect(daily?.map((d) => [d.date, d.impressions, d.likes, d.comments, d.shares])).toEqual([
      ["2026-11-21", 7, 2, 4, null],
      ["2026-11-22", 5, 1, null, 6],
    ]);
  });

  it("um objeto por dia também serve", () => {
    const daily = normalizePerfilDiario(
      resposta([{ date: "2026-11-21", impressions: 30, reactions: 3, saves: 1 }]),
      PERIODO,
    );
    expect(daily?.map((d) => [d.date, d.impressions, d.likes, d.saves])).toEqual([
      ["2026-11-21", 30, 3, 1],
    ]);
  });

  it("ignora o que não entende e o que sai do período (toDate exclusivo)", () => {
    const daily = normalizePerfilDiario(
      resposta({
        impressions: [
          { date: "2026-11-19", count: 99 }, // antes do período
          { date: "2026-11-21", count: 10 },
          { date: "2026-11-24", count: 99 }, // o toDate não entra
          { foo: "bar" },
          ["sem data", 3],
          { date: "2026-11-22", count: "muitos" },
          null,
        ],
      }),
      PERIODO,
    );
    expect(daily?.map((d) => [d.date, d.impressions])).toEqual([["2026-11-21", 10]]);
  });

  it("perfil sem nenhum dia: lista vazia (dado real), não ilegível", () => {
    expect(normalizePerfilDiario(resposta({ impressions: [], reactions: [] }), PERIODO)).toEqual(
      [],
    );
  });

  it("série dentro de `daily` (o total ao lado fica de fora), dateRange.start e metricValue", () => {
    const daily = normalizePerfilDiario(
      resposta({
        impressions: {
          total: 1234,
          daily: [
            { date: "2026-11-21", count: 10 },
            { date: "2026-11-22", count: 12 },
          ],
        },
        reactions: [{ dateRange: { start: "2026-11-21" }, metricValue: 5 }],
      }),
      PERIODO,
    );
    expect(daily?.map((d) => [d.date, d.impressions, d.likes])).toEqual([
      ["2026-11-21", 10, 5],
      ["2026-11-22", 12, null],
    ]);
  });

  it("nomes alternativos: os do LinkedIn em maiúsculas, reshares e postSaves/post_saves", () => {
    const porSerie = normalizePerfilDiario(
      resposta({
        IMPRESSION: [{ date: "2026-11-21", count: 40 }],
        REACTION: [{ date: "2026-11-21", count: 4 }],
        reshares: [{ date: "2026-11-21", count: 2 }],
        postSaves: [{ date: "2026-11-21", count: 1 }],
      }),
      PERIODO,
    );
    expect(porSerie?.map((d) => [d.impressions, d.likes, d.shares, d.saves])).toEqual([
      [40, 4, 2, 1],
    ]);
    expect(
      normalizePerfilDiario(
        resposta({ impressions: [["2026-11-22", 9]], post_saves: [["2026-11-22", 3]] }),
        PERIODO,
      )?.[0].saves,
    ).toBe(3);
    // um objeto por dia com os nomes do LinkedIn
    const porDia = normalizePerfilDiario(
      resposta([
        { date: "2026-11-21", IMPRESSION: 30, REACTION: 3, COMMENT: 1, RESHARE: 2, POST_SAVE: 4 },
      ]),
      PERIODO,
    );
    expect(porDia?.map((d) => [d.impressions, d.likes, d.comments, d.shares, d.saves])).toEqual([
      [30, 3, 1, 2, 4],
    ]);
  });

  it("série com itens e nenhum par entendido: ilegível (null), nunca perfil vazio", () => {
    // lista de pares que a leitura não conhece
    expect(
      normalizePerfilDiario(resposta({ impressions: [{ when: "ontem", n: 5 }] }), PERIODO),
    ).toBeNull();
    // mapa sem nenhuma data
    expect(normalizePerfilDiario(resposta({ impressions: { total: 1234 } }), PERIODO)).toBeNull();
    // impressões ilegíveis derrubam a leitura, mesmo com outra série ao lado
    expect(
      normalizePerfilDiario(
        resposta({ impressions: [{ metric: "IMPRESSION", v: 5 }], reactions: [] }),
        PERIODO,
      ),
    ).toBeNull();
  });

  it("só as impressões decidem: secundária ilegível fica null nos dias, sem perder as impressões", () => {
    const impressions = [
      { date: "2026-11-21", count: 120 },
      { date: "2026-11-22", count: 80 },
    ];
    for (const ilegivel of [12, { total: 12 }, "doze", [{ when: "ontem", n: 1 }]]) {
      const daily = normalizePerfilDiario(
        resposta({
          impressions,
          reactions: ilegivel,
          comments: [{ date: "2026-11-21", count: 2 }],
        }),
        PERIODO,
      );
      // as impressões e a outra série legível ficam; as reações, null (nunca 0)
      expect(daily?.map((d) => [d.date, d.impressions, d.likes, d.comments])).toEqual([
        ["2026-11-21", 120, null, 2],
        ["2026-11-22", 80, null, null],
      ]);
    }
    // todas as secundárias ilegíveis: ainda é o perfil, com as impressões
    const soImpressoes = normalizePerfilDiario(
      resposta({ impressions, reactions: 1, comments: "x", shares: { total: 3 }, saves: [{}] }),
      PERIODO,
    );
    expect(
      soImpressoes?.map((d) => [d.impressions, d.likes, d.comments, d.shares, d.saves]),
    ).toEqual([
      [120, null, null, null, null],
      [80, null, null, null, null],
    ]);
    expect(
      lerPerfilLinkedin(resposta({ impressions, reactions: { total: 12 } }), PERIODO),
    ).toMatchObject({ estado: "perfil" });
  });

  it("sem impressões entendidas: null (sem-perfil), mesmo com outra métrica legível", () => {
    const reacoes = [{ date: "2026-11-21", count: 9 }];
    // impressões ausentes
    expect(normalizePerfilDiario(resposta({ reactions: reacoes }), PERIODO)).toBeNull();
    expect(lerPerfilLinkedin(resposta({ reactions: reacoes }), PERIODO)).toEqual({
      estado: "sem-perfil",
    });
    // impressões ilegíveis (número solto, {total}, texto)
    for (const ilegivel of [1234, { total: 1234 }, "muitas"]) {
      expect(
        normalizePerfilDiario(resposta({ impressions: ilegivel, reactions: reacoes }), PERIODO),
      ).toBeNull();
    }
    // um objeto por dia: sem impressão em nenhum dia, ilegível
    expect(
      normalizePerfilDiario(resposta([{ date: "2026-11-21", reactions: 3, saves: 1 }]), PERIODO),
    ).toBeNull();
    // um objeto por dia: basta um dia com impressões; o dia sem elas fica com o que veio
    expect(
      normalizePerfilDiario(
        resposta([
          { date: "2026-11-21", impressions: 30, reactions: 3 },
          { date: "2026-11-22", reactions: 2 },
        ]),
        PERIODO,
      )?.map((d) => [d.date, d.impressions, d.likes]),
    ).toEqual([
      ["2026-11-21", 30, 3],
      ["2026-11-22", null, 2],
    ]);
  });

  it("lista de um objeto por dia sem nenhum dia lido: ilegível (null)", () => {
    // sem data legível
    expect(normalizePerfilDiario(resposta([{ IMPRESSION: 3 }]), PERIODO)).toBeNull();
    // com data, mas sem número que a leitura conheça
    expect(normalizePerfilDiario(resposta([{ date: "2026-11-21", views: 3 }]), PERIODO)).toBeNull();
    // lista vazia de verdade: zero, não ilegível
    expect(normalizePerfilDiario(resposta([]), PERIODO)).toEqual([]);
  });

  it("sem série diária reconhecível (TOTAL, ou formato estranho): null", () => {
    expect(normalizePerfilDiario(resposta({ impressions: 1234, reactions: 50 }))).toBeNull();
    expect(normalizePerfilDiario(resposta(undefined))).toBeNull();
    expect(normalizePerfilDiario({ data: [] })).toBeNull();
    expect(normalizePerfilDiario(null)).toBeNull();
  });

  it("o diário do perfil alimenta o funil e a qualidade em impressões", () => {
    const daily = normalizePerfilDiario(
      resposta({
        impressions: [{ date: "2026-11-22", count: 1000 }],
        reactions: [{ date: "2026-11-22", count: 40 }],
        comments: [{ date: "2026-11-22", count: 5 }],
        shares: [{ date: "2026-11-22", count: 3 }],
        saves: [{ date: "2026-11-22", count: 2 }],
      }),
      PERIODO,
    ) as DailyPoint[];
    const comPublico = diarioDaFonte(daily, "linkedin", "perfil");
    expect(comPublico[0].reach).toBe(1000);
    const fn = funil(comPublico, [], 7, NOW, "impressoes").funil;
    expect(fn?.publico).toBe(1000);
    expect(fn?.interacoes).toBe(50);
    // o mesmo diário pelo alcance (reach = impressões no perfil): o mesmo funil
    expect(funil(comPublico, [], 7, NOW).funil?.publico).toBe(1000);
    expect(quality(comPublico, 7, NOW)?.keepShare).toBeCloseTo(0.1);
    // sem a fonte do perfil, o LinkedIn segue com o alcance (a leitura de sempre)
    expect(diarioDaFonte(daily, "linkedin", null)[0].reach).toBeNull();
    expect(diarioDaFonte(daily, "linkedin", "reconnect")[0].reach).toBeNull();
  });
});

describe("formato real do Zernio (resposta 200, 30 dias, DAILY, 23/11/2026)", () => {
  // a forma que o Zernio devolveu de verdade; ids e @ fictícios. As outras métricas
  // vieram com nomes ainda não vistos: aqui, reações, comentários, compartilhamentos e
  // salvamentos no mesmo formato das impressões, e uma métrica desconhecida ao lado.
  const REAL = {
    accountId: "conta-ficticia-0001",
    platform: "linkedin",
    accountType: "personal",
    username: "perfil-ficticio",
    aggregation: "DAILY",
    dateRange: { startDate: "2026-10-25", endDate: "2026-11-24" },
    analytics: {
      impressions: [
        { date: "2026-10-25", count: 15 },
        { date: "2026-10-26", count: 0 },
        // 27/10 a 20/11 e 22/11: sem linha
        { date: "2026-11-21", count: 42 },
        { date: "2026-11-23", count: 7 },
        // o endDate é o toDate pedido (exclusivo): não entra
        { date: "2026-11-24", count: 99 },
      ],
      reactions: [
        { date: "2026-10-25", count: 2 },
        { date: "2026-11-21", count: 5 },
      ],
      comments: [{ date: "2026-11-21", count: 1 }],
      shares: [{ date: "2026-11-23", count: 1 }],
      saves: [
        { date: "2026-11-21", count: 3 },
        { date: "2026-11-24", count: 8 },
      ],
      metricaAindaNaoVista: [{ date: "2026-11-21", count: 1000 }],
    },
  };
  const periodo = periodoDoPerfil(30, NOW);

  it("o período pedido é o dateRange que volta (endDate = toDate exclusivo)", () => {
    expect(periodo).toEqual({
      fromDate: REAL.dateRange.startDate,
      toDate: REAL.dateRange.endDate,
    });
  });

  it("vira os dias do Desempenho: dia sem linha não entra, o toDate fica de fora", () => {
    const vazio = { reach: null, views: null, clicks: null };
    expect(normalizePerfilDiario(REAL, periodo)).toEqual([
      {
        date: "2026-10-25",
        ...vazio,
        impressions: 15,
        likes: 2,
        comments: null,
        shares: null,
        saves: null,
      },
      {
        date: "2026-10-26",
        ...vazio,
        impressions: 0,
        likes: null,
        comments: null,
        shares: null,
        saves: null,
      },
      {
        date: "2026-11-21",
        ...vazio,
        impressions: 42,
        likes: 5,
        comments: 1,
        shares: null,
        saves: 3,
      },
      {
        date: "2026-11-23",
        ...vazio,
        impressions: 7,
        likes: null,
        comments: null,
        shares: 1,
        saves: null,
      },
    ]);
  });

  it("é o perfil inteiro, e o funil conta as impressões", () => {
    const perfil = lerPerfilLinkedin(REAL, periodo);
    expect(perfil.estado).toBe("perfil");
    const daily = perfil.estado === "perfil" ? perfil.daily : [];
    const comPublico = diarioDaFonte(daily, "linkedin", "perfil");
    expect(comPublico.map((d) => d.reach)).toEqual([15, 0, 42, 7]);
    // a métrica desconhecida não vira número em lugar nenhum
    expect(daily.every((d) => d.views === null && d.clicks === null)).toBe(true);
  });
});

describe("recusa do perfil (blocked) → estado da tela", () => {
  it("reconhece só os três estados da zernio-proxy", () => {
    expect(bloqueioDoPerfil({ blocked: "reconnect" })).toBe("reconnect");
    expect(bloqueioDoPerfil({ blocked: "plan" })).toBe("plan");
    expect(bloqueioDoPerfil({ blocked: "unsupported" })).toBe("unsupported");
    expect(bloqueioDoPerfil({ blocked: "outro" })).toBeNull();
    expect(bloqueioDoPerfil(resposta({}))).toBeNull();
    expect(bloqueioDoPerfil(null)).toBeNull();
  });

  it("reconectar e plano viram estado; não é perfil ou ilegível voltam à leitura de sempre", () => {
    expect(lerPerfilLinkedin({ blocked: "reconnect" })).toEqual({ estado: "reconnect" });
    expect(lerPerfilLinkedin({ blocked: "plan" })).toEqual({ estado: "plan" });
    expect(lerPerfilLinkedin({ blocked: "unsupported" })).toEqual({ estado: "sem-perfil" });
    expect(lerPerfilLinkedin(resposta({ impressions: 1234 }))).toEqual({ estado: "sem-perfil" });
    // resposta ilegível (série com itens e nenhum entendido): a leitura de sempre
    expect(lerPerfilLinkedin(resposta({ impressions: [{ x: 1 }] }), PERIODO)).toEqual({
      estado: "sem-perfil",
    });
    expect(lerPerfilLinkedin(resposta([{ IMPRESSION: 3 }]), PERIODO)).toEqual({
      estado: "sem-perfil",
    });
    // o motivo ao lado do bloqueio não muda o estado
    expect(lerPerfilLinkedin({ blocked: "plan", motivo: "payment" })).toEqual({ estado: "plan" });
    expect(
      lerPerfilLinkedin(resposta({ impressions: [{ date: "2026-11-21", count: 4 }] }), PERIODO),
    ).toMatchObject({ estado: "perfil", daily: [{ date: "2026-11-21", impressions: 4 }] });
  });
});

describe("o que a tela diz em cada estado do LinkedIn", () => {
  const LI = { platform: "linkedin" };

  it("com o perfil inteiro: uma frase, perfil inteiro e impressões", () => {
    const aviso = avisoDaConta(LI, 0, true, "perfil");
    expect(aviso).toBe(
      "No LinkedIn, os totais são do perfil inteiro, com todas as publicações (feitas por aqui ou não), e contam impressões por dia; as pessoas alcançadas vêm só no total do período.",
    );
    // a frase antiga ("só informa as feitas por aqui") não vale mais para os totais
    expect(avisoDaConta(LI, 0, true, "perfil")).not.toMatch(/Se esta conta for um perfil pessoal/);
    expect(avisoDaConta(LI, 5, false, "perfil")).toBe(aviso);
  });

  it("reconectar ou plano: o aviso do perfil (com a ação) toma o lugar deste", () => {
    expect(avisoDaConta(LI, 0, true, "reconnect")).toBeNull();
    expect(avisoDaConta(LI, 0, true, "plan")).toBeNull();
  });

  it("sem a fonte do perfil (página de empresa, erro): o aviso de sempre", () => {
    expect(avisoDaConta(LI, 0, true, null)).toMatch(/^Se esta conta for um perfil pessoal/);
    expect(avisoDaConta(LI, 0, true)).toMatch(/^Se esta conta for um perfil pessoal/);
    expect(avisoDaConta(LI, 2, true, null)).toBeNull();
    // outra rede não muda
    expect(avisoDaConta({ platform: "facebook" }, 1, true, null)).toMatch(/^No Facebook, /);
  });

  it("só o diário do perfil inteiro leva rótulo; os quadros por publicação não", () => {
    expect(escopoDosNumeros("perfil")).toEqual({
      diario: "Do perfil inteiro: todas as publicações, feitas por aqui ou não.",
    });
    // decisão do Samuel (30/11): nada de "Só as publicações feitas por aqui."
    expect(JSON.stringify(escopoDosNumeros("perfil"))).not.toContain("Só as publicações");
    expect(escopoDosNumeros(null)).toBeNull();
    expect(escopoDosNumeros("reconnect")).toBeNull();
    expect(escopoDosNumeros("plan")).toBeNull();
  });

  it("reconectar: o que falta, o que a tela mostra enquanto isso e quem faz", () => {
    expect(avisoDoPerfil("reconnect", true)).toEqual({
      titulo: "Para ver os números do perfil inteiro, o LinkedIn precisa ser reconectado.",
      texto: "Por enquanto, alcance e interações são só das publicações feitas por aqui.",
    });
    expect(avisoDoPerfil("reconnect", false).texto).toBe(
      "Por enquanto, alcance e interações são só das publicações feitas por aqui. Peça a um administrador para reconectar o LinkedIn.",
    );
    // os seguidores já são do perfil: o aviso não diz "os números"
    expect(avisoDoPerfil("reconnect", true).texto).not.toMatch(/os números são/);
  });

  it("plano ou pagamento (402): um texto verdadeiro para os dois, com o próximo passo", () => {
    expect(avisoDoPerfil("plan", true)).toEqual({
      titulo: "A conta do Zernio não libera os números do perfil inteiro do LinkedIn.",
      texto:
        "Por enquanto, alcance e interações são só das publicações feitas por aqui. Próximo: confira o plano e a forma de pagamento no Zernio (as métricas, Analytics, precisam estar incluídas) e volte a esta tela.",
    });
    expect(avisoDoPerfil("plan", false).texto).toBe(
      "Por enquanto, alcance e interações são só das publicações feitas por aqui. Peça a um administrador para conferir o plano e a forma de pagamento no Zernio.",
    );
  });
});

describe("reconectar o LinkedIn no Desempenho: o fim depois da releitura", () => {
  it("relê enquanto falta permissão ou dá erro; para no estado definitivo", () => {
    expect(releituraTerminou("perfil")).toBe(true);
    expect(releituraTerminou("plan")).toBe(true);
    expect(releituraTerminou("sem-perfil")).toBe(true);
    expect(releituraTerminou("reconnect")).toBe(false);
    expect(releituraTerminou("erro")).toBe(false);
  });

  it("os números chegaram: 'LinkedIn reconectado'; não chegaram: a verdade e o próximo passo", () => {
    expect(LINKEDIN_RECONECTADO).toEqual({
      titulo: "LinkedIn reconectado",
      detalhe: "Os números do perfil inteiro já aparecem nos cards.",
      semPerfilInteiro:
        "Esta conta não informa os números do perfil inteiro; a tela segue com as publicações feitas por aqui.",
    });
    expect(reconexaoSemNumeros("reconnect")).toBe(
      "O LinkedIn foi autorizado, mas a permissão dos números do perfil ainda não chegou. Clique em Conferir de novo em alguns minutos; se continuar, desconecte a conta em Contas e adicione de novo.",
    );
    expect(reconexaoSemNumeros("erro")).toBe(
      "O LinkedIn foi autorizado, mas os números do perfil não responderam agora. Clique em Conferir de novo em alguns minutos.",
    );
    expect(reconexaoSemNumeros("erro")).not.toMatch(/reconectado/);
    // as frases apontam para o botão que está ao lado delas
    for (const ultimo of ["reconnect", "erro"] as const) {
      expect(reconexaoSemNumeros(ultimo)).toContain(CONFERIR_DE_NOVO.rotulo);
    }
  });

  it("o fim aparece só na conta a que pertence (id de antes ou o novo), com qualquer fonte", () => {
    const semNumeros = {
      tipo: "sem-numeros",
      contas: ["li-antigo", "li-novo"],
      ultimo: "erro",
    } as const;
    // id novo e a leitura do perfil com erro: fonte null, o fim aparece mesmo assim
    expect(fimNaConta(semNumeros, "li-novo", null)).toBe(semNumeros);
    expect(fimNaConta(semNumeros, "li-antigo", "reconnect")).toBe(semNumeros);
    expect(fimNaConta(semNumeros, "li-novo", "plan")).toBe(semNumeros);
    // outra conta do LinkedIn: o fim da primeira não aparece nela
    expect(fimNaConta(semNumeros, "li-outra", null)).toBeNull();
    expect(fimNaConta(semNumeros, null, null)).toBeNull();
    expect(fimNaConta(null, "li-novo", null)).toBeNull();
    // os números chegaram por outro caminho: "sem números" sai, a tela diz o de agora
    expect(fimNaConta(semNumeros, "li-novo", "perfil")).toBeNull();
    // conferindo e ok seguem, mesmo com a fonte já no perfil
    const conferindo = { tipo: "conferindo", contas: ["li-novo"], deNovo: true } as const;
    expect(fimNaConta(conferindo, "li-novo", "perfil")).toBe(conferindo);
    const ok = { tipo: "ok", contas: ["li-novo"] } as const;
    expect(fimNaConta(ok, "li-novo", "perfil")).toBe(ok);
    expect(fimNaConta(ok, "li-antigo", "perfil")).toBeNull();
  });

  it("conferindo: diz quanto leva e que dá para seguir usando a tela", () => {
    expect(CONFERINDO_O_PERFIL).toBe(
      "Conferindo os números do perfil… Leva até um minuto; você pode continuar usando a tela.",
    );
    expect(CONFERIR_DE_NOVO).toEqual({ rotulo: "Conferir de novo", ocupado: "Conferindo…" });
  });
});

describe("de onde vem o diário (useDiarioDaConta)", () => {
  const DIAS: DailyPoint[] = [
    {
      date: "2026-11-21",
      reach: null,
      impressions: 10,
      views: null,
      likes: 1,
      comments: null,
      saves: null,
      shares: null,
      clicks: null,
    },
  ];
  const base = { habilitado: true, linkedin: true, perfil: undefined, perfilCarregando: false };

  it("LinkedIn: espera o perfil antes de pedir a leitura de sempre", () => {
    expect(decisaoDoDiario({ ...base, perfilCarregando: true })).toEqual({
      doPerfil: null,
      esperandoPerfil: true,
      pedirDeSempre: false,
      fonte: null,
    });
  });

  it("perfil com números: só ele, sem a leitura de sempre", () => {
    expect(decisaoDoDiario({ ...base, perfil: { estado: "perfil", daily: DIAS } })).toEqual({
      doPerfil: DIAS,
      esperandoPerfil: false,
      pedirDeSempre: false,
      fonte: "perfil",
    });
  });

  it("falta permissão ou plano: a leitura de sempre, com o que falta na fonte", () => {
    const r = decisaoDoDiario({ ...base, perfil: { estado: "reconnect" } });
    expect([r.pedirDeSempre, r.fonte]).toEqual([true, "reconnect"]);
    const p = decisaoDoDiario({ ...base, perfil: { estado: "plan" } });
    expect([p.pedirDeSempre, p.fonte]).toEqual([true, "plan"]);
  });

  it("não é perfil pessoal, ilegível, erro ou teto: a leitura de sempre, sem fonte", () => {
    const semPerfil = decisaoDoDiario({ ...base, perfil: { estado: "sem-perfil" } });
    expect([semPerfil.pedirDeSempre, semPerfil.fonte]).toEqual([true, null]);
    // erro (inclusive o teto de tempo): a consulta falhou, sem dado e sem carregar
    expect(decisaoDoDiario(base)).toEqual({
      doPerfil: null,
      esperandoPerfil: false,
      pedirDeSempre: true,
      fonte: null,
    });
  });

  it("outra rede: a leitura de sempre direto; desabilitado: nada", () => {
    const outra = decisaoDoDiario({ ...base, linkedin: false, perfilCarregando: true });
    expect([outra.esperandoPerfil, outra.pedirDeSempre, outra.fonte]).toEqual([false, true, null]);
    expect(decisaoDoDiario({ ...base, habilitado: false }).pedirDeSempre).toBe(false);
  });
});

describe("teto da leitura do perfil", () => {
  afterEach(() => vi.useRealTimers());

  it("passou do teto: erro (a tela cai na leitura de sempre)", async () => {
    vi.useFakeTimers();
    const lenta = new Promise<string>(() => undefined);
    const resultado = comTeto(lenta, PERFIL_TETO_MS, "demorou");
    const conferido = expect(resultado).rejects.toThrow("demorou");
    await vi.advanceTimersByTimeAsync(PERFIL_TETO_MS);
    await conferido;
    expect(PERFIL_TETO_MS).toBe(8000);
  });

  it("chegou antes do teto: a resposta", async () => {
    await expect(comTeto(Promise.resolve("ok"), PERFIL_TETO_MS, "demorou")).resolves.toBe("ok");
  });
});

describe("motivo do funil do perfil: impressões, no período lido", () => {
  // seguidores crescendo todo dia por 100 dias: o crescimento conclui; nenhuma impressão lida
  const seguidores: FollowerPoint[] = Array.from({ length: 100 }, (_, i) => ({
    date: isoDate(daysAgo(99 - i, NOW)),
    followers: 1000 + i,
  }));
  const vazio: DailyPoint[] = [];

  it("perfil inteiro: fala de impressões e dos 90 dias lidos", () => {
    expect(growth(seguidores, 90, NOW)?.conclusive).toBe(true);
    expect(funil(vazio, seguidores, 90, NOW, "impressoes").motivo).toBe(
      "Nenhuma impressão medida nos últimos 90 dias.",
    );
  });

  it("sem o parâmetro, o alcance de sempre", () => {
    expect(funil(vazio, seguidores, 90, NOW).motivo).toBe(
      "Nenhum alcance medido nos últimos 90 dias.",
    );
    expect(funil(vazio, seguidores, 90, NOW, "alcance").motivo).toBe(
      "Nenhum alcance medido nos últimos 90 dias.",
    );
  });
});

// ── Perfil com histórico de impressões e sem histórico de seguidores (23/11) ──
// Relato do Samuel: "1 de 14 dias de leitura" com o perfil inteiro lido nos 30 dias. O
// diário do perfil cobre o período; só a contagem de seguidores começa no app.

/** Um dia do diário do perfil (impressões e, se vier, as interações). */
const dia = (
  key: string,
  impressions: number | null,
  inter: Partial<Pick<DailyPoint, "likes" | "comments" | "shares" | "saves">> = {},
): DailyPoint => ({
  date: key,
  reach: impressions,
  impressions,
  views: null,
  clicks: null,
  likes: inter.likes ?? null,
  comments: inter.comments ?? null,
  shares: inter.shares ?? null,
  saves: inter.saves ?? null,
});

/** Leituras de seguidores, uma por dia, de `de` até `ate` (inclusos), +`passo` por dia. */
function contagem(de: string, ate: string, inicio = 500, passo = 1): FollowerPoint[] {
  const out: FollowerPoint[] = [];
  const d = new Date(`${de}T12:00:00`);
  for (let k = 0; isoDate(d) <= ate; k++) {
    out.push({ date: isoDate(d), followers: inicio + k * passo });
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** Os últimos `n` dias até NOW (23/11), do mais antigo para hoje. */
const ultimos = (n: number) =>
  Array.from({ length: n }, (_, k) => isoDate(daysAgo(n - 1 - k, NOW)));

describe("impressões por dia do perfil inteiro", () => {
  it("dia sem linha é lacuna (null), 0 de verdade é 0, e a média é dos dias que vieram", () => {
    const daily = [
      dia("2026-10-25", 15, { likes: 2 }),
      dia("2026-10-26", 0),
      dia("2026-11-16", 201, { likes: 20, comments: 4, shares: 1 }),
      dia("2026-11-21", 42, { likes: 5, comments: 1, saves: 3 }),
      dia("2026-11-23", 7, { shares: 1 }),
    ];
    const imp = impressoesPorDia(daily, 30, NOW);
    expect(imp).not.toBeNull();
    if (!imp) return;
    expect(imp.datas).toEqual(ultimos(30));
    expect(imp.serie).toHaveLength(30);
    const em = (key: string) => imp.serie[imp.datas.indexOf(key)];
    expect(em("2026-10-25")).toBe(15);
    expect(em("2026-10-26")).toBe(0);
    expect(em("2026-10-27")).toBeNull();
    expect(em("2026-11-22")).toBeNull();
    expect(imp.total).toBe(265);
    expect(imp.diasComNumero).toBe(5);
    expect(imp.media).toBeCloseTo(53);
    expect(imp.maior).toEqual({ indice: imp.datas.indexOf("2026-11-16"), valor: 201 });
    expect(imp.picoClaro).toBe(true);
    expect(imp.titulo).toBe("Seu melhor dia foi 16 de nov, com 201 impressões.");
    expect(imp.sub).toBe(
      "265 impressões em 30 dias: média de 53 por dia nos 5 dias que o LinkedIn informou.",
    );
    // interações do dia na dica: só o que veio; dia sem linha não tem número
    expect(imp.interacoes[imp.datas.indexOf("2026-11-16")]).toBe(25);
    expect(imp.interacoes[imp.datas.indexOf("2026-10-26")]).toBeNull();
    expect(imp.interacoes[imp.datas.indexOf("2026-11-22")]).toBeNull();
  });

  it("pico claro com o mês inteiro: o melhor dia no título, total e média no sub", () => {
    const daily = ultimos(30).map((key) => dia(key, key === "2026-11-16" ? 201 : 12));
    const imp = impressoesPorDia(daily, 30, NOW);
    expect(imp?.titulo).toBe("Seu melhor dia foi 16 de nov, com 201 impressões.");
    expect(imp?.sub).toBe("549 impressões em 30 dias: média de 18 por dia.");
  });

  it("sem pico claro (empate ou dias parecidos): a média no título, nunca o total do KPI", () => {
    // 565 em 30 dias, 19 e 18 por dia: o maior empata, nada se destaca
    const daily = ultimos(30).map((key, k) => dia(key, k < 25 ? 19 : 18));
    const imp = impressoesPorDia(daily, 30, NOW);
    expect(imp?.picoClaro).toBe(false);
    expect(imp?.titulo).toBe("Média de 19 impressões por dia nos últimos 30 dias.");
    // sem o KPI ao lado, o total fica no sub; com ele, o sub sai
    expect(imp?.sub).toBe("565 impressões nos últimos 30 dias.");
    expect(impressoesPorDia(daily, 30, NOW, true)?.sub).toBeNull();
    // empate no maior dia: nenhum dia leva o rótulo de maior
    expect(imp?.maior).toBeNull();
  });

  it("pico claro com o KPI ao lado: o sub fica só com a média", () => {
    const daily = ultimos(30).map((key) => dia(key, key === "2026-11-16" ? 201 : 12));
    expect(impressoesPorDia(daily, 30, NOW, true)?.sub).toBe("Média de 18 por dia.");
  });

  it("7 e 90 dias: a série tem o tamanho do período", () => {
    const daily = ultimos(90).map((key) => dia(key, 3));
    expect(impressoesPorDia(daily, 7, NOW)?.serie).toHaveLength(7);
    expect(impressoesPorDia(daily, 7, NOW)?.titulo).toBe(
      "Média de 3 impressões por dia nos últimos 7 dias.",
    );
    expect(impressoesPorDia(daily, 90, NOW)?.titulo).toBe(
      "Média de 3 impressões por dia nos últimos 90 dias.",
    );
    expect(impressoesPorDia(daily, 90, NOW)?.sub).toBe("270 impressões nos últimos 90 dias.");
    // com lacunas, a média é dos dias que vieram
    const comLacuna = ultimos(30)
      .filter((_, k) => k % 2 === 0)
      .map((key) => dia(key, 4));
    expect(impressoesPorDia(comLacuna, 30, NOW, true)?.titulo).toBe(
      "Média de 4 impressões por dia nos 15 dias que o LinkedIn informou.",
    );
  });

  it("um dia só informado: diz qual, sem média inventada", () => {
    const imp = impressoesPorDia([dia("2026-11-21", 42)], 30, NOW);
    expect(imp?.titulo).toBe("42 impressões em 21 de nov.");
    expect(imp?.sub).toBe("O LinkedIn informou só esse dia.");
  });

  it("sem impressão nenhuma: null (card de espera, sem eixo zerado)", () => {
    expect(impressoesPorDia([], 30, NOW)).toBeNull();
    expect(impressoesPorDia([dia("2026-11-21", 0), dia("2026-11-22", 0)], 30, NOW)).toBeNull();
    // impressão fora do período não conta
    expect(impressoesPorDia([dia("2026-09-01", 50)], 30, NOW)).toBeNull();
    expect(semImpressoesNoPerfil(30)).toBe(
      "Nenhuma impressão medida no perfil nos últimos 30 dias.",
    );
  });
});

describe("funil do perfil inteiro: impressões e interações já, seguidores desde a 2ª leitura", () => {
  // 30 dias de diário: 100 impressões e 4 interações por dia
  const daily = ultimos(30).map((key) => dia(key, 100, { likes: 3, comments: 1 }));

  it("contagem de seguidores de 1 dia: as duas etapas e a terceira na próxima leitura", () => {
    const r = funil(daily, contagem("2026-11-23", "2026-11-23", 1728), 30, NOW, "impressoes");
    expect(r.motivo).toBeNull();
    expect(r.funil?.publico).toBe(3000);
    expect(r.funil?.interacoes).toBe(120);
    expect(r.funil?.taxa).toBeCloseTo(0.04);
    expect(r.funil?.seguidores).toEqual({
      estado: "espera",
      texto:
        "Seguidores novos: aparece na próxima contagem. A contagem de seguidores começou em 23/11.",
    });
    if (!r.funil) return;
    expect(textoDoFunil(r.funil, 30, "impressoes").titulo).toBe(
      "4% das impressões viraram interação.",
    );
  });

  it("contagem de 3 dias: o número da janela, com 'ainda cedo para afirmar'", () => {
    const r = funil(daily, contagem("2026-11-21", "2026-11-23"), 30, NOW, "impressoes");
    expect(r.funil?.seguidores).toEqual({
      estado: "cedo",
      seguidores: 2,
      // 22/11 e 23/11: a janela depois da primeira leitura
      interacoes: 8,
      publico: 200,
      por100: 25,
      desde: "21/11",
      ate: null,
      quando: "desde 21/11",
      periodoInteiro: false,
      diasInformados: null,
    });
    if (!r.funil) return;
    const t = textoDoFunil(r.funil, 30, "impressoes");
    expect(t.nota).toBe("2 seguidores novos desde 21/11 · ainda cedo para afirmar a conversão.");
    // sem a frase de conclusão nem o conselho, e sem a 3ª barra (seria de outra janela)
    expect(t.titulo).not.toMatch(/De cada 100/);
    expect(t.pe).toBeNull();
    expect(t.seguiram).toBeNull();
  });

  it("13 dias de contagem ainda é cedo; 14 dias conclui", () => {
    expect(
      funil(daily, contagem("2026-11-11", "2026-11-23"), 30, NOW, "impressoes").funil?.seguidores
        .estado,
    ).toBe("cedo");
    expect(
      funil(daily, contagem("2026-11-10", "2026-11-23"), 30, NOW, "impressoes").funil?.seguidores
        .estado,
    ).toBe("pronta");
  });

  it("14+ dias: interações e seguidores na MESMA janela, nunca 30 dias contra 3", () => {
    // antes da contagem, muitas interações; depois dela, 2 por dia
    const desigual = ultimos(30).map((key) =>
      key <= "2026-11-05" ? dia(key, 1000, { likes: 100 }) : dia(key, 50, { likes: 2 }),
    );
    // seguidores de 05/11 a 23/11: +1 por dia = 18 novos
    const r = funil(desigual, contagem("2026-11-05", "2026-11-23"), 30, NOW, "impressoes");
    expect(r.funil?.seguidores).toEqual({
      estado: "pronta",
      seguidores: 18,
      // 06/11 a 23/11: 18 dias de 2 interações e 50 impressões
      interacoes: 36,
      publico: 900,
      por100: 50,
      desde: "05/11",
      ate: null,
      quando: "desde 05/11",
      periodoInteiro: false,
      diasInformados: null,
    });
    // as duas primeiras etapas seguem com o período inteiro
    expect(r.funil?.interacoes).toBe(12 * 100 + 18 * 2);
    if (!r.funil) return;
    expect(textoDoFunil(r.funil, 30, "impressoes")).toMatchObject({
      titulo: "De cada 100 que interagem, 50 seguem.",
      nota: "18 seguidores novos de 36 interações desde 05/11.",
      pe: null,
      seguiram: null,
    });
  });

  it("contagem anterior ao período: a janela é o período, sem 'desde'", () => {
    const r = funil(daily, contagem("2026-09-01", "2026-11-23"), 30, NOW, "impressoes");
    const s = r.funil?.seguidores;
    expect(s?.estado).toBe("pronta");
    if (s?.estado !== "pronta") return;
    expect(s.seguidores).toBe(30);
    expect(s.interacoes).toBe(120);
    expect(s.desde).toBeNull();
    expect(s.ate).toBeNull();
    expect(s.quando).toBe("nos últimos 30 dias");
    expect(s.por100).toBeCloseTo(25);
    expect(s.periodoInteiro).toBe(true);
    // a janela é o período inteiro: a 3ª barra fica ao lado das outras, e a base vai no pé
    if (!r.funil) return;
    expect(textoDoFunil(r.funil, 30, "impressoes")).toMatchObject({
      nota: null,
      pe: "30 seguidores novos de 120 interações nos últimos 30 dias.",
      seguiram: { fracao: 0.01, texto: "1%" },
    });
  });

  it("o ganho da leitura vale mais que o saldo, quando vem", () => {
    const pontos = contagem("2026-09-01", "2026-11-23").map((p) => ({ ...p, gained: 2, lost: 1 }));
    const s = funil(daily, pontos, 30, NOW, "impressoes").funil?.seguidores;
    expect(s?.estado === "pronta" && s.seguidores).toBe(60);
  });

  it("7 dias com os 14 de seguidores buscados (o dobro do período): a etapa conclui", () => {
    const r = funil(daily, contagem(isoDate(daysAgo(13, NOW)), "2026-11-23"), 7, NOW, "impressoes");
    const s = r.funil?.seguidores;
    expect(s?.estado).toBe("pronta");
    if (s?.estado !== "pronta") return;
    expect(s.seguidores).toBe(7);
    expect(s.interacoes).toBe(28);
  });

  it("a contagem parou (app fechado): o que ela tem, até a última leitura", () => {
    const r = funil(daily, contagem("2026-11-01", "2026-11-05"), 30, NOW, "impressoes");
    expect(r.funil?.seguidores).toMatchObject({
      estado: "cedo",
      seguidores: 4,
      interacoes: 16,
      quando: "entre 01/11 e 05/11",
    });
  });

  it("leitura só antes do período: a etapa diz a última contagem, sem data de começo", () => {
    const r = funil(daily, contagem("2026-09-01", "2026-09-10"), 7, NOW, "impressoes");
    expect(r.funil?.seguidores).toEqual({
      estado: "espera",
      texto:
        "Seguidores novos: nenhuma contagem de seguidores nos últimos 7 dias; a última é de 10/09.",
    });
  });

  it("14+ dias sem crescimento: o motivo do dado, não a data", () => {
    const r = funil(daily, contagem("2026-09-01", "2026-11-23", 500, 0), 30, NOW, "impressoes");
    expect(r.funil?.seguidores).toEqual({
      estado: "espera",
      texto:
        "Seu saldo de seguidores não cresceu no período; a conversão aparece quando ele crescer.",
    });
  });

  it("sem impressões ou sem interações no período: o motivo, sem funil", () => {
    expect(funil([], contagem("2026-09-01", "2026-11-23"), 30, NOW, "impressoes")).toEqual({
      funil: null,
      motivo: "Nenhuma impressão medida nos últimos 30 dias.",
      falta: "publico",
    });
    const semInter = ultimos(30).map((key) => dia(key, 100));
    expect(funil(semInter, contagem("2026-11-23", "2026-11-23"), 30, NOW, "impressoes")).toEqual({
      funil: null,
      motivo:
        "Nenhuma curtida, comentário, salvamento ou compartilhamento medido nos últimos 30 dias.",
      falta: "interacoes",
    });
  });
});

describe("crescimento do perfil: por que não há histórico, dito uma vez", () => {
  it("com a data em que a variação aparece", () => {
    expect(growthSemHistorico(contagem("2026-11-23", "2026-11-23"), 30, NOW)).toBe(
      "O LinkedIn não informa o histórico de seguidores: a contagem de seguidores começou em 23/11. A variação aparece em 26/11.",
    );
    expect(growthSemHistorico(contagem("2026-11-21", "2026-11-23"), 30, NOW)).toBe(
      "O LinkedIn não informa o histórico de seguidores: a contagem de seguidores começou em 21/11. A variação aparece em 24/11.",
    );
  });

  it("prazo passado sem a 2ª leitura, e sem leitura nenhuma", () => {
    expect(growthSemHistorico([{ date: "2026-11-18", followers: 900 }], 30, NOW)).toBe(
      "O LinkedIn não informa o histórico de seguidores: a contagem de seguidores começou em 18/11. A variação aparece na próxima contagem, com o app aberto.",
    );
    // sem leitura nenhuma na busca: frase neutra, sem dizer que nunca leu
    expect(growthSemHistorico([], 30, NOW)).toBe(
      "O LinkedIn não informa o histórico de seguidores: os seguidores aparecem na próxima contagem, com o app aberto.",
    );
  });
});
