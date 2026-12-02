import { describe, expect, it } from "vitest";

import {
  observedWeeks,
  bestPostInsight,
  engajamentoDaConta,
  funilDaConta,
  seriePorDia,
  textoDoFunilDaConta,
  UNIDADE_ALCANCE_INSTAGRAM,
  UNIDADE_VISUALIZACOES_TIKTOK,
  consistency,
  formats,
  funil,
  growth,
  hasReach,
  marketPosition,
  nextMilestone,
  pendingReasons,
  postDayLift,
  publicacoesSemAlcance,
  quality,
  textoDoFunil,
  timing,
} from "@/lib/desempenho-insights";
import {
  daysAgo,
  dedupeFollowerSeries,
  isoDate,
  type DailyPoint,
  type FollowerPoint,
  type ZernioPost,
} from "@/lib/zernio-analytics";

// Os mesmos dados de exemplo do canvas aprovado (versão 1): 30 dias até 4/nov.
const NOW = new Date(2026, 10, 4, 12, 0, 0);
const GAINED = [
  4, 5, 16, 3, 6, 4, 5, 18, 3, 7, 4, 3, 15, 5, 6, 4, 21, 3, 8, 5, 4, 46, 3, 6, 5, 4, 14, 3, 6, 5,
];
const LOST = [
  2, 1, 3, 2, 1, 4, 2, 1, 3, 2, 1, 2, 3, 1, 2, 4, 2, 1, 2, 3, 1, 2, 1, 3, 2, 1, 2, 3, 2, 1,
];
const POST_DAYS = [2, 7, 12, 16, 21, 26];

function followers(): FollowerPoint[] {
  const points: FollowerPoint[] = [];
  // 30 dias anteriores: 1.235 → 1.333 (+98)
  for (let i = 60; i >= 30; i--) {
    points.push({
      date: isoDate(daysAgo(i, NOW)),
      followers: 1235 + Math.round((98 * (60 - i)) / 30),
    });
  }
  let total = 1333;
  GAINED.forEach((g, k) => {
    total += g - LOST[k];
    points.push({
      date: isoDate(daysAgo(29 - k, NOW)),
      followers: total,
      gained: g,
      lost: LOST[k],
    });
  });
  return points;
}

function post(
  day: number,
  hour: number,
  mediaType: ZernioPost["mediaType"],
  reach: number,
  saves: number,
): ZernioPost {
  const d = daysAgo(29 - day, NOW);
  d.setHours(hour, 0, 0, 0);
  return {
    id: `p${day}`,
    date: d.toISOString(),
    mediaType,
    analytics: {
      reach,
      saves,
      likes: reach / 10,
      comments: 5,
      views: reach * 1.8,
      shares: 4,
      impressions: null,
      clicks: null,
      engagementRate: null,
      lastUpdated: null,
    },
  } as unknown as ZernioPost;
}

const POSTS = [
  post(2, 19, "carousel", 3600, 80),
  post(7, 13, "video", 10600, 90),
  post(12, 9, "image", 2400, 14),
  post(16, 19, "carousel", 4600, 95),
  post(21, 13, "video", 21400, 180),
  post(26, 9, "video", 7300, 60),
];

