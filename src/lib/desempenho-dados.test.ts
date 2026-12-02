import { describe, expect, it } from "vitest";

import {
  avisoDaConta,
  contaDoEscopo,
  diarioComPublico,
  naOrdemDeContas,
  publicacoesComPublico,
} from "@/lib/desempenho-contas";
import {
  baseParaAfirmar,
  bestPostInsight,
  consistency,
  contagemAntesDaBusca,
  formats,
  funil,
  growth,
  growthAxisStart,
  growthPending,
  growthSchedule,
  growthUnlock,
  growthVariation,
  growthYRange,
  hasReach,
  janelaDaContagem,
  kpiDosSeguidores,
  leituraAncorada,
  pendingReasons,
  postDayLift,
  proximoSemPublico,
  quandoDaJanela,
  textoDoFunil,
} from "@/lib/desempenho-insights";
import {
  coversRange,
  daysAgo,
  hasAnalytics,
  isoDate,
  joinSameAccount,
  pagesOf,
  type DailyPoint,
  type FollowerPoint,
  type ZernioPost,
} from "@/lib/zernio-analytics";

// Defeito do TESTE 2 (23/11/2026): o LinkedIn não aparecia com dados, e o "90 dias" e
// o "1 ano" escondiam o que o Zernio tinha (seguidores desde 07/11, posts desde 27/10).

const NOW = new Date(2026, 10, 23, 12, 0, 0);

function post(daysBack: number, mediaType: ZernioPost["mediaType"], reach: number): ZernioPost {
  const d = daysAgo(daysBack, NOW);
  d.setHours(15, 0, 0, 0);
  return {
    id: `p${daysBack}-${mediaType}`,
    date: d.toISOString(),
    mediaType,
    platform: "instagram",
    accountId: "ig",
    analytics: {
      reach,
      saves: 0,
      likes: 1,
      comments: 0,
      views: reach,
      shares: 0,
      impressions: reach,
      clicks: null,
      engagementRate: null,
      lastUpdated: null,
    },
  } as unknown as ZernioPost;
}