describe("conclusões do Desempenho", () => {
  it("crescimento: líquido, entradas, saídas e o marco de 2.000", () => {
    const g = growth(followers(), 30, NOW);
    expect(g).not.toBeNull();
    expect(g?.conclusive).toBe(true);
    expect(g?.net).toBe(181);
    expect(g?.gained).toBe(241);
    expect(g?.lost).toBe(60);
    expect(g?.total).toBe(1514);
    expect(g?.milestone).toBe(2000);
    expect(isoDate(g?.milestoneDate as Date)).toBe("2027-01-24");
    expect(g?.vsPrevious).toBeCloseTo(181 / 98, 1);
  });

  it("crescimento sem leituras suficientes mostra o total e não afirma nada", () => {
    const g = growth([{ date: isoDate(NOW), followers: 68 }], 30, NOW);
    expect(g?.conclusive).toBe(false);
    expect(g?.total).toBe(68);
    expect(g?.series.filter((v) => v !== null)).toEqual([68]);
    expect(g?.vsPrevious).toBeNull();
    expect(g?.milestone).toBeNull();
    expect(g?.milestoneDate).toBeNull();
    expect(g?.previousSeries).toEqual([]);
  });

  it("o próximo marco é redondo", () => {
    expect(nextMilestone(1514)).toBe(2000);
    expect(nextMilestone(68)).toBe(100);
    expect(nextMilestone(340)).toBe(400);
  });

  it("dia com post traz 4,7× mais seguidores", () => {
    const lift = postDayLift(followers(), POSTS, 30, NOW);
    expect(lift?.ratio).toBeCloseTo(4.7, 1);
    expect(Math.round(lift?.extra ?? 0)).toBe(17);
  });

  it("formato: vídeo alcança mais e o carrossel é o mais salvo", () => {
    const f = formats(POSTS);
    expect(f?.rows[0].name).toBe("Vídeo");
    expect(f?.reachRatio).toBeCloseTo(13100 / 4100, 1);
    expect(f?.mostSaved?.name).toBe("Carrossel");
  });

  it("funil: de cada 100 que interagem, 4 seguem", () => {
    const daily: DailyPoint[] = [
      {
        date: isoDate(daysAgo(3, NOW)),
        reach: 52700,
        likes: 3780,
        comments: 400,
        saves: 1160,
        shares: 760,
        views: null,
        impressions: null,
        clicks: null,
      },
    ];
    const f = funil(daily, followers(), 30, NOW).funil;
    expect(f).not.toBeNull();
    if (!f) return;
    expect(f.taxa).toBeCloseTo(6100 / 52700, 3);
    const s = f.seguidores;
    expect(s.estado).toBe("pronta");
    if (s.estado !== "pronta") return;
    // os 241 que entraram nos 30 dias (o ganho da leitura), contra as interações deles
    expect(s.seguidores).toBe(241);
    expect(Math.round(s.por100)).toBe(4);
    expect(textoDoFunil(f, 30).titulo).toBe("De cada 100 que interagem, 4 seguem.");
  });

  it("qualidade: 31% das interações são salvar ou compartilhar", () => {
    const daily: DailyPoint[] = [
      {
        date: isoDate(daysAgo(3, NOW)),
        reach: 52700,
        likes: 3780,
        comments: 400,
        saves: 1160,
        shares: 760,
        views: null,
        impressions: null,
        clicks: null,
      },
    ];
    expect(Math.round((quality(daily, 30, NOW)?.keepShare ?? 0) * 100)).toBe(31);
  });

  it("horário: a melhor faixa e quantos dos melhores posts saíram lá", () => {
    const slots = [
      { dayOfWeek: 2, hour: 13, score: 210, postCount: 2 },
      { dayOfWeek: 4, hour: 19, score: 90, postCount: 2 },
      { dayOfWeek: 0, hour: 9, score: 60, postCount: 2 },
      { dayOfWeek: 1, hour: 10, score: 40, postCount: 1 },
    ];
    const t = timing(slots, POSTS);
    expect(t?.best.dayOfWeek).toBe(2);
    expect(t?.best.block).toBe(4);
    expect(t?.topPostsInBest).toBe(2);
  });

  it("horário com uma faixa só: aparece, sem '× a média'", () => {
    const t = timing([{ dayOfWeek: 2, hour: 13, score: 50, postCount: 1 }], POSTS);
    expect(t?.best).toEqual({ dayOfWeek: 2, block: 4 });
    expect(t?.ratio).toBeNull();
  });

  it("melhor post: 2,6× a média dos outros", () => {
    const b = bestPostInsight(POSTS, followers(), NOW);
    expect(b?.post.id).toBe("p21");
    expect(b?.followersThatDay).toBe(46);
    expect(b?.ratio).toBeGreaterThan(2.5);
  });

  it("constância: semanas com 2 posts crescem mais", () => {
    const c = consistency(followers(), POSTS, 30, NOW);
    expect(c?.weeks.length).toBe(4);
    expect(c?.ratio).toBeGreaterThan(1);
  });

  it("mercado: sem resumo do Apify não compara", () => {
    expect(marketPosition(POSTS, followers(), null, 30)).toBeNull();
  });

  it("a mesma conta autorizada duas vezes conta uma vez só (34, não 68)", () => {
    const pts = [{ date: isoDate(NOW), followers: 34 }];
    const series = [
      { accountId: "a", platform: "instagram", username: "meuqueridopetshop", points: pts },
      { accountId: "b", platform: "instagram", username: "MeuQueridoPetshop", points: pts },
    ];
    expect(dedupeFollowerSeries(series)).toHaveLength(1);
  });

  // Samuel, 23/11: "o limite de dias para mostrar dados é burro sendo que eu tenho
  // dados no passado". Sem trava comum: cada card decide pelo próprio dado.
  it("publicação e constância saem com o dado delas, sem esperar 14 dias de nada", () => {
    // 30 dias de seguidores com ganho de cada dia e 6 posts: os dois cards concluem
    expect(postDayLift(followers(), POSTS, 30, NOW)).not.toBeNull();
    expect(consistency(followers(), POSTS, 30, NOW)).not.toBeNull();
    // Samuel, 30/11: sem regra de 3 posts. Com 2 medidos, o melhor post já compara
    const dois = bestPostInsight(POSTS.slice(0, 2), followers(), NOW);
    expect(dois?.post.id).toBe("p7");
    expect(dois?.ratio).toBeCloseTo(10600 / 3600);
    // com 1 só, o post e os números dele, sem comparação inventada
    const um = bestPostInsight(POSTS.slice(0, 1), followers(), NOW);
    expect(um?.post.id).toBe("p2");
    expect(um?.reach).toBe(3600);
    expect(um?.ratio).toBeNull();
    // sem nenhuma publicação medida, o card diz o que falta (e só então)
    expect(bestPostInsight([], followers(), NOW)).toBeNull();
    const why = pendingReasons({
      days: 30,
      daily: [],
      posts: [],
      followers: followers(),
      bestTime: [],
      market: null,
      now: NOW,
    });
    expect(why.melhor).toBe("Nenhuma publicação com alcance medido nos últimos 30 dias.");
    expect(why.publicar).toBe("melhor");
    for (const text of Object.values(why)) {
      expect(String(text)).not.toMatch(/dias de leitura|Falta|feitas por aqui/);
    }
  });
});

describe("observedWeeks", () => {
  const at = (daysBack: number) => ({
    posted_at: new Date(NOW.getTime() - daysBack * 86_400_000).toISOString(),
  });
  it("usa o período inteiro quando a leitura não bateu o limite de 12 posts", () => {
    expect(observedWeeks([at(2), at(20)], 90, NOW)).toBeCloseTo(90 / 7);
  });
  it("com 12+ posts mede do mais antigo até hoje, sem diluir em 90 dias", () => {
    const own = Array.from({ length: 17 }, (_, i) => at(2 * i + 1)); // mais antigo: 33 dias
    expect(observedWeeks(own, 90, NOW)).toBeCloseTo(33 / 7);
    expect(17 / observedWeeks(own, 90, NOW)).toBeGreaterThan(3.5);
  });
  it("nunca passa do período nem fica abaixo de 1 semana", () => {
    const old = Array.from({ length: 12 }, (_, i) => at(10 + i * 10));
    expect(observedWeeks(old, 30, NOW)).toBeCloseTo(30 / 7);
    const burst = Array.from({ length: 12 }, () => at(1));
    expect(observedWeeks(burst, 30, NOW)).toBe(1);
  });
});

// Caso real da original (19/11): 16 posts com alcance 0 (um com 2, outro com
// 1), seguidores parados em 34 há 23 dias. O BI se dava por pronto e afirmava
// "rendeu 30× a sua média".
describe("Desempenho com alcance zerado (caso real)", () => {
  const zero = (day: number, type: ZernioPost["mediaType"], reach = 0) => {
    const p = post(day, 15, type, reach, 0);
    p.analytics = { ...p.analytics, likes: 0, comments: 0, shares: 0, saves: 0, views: reach };
    return p;
  };
  const posts = [
    ...Array.from({ length: 13 }, (_, i) => zero(10 + (i % 3), "carousel")),
    zero(20, "image", 2),
    zero(21, "image"),
    zero(5, "video", 1),
  ];
  const parados: FollowerPoint[] = Array.from({ length: 23 }, (_, i) => ({
    date: isoDate(daysAgo(22 - i, NOW)),
    followers: 34,
  }));
  const daily: DailyPoint[] = [
    {
      date: isoDate(daysAgo(9, NOW)),
      reach: 3,
      views: 3,
      likes: 0,
      comments: 0,
      saves: 0,
      shares: 0,
      impressions: null,
      clicks: null,
    },
  ];

  it("post com alcance 0 não conta como medido", () => {
    expect(posts.filter(hasReach)).toHaveLength(2);
  });

  it("não elege melhor post dividindo por quase zero: só as medidas entram na média", () => {
    // os 14 posts com alcance 0 ficam fora: 2 ÷ 1, nunca "30×"
    const bp = bestPostInsight(posts, parados, NOW);
    expect(bp?.reach).toBe(2);
    expect(bp?.ratio).toBe(2);
  });

  it("formato: post sem alcance fica fora; um post por formato já mostra o alcance médio", () => {
    const fm = formats(posts);
    expect(fm?.rows.map((r) => [r.name, r.posts, r.avgReach])).toEqual([
      ["Post", 1, 2],
      ["Vídeo", 1, 1],
    ]);
    expect(fm?.reachRatio).toBe(2);
    // um formato só: o alcance médio dele, sem comparação
    const so = formats([zero(20, "image", 2), zero(21, "image", 4), zero(22, "video")]);
    expect(so?.rows).toHaveLength(1);
    expect(so?.rows[0].avgReach).toBe(3);
    expect(so?.reachRatio).toBeNull();
    expect(formats([zero(21, "image"), zero(22, "video")])).toBeNull();
  });

  it("horário com engajamento zero em todas as faixas não elege faixa", () => {
    const slots = [0, 1, 2, 3].map((d) => ({
      dayOfWeek: d,
      hour: 9 + d * 3,
      score: 0,
      postCount: 1,
    }));
    expect(timing(slots, posts)).toBeNull();
  });

  it("o motivo é o dado de cada card, nunca 'complete 14 dias'", () => {
    const medidos = [zero(20, "image", 40), zero(21, "image", 30), zero(22, "video", 25)];
    const why = pendingReasons({
      days: 30,
      daily,
      posts: medidos,
      followers: parados,
      bestTime: [],
      market: null,
      now: NOW,
    });
    expect(why.qualidade).toBe(
      "Nenhuma curtida, comentário, salvamento ou compartilhamento medido nos últimos 30 dias.",
    );
    expect(funil(daily, parados, 30, NOW).motivo).toMatch(/^Nenhuma curtida/);
    // a contagem começou dentro do período (13/10): o motivo diz desde quando
    expect(why.post).toBe(
      "Sem seguidores novos desde 13/10, não há o que comparar entre dia com post e sem post.",
    );
    // sem concorrentes, o engajamento é o da própria conta: o que falta é a interação
    expect(why.engajamento).toBe("nenhuma curtida ou comentário medido");
    expect(why.volume).toBe("Aparece depois de ler os concorrentes.");
    for (const text of Object.values(why)) expect(String(text)).not.toMatch(/14 dias|Falta/);
  });

  it("publicação: ganho num dia com post aparece mesmo com saldo negativo", () => {
    // 100 → 103 num dia com post → 98: saldo −2, mas 3 pessoas seguiram
    const pts: FollowerPoint[] = Array.from({ length: 23 }, (_, i) => ({
      date: isoDate(daysAgo(22 - i, NOW)),
      followers: i < 10 ? 100 : i < 15 ? 103 : 98,
    }));
    const comPost = [zero(19, "image", 40), zero(20, "image", 30), zero(22, "video", 25)];
    // os dias dos posts: o dia do salto (i = 10) e mais um
    comPost[0].date = new Date(`${pts[10].date}T15:00:00`).toISOString();
    comPost[1].date = new Date(`${pts[12].date}T15:00:00`).toISOString();
    const comInteracao = [{ ...daily[0], likes: 4 }];
    const why = pendingReasons({
      days: 30,
      daily: comInteracao,
      posts: comPost,
      followers: pts,
      bestTime: [],
      market: null,
      now: NOW,
    });
    expect(why.post).toBe(
      "Só os dias com post trouxeram seguidores: 1 por dia, nenhum nos outros.",
    );
    // o funil ao lado não pode dizer "sem seguidores novos": o saldo, na janela da contagem
    expect(funil(comInteracao, pts, 30, NOW).funil?.seguidores).toEqual({
      estado: "espera",
      texto:
        "Seu saldo de seguidores não cresceu desde 13/10; a conversão aparece quando ele crescer.",
    });
  });

  it("engajamento sem a leitura de seguidores não culpa os concorrentes", () => {
    const medidos = [20, 21, 22].map((d) => {
      const p = zero(d, "image", 40);
      p.analytics = { ...p.analytics, likes: 5 };
      return p;
    });
    const market = {
      summary: { competitors: [], vs_me: { market_avg_engagement: 0.05 } },
      posts: [],
      days: 30,
    } as unknown as Parameters<typeof pendingReasons>[0]["market"];
    const why = pendingReasons({
      days: 30,
      daily,
      posts: medidos,
      followers: [],
      bestTime: [],
      market,
      now: NOW,
    });
    expect(why.engajamento).toBe("aparece na próxima contagem de seguidores");
    // sem leitura nenhuma, publicação e constância dizem o mesmo
    expect(why.post).toBe("Aparece na próxima contagem de seguidores.");
    expect(why.constancia).toBe("Aparece na próxima contagem de seguidores.");
  });

  it("sem trava comum: cada card vazio diz o próprio motivo", () => {
    const why = pendingReasons({
      days: 30,
      daily,
      posts,
      followers: parados,
      bestTime: [],
      market: null,
      now: NOW,
    });
    expect(why.post).toBe(
      "Sem seguidores novos desde 13/10, não há o que comparar entre dia com post e sem post.",
    );
    // 2 publicações medidas: melhor post e formato aparecem; nenhum botão de publicar
    expect(bestPostInsight(posts, parados, NOW)).not.toBeNull();
    expect(formats(posts)).not.toBeNull();
    expect(why.publicar).toBeNull();
    // 23 dias de seguidores: a constância sai (não há motivo de espera para ela)
    expect(consistency(parados, posts, 30, NOW)).not.toBeNull();
    // qualidade vem do diário: o motivo é o dado
    expect(why.qualidade).toMatch(/^Nenhuma curtida/);
  });
});