/** Um dia do diário: alcance (ou o público da rede) e curtidas. */
const dia = (date: string, reach: number, likes: number): DailyPoint => ({
  date,
  reach,
  impressions: null,
  views: null,
  clicks: null,
  likes,
  comments: 0,
  saves: null,
  shares: null,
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

describe("conta do LinkedIn no Desempenho", () => {
  const IG = { accountId: "ig", platform: "instagram", username: "meuqueridopetshop" };
  const LI = { accountId: "li", platform: "linkedin", username: "Samuel Fadanelli" };

  it("a conta do LinkedIn tem métricas e entra no seletor", () => {
    expect(hasAnalytics("linkedin")).toBe(true);
    const ordem = naOrdemDeContas([IG, LI], ["instagram", "linkedin"]);
    expect(ordem.map((c) => c.accountId)).toEqual(["ig", "li"]);
    expect(contaDoEscopo(ordem, "li")).toBe(LI);
  });

  it("LinkedIn sem publicações medidas explica o limite da rede, não 'nenhuma publicação'", () => {
    expect(avisoDaConta(LI, 0, true)).toMatch(/^Se esta conta for um perfil pessoal/);
    expect(avisoDaConta(LI, 0, true)).toMatch(/seguidores já aparecem/);
    // sem seguidores lidos, não promete o que a tela não mostra
    expect(avisoDaConta(LI, 0, false)).not.toMatch(/seguidores/);
  });

  it("com publicações medidas, ou em outra rede, nenhum aviso", () => {
    expect(avisoDaConta(LI, 2, true)).toBeNull();
    expect(avisoDaConta(IG, 0, true)).toBeNull();
    expect(avisoDaConta(null, 0, true)).toBeNull();
  });
});

describe("histórico retroativo em qualquer período", () => {
  it("o banco com 2 leituras não cobre o '1 ano': o Zernio é lido", () => {
    // antes: acima de 90 dias qualquer leitura do banco servia
    const fromDate = isoDate(daysAgo(729, NOW));
    expect(coversRange("2026-11-22", fromDate)).toBe(false);
    expect(coversRange("2026-11-22", isoDate(daysAgo(179, NOW)))).toBe(false);
  });

  it("o banco que já vem do início do período cobre (1 dia de folga)", () => {
    expect(coversRange("2026-10-25", "2026-10-24")).toBe(true);
    expect(coversRange("2026-10-24", "2026-10-24")).toBe(true);
    expect(coversRange("2026-10-26", "2026-10-24")).toBe(false);
    expect(coversRange(null, "2026-10-24")).toBe(false);
  });

  it("a leitura do Zernio e a do banco da mesma conta viram uma série (sem soma em dobro)", () => {
    const zernio = {
      accountId: "ig",
      platform: "instagram",
      username: "loja",
      points: [
        { date: "2026-11-22", followers: 34 },
        { date: "2026-11-23", followers: 35 },
      ],
    };
    const banco = {
      accountId: "ig",
      platform: "instagram",
      username: null,
      points: [
        { date: "2026-11-01", followers: 30 },
        { date: "2026-11-23", followers: 99 },
      ],
    };
    const [serie, ...resto] = joinSameAccount([zernio, banco]);
    expect(resto).toEqual([]);
    expect(serie.points.map((p) => [p.date, p.followers])).toEqual([
      ["2026-11-01", 30],
      ["2026-11-22", 34],
      ["2026-11-23", 35],
    ]);
  });

  it("lê quantas páginas de publicações o Zernio diz ter", () => {
    expect(pagesOf({ pagination: { page: 1, limit: 100, total: 230, pages: 3 } })).toBe(3);
    expect(pagesOf({ posts: [] })).toBeNull();
    expect(pagesOf(null)).toBeNull();
  });
});

describe("período sem leitura diária, mas com posts: os posts aparecem", () => {
  // 1 dia de leitura dos seguidores (o LinkedIn, ou uma conta conectada hoje)
  const umDia: FollowerPoint[] = [{ date: isoDate(NOW), followers: 34 }];
  const posts = [
    post(20, "video", 6),
    post(12, "video", 4),
    post(10, "carousel", 2),
    post(5, "carousel", 1),
    post(3, "video", 17),
  ];

  it("formato e melhor post saem das publicações, sem esperar a contagem de seguidores", () => {
    expect(formats(posts)).not.toBeNull();
    expect(bestPostInsight(posts, umDia, NOW)).not.toBeNull();
  });

  it("nenhum motivo pede 'dias de leitura'; o que depende dos seguidores diz a data", () => {
    const why = pendingReasons({
      days: 365,
      daily: [],
      posts,
      followers: umDia,
      bestTime: [],
      market: null,
      now: NOW,
    });
    for (const text of Object.values(why)) expect(String(text)).not.toMatch(/dias? de leitura/);
    // a contagem de seguidores começou hoje: publicação e constância dizem desde quando
    expect(why.post).toBe(
      "Precisa de publicações em pelo menos 2 dias com contagem de seguidores. A contagem de seguidores começou em 23/11.",
    );
    expect(why.constancia).toBe(
      "A contagem de seguidores começou em 23/11: cada semana aparece quando tiver duas contagens, e elas seguem com o app aberto.",
    );
  });

  it("sem publicação medida (e só então), o melhor post diz o que falta e leva o próximo passo", () => {
    const why = pendingReasons({
      days: 30,
      daily: [],
      posts: [],
      followers: umDia,
      bestTime: [],
      market: null,
      now: NOW,
    });
    expect(why.melhor).toBe("Nenhuma publicação com alcance medido nos últimos 30 dias.");
    expect(why.formato).toBe("Nenhuma publicação com alcance medido nos últimos 30 dias.");
    expect(why.publicar).toBe("melhor");
  });
});

describe("toda rede conectada: o BI usa o público que a rede informa", () => {
  // o Facebook não tem alcance (docs.zernio.com/platforms/compare): só impressões
  function postFacebook(daysBack: number, mediaType: ZernioPost["mediaType"], imp: number) {
    const p = post(daysBack, mediaType, 0);
    return {
      ...p,
      platform: "facebook",
      analytics: { ...p.analytics, reach: null, impressions: imp, views: null },
    } as ZernioPost;
  }
  const facebook = [
    postFacebook(20, "video", 60),
    postFacebook(12, "video", 40),
    postFacebook(10, "image", 20),
    postFacebook(5, "image", 10),
  ];
  const semanas: FollowerPoint[] = Array.from({ length: 20 }, (_, i) => ({
    date: isoDate(daysAgo(19 - i, NOW)),
    followers: 500,
  }));

  it("sem a tabela, a conta do Facebook nunca tinha publicação medida", () => {
    expect(facebook.filter(hasReach)).toHaveLength(0);
  });

  it("com as impressões no lugar do alcance, as publicações contam e os cards saem", () => {
    const comPublico = publicacoesComPublico(facebook, "facebook");
    expect(comPublico.filter(hasReach)).toHaveLength(4);
    expect(formats(comPublico)).not.toBeNull();
    expect(bestPostInsight(comPublico, semanas, NOW)?.reach).toBe(60);
  });

  it("cada rede usa a sua métrica; quem tem alcance fica como está", () => {
    const p = post(3, "video", 7);
    const comViews = { ...p, analytics: { ...p.analytics, reach: null, views: 90 } } as ZernioPost;
    expect(publicacoesComPublico([comViews], "threads")[0].analytics.reach).toBe(90);
    expect(publicacoesComPublico([comViews], "youtube")[0].analytics.reach).toBe(90);
    expect(publicacoesComPublico([p], "instagram")[0]).toBe(p);
    expect(publicacoesComPublico([p], "tiktok")[0]).toBe(p);
    // rede da tabela que um dia mande alcance sem a métrica dela: fica o alcance
    const soAlcance = { ...p, analytics: { ...p.analytics, impressions: null } } as ZernioPost;
    expect(publicacoesComPublico([soAlcance], "facebook")[0].analytics.reach).toBe(7);
    const dia = { date: "2026-11-20", reach: null, impressions: 12, views: 30 } as never;
    expect(diarioComPublico([dia], "twitter")[0].reach).toBe(12);
    expect(diarioComPublico([dia], "instagram")[0]).toBe(dia);
  });

  it("o aviso diz o que a rede não mede, para toda rede com limite", () => {
    expect(avisoDaConta({ platform: "facebook" }, 4, true)).toBe(
      "No Facebook, onde os quadros dizem alcance, o número é de impressões: a rede não informa alcance.",
    );
    // o diário também troca: o aviso vale sem publicação no período
    expect(avisoDaConta({ platform: "twitter" }, 0, true)).toMatch(/^No X, /);
    expect(avisoDaConta({ platform: "threads" }, 2, true)).toMatch(/número é de visualizações/);
    expect(avisoDaConta({ platform: "bluesky" }, 3, true)).toMatch(
      /^O Bluesky não informa quantas pessoas viram/,
    );
    expect(avisoDaConta({ platform: "googlebusiness" }, 0, false)).toBe(
      "O Perfil da Empresa no Google não informa números por publicação: os quadros de publicação ficam vazios nesta conta.",
    );
    // quem mede tudo não recebe aviso
    expect(avisoDaConta({ platform: "instagram" }, 0, true)).toBeNull();
    expect(avisoDaConta({ platform: "tiktok" }, 5, true)).toBeNull();
    // rede que a tabela não conhece segue como quem tem alcance
    expect(avisoDaConta({ platform: "novarede" }, 0, true)).toBeNull();
  });
});

describe("gráfico de crescimento: diz quando aparece", () => {
  it("rede sem histórico (LinkedIn, 1 leitura hoje): a data em que o gráfico aparece", () => {
    expect(growthPending([{ date: "2026-11-23", followers: 1728 }], 30, NOW)).toBe(
      "A contagem de seguidores começou em 23/11: o gráfico aparece em 26/11.",
    );
  });

  it("no dia da data, o gráfico sai completo (variação e projeção)", () => {
    const pts: FollowerPoint[] = [
      { date: "2026-11-20", followers: 1700 },
      { date: "2026-11-23", followers: 1728 },
    ];
    const g = growth(pts, 30, NOW);
    expect(g?.conclusive).toBe(true);
    expect(g?.net).toBe(28);
    // "+28 em 3 dias": de 20/11 a 23/11 são 3 dias de ganho (o saldo), nunca 4
    expect(g?.days).toBe(3);
    expect(g?.milestone).toBe(2000);
    expect(isoDate(g?.milestoneDate as Date)).toBe("2026-12-23");
    // o histórico conclusivo repete o último total nos dias sem leitura
    expect(g?.series.slice(-4)).toEqual([1700, 1700, 1700, 1728]);
  });

  it("prazo passado com 1 leitura só (app fechado): aparece na próxima leitura", () => {
    expect(growthPending([{ date: "2026-11-18", followers: 1700 }], 30, NOW)).toBe(
      "A contagem de seguidores começou em 18/11: o gráfico aparece na próxima contagem, com o app aberto.",
    );
  });

  it("1ª leitura gravada no dia UTC seguinte: a data de início não passa de hoje", () => {
    expect(growthPending([{ date: "2026-11-24", followers: 1728 }], 30, NOW)).toBe(
      "A contagem de seguidores começou em 23/11: o gráfico aparece em 26/11.",
    );
  });

  it("sem leitura nenhuma, diz o que falta", () => {
    // frase neutra: não diz que nunca leu
    expect(growthPending([], 30, NOW)).toBe("Aparece na próxima contagem de seguidores.");
    expect(growth([], 7, NOW)).toBeNull();
  });
});

describe("gráfico de crescimento: se existe dado, ele aparece (Samuel, 23/11)", () => {
  it("1 leitura (LinkedIn no 1º dia): o total num ponto só, sem variação nem marco", () => {
    const g = growth([{ date: "2026-11-23", followers: 1728 }], 7, NOW);
    expect(g).not.toBeNull();
    expect(g?.conclusive).toBe(false);
    expect(g?.total).toBe(1728);
    expect(g?.net).toBe(0);
    // uma leitura só: nenhum dia de ganho
    expect(g?.days).toBe(0);
    expect(g?.since).toBe("2026-11-23");
    expect(g?.asOf).toBe("2026-11-23");
    expect(g?.series).toEqual([null, null, null, null, null, null, 1728]);
    expect(g?.vsPrevious).toBeNull();
    expect(g?.milestone).toBeNull();
    expect(g?.milestoneDate).toBeNull();
    expect(g?.previousSeries).toEqual([]);
  });

  it("2 leituras com 1 dia de diferença: saldo certo, ainda sem conclusão", () => {
    const pts: FollowerPoint[] = [
      { date: "2026-11-22", followers: 1720 },
      { date: "2026-11-23", followers: 1728 },
    ];
    const g = growth(pts, 7, NOW);
    expect(g?.conclusive).toBe(false);
    expect(g?.net).toBe(8);
    expect(g?.start).toBe(1720);
    expect(g?.days).toBe(1);
    expect(g?.series.slice(-3)).toEqual([null, 1720, 1728]);
    expect(g?.vsPrevious).toBeNull();
    expect(g?.milestone).toBeNull();
    expect(g?.milestoneDate).toBeNull();
    expect(g?.previousSeries).toEqual([]);
  });

  it("sem base, só os dias com leitura entram na série (nada repetido no dia sem leitura)", () => {
    const pts: FollowerPoint[] = [
      { date: "2026-11-21", followers: 1720 },
      { date: "2026-11-23", followers: 1728 },
    ];
    const g = growth(pts, 7, NOW);
    expect(g?.conclusive).toBe(false);
    expect(g?.series.slice(-3)).toEqual([1720, null, 1728]);
  });

  it("1ª leitura gravada com a data UTC de amanhã: conta como hoje", () => {
    const g = growth([{ date: "2026-11-24", followers: 1728 }], 7, NOW);
    expect(g?.conclusive).toBe(false);
    expect(g?.since).toBe("2026-11-23");
    expect(g?.asOf).toBe("2026-11-23");
    expect(g?.days).toBe(0);
    expect(g?.series.at(-1)).toBe(1728);
    // a leitura de amanhã é a mais recente: fica com o total do dia
    const dois = growth(
      [
        { date: "2026-11-22", followers: 1720 },
        { date: "2026-11-23", followers: 1725 },
        { date: "2026-11-24", followers: 1728 },
      ],
      7,
      NOW,
    );
    expect(dois?.total).toBe(1728);
    expect(dois?.net).toBe(8);
    expect(dois?.series.slice(-2)).toEqual([1720, 1728]);
  });

  it("1 leitura só, antes do período escolhido: nada a mostrar nele", () => {
    const pts: FollowerPoint[] = [{ date: "2026-11-10", followers: 1700 }];
    expect(growth(pts, 7, NOW)).toBeNull();
    // no período que a cobre, o ponto aparece
    const g = growth(pts, 30, NOW);
    expect(g?.conclusive).toBe(false);
    expect(g?.series.filter((v) => v !== null)).toEqual([1700]);
  });

  it("o card diz desde quando lê e quando a variação aparece", () => {
    expect(growthUnlock([{ date: "2026-11-23", followers: 1728 }], 30, NOW)).toBe(
      "A contagem de seguidores começou em 23/11: a variação aparece em 26/11.",
    );
    expect(growthUnlock([{ date: "2026-11-18", followers: 1700 }], 30, NOW)).toBe(
      "A contagem de seguidores começou em 18/11: a variação aparece na próxima contagem, com o app aberto.",
    );
    expect(growthSchedule([{ date: "2026-11-24", followers: 1728 }], 30, NOW)).toEqual({
      comecou: "23/11",
      comecouKey: "2026-11-23",
      variacaoEm: "26/11",
      noPeriodo: true,
      ultima: "2026-11-23",
    });
  });

  it("crescimento sem base e funil dizem a mesma data de início da contagem", () => {
    // 1 leitura há 18 dias: o crescimento não tem variação, o funil não tem seguidores novos
    const pts: FollowerPoint[] = [{ date: "2026-11-05", followers: 1700 }];
    expect(growth(pts, 30, NOW)?.conclusive).toBe(false);
    expect(growthUnlock(pts, 30, NOW)).toBe(
      "A contagem de seguidores começou em 05/11: a variação aparece na próxima contagem, com o app aberto.",
    );
    const daily = [dia("2026-11-20", 300, 12)];
    expect(funil(daily, pts, 30, NOW).funil?.seguidores).toEqual({
      estado: "espera",
      texto:
        "Seguidores novos: aparece na próxima contagem. A contagem de seguidores começou em 05/11.",
    });
    // sem leitura nenhuma: o mesmo "aparece na próxima contagem" do crescimento
    expect(funil(daily, [], 30, NOW).funil?.seguidores).toEqual({
      estado: "espera",
      texto: "Seguidores novos: aparece na próxima contagem de seguidores.",
    });
  });
});

describe("card de crescimento: acertos da revisão (23/11)", () => {
  it("1 leitura de hoje com 0 (o Zernio ainda não leu): nada a mostrar, sem KPI zerado", () => {
    expect(growth([{ date: "2026-11-23", followers: 0 }], 7, NOW)).toBeNull();
    // 2 leituras sem base terminando em 0: o total de hoje é 0, nada a mostrar também
    expect(
      growth(
        [
          { date: "2026-11-22", followers: 1720 },
          { date: "2026-11-23", followers: 0 },
        ],
        7,
        NOW,
      ),
    ).toBeNull();
  });

  it("KPI sem base: as mesmas datas do card, inclusive com a leitura antes do período", () => {
    expect(growthVariation([{ date: "2026-11-23", followers: 1728 }], 30, NOW)).toBe(
      "a variação aparece em 26/11",
    );
    // prazo passado com 1 leitura: depende da próxima, que vem com o app aberto
    expect(growthVariation([{ date: "2026-11-18", followers: 1700 }], 30, NOW)).toBe(
      "a variação aparece na próxima contagem, com o app aberto",
    );
    // leitura única antes do período de 7 dias: sem crescimento (o KPI mostra o total com
    // a data dele), e o card diz a última contagem, sem dizer quando ela começou
    const antiga: FollowerPoint[] = [{ date: "2026-11-10", followers: 1700 }];
    expect(growth(antiga, 7, NOW)).toBeNull();
    expect(growthPending(antiga, 7, NOW)).toBe(
      "Nenhuma contagem de seguidores nos últimos 7 dias; a última é de 10/11. O gráfico aparece na próxima, com o app aberto.",
    );
  });

  it("o eixo cobre ao menos 7 dias e não encolhe no dia em que a variação aparece", () => {
    // 1ª leitura anteontem: sem base hoje, com base amanhã; nos dois, 7 dias no eixo de 30
    const hoje = growth(
      [
        { date: "2026-11-21", followers: 1720 },
        { date: "2026-11-23", followers: 1728 },
      ],
      30,
      NOW,
    );
    const AMANHA = new Date(2026, 10, 24, 12, 0, 0);
    const amanha = growth(
      [
        { date: "2026-11-21", followers: 1720 },
        { date: "2026-11-23", followers: 1728 },
        { date: "2026-11-24", followers: 1731 },
      ],
      30,
      AMANHA,
    );
    expect(hoje?.conclusive).toBe(false);
    expect(amanha?.conclusive).toBe(true);
    const janela = (s: Array<number | null>) => s.length - growthAxisStart(s);
    expect(janela(hoje?.series ?? [])).toBe(7);
    expect(janela(amanha?.series ?? [])).toBe(7);
    // o corte nunca passa da 1ª leitura: nenhum valor fica fora do eixo
    const s = amanha?.series ?? [];
    expect(s.slice(0, growthAxisStart(s)).every((v) => v === null)).toBe(true);
    // histórico longo: começa na 1ª leitura; período menor que 7: o período inteiro
    const longa: Array<number | null> = [...Array(10).fill(null), ...Array(20).fill(1700)];
    expect(growthAxisStart(longa)).toBe(10);
    expect(growthAxisStart([null, null, 5])).toBe(0);
    expect(growthAxisStart(Array(30).fill(null))).toBe(0);
  });

  it("faixa do Y: um valor só abre em volta dele, senão o ponto cai no eixo", () => {
    // 1ª leitura fora de um múltiplo do passo: já tem faixa
    expect(growthYRange([1728])).toEqual({ lo: 1725, hi: 1730, step: 5 });
    // num múltiplo do passo: abre um passo para cada lado
    expect(growthYRange([1730])).toEqual({ lo: 1725, hi: 1735, step: 5 });
    // nunca abaixo de zero
    expect(growthYRange([0])).toEqual({ lo: 0, hi: 5, step: 5 });
    expect(growthYRange([1700, 1728])).toEqual({ lo: 1700, hi: 1730, step: 10 });
  });
});

// Samuel, 23/11: "o limite desse lance de dias para mostrar dados é burro sendo que eu
// tenho dados no passado". Cada card aparece pela cobertura do dado que ele usa; a trava
// fica só onde o dado não existe, e a frase diz isso com a data.
describe("cada card pela cobertura do próprio dado (sem trava de 14 dias)", () => {
  // 30 dias de diário com alcance: 500 por dia e 25 interações
  const trintaDias = Array.from({ length: 30 }, (_, k) =>
    dia(isoDate(daysAgo(29 - k, NOW)), 500, 25),
  );

  it("Instagram com 17 dias de seguidores e 30 de alcance: funil com 3 etapas e 'desde'", () => {
    // seguidores de 07/11 a 23/11, +2 por dia
    const r = funil(trintaDias, contagem("2026-11-07", "2026-11-23", 500, 2), 30, NOW);
    expect(r.motivo).toBeNull();
    const f = r.funil;
    if (!f) throw new Error("funil vazio");
    // as duas primeiras etapas: o período inteiro do diário
    expect(f.publico).toBe(15000);
    expect(f.interacoes).toBe(750);
    // a terceira: a MESMA janela dos dois lados (08/11 a 23/11, 16 dias)
    expect(f.seguidores).toEqual({
      estado: "pronta",
      seguidores: 32,
      interacoes: 400,
      publico: 8000,
      por100: 8,
      desde: "07/11",
      ate: null,
      quando: "desde 07/11",
      periodoInteiro: false,
      diasInformados: null,
    });
    // a janela não é o período: sem a 3ª barra ao lado das do período, o fato e a janela
    // numa linha no lugar dela (e o pé não repete)
    expect(textoDoFunil(f, 30)).toEqual({
      titulo: "De cada 100 que interagem, 8 seguem.",
      sub: "O conteúdo prende; falta pedir para seguir no fim do post.",
      nota: "32 seguidores novos de 400 interações desde 07/11.",
      pe: null,
      seguiram: null,
    });
  });

  it("5 dias de contagem: a etapa aparece com o número e 'ainda cedo para afirmar'", () => {
    const f = funil(trintaDias, contagem("2026-11-19", "2026-11-23"), 30, NOW).funil;
    if (!f) throw new Error("funil vazio");
    expect(f.seguidores.estado).toBe("cedo");
    expect(textoDoFunil(f, 30)).toEqual({
      titulo: "5% do alcance virou interação.",
      sub: "Curtidas, comentários, compartilhamentos e salvamentos nos últimos 30 dias.",
      nota: "4 seguidores novos desde 19/11 · ainda cedo para afirmar a conversão.",
      pe: null,
      seguiram: null,
    });
    // 13 dias ainda é cedo; 14 já conclui
    const treze = funil(trintaDias, contagem("2026-11-11", "2026-11-23"), 30, NOW).funil;
    const quatorze = funil(trintaDias, contagem("2026-11-10", "2026-11-23"), 30, NOW).funil;
    expect(treze?.seguidores.estado).toBe("cedo");
    expect(quatorze?.seguidores.estado).toBe("pronta");
  });

  it("5 dias de contagem sem seguidor novo: o fato e 'ainda cedo', sem conselho", () => {
    const parados = contagem("2026-11-19", "2026-11-23", 500, 0).map((p) => ({
      ...p,
      gained: 0,
      lost: 0,
    }));
    expect(funil(trintaDias, parados, 30, NOW).funil?.seguidores).toEqual({
      estado: "espera",
      texto: "Nenhum seguidor novo desde 19/11 · ainda cedo para afirmar a conversão.",
    });
  });

  it("1 leitura: a etapa dos seguidores aparece na próxima leitura, com a data do começo", () => {
    const f = funil(trintaDias, contagem("2026-11-23", "2026-11-23"), 30, NOW).funil;
    if (!f) throw new Error("funil vazio");
    expect(f.seguidores).toEqual({
      estado: "espera",
      texto:
        "Seguidores novos: aparece na próxima contagem. A contagem de seguidores começou em 23/11.",
    });
    const t = textoDoFunil(f, 30);
    expect(t.titulo).toBe("5% do alcance virou interação.");
    expect(t.seguiram).toBeNull();
  });

  it("mais seguidores que interações: diz o fato, nunca 'de cada 100… 200 seguem'", () => {
    const f = funil(trintaDias, contagem("2026-11-07", "2026-11-23", 500, 50), 30, NOW).funil;
    if (!f) throw new Error("funil vazio");
    const s = f.seguidores;
    expect(s.estado === "pronta" && s.por100).toBe(200);
    const t = textoDoFunil(f, 30);
    expect(t.titulo).toBe("800 seguidores novos e 400 interações desde 07/11.");
    expect(t.sub).toBe("Mais gente seguiu do que interagiu: há quem siga sem interagir.");
    expect(t.titulo).not.toMatch(/De cada 100/);
    expect(t.pe).toBeNull();
    // ainda cedo, com mais seguidores que interações: só o número e a marca
    const cedo = funil(trintaDias, contagem("2026-11-19", "2026-11-23", 500, 50), 30, NOW).funil;
    if (!cedo) throw new Error("funil vazio");
    expect(textoDoFunil(cedo, 30).nota).toBe(
      "200 seguidores novos desde 19/11 · ainda cedo para afirmar a conversão.",
    );
  });

  it("sem interações ou sem alcance no período: o motivo, sem funil", () => {
    const semInteracao = trintaDias.map((d) => ({ ...d, likes: 0 }));
    expect(funil(semInteracao, contagem("2026-11-07", "2026-11-23"), 30, NOW)).toEqual({
      funil: null,
      motivo:
        "Nenhuma curtida, comentário, salvamento ou compartilhamento medido nos últimos 30 dias.",
      falta: "interacoes",
    });
    expect(funil([], contagem("2026-11-07", "2026-11-23"), 30, NOW)).toEqual({
      funil: null,
      motivo: "Nenhum alcance medido nos últimos 30 dias.",
      falta: "publico",
    });
  });

  it("publicação e constância saem com 17 dias de seguidores, mesmo com 2 posts medidos", () => {
    // ganho do dia: 10 nos dias com post, 2 nos outros
    const comPost = ["2026-11-10", "2026-11-15"];
    const pts = contagem("2026-11-07", "2026-11-23").map((p) => ({
      ...p,
      gained: comPost.includes(p.date) ? 10 : 2,
      lost: 0,
    }));
    const posts = comPost.map((key, i) => {
      const p = post(0, "video", 30 + i);
      return { ...p, id: `c${key}`, date: new Date(`${key}T15:00:00`).toISOString() };
    });
    // antes, 2 publicações medidas (menos de 3) seguravam estes dois cards
    const lift = postDayLift(pts, posts, 30, NOW);
    expect(lift?.ratio).toBeCloseTo(5);
    // a semana de 03–09/11 entra pela metade (contagem desde 07/11)
    const cs = consistency(pts, posts, 30, NOW);
    expect(cs?.weeks.map((w) => [w.start, w.parcial])).toEqual([
      ["2026-11-07", true],
      ["2026-11-10", false],
      ["2026-11-17", false],
    ]);
    expect(cs?.desde).toBe("2026-11-07");
  });

  it("contagem recente: publicação e constância dizem desde quando a contagem existe", () => {
    // seguidores só desde 19/11; os posts de 10/11 e 12/11 não têm contagem no dia
    const posts = [post(13, "video", 30), post(11, "video", 20)];
    const why = pendingReasons({
      days: 30,
      daily: trintaDias,
      posts,
      followers: contagem("2026-11-19", "2026-11-23"),
      bestTime: [],
      market: null,
      now: NOW,
    });
    expect(why.post).toBe(
      "Precisa de publicações em pelo menos 2 dias com contagem de seguidores. A contagem de seguidores começou em 19/11.",
    );
    expect(why.constancia).toBe(
      "A contagem de seguidores começou em 19/11: cada semana aparece quando tiver duas contagens, e elas seguem com o app aberto.",
    );
    // o crescimento diz o mesmo começo (uma fonte só: growthSchedule)
    expect(growthSchedule(contagem("2026-11-19", "2026-11-23"), 30, NOW)?.comecou).toBe("19/11");
  });
});

// ── Leituras de seguidores esparsas (revisão de 23/11) ─────────────────────────
// O app lê os seguidores com ele aberto: pode passar dias sem leitura. Carregar a última
// leitura como se fosse do dia inventava zeros e dava a uma janela curta o ganho de
// muitos dias ("90 seguidores novos nos últimos 30 dias" com o ganho de 45). E o 1º
// ponto da série é o começo da BUSCA (a tela pede 2× o período), não o da contagem.

/** "2026-11-23" de N dias atrás (NOW = 23/11). */
const atras = (n: number) => isoDate(daysAgo(n, NOW));
/** "09/10" de N dias atrás. */
const ddmm = (n: number) => `${atras(n).slice(8, 10)}/${atras(n).slice(5, 7)}`;
/** 120 dias de diário: 500 de alcance e 25 curtidas por dia. */
const diario = Array.from({ length: 120 }, (_, k) => dia(atras(119 - k), 500, 25));
/** Todo texto do funil, para procurar frase proibida. */
const textosDoFunil = (r: ReturnType<typeof funil>, days: number) => {
  if (!r.funil) return [r.motivo ?? ""];
  const t = textoDoFunil(r.funil, days);
  return [t.titulo, t.sub, t.nota ?? "", t.pe ?? "", t.seguiram?.texto ?? ""];
};

describe("P1, P2 e P3: âncora em leitura real", () => {
  it("P1: o valor vale no dia da leitura e na véspera, nunca com leitura mais velha", () => {
    const pts: FollowerPoint[] = [
      { date: atras(10), followers: 500 },
      { date: atras(3), followers: 520 },
    ];
    expect(leituraAncorada(pts, atras(3))?.followers).toBe(520);
    expect(leituraAncorada(pts, atras(2))?.followers).toBe(520);
    expect(leituraAncorada(pts, atras(1))).toBeNull();
    expect(leituraAncorada(pts, atras(8))).toBeNull();
  });

  it("P2: a janela abre na véspera do período (ou no 1º dia) e fecha na última leitura", () => {
    const todoDia = contagem(atras(59), atras(0));
    const j = janelaDaContagem(todoDia, 30, NOW);
    expect(j).toMatchObject({
      abreComOPeriodo: true,
      fechaHoje: true,
      depoisDe: atras(30),
      ate: atras(0),
      dias: 31,
      antesDaBusca: true,
    });
    if (!j) return;
    expect(quandoDaJanela(j, 30, NOW).quando).toBe("nos últimos 30 dias");
    // sem a véspera, o 1º dia do período abre a janela (tolerância de 1 dia)
    expect(janelaDaContagem(contagem(atras(29), atras(0)), 30, NOW)?.abreComOPeriodo).toBe(true);
    // sem nenhuma das duas, a 1ª leitura dentro do período
    const meio = janelaDaContagem(contagem(atras(10), atras(4)), 30, NOW);
    expect(meio).toMatchObject({ abreComOPeriodo: false, fechaHoje: false, dias: 7, leituras: 7 });
    if (meio) expect(quandoDaJanela(meio, 30, NOW).quando).toBe(`entre ${ddmm(10)} e ${ddmm(4)}`);
    // leitura de ontem fecha a janela hoje
    expect(janelaDaContagem(contagem(atras(29), atras(1)), 30, NOW)?.fechaHoje).toBe(true);
    // leitura só antes do período: sem janela
    expect(janelaDaContagem(contagem(atras(45), atras(35)), 30, NOW)).toBeNull();
  });

  it("P2: a contagem começou antes da busca quando a 1ª leitura cai no limite dela", () => {
    // 7 dias: a tela busca 14 (do dia 13 atrás até hoje), com 1 dia de folga
    expect(contagemAntesDaBusca(contagem(atras(13), atras(0)), 7, NOW)).toBe(true);
    expect(contagemAntesDaBusca(contagem(atras(12), atras(0)), 7, NOW)).toBe(true);
    expect(contagemAntesDaBusca(contagem(atras(11), atras(0)), 7, NOW)).toBe(false);
    expect(contagemAntesDaBusca([{ date: atras(45), followers: 1 }], 7, NOW)).toBe(true);
    // 1 ano: o Zernio responde até 365 dias
    expect(contagemAntesDaBusca(contagem(atras(364), atras(0)), 365, NOW)).toBe(true);
    expect(growthSchedule(contagem(atras(364), atras(0)), 365, NOW)?.comecou).toBeNull();
  });

  it("P3: no período de 7 dias, 7 dias de contagem bastam; nos outros, 14", () => {
    const sete = janelaDaContagem(contagem(atras(7), atras(0)), 7, NOW);
    expect(sete && baseParaAfirmar(sete, 7)).toBe(true);
    const seis = janelaDaContagem(contagem(atras(5), atras(0)), 7, NOW);
    expect(seis && baseParaAfirmar(seis, 7)).toBe(false);
    const treze = janelaDaContagem(contagem(atras(12), atras(0)), 30, NOW);
    const quatorze = janelaDaContagem(contagem(atras(13), atras(0)), 30, NOW);
    expect(treze && baseParaAfirmar(treze, 30)).toBe(false);
    expect(quatorze && baseParaAfirmar(quatorze, 90)).toBe(true);
  });
});

describe("funil com leituras esparsas (L1, L2, L3)", () => {
  // leitura há 45 dias (500) e hoje (590)
  const doisPontos: FollowerPoint[] = [
    { date: atras(45), followers: 500 },
    { date: atras(0), followers: 590 },
  ];

  it("leitura há 45 dias + hoje: em 7 e 30 dias, o ganho de 45 dias não entra na janela", () => {
    for (const days of [7, 30]) {
      const r = funil(diario, doisPontos, days, NOW);
      expect(r.funil?.seguidores).toEqual({
        estado: "espera",
        texto: "Seguidores novos: aparece na próxima contagem.",
      });
      for (const t of textosDoFunil(r, days)) {
        expect(t).not.toMatch(/90 seguidores|começou em/);
      }
      // o crescimento também não: sem variação, e sem "a contagem começou em 23/11"
      const g = growth(doisPontos, days, NOW);
      expect(g?.conclusive).toBe(false);
      expect(g?.total).toBe(590);
      expect(growthUnlock(doisPontos, days, NOW)).toBe("A variação aparece em 26/11.");
    }
  });

  it("leitura há 45 dias + hoje: em 90 dias e 1 ano, a janela é a real (desde 09/10)", () => {
    for (const days of [90, 365]) {
      const s = funil(diario, doisPontos, days, NOW).funil?.seguidores;
      expect(s).toMatchObject({
        estado: "pronta",
        seguidores: 90,
        // interações dos 45 dias depois da 1ª leitura, não do período inteiro
        interacoes: 45 * 25,
        publico: 45 * 500,
        quando: `desde ${ddmm(45)}`,
        periodoInteiro: false,
      });
      // "+90 em 45 dias" desde 09/10: 45 dias de ganho (antes, 46)
      expect(growth(doisPontos, days, NOW)).toMatchObject({
        conclusive: true,
        net: 90,
        days: 45,
        quando: `desde ${ddmm(45)}`,
        periodoInteiro: false,
      });
    }
    expect(ddmm(45)).toBe("09/10");
  });

  it("leitura há 60 dias + hoje no 7 dias: sem 'começou em 23/11'", () => {
    const pts: FollowerPoint[] = [
      { date: atras(60), followers: 500 },
      { date: atras(0), followers: 560 },
    ];
    expect(funil(diario, pts, 7, NOW).funil?.seguidores).toEqual({
      estado: "espera",
      texto: "Seguidores novos: aparece na próxima contagem.",
    });
    expect(growthUnlock(pts, 7, NOW)).not.toMatch(/começou/);
    expect(growthVariation(pts, 7, NOW)).toBe("a variação aparece em 26/11");
    expect(
      pendingReasons({
        days: 7,
        daily: diario,
        posts: [],
        followers: pts,
        bestTime: [],
        market: null,
        now: NOW,
      }).post,
    ).not.toMatch(/começou/);
  });

  it("2 leituras com 45 dias de distância: nunca 'pronta' pelo intervalo entre elas", () => {
    const pts: FollowerPoint[] = [
      { date: atras(50), followers: 500 },
      { date: atras(5), followers: 545 },
    ];
    // 30 dias: só a de 5 dias atrás está no período, a etapa espera a próxima
    expect(funil(diario, pts, 30, NOW).funil?.seguidores.estado).toBe("espera");
    // 90 dias: as duas estão no período, e a janela é entre elas
    expect(funil(diario, pts, 90, NOW).funil?.seguidores).toMatchObject({
      estado: "pronta",
      seguidores: 45,
      quando: `entre ${ddmm(50)} e ${ddmm(5)}`,
    });
  });

  it("conta com 200 dias de contagem e última leitura ontem: sem 'ainda cedo' nem 'começou em'", () => {
    const longa = contagem(atras(200), atras(1), 500, 2);
    for (const days of [7, 30]) {
      // a busca da tela (2× o período) e a contagem inteira dão o mesmo
      for (const pts of [longa, longa.filter((p) => p.date >= atras(days * 2 - 1))]) {
        const r = funil(diario, pts, days, NOW);
        expect(r.funil?.seguidores).toMatchObject({
          estado: "pronta",
          quando: `nos últimos ${days} dias`,
          periodoInteiro: true,
        });
        const textos = [
          ...textosDoFunil(r, days),
          ...Object.values(
            pendingReasons({
              days,
              daily: diario,
              posts: [],
              followers: pts,
              bestTime: [],
              market: null,
              now: NOW,
            }),
          ).map(String),
          growthUnlock(pts, days, NOW),
        ];
        for (const t of textos) expect(t).not.toMatch(/ainda cedo|começou em/);
        expect(growth(pts, days, NOW)?.conclusive).toBe(true);
      }
    }
  });

  it("a mesma conta com a última leitura há 40 dias: o último total, com a data, sem inventar", () => {
    const parada = contagem(atras(200), atras(40), 500, 2);
    for (const days of [7, 30]) {
      expect(growth(parada, days, NOW)).toBeNull();
      expect(growthPending(parada, days, NOW)).toBe(
        `Nenhuma contagem de seguidores nos últimos ${days} dias; a última é de ${ddmm(40)}. O gráfico aparece na próxima, com o app aberto.`,
      );
      expect(funil(diario, parada, days, NOW).funil?.seguidores).toEqual({
        estado: "espera",
        texto: `Seguidores novos: nenhuma contagem de seguidores nos últimos ${days} dias; a última é de ${ddmm(40)}.`,
      });
    }
    // 90 dias: a janela vai do começo do período até a última leitura
    expect(funil(diario, parada, 90, NOW).funil?.seguidores).toMatchObject({
      estado: "pronta",
      seguidores: 100,
      quando: `entre ${ddmm(89)} e ${ddmm(40)}`,
    });
    // o gráfico não carrega o total parado até hoje, e não projeta marco
    const g = growth(parada, 90, NOW);
    expect(g?.ate).toBe(atras(40));
    expect(g?.series.slice(-40).every((v) => v === null)).toBe(true);
    expect(g?.milestoneDate).toBeNull();
  });

  it("sem leitura nenhuma na busca: frase neutra, sem dizer que nunca leu", () => {
    expect(funil(diario, [], 7, NOW).funil?.seguidores).toEqual({
      estado: "espera",
      texto: "Seguidores novos: aparece na próxima contagem de seguidores.",
    });
    expect(growthPending([], 7, NOW)).toBe("Aparece na próxima contagem de seguidores.");
  });

  it("última leitura com a data UTC de amanhã: conta como a de hoje", () => {
    const pts = [...contagem(atras(20), atras(0), 500, 1), { date: "2026-11-24", followers: 530 }];
    const j = janelaDaContagem(pts, 30, NOW);
    expect(j?.fim).toEqual({ date: atras(0), followers: 530 });
    expect(funil(diario, pts, 30, NOW).funil?.seguidores).toMatchObject({
      estado: "pronta",
      seguidores: 30,
      quando: `desde ${ddmm(20)}`,
    });
  });
});

describe("a 3ª barra do funil (L2)", () => {
  // a contagem cobre o período inteiro: a barra pode ficar ao lado das outras
  const periodo = (fim: number) =>
    contagem(atras(59), atras(0), 1000, 0).map((p) =>
      p.date === atras(0) ? { ...p, followers: 1000 + fim } : p,
    );

  it("público pequeno: nunca acima de 100% (nada de '400%')", () => {
    const pouco = Array.from({ length: 30 }, (_, k) => dia(atras(29 - k), 1, 10));
    const r = funil(pouco, periodo(60), 30, NOW);
    if (!r.funil) throw new Error("funil vazio");
    const t = textoDoFunil(r.funil, 30);
    expect(t.seguiram).toBeNull();
    expect(t.nota).toBe("60 seguidores novos de 300 interações nos últimos 30 dias.");
    for (const x of textosDoFunil(r, 30)) expect(x).not.toMatch(/\d{3,}%/);
    // ainda cedo: nunca a barra (era "400%" com o público de 1 dia)
    const cedo = funil(pouco, contagem(atras(2), atras(0), 1000, 2), 30, NOW);
    if (!cedo.funil) throw new Error("funil vazio");
    expect(textoDoFunil(cedo.funil, 30).seguiram).toBeNull();
  });

  it("2 seguidores em 50 mil: 'menos de 0,01%', nunca '0%'", () => {
    const muito = Array.from({ length: 30 }, (_, k) => dia(atras(29 - k), 1667, 1));
    const r = funil(muito, periodo(2), 30, NOW);
    if (!r.funil) throw new Error("funil vazio");
    const t = textoDoFunil(r.funil, 30);
    expect(t.seguiram?.texto).toBe("menos de 0,01%");
    expect(t.pe).toBe("2 seguidores novos de 30 interações nos últimos 30 dias.");
  });

  it("perfil do LinkedIn com dia sem linha no diário: o pé diz quantos dias a rede informou", () => {
    const comLacuna = Array.from({ length: 30 }, (_, k) => atras(29 - k))
      .filter((_, k) => k % 2 === 0)
      .map((key) => ({ ...dia(key, null as unknown as number, 2), impressions: 100 }));
    const r = funil(comLacuna, contagem(atras(59), atras(0), 500, 1), 30, NOW, "impressoes");
    if (!r.funil) throw new Error("funil vazio");
    expect(r.funil.seguidores).toMatchObject({ estado: "pronta", diasInformados: 15 });
    expect(textoDoFunil(r.funil, 30, "impressoes").pe).toBe(
      "30 seguidores novos de 30 interações nos últimos 30 dias (interações nos 15 dias que a rede informou).",
    );
    // no Instagram o diário soma no dia da publicação: dia sem linha é dia sem post
    const insta = comLacuna.map((d) => ({ ...d, reach: 100 }));
    expect(
      funil(insta, contagem(atras(59), atras(0), 500, 1), 30, NOW).funil?.seguidores,
    ).toMatchObject({ diasInformados: null });
  });
});

describe("publicação, melhor post, constância e crescimento com leituras esparsas", () => {
  // 8 leituras seguidas (16/11 a 23/11): +10 nos dias com post, +1 nos outros
  const comPost = [atras(5), atras(2)];
  const oito = contagem(atras(7), atras(0)).map((p) => ({
    ...p,
    gained: comPost.includes(p.date) ? 10 : 1,
    lost: 0,
  }));
  const postsEm = (keys: string[]) =>
    keys.map((key, i) => ({
      ...post(0, "video", 30 + i),
      id: `e${key}`,
      date: new Date(`${key}T15:00:00`).toISOString(),
    }));

  it("8 leituras com post em 2 dias: a publicação diz 'ainda cedo', como o funil", () => {
    const lift = postDayLift(oito, postsEm(comPost), 30, NOW);
    expect(lift).toEqual({
      withPost: 10,
      withoutPost: 1,
      ratio: null,
      extra: null,
      cedo: `Contagem de seguidores desde ${ddmm(7)} · ainda cedo para afirmar.`,
    });
    expect(funil(diario, oito, 30, NOW).funil?.seguidores.estado).toBe("cedo");
    // no período de 7 dias, os 8 dias cobrem o período: a conclusão sai
    expect(postDayLift(oito, postsEm(comPost), 7, NOW)?.ratio).toBeCloseTo(10);
  });

  it("leitura há 10 dias + hoje com post hoje: sem selo '+60' e fora da comparação", () => {
    const pts: FollowerPoint[] = [
      { date: atras(10), followers: 500 },
      { date: atras(0), followers: 560 },
    ];
    const posts = [
      { ...post(0, "video", 900), id: "hoje" },
      post(4, "video", 100),
      post(6, "image", 120),
    ];
    const bp = bestPostInsight(posts, pts, NOW);
    expect(bp?.post.id).toBe("hoje");
    expect(bp?.followersThatDay).toBeNull();
    expect(postDayLift(pts, posts, 30, NOW)).toBeNull();
  });

  it("1 leitura há 20 dias: a constância não inventa semanas de '0 / 0'", () => {
    const uma: FollowerPoint[] = [{ date: atras(20), followers: 510 }];
    expect(consistency(uma, [], 30, NOW)).toBeNull();
    expect(
      pendingReasons({
        days: 30,
        daily: diario,
        posts: [],
        followers: uma,
        bestTime: [],
        market: null,
        now: NOW,
      }).constancia,
    ).toBe(
      `A contagem de seguidores começou em ${ddmm(20)}: cada semana aparece quando tiver duas contagens, e elas seguem com o app aberto.`,
    );
  });

  it("leituras só antes do período: o crescimento não diz 'estáveis', diz a última contagem", () => {
    const antes = contagem(atras(45), atras(35), 510, 0);
    expect(growth(antes, 30, NOW)).toBeNull();
    expect(growthPending(antes, 30, NOW)).toBe(
      `Nenhuma contagem de seguidores nos últimos 30 dias; a última é de ${ddmm(35)}. O gráfico aparece na próxima, com o app aberto.`,
    );
    // e o funil diz o mesmo fato (os dois cards não se contradizem)
    expect(funil(diario, antes, 30, NOW).funil?.seguidores).toEqual({
      estado: "espera",
      texto: `Seguidores novos: nenhuma contagem de seguidores nos últimos 30 dias; a última é de ${ddmm(35)}.`,
    });
  });
});

describe("cards vazios: um próximo passo só, e a rede sem alcance (L7, T3)", () => {
  it("perfil do LinkedIn no '1 ano': a qualidade fala dos 90 dias do diário", () => {
    const why = pendingReasons({
      days: 365,
      diasDoDiario: 90,
      daily: [],
      posts: [],
      followers: [],
      bestTime: [],
      market: null,
      now: NOW,
    });
    expect(why.qualidade).toBe(
      "Nenhuma curtida, comentário, salvamento ou compartilhamento medido nos últimos 90 dias.",
    );
  });

  it("rede sem alcance (Bluesky, Reddit): não promete '2 dias' nem pede para publicar", () => {
    const posts = [post(0, "image", 0), post(1, "image", 0)];
    const why = pendingReasons({
      days: 30,
      daily: [],
      posts,
      followers: [],
      bestTime: [],
      market: null,
      redeSemAlcance: true,
      now: NOW,
    });
    expect(why.melhor).toBe("Esta rede não informa o alcance das publicações.");
    expect(why.formato).toBe("Esta rede não informa o alcance das publicações.");
    expect(why.publicar).toBeNull();
    for (const t of [why.melhor, why.formato]) expect(t).not.toMatch(/2 dias/);
  });

  it("diário sem público: publicar é o passo, ou esperar a rede contar as recentes", () => {
    expect(proximoSemPublico([], NOW)).toEqual({
      texto: "Publique e volte aqui em até 2 dias.",
      publicar: true,
    });
    expect(proximoSemPublico([post(0, "image", 0)], NOW)).toEqual({
      texto: "Volte aqui em até 2 dias: a rede leva esse tempo para contar.",
      publicar: false,
    });
  });
});

// ── Última rodada da revisão de 23/11 (M1–M4, L1–L4) ───────────────────────────

/** "2026-11-23" + n dias. */
const mais = (key: string, n: number) => {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDate(d);
};
const meioDia = (key: string) => new Date(`${key}T12:00:00`);
/** Motivo da publicação e da constância com só os seguidores e os posts. */
const motivos = (followers: FollowerPoint[], posts: ZernioPost[], days = 30) =>
  pendingReasons({ days, daily: diario, posts, followers, bestTime: [], market: null, now: NOW });
const postNoDia = (key: string) => ({
  ...post(0, "video", 30),
  id: `d${key}`,
  date: new Date(`${key}T15:00:00`).toISOString(),
});

describe("constância sem esperar duas semanas (30/11)", () => {
  it("as semanas que existem aparecem já, a de agora inclusive, sem prometer data", () => {
    // contagem desde 19/11: a semana de agora (17–23/11) entra, pela metade
    const cs = consistency(
      contagem("2026-11-19", "2026-11-23", 500, 2),
      [postNoDia("2026-11-20")],
      30,
      NOW,
    );
    expect(cs?.weeks).toEqual([{ start: "2026-11-19", net: 8, posts: 1, parcial: true }]);
    expect(cs?.desde).toBe("2026-11-19");
    // uma semana só não compara semanas
    expect(cs?.ratio).toBeNull();
    for (const t of Object.values(motivos(contagem("2026-11-19", "2026-11-23"), []))) {
      expect(String(t)).not.toMatch(/aparece em \d\d\/\d\d/);
    }
  });

  it("leituras em 13/11 e 23/11: nenhuma semana com duas contagens, nenhuma inventada", () => {
    const pts: FollowerPoint[] = [
      { date: "2026-11-13", followers: 500 },
      { date: "2026-11-23", followers: 510 },
    ];
    expect(consistency(pts, [], 30, NOW)).toBeNull();
    expect(motivos(pts, []).constancia).toBe(
      "A contagem de seguidores começou em 13/11: cada semana aparece quando tiver duas contagens, e elas seguem com o app aberto.",
    );
    // a contagem de amanhã fecha a semana de agora
    const amanha = [...pts, { date: "2026-11-24", followers: 512 }];
    expect(consistency(amanha, [], 30, meioDia("2026-11-24"))?.weeks).toEqual([
      { start: "2026-11-23", net: 2, posts: 0, parcial: true },
    ]);
  });

  it("período de 7 dias: a semana de agora aparece (antes pedia 30 dias)", () => {
    const cs = consistency(contagem("2026-11-10", "2026-11-23"), [], 7, NOW);
    expect(cs?.weeks).toEqual([{ start: "2026-11-17", net: 7, posts: 0, parcial: false }]);
  });

  it("semanas inteiras e a comparação 2+ posts × 0–1 post", () => {
    // 1 por dia até 16/11; 5 por dia na semana com 2 posts
    const pts = [
      ...contagem("2026-10-20", "2026-11-16", 400, 1),
      ...contagem("2026-11-17", "2026-11-23", 432, 5),
    ];
    const posts = [postNoDia("2026-11-18"), postNoDia("2026-11-20")];
    const cs = consistency(pts, posts, 30, NOW);
    expect(cs?.weeks.map((w) => [w.start, w.net, w.posts, w.parcial])).toEqual([
      ["2026-10-27", 7, 0, false],
      ["2026-11-03", 7, 0, false],
      ["2026-11-10", 7, 0, false],
      ["2026-11-17", 35, 2, false],
    ]);
    expect(cs?.ratio).toBe(5);
  });
});

describe("M2: KPI, crescimento e funil dizem a mesma janela", () => {
  it("âncora no 1º dia do período e última leitura ontem: o período inteiro nos três", () => {
    const pts = contagem(atras(29), atras(1), 500, 1);
    const g = growth(pts, 30, NOW);
    if (!g) throw new Error("sem crescimento");
    expect(g).toMatchObject({ periodoInteiro: true, quando: "nos últimos 30 dias", days: 30 });
    // antes o KPI dizia "desde 25/10" e o funil "nos últimos 30 dias"
    expect(kpiDosSeguidores(g, pts, 30, NOW).periodo).toBe("em 30 dias");
    expect(funil(diario, pts, 30, NOW).funil?.seguidores).toMatchObject({
      quando: "nos últimos 30 dias",
      periodoInteiro: true,
    });
    // a janela abre com o período: nenhuma frase diz "a contagem começou em 25/10"
    expect(growthSchedule(pts, 30, NOW)?.comecou).toBeNull();
    for (const t of Object.values(motivos(pts, []))) expect(String(t)).not.toMatch(/começou em/);
  });

  it("1 ano: nada de 'desde 24/11' (do ano passado) ao lado de 'no último ano'", () => {
    const pts = contagem(atras(364), atras(1), 500, 1);
    const g = growth(pts, 365, NOW);
    if (!g) throw new Error("sem crescimento");
    const kpi = kpiDosSeguidores(g, pts, 365, NOW);
    expect(kpi.periodo).toBe("em 365 dias");
    expect(kpi.variacao).toBeGreaterThan(0);
    expect(g.quando).toBe("no último ano");
    expect(funil(diario, pts, 365, NOW).funil?.seguidores).toMatchObject({
      quando: "no último ano",
    });
  });

  it("'+100 em 50 dias' entre 26/08 e 14/10: o mesmo saldo e os mesmos dias", () => {
    const pts = contagem(atras(90), atras(40), 500, 2);
    const g = growth(pts, 90, NOW);
    if (!g) throw new Error("sem crescimento");
    const janela = `entre ${ddmm(89)} e ${ddmm(40)}`;
    expect(janela).toBe("entre 26/08 e 14/10");
    // antes "+100 em 51 dias": de 25/08 (a véspera) a 14/10 são 50 dias de ganho
    expect(g).toMatchObject({ net: 100, days: 50, quando: janela, periodoInteiro: false });
    expect(kpiDosSeguidores(g, pts, 90, NOW).periodo).toBe(janela);
    expect(funil(diario, pts, 90, NOW).funil?.seguidores).toMatchObject({
      seguidores: 100,
      quando: janela,
    });
  });

  it("contagem que começou no meio do período: 'desde' e os dias de leitura a leitura", () => {
    const pts = contagem("2026-11-07", "2026-11-23", 500, 1);
    const g = growth(pts, 30, NOW);
    if (!g) throw new Error("sem crescimento");
    expect(g).toMatchObject({ net: 16, days: 16, quando: "desde 07/11" });
    expect(kpiDosSeguidores(g, pts, 30, NOW).periodo).toBe("desde 07/11");
    expect(growthSchedule(pts, 30, NOW)?.comecou).toBe("07/11");
  });

  it("conta com leitura todo dia: o KPI segue igual (em 30 dias, com a porcentagem)", () => {
    const pts = contagem(atras(59), atras(0), 500, 1);
    const g = growth(pts, 30, NOW);
    if (!g) throw new Error("sem crescimento");
    expect(g).toMatchObject({ days: 30, quando: "nos últimos 30 dias", periodoInteiro: true });
    const kpi = kpiDosSeguidores(g, pts, 30, NOW);
    expect(kpi.periodo).toBe("em 30 dias");
    expect(kpi.variacao).toBeCloseTo((30 / 529) * 100, 0);
    expect(kpi.detalhe).toBe("no mesmo ritmo do período anterior");
  });
});

describe("M3: leituras em dias alternados, sem o ganho na leitura", () => {
  // uma leitura a cada 2 dias: 23/11, 21/11, … (nenhuma tem a da véspera)
  const alternados = contagem(atras(28), atras(0)).filter((p) => diasAte(p.date) % 2 === 0);
  function diasAte(key: string) {
    return Math.round((NOW.getTime() - meioDia(key).getTime()) / 86_400_000);
  }

  it("publicações em dias com contagem: o motivo é a contagem em dias seguidos", () => {
    const posts = [atras(2), atras(6), atras(10)].map(postNoDia);
    expect(postDayLift(alternados, posts, 30, NOW)).toBeNull();
    expect(motivos(alternados, posts).post).toBe(
      "Precisa de contagem de seguidores em dias seguidos: ela continua com o app aberto.",
    );
  });

  it("dias sem post com contagem, mas sem a véspera: o mesmo motivo (não 'faltam dias')", () => {
    // os dias com post têm a véspera lida: há amostra com post, e só 2 sem post
    const extra = [atras(5), atras(9)].map((date) => ({ date, followers: 520 }));
    const pts = [...alternados, ...extra].sort((a, b) => a.date.localeCompare(b.date));
    const posts = [atras(5), atras(9)].map(postNoDia);
    expect(motivos(pts, posts).post).toBe(
      "Precisa de contagem de seguidores em dias seguidos: ela continua com o app aberto.",
    );
  });

  it("a regra da véspera não afrouxa: posts em dias sem contagem seguem com o motivo de antes", () => {
    const posts = [atras(1), atras(3)].map(postNoDia);
    expect(motivos(alternados, posts).post).toBe(
      "Precisa de publicações em pelo menos 2 dias com contagem de seguidores. A contagem de seguidores começou em 26/10.",
    );
  });
});

describe("M4: seguidores novos iguais no crescimento e no funil", () => {
  it("com o ganho e leituras esparsas: o saldo nos dois, sem 'N entraram'", () => {
    const pts: FollowerPoint[] = [
      { date: atras(45), followers: 500, gained: 1, lost: 0 },
      { date: atras(30), followers: 545, gained: 2, lost: 1 },
      { date: atras(0), followers: 590, gained: 1, lost: 0 },
    ];
    const g = growth(pts, 90, NOW);
    expect(g).toMatchObject({ net: 90, gained: null, lost: null });
    const s = funil(diario, pts, 90, NOW).funil?.seguidores;
    // antes: "+90 em 46 dias: 3 entraram, 1 saíram" e "3 seguidores novos"
    expect(s).toMatchObject({ estado: "pronta", seguidores: 90 });
    expect(s && "seguidores" in s && s.seguidores).toBe(g?.gained ?? g?.net);
  });

  it("uma leitura por dia, todas com o ganho: a soma nos dois", () => {
    const pts = contagem(atras(45), atras(0), 500, 2).map((p) => ({ ...p, gained: 3, lost: 1 }));
    const g = growth(pts, 90, NOW);
    expect(g).toMatchObject({ net: 90, gained: 135, lost: 45 });
    const s = funil(diario, pts, 90, NOW).funil?.seguidores;
    expect(s && "seguidores" in s && s.seguidores).toBe(135);
    expect(s && "seguidores" in s && s.seguidores).toBe(g?.gained ?? g?.net);
  });

  it("um dia sem o ganho no meio da janela: o saldo nos dois", () => {
    const pts = contagem(atras(45), atras(0), 500, 2).map((p) =>
      p.date === atras(20) ? p : { ...p, gained: 3, lost: 1 },
    );
    const g = growth(pts, 90, NOW);
    expect(g).toMatchObject({ net: 90, gained: null, lost: null });
    const s = funil(diario, pts, 90, NOW).funil?.seguidores;
    expect(s && "seguidores" in s && s.seguidores).toBe(90);
  });
});

describe("L1–L4: KPI de seguidores e funil com bordas", () => {
  it("L1: 1 leitura há 20 dias: o KPI diz a data, como o card ao lado", () => {
    const pts: FollowerPoint[] = [{ date: atras(20), followers: 1760 }];
    const g = growth(pts, 30, NOW);
    if (!g) throw new Error("sem crescimento");
    expect(g.conclusive).toBe(false);
    // antes: "a variação aparece na próxima contagem", sem data, ao lado de "Você tinha… em 03/11"
    const kpi = kpiDosSeguidores(g, pts, 30, NOW);
    expect(kpi.variacao).toBeUndefined();
    expect(kpi.detalhe).toBe("em 03/11");
    // leitura de ontem: segue a data em que a variação aparece
    const ontem: FollowerPoint[] = [{ date: atras(1), followers: 1760 }];
    const go = growth(ontem, 30, NOW);
    if (!go) throw new Error("sem crescimento");
    expect(kpiDosSeguidores(go, ontem, 30, NOW).detalhe).toBe("a variação aparece em 25/11");
  });

  it("L2: a razão do funil soma o diário só entre as leituras reais", () => {
    // âncora no 1º dia do período (sem a véspera) e última leitura ontem
    const pts = contagem(atras(29), atras(1), 500, 1);
    const s = funil(diario, pts, 30, NOW).funil?.seguidores;
    // a frase segue o período inteiro (tolerância), mas os dias somados são os 28 do ganho
    expect(s).toMatchObject({
      estado: "pronta",
      seguidores: 28,
      interacoes: 28 * 25,
      publico: 28 * 500,
      quando: "nos últimos 30 dias",
      periodoInteiro: true,
    });
  });

  it("L3: leitura única com 0 seguidores conta como nenhuma leitura", () => {
    const zero: FollowerPoint[] = [{ date: atras(0), followers: 0 }];
    expect(growth(zero, 30, NOW)).toBeNull();
    expect(growthPending(zero, 30, NOW)).toBe("Aparece na próxima contagem de seguidores.");
    expect(funil(diario, zero, 30, NOW).funil?.seguidores).toEqual({
      estado: "espera",
      texto: "Seguidores novos: aparece na próxima contagem de seguidores.",
    });
    expect(motivos(zero, []).post).toBe("Aparece na próxima contagem de seguidores.");
  });

  it("L4: começando em 0 seguidores, o KPI mostra o saldo, não '0%'", () => {
    const pts = contagem(atras(30), atras(0), 0, 0).map((p) =>
      p.date === atras(0) ? { ...p, followers: 10 } : p,
    );
    const g = growth(pts, 30, NOW);
    if (!g) throw new Error("sem crescimento");
    expect(g.pct).toBeNull();
    expect(kpiDosSeguidores(g, pts, 30, NOW)).toEqual({
      periodo: "em 30 dias",
      detalhe: "+10 seguidores em 30 dias",
    });
  });
});