describe("publicações ainda sem alcance: a nota e o próximo passo, num card só", () => {
  const at = (hoursAgo: number, reach: number) =>
    ({
      id: `h${hoursAgo}-${reach}`,
      date: new Date(NOW.getTime() - hoursAgo * 3_600_000).toISOString(),
      mediaType: "carousel",
      analytics: { reach },
    }) as unknown as ZernioPost;
  const motivos = (posts: ZernioPost[]) =>
    pendingReasons({
      days: 30,
      daily: [],
      posts,
      followers: [],
      bestTime: [],
      market: null,
      now: NOW,
    });

  it("posts recentes sem alcance: o melhor post espera, sem botão nele", () => {
    const posts = [at(5, 0), at(20, 0), at(300, 2), at(400, 1)];
    expect(publicacoesSemAlcance(posts, NOW)).toEqual({
      texto: "2 publicações recentes ainda não têm alcance; a rede leva até 2 dias para contar.",
      recentes: 2,
    });
    // nenhuma medida e as recentes esperando a rede: o melhor post espera, sem botão
    const why = motivos([at(5, 0), at(20, 0)]);
    expect(why.melhor).toBe(
      "Nenhuma publicação com alcance medido nos últimos 30 dias. 2 publicações recentes ainda não têm alcance; a rede leva até 2 dias para contar.",
    );
    expect(why.publicar).toBeNull();
    // com 2 medidas, os cards aparecem (sem esperar uma 3ª)
    expect(bestPostInsight(posts, [], NOW)).not.toBeNull();
    expect(formats(posts)?.rows).toHaveLength(1);
  });

  it("posts antigos sem alcance não 'contam em 2 dias': publicar é o próximo passo", () => {
    const why = motivos([at(240, 0)]);
    expect(why.melhor).toBe(
      "Nenhuma publicação com alcance medido nos últimos 30 dias. 1 publicação segue sem alcance depois de 2 dias; a rede pode não medir esse tipo de publicação.",
    );
    expect(why.publicar).toBe("melhor");
  });

  it("melhor post pronto: nenhuma nota no motivo dele, e nenhum botão", () => {
    const why = motivos([at(5, 0), at(300, 2)]);
    expect(bestPostInsight([at(5, 0), at(300, 2)], [], NOW)?.ratio).toBeNull();
    expect(why.melhor).not.toMatch(/ainda não tem alcance/);
    expect(why.publicar).toBeNull();
  });

  it("tudo medido e formatos comparáveis: nenhuma nota, nenhum botão", () => {
    const video = (h: number) =>
      ({ ...at(h, 10), id: `v${h}`, mediaType: "video" as const }) as ZernioPost;
    const why = motivos([at(300, 2), at(400, 1), video(500), video(600)]);
    expect(publicacoesSemAlcance([at(300, 2)], NOW).texto).toBeNull();
    expect(why.publicar).toBeNull();
  });
});

describe("formato sem mínimo de publicações", () => {
  it("3 formatos com 1 post cada: os 3 entram na comparação", () => {
    const posts = [
      post(20, 9, "image", 300, 1),
      post(21, 9, "video", 300, 1),
      post(22, 9, "carousel", 300, 1),
    ];
    const pts: FollowerPoint[] = Array.from({ length: 23 }, (_, i) => ({
      date: isoDate(daysAgo(22 - i, NOW)),
      followers: 100 + i,
    }));
    expect(pts).toHaveLength(23);
    const fm = formats(posts);
    expect(fm?.rows).toHaveLength(3);
    expect(fm?.reachRatio).toBe(1);
  });
});

describe("posição no mercado: comparação justa (caso do TESTE 1)", () => {
  const ig = (day: number, likes: number, views: number, platform = "instagram"): ZernioPost =>
    ({
      id: `ig${day}-${platform}`,
      date: daysAgo(29 - day, NOW).toISOString(),
      platform,
      mediaType: "carousel",
      analytics: {
        reach: 1,
        likes,
        comments: 0,
        views,
        saves: 0,
        shares: 0,
        impressions: null,
        clicks: null,
        engagementRate: null,
        lastUpdated: null,
      },
    }) as unknown as ZernioPost;
  const flat = (n: number): FollowerPoint[] =>
    Array.from({ length: 30 }, (_, i) => ({ date: isoDate(daysAgo(29 - i, NOW)), followers: n }));
  const marketOf = (followers: number, likes: number[]) =>
    ({
      summary: {
        competitors: [{ id: "c1", handle: "petz", followers }],
        vs_me: { market_avg_engagement: 0.0002 },
      },
      posts: likes.map((l, i) => ({
        competitor_id: "c1",
        posted_at: daysAgo(i + 1, NOW).toISOString(),
        media_type: "carousel",
        engagement: null,
        likes: l,
        comments: 30,
      })),
      days: 30,
    }) as unknown as Parameters<typeof marketPosition>[2];

  // 34 seguidores, 2 curtidas em 6 posts; @petz com 978 mil e ~140 por post
  const mine = [ig(10, 1, 4), ig(12, 0, 1), ig(14, 1, 3), ig(16, 0, 1), ig(18, 0, 1), ig(20, 0, 1)];

  it("conta pequena contra conta gigante não vira '63× mais': compara por post", () => {
    const mk = marketPosition(mine, flat(34), marketOf(978_637, [110, 110, 110]), 30);
    expect(mk?.ratio).toBeNull();
    expect(mk?.blocked).toBe("size");
    expect(mk?.marketPerPost).toBe(140);
    expect(mk?.minePerPost).toBeCloseTo(2 / 6);
  });

  it("visualizações e TikTok ficam fora da conta", () => {
    const tiktok = ig(22, 1, 21, "tiktok");
    const mk = marketPosition([...mine, tiktok], flat(34), marketOf(300, [8, 8, 8]), 30);
    // só curtidas + comentários do Instagram: 2 curtidas ÷ 6 posts ÷ 34
    expect(mk?.mine).toBeCloseTo(2 / 6 / 34);
  });

  it("concorrente do mesmo tamanho e poucos posts com interação: compara mesmo assim", () => {
    // sem mínimo de posts (30/11): 2 posts com curtida já dão a média por seguidor
    const mk = marketPosition(mine, flat(34), marketOf(300, [8, 8, 8]), 30);
    expect(mk?.blocked).toBeNull();
    expect(mk?.ratio).not.toBeNull();
  });

  it("concorrente do mesmo tamanho e base formada: compara por seguidor", () => {
    const ativos = [ig(10, 5, 0), ig(12, 4, 0), ig(14, 6, 0)];
    const mk = marketPosition(ativos, flat(100), marketOf(200, [10, 10, 10]), 30);
    expect(mk?.blocked).toBeNull();
    // você 5/100 = 5%; @petz 40/200 = 20%
    expect(mk?.ratio).toBeCloseTo(0.25);
  });

  it("concorrente do seu tamanho sem curtidas lidas: não culpa o tamanho", () => {
    const ativos = [ig(10, 5, 0), ig(12, 4, 0), ig(14, 6, 0)];
    const zerado = marketOf(200, [0, 0, 0]);
    (zerado as unknown as { posts: Array<{ comments: number }> }).posts.forEach(
      (p) => (p.comments = 0),
    );
    const mk = marketPosition(ativos, flat(100), zerado, 30);
    expect(mk?.blocked).toBe("peers");
    expect(mk?.ratio).toBeNull();
  });

  it("concorrente sem seguidores lidos: pede a leitura, não outro concorrente", () => {
    const ativos = [ig(10, 5, 0), ig(12, 4, 0), ig(14, 6, 0)];
    const mk = marketPosition(ativos, flat(100), marketOf(0, [10, 10, 10]), 30);
    expect(mk?.blocked).toBe("followers");
  });

  it("o motivo diz o tamanho de cada um e a faixa que compara", () => {
    const market = marketOf(978_637, [110, 110, 110]);
    const why = pendingReasons({
      days: 30,
      daily: [],
      posts: mine,
      followers: flat(34),
      bestTime: [],
      market,
      now: NOW,
    });
    expect(why.volume.replace(/\s/g, " ")).toBe(
      "Por seguidor, conta pequena sempre parece engajar mais: @petz tem 978,6 mil seguidores e você, 34. Compare com um concorrente de 4 a 340 seguidores.",
    );
    expect(why.engajamento).toBe("sem concorrente do seu tamanho para comparar");
  });
});

describe("números da conta (Instagram e TikTok)", () => {
  const dia = (n: number) => isoDate(daysAgo(n, NOW));

  it("alcance por dia: o melhor dia e a média, em contas alcançadas", () => {
    const pontos = [
      { date: dia(5), value: 2 },
      { date: dia(4), value: 1 },
      { date: dia(3), value: 9 },
      { date: dia(2), value: 1 },
    ];
    const s = seriePorDia(pontos, 7, UNIDADE_ALCANCE_INSTAGRAM, NOW, true);
    expect(s?.serie).toEqual([null, 2, 1, 9, 1, null, null]);
    expect(s?.titulo).toBe(`Seu melhor dia foi ${diaCurto(3)}, com 9 contas alcançadas.`);
    // os dias que não vieram (atraso de 48 h) não entram como zero na média
    expect(s?.sub).toBe("Média de 3,3 por dia nos 4 dias que o Instagram informou.");
  });

  it("visualizações por dia: sem pico, a média no período", () => {
    const pontos = Array.from({ length: 7 }, (_, k) => ({ date: dia(k), value: 10 }));
    const s = seriePorDia(pontos, 7, UNIDADE_VISUALIZACOES_TIKTOK, NOW);
    expect(s?.titulo).toBe("Média de 10 visualizações por dia nos últimos 7 dias.");
    expect(s?.sub).toBe("70 visualizações nos últimos 7 dias.");
    expect(
      seriePorDia([{ date: dia(1), value: 0 }], 7, UNIDADE_VISUALIZACOES_TIKTOK, NOW),
    ).toBeNull();
  });

  it("funil da conta: contas alcançadas → contas que interagiram, seguidores numa linha", () => {
    const f = funilDaConta({ alcance: 12, engajadas: 3 }, [], followers(), 30, NOW);
    expect(f?.publico).toBe(12);
    expect(f?.taxa).toBeCloseTo(0.25, 5);
    if (!f) return;
    const t = textoDoFunilDaConta(f, 30);
    expect(t.titulo).toBe("25% das contas alcançadas interagiram.");
    expect(t.sub).toMatch(/segundo o Instagram, nos últimos 30 dias\.$/);
    expect(t.seguiram).toBeNull();
    expect(t.nota).toMatch(/^Seguidores novos: nenhuma interação medida/);
    // sem contas engajadas (ou sem alcance), fica o funil das publicações
    expect(funilDaConta({ alcance: 12, engajadas: null }, [], followers(), 30, NOW)).toBeNull();
    expect(funilDaConta({ alcance: 0, engajadas: 2 }, [], followers(), 30, NOW)).toBeNull();
  });

  it("engajamento por seguidor da própria conta, sem concorrentes", () => {
    const e = engajamentoDaConta(POSTS, followers());
    expect(e).not.toBeNull();
    expect(e?.medidas).toBe(6);
    expect(e?.mine).toBeGreaterThan(0);
    // uma publicação medida já dá a média
    expect(engajamentoDaConta(POSTS.slice(0, 1), followers())?.medidas).toBe(1);
    expect(engajamentoDaConta([], followers())).toBeNull();
    expect(engajamentoDaConta(POSTS, [])).toBeNull();
  });
});

function diaCurto(n: number): string {
  return new Date(`${isoDate(daysAgo(n, NOW))}T12:00:00`)
    .toLocaleDateString("pt-BR", { day: "numeric", month: "short" })
    .replace(".", "");
}
