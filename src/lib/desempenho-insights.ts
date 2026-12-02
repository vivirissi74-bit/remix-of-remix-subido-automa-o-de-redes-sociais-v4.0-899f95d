import type { CompetitorPostLite, MarketSummary } from "@/hooks/use-market";
import {
  daysAgo,
  FOLLOWER_STATS_MAX_DAYS,
  formatNumber,
  followersAt,
  interactionsOf as interacoesDoDia,
  isoDate,
  periodDelta,
  type BestTimeSlot,
  type DailyPoint,
  type FollowerPoint,
  type MediaType,
  type ZernioPost,
} from "@/lib/zernio-analytics";

// ---------------------------------------------------------------------------
// Conclusões do Desempenho (BI). Cada função transforma dado em uma frase que
// a pessoa entende e usa: "dia com post traz 4,7× mais seguidores", não
// "média de ganhos por dia". Puras e testáveis; null quando o dado do próprio
// card não basta para afirmar nada — o card diz o que falta, nunca mostra
// número inventado.
// ---------------------------------------------------------------------------

export interface MarketInput {
  summary: MarketSummary | null;
  posts: CompetitorPostLite[];
  days: number;
}

/** "4,7×" · "1,4" · "13,6%" */
export const fmt1 = (v: number) => v.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
export const fmtX = (v: number) => `${fmt1(v)}×`;
/** Ritmo semanal: abaixo de 0,05 o "0" esconderia que houve publicação. */
export const fmtPace = (v: number) => (v > 0 && v < 0.05 ? "menos de 0,1" : fmt1(v));
export const fmtPct1 = (fraction: number) => {
  const pct = fraction * 100;
  // abaixo de 1% a casa decimal some ("0,1%" e "0,1%" pareciam iguais)
  return `${pct.toLocaleString("pt-BR", { maximumFractionDigits: pct < 1 ? 2 : 1 })}%`;
};

// ── Bases mínimas ───────────────────────────────────────────────────────────
//
// Não há trava global (regra do Samuel, 23/11: dado que existe no passado aparece).
// Cada card decide pela cobertura do dado que ele usa: as publicações medidas, o
// diário do período ou a contagem de seguidores, que em várias redes só existe desde
// a primeira leitura do app.

/** Dias de leitura dos seguidores que o gráfico de crescimento pede (growth). */
export const MIN_GROWTH_DAYS = 3;
/**
 * Dias de contagem de seguidores na janela (o 1º e o último inclusos) para afirmar o que
 * depende do ganho de seguidores: a conversão do funil e a comparação da publicação. No
 * período de 7 dias, os 7 bastam (baseParaAfirmar). Antes disso, o número com "ainda
 * cedo para afirmar".
 */
export const MIN_CONVERSION_DAYS = 14;
// Sem mínimo de publicações (decisão do Samuel, 30/11): com 1 publicação medida o card já
// mostra os números dela; a comparação (× a média, um formato contra outro) só entra
// quando há com o que comparar.

/**
 * Publicação medida = alcance maior que zero. O Zernio devolve 0 tanto para
 * "ninguém viu" quanto para "ainda não leu" (Instagram atrasa 24-48 h, e há
 * formato que a rede não mede). Contar esses zeros como métrica fazia o BI
 * afirmar "rendeu 30× a média" dividindo por quase nada.
 */
export const hasReach = (p: ZernioPost): boolean => (p.analytics.reach ?? 0) > 0;

/** Posts que a leitura do concorrente guarda por perfil (competitor-sync). */
export const COMPETITOR_POSTS_PER_READ = 12;

/**
 * Semanas observadas de um concorrente. A leitura traz os últimos 12 posts: com
 * 12 ou mais no período, os mais antigos podem ter ficado de fora, então mede do
 * post mais antigo até hoje (senão um período longo dilui o ritmo real).
 */
export function observedWeeks(
  own: Array<{ posted_at: string | null }>,
  days: number,
  now = new Date(),
): number {
  const full = Math.max(days / 7, 1);
  if (own.length < COMPETITOR_POSTS_PER_READ) return full;
  const oldest = own
    .map((p) => (p.posted_at ? new Date(p.posted_at).getTime() : NaN))
    .filter((t) => Number.isFinite(t))
    .reduce((a, b) => Math.min(a, b), Infinity);
  if (!Number.isFinite(oldest)) return full;
  return Math.min(full, Math.max((now.getTime() - oldest) / (7 * 86_400_000), 1));
}

/** Publicações por semana: a sua e a do concorrente que mais publica (conta, não taxa). */
export function cadence(
  posts: ZernioPost[],
  market: MarketInput | null,
  days: number,
  now = new Date(),
) {
  const mine = posts.length / Math.max(days / 7, 1);
  if (!market?.summary) return { mine, leader: null, competitors: [] };
  const competitors = market.summary.competitors
    .map((c) => {
      const own = market.posts.filter((p) => p.competitor_id === c.id);
      return { handle: c.handle, perWeek: own.length / observedWeeks(own, market.days, now) };
    })
    .sort((a, b) => b.perWeek - a.perWeek);
  const leader = competitors[0];
  return { mine, leader: leader && leader.perWeek > 0 ? leader : null, competitors };
}

const localDay = (iso: string): string => isoDate(new Date(iso));

/** "23/11" de "2026-11-23". */
export const dayMonth = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

/** "2026-11-23" + n dias. */
const somaDias = (key: string, n: number) => {
  const d = new Date(`${key}T12:00:00`);
  d.setDate(d.getDate() + n);
  return isoDate(d);
};

/** Dias de `a` até `b` (YYYY-MM-DD), sem contar o primeiro. */
const diasEntre = (a: string, b: string) =>
  Math.round(
    (new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 86_400_000,
  );

/** "Ela continua" → "ela continua"; "a variação" → "A variação". */
const minuscula = (s: string) => `${s[0].toLowerCase()}${s.slice(1)}`;
const maiuscula = (s: string) => `${s[0].toUpperCase()}${s.slice(1)}`;

/**
 * A 1ª leitura de uma conta sem histórico é gravada no dia UTC: depois das 21h ela cai
 * "amanhã". Leitura com data depois de hoje conta como de hoje. A ordem não muda, então
 * a mais recente segue por último (followersAt e o total ficam com ela).
 */
function upToToday(points: FollowerPoint[], now: Date): FollowerPoint[] {
  const today = isoDate(now);
  if (!points.some((p) => p.date > today)) return points;
  return points.map((p) => (p.date > today ? { ...p, date: today } : p));
}

/** Uma leitura por dia (a última do dia vale). */
function leiturasPorDia(points: FollowerPoint[]): Map<string, FollowerPoint> {
  return new Map(points.map((p) => [p.date, p]));
}

// ── A contagem de seguidores é esparsa ──────────────────────────────────────
//
// O app lê os seguidores quando está aberto: pode haver dias, ou semanas, sem leitura.
// Carregar a última leitura conhecida como se fosse do dia inventava zeros e dava a uma
// janela curta o ganho de muitos dias. Três regras, usadas por crescimento, funil,
// publicação, melhor post e constância:
//   P1. um valor só vale para o dia com leitura nele ou na véspera (leituraAncorada);
//   P2. a janela do período começa e termina em leitura real (janelaDaContagem);
//   P3. afirmar pede uma janela de min(14, período) dias (baseParaAfirmar).

/** P1. A leitura do dia, ou a da véspera; null sem nenhuma das duas (nada de leitura velha). */
export function leituraAncorada(points: FollowerPoint[], key: string): FollowerPoint | null {
  const porDia = leiturasPorDia(points);
  return porDia.get(key) ?? porDia.get(somaDias(key, -1)) ?? null;
}

/**
 * A primeira leitura disponível cai no começo da busca (a tela pede 2× o período; o
 * Zernio responde até 1 ano), com 1 dia de folga: a contagem pode ter começado antes, e
 * o app não sabe quando. Aí nenhuma frase diz "a contagem começou em".
 */
export function contagemAntesDaBusca(
  raw: FollowerPoint[],
  days: number,
  now = new Date(),
): boolean {
  const first = upToToday(raw, now)[0]?.date;
  if (!first) return false;
  const limite = isoDate(daysAgo(Math.min(days * 2, FOLLOWER_STATS_MAX_DAYS) - 1, now));
  return first <= somaDias(limite, 1);
}

/** P2. A janela da contagem de seguidores no período: começa e termina em leitura real. */
export interface JanelaDaContagem {
  /** a leitura do começo: a da véspera do período (ou do 1º dia dele), senão a 1ª no período */
  inicio: FollowerPoint;
  /** a última leitura dentro do período */
  fim: FollowerPoint;
  /** o começo é a véspera ou o 1º dia do período: a janela abre com ele */
  abreComOPeriodo: boolean;
  /** o fim é de hoje ou de ontem (P1): a janela fecha hoje */
  fechaHoje: boolean;
  /** o diário e o ganho da janela são os dias depois de `depoisDe` até `ate` (YYYY-MM-DD) */
  depoisDe: string;
  ate: string;
  /** dias da janela, o 1º e o último inclusos */
  dias: number;
  /** leituras do começo ao fim, as duas inclusas */
  leituras: number;
  /** a contagem começou antes da busca (contagemAntesDaBusca) */
  antesDaBusca: boolean;
}

/** null sem leitura nenhuma dentro do período (leitura só antes dele não abre janela). */
export function janelaDaContagem(
  raw: FollowerPoint[],
  days: number,
  now = new Date(),
): JanelaDaContagem | null {
  const points = upToToday(raw, now);
  const today = isoDate(now);
  const primeiroDia = isoDate(daysAgo(days - 1, now));
  const vespera = isoDate(daysAgo(days, now));
  const porDia = leiturasPorDia(points);
  const noPeriodo = [...porDia.values()]
    .filter((p) => p.date >= primeiroDia && p.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const fim = noPeriodo.at(-1);
  if (!fim) return null;
  const ancora = porDia.get(vespera) ?? porDia.get(primeiroDia) ?? null;
  const inicio = ancora ?? noPeriodo[0];
  const fechaHoje = fim.date >= somaDias(today, -1);
  const depoisDe = ancora ? vespera : inicio.date;
  const ate = fechaHoje ? today : fim.date;
  return {
    inicio,
    fim,
    abreComOPeriodo: ancora !== null,
    fechaHoje,
    depoisDe,
    ate,
    dias: diasEntre(depoisDe, ate) + 1,
    leituras: [...porDia.keys()].filter((k) => k >= inicio.date && k <= fim.date).length,
    antesDaBusca: contagemAntesDaBusca(points, days, now),
  };
}

/** P3. A janela cobre o bastante para afirmar: 14 dias, ou o período inteiro se for menor. */
export const baseParaAfirmar = (j: JanelaDaContagem, days: number) =>
  j.dias >= Math.min(MIN_CONVERSION_DAYS, days);

/**
 * A janela em palavras: "nos últimos 30 dias", "desde 07/11", "entre 29/10 e 13/11". É a
 * única fonte da frase de janela do KPI, do crescimento e do funil (a tolerância de 1 dia
 * da janela só decide a frase "período inteiro").
 */
export function quandoDaJanela(
  j: JanelaDaContagem,
  days: number,
  now = new Date(),
): { desde: string | null; ate: string | null; quando: string } {
  const desde = j.abreComOPeriodo ? null : dayMonth(j.inicio.date);
  const ate = j.fechaHoje ? null : dayMonth(j.fim.date);
  if (ate === null) return { desde, ate, quando: desde ? `desde ${desde}` : periodPhrase(days) };
  const de = desde ?? dayMonth(isoDate(daysAgo(days - 1, now)));
  return { desde, ate, quando: de === ate ? `em ${ate}` : `entre ${de} e ${ate}` };
}

/**
 * Dias que o saldo da janela cobre, o "em N dias" das frases: o período inteiro quando a
 * frase é a dele (a mesma tolerância de quandoDaJanela); senão, os dias de leitura a
 * leitura (de 25/08 a 14/10 são 50 dias de ganho, nunca 51).
 */
const diasDoSaldo = (j: JanelaDaContagem, days: number) =>
  j.abreComOPeriodo && j.fechaHoje ? days : diasEntre(j.inicio.date, j.fim.date);

/**
 * Quem entrou e quem saiu na janela: a soma do ganho de cada leitura só quando há uma
 * leitura por dia, do começo ao fim da janela, e toda leitura traz o ganho. Com buraco, a
 * soma deixa de fora os dias sem leitura (dizia "3 entraram" num saldo de +90): null, e
 * crescimento e funil usam o saldo (fim − começo). A mesma regra nos dois cards.
 */
function movimentosDaJanela(
  points: FollowerPoint[],
  j: JanelaDaContagem,
): { gained: number; lost: number } | null {
  const porDia = leiturasPorDia(points);
  const dias = diasEntre(j.inicio.date, j.fim.date);
  if (dias <= 0) return null;
  let gained = 0;
  let lost = 0;
  for (let k = 1; k <= dias; k++) {
    const p = porDia.get(somaDias(j.inicio.date, k));
    if (!p || typeof p.gained !== "number") return null;
    gained += p.gained;
    lost += p.lost ?? 0;
  }
  return { gained, lost };
}

/** Seguidores no fim de cada dia, de `from` até hoje (repete o último conhecido). */
function followersByDay(points: FollowerPoint[], days: number, now: Date): Array<number | null> {
  const out: Array<number | null> = [];
  for (let i = days - 1; i >= 0; i--) {
    const key = isoDate(daysAgo(i, now));
    out.push(points.length && points[0].date <= key ? followersAt(points, key) : null);
  }
  return out;
}

// ── Crescimento ─────────────────────────────────────────────────────────────

export interface Growth {
  total: number;
  start: number;
  net: number;
  /** quem entrou e saiu: só com uma leitura por dia na janela, todas com o ganho (movimentosDaJanela) */
  gained: number | null;
  lost: number | null;
  /** fração (0,136 = 13,6%); null começando em 0 seguidores (sem base para porcentagem) */
  pct: number | null;
  /** quantas vezes o crescimento do período anterior; null sem comparação */
  vsPrevious: number | null;
  milestone: number | null;
  /** data em que passa do marco no ritmo atual */
  milestoneDate: Date | null;
  /** dias que o saldo cobre, o "em N dias" (diasDoSaldo) */
  days: number;
  /** a janela em palavras (quandoDaJanela): "nos últimos 30 dias", "desde 07/11", "entre…" */
  quando: string;
  /** a janela é o período inteiro: o KPI diz "em 30 dias", sem data */
  periodoInteiro: boolean;
  /**
   * Seguidores por dia do período, do mais antigo para hoje. Conclusivo: o último total
   * conhecido em cada dia, só dentro da janela da contagem. Não conclusivo: só os dias
   * com leitura (o resto null).
   */
  series: Array<number | null>;
  previousSeries: Array<number | null>;
  /**
   * 2 leituras ou mais no período cobrindo MIN_GROWTH_DAYS. Sem isso o card mostra o total
   * e as leituras, mas nenhuma variação, comparação ou projeção (seria número inventado).
   */
  conclusive: boolean;
  /** começo da janela: a 1ª leitura no período, ou o 1º dia dele (YYYY-MM-DD) */
  since: string;
  /** dia da última leitura, a do total (YYYY-MM-DD; nunca depois de hoje) */
  asOf: string;
  /** a contagem parou antes de ontem: o dia da última leitura; null quando chega a hoje */
  ate: string | null;
}

export function nextMilestone(total: number): number {
  const step = total >= 1000 ? 1000 : total >= 100 ? 100 : 50;
  return Math.floor(total / step) * step + step;
}

/** Só as leituras de cada dia do período (null no dia sem leitura; vale a última do dia). */
function readingsByDay(points: FollowerPoint[], days: number, now: Date): Array<number | null> {
  const byDate = new Map(points.map((p) => [p.date, p.followers]));
  const out: Array<number | null> = [];
  for (let i = days - 1; i >= 0; i--) out.push(byDate.get(isoDate(daysAgo(i, now))) ?? null);
  return out;
}

/**
 * Crescimento na janela da contagem (P2): sem leitura dentro do período, null (o KPI
 * mostra o último total com a data dele). Leitura só antes do período nunca vira
 * "estáveis no período".
 */
export function growth(raw: FollowerPoint[], days: number, now = new Date()): Growth | null {
  const points = upToToday(raw, now);
  const j = janelaDaContagem(points, days, now);
  if (!j) return null;
  const total = j.fim.followers;
  const covered = diasEntre(j.inicio.date, j.fim.date);
  const conclusive = j.leituras >= 2 && covered >= MIN_GROWTH_DAYS;
  // O Zernio devolve 0 para "ainda não li": sem base, total 0 é falta de leitura, não dado
  // (a tela dizia "Você tem 0 seguidores hoje" com um ponto no zero)
  if (!conclusive && total <= 0) return null;
  // Conclusivo: o último total de cada dia, só dentro da janela (antes dela e depois da
  // última leitura, nada é carregado). Sem base, só as leituras que existem (regra do
  // Samuel, 23/11: se há dado, o gráfico aparece).
  const series = conclusive
    ? followersByDay(points, days, now).map((v, i) => {
        const key = isoDate(daysAgo(days - 1 - i, now));
        return key >= j.inicio.date && key <= j.ate ? v : null;
      })
    : readingsByDay(points, days, now);
  if (!series.some((v) => v !== null)) return null;
  const start = j.inicio.followers;
  const net = total - start;
  const moves = movimentosDaJanela(points, j);
  const { quando } = quandoDaJanela(j, days, now);
  const common = {
    total,
    start,
    net,
    gained: moves?.gained ?? null,
    lost: moves?.lost ?? null,
    pct: start > 0 ? net / start : null,
    days: diasDoSaldo(j, days),
    quando,
    periodoInteiro: j.abreComOPeriodo && j.fechaHoje,
    series,
    conclusive,
    since: j.abreComOPeriodo ? isoDate(daysAgo(days - 1, now)) : j.inicio.date,
    asOf: j.fim.date,
    ate: j.fechaHoje ? null : j.fim.date,
  };
  // 1 ou 2 dias de contagem de seguidores: comparação e projeção seriam número inventado
  if (!conclusive) {
    return {
      ...common,
      vsPrevious: null,
      milestone: null,
      milestoneDate: null,
      previousSeries: [],
    };
  }
  // a busca cobre 2×dias − 1 (hoje incluso): o período anterior começa ali, com leitura
  // real nas duas pontas (a do começo da janela fecha o anterior)
  const prevStartKey = isoDate(daysAgo(days * 2 - 1, now));
  const prevStart = j.abreComOPeriodo
    ? (leituraAncorada(points, prevStartKey)?.followers ?? null)
    : null;
  const prevNet = prevStart !== null ? start - prevStart : null;
  // compara a média por dia: os dois períodos podem ter um dia de diferença
  const prevDays = days - 1;
  const vsPrevious =
    prevNet !== null && prevNet > 0 && net > 0 ? net / covered / (prevNet / prevDays) : null;
  const perDay = net / covered;
  const milestone = nextMilestone(total);
  // a projeção sai de hoje: só com a contagem chegando a hoje
  const daysTo = j.fechaHoje && perDay > 0 ? Math.ceil((milestone - total) / perDay) : null;
  const milestoneDate = daysTo !== null && daysTo <= 365 ? daysAgo(-daysTo, now) : null;
  const previousSeries =
    prevStart !== null ? followersByDay(points, days * 2, now).slice(0, days) : [];
  return {
    ...common,
    vsPrevious,
    milestone: milestoneDate ? milestone : null,
    milestoneDate,
    previousSeries,
  };
}

/** Sem leitura nenhuma na busca: o que todo card que depende dos seguidores diz. */
export const SEM_LEITURA_DOS_SEGUIDORES = "Aparece na próxima contagem de seguidores.";

/** Desde quando a contagem de seguidores existe e quando a variação aparece. */
export interface AgendaDaContagem {
  /**
   * "19/11": a contagem começou dentro do período, e o app sabe a data (não começou antes
   * da busca). É a única fonte da frase "A contagem de seguidores começou em".
   */
  comecou: string | null;
  comecouKey: string | null;
  /**
   * Quando a variação do crescimento sai: o começo da janela + MIN_GROWTH_DAYS ("26/11").
   * null = o prazo passou e falta leitura (o app ficou fechado): na próxima contagem.
   */
  variacaoEm: string | null;
  /** há leitura dentro do período */
  noPeriodo: boolean;
  /** dia da última leitura (YYYY-MM-DD, nunca depois de hoje) */
  ultima: string;
}

/**
 * A agenda da contagem de seguidores no período: desde quando ela existe (só se o app
 * sabe) e quando a variação aparece. null sem leitura nenhuma na busca.
 */
export function growthSchedule(
  raw: FollowerPoint[],
  days: number,
  now = new Date(),
): AgendaDaContagem | null {
  const points = upToToday(raw, now);
  const first = points[0]?.date;
  if (!first) return null;
  // uma leitura só, com 0: é o "ainda não li" do Zernio (growth não a mostra), não contagem
  if (points.length === 1 && points[0].followers <= 0) return null;
  const today = isoDate(now);
  const j = janelaDaContagem(points, days, now);
  // "começou em" só com a janela começando depois do 1º dia do período, na 1ª leitura de
  // todas e com o app sabendo a data (a mesma janela do KPI e do funil: quandoDaJanela)
  const sabe = j !== null && !j.abreComOPeriodo && !j.antesDaBusca && j.inicio.date === first;
  const pronta = j ? somaDias(j.inicio.date, MIN_GROWTH_DAYS) : null;
  return {
    comecou: sabe ? dayMonth(first) : null,
    comecouKey: sabe ? first : null,
    variacaoEm: pronta && pronta > today ? dayMonth(pronta) : null,
    noPeriodo: j !== null,
    ultima: points[points.length - 1].date,
  };
}

/** "A contagem de seguidores começou em 23/11" (a mesma redação em todo card). */
const contagemComecou = (started: string, noMeio = false) => {
  const frase = `A contagem de seguidores começou em ${started}`;
  return noMeio ? minuscula(frase) : frase;
};

/** "Nenhuma contagem de seguidores nos últimos 7 dias; a última é de 14/11." */
const semContagemNoPeriodo = (s: AgendaDaContagem, days: number) =>
  `Nenhuma contagem de seguidores ${periodPhrase(days)}; a última é de ${dayMonth(s.ultima)}.`;

/**
 * O que falta para o gráfico de crescimento, com a data em que ele aparece. Rede que
 * não informa o histórico (o LinkedIn chega com o total de hoje só) começa a contar
 * na primeira leitura; sem a data, a pessoa via o card vazio e achava que quebrou.
 */
export function growthPending(points: FollowerPoint[], days: number, now = new Date()): string {
  const s = growthSchedule(points, days, now);
  if (!s) return SEM_LEITURA_DOS_SEGUIDORES;
  // leitura só antes do período: a próxima entra nele, com o app aberto
  if (!s.noPeriodo) {
    return `${semContagemNoPeriodo(s, days)} O gráfico aparece na próxima, com o app aberto.`;
  }
  // o prazo passou, mas falta a 2ª leitura (o app ficou fechado): ela vem com o app aberto
  const quando = s.variacaoEm
    ? `o gráfico aparece em ${s.variacaoEm}`
    : "o gráfico aparece na próxima contagem, com o app aberto";
  return s.comecou ? `${contagemComecou(s.comecou)}: ${quando}.` : `${maiuscula(quando)}.`;
}

/** "a variação aparece em 26/11" · "a variação aparece na próxima contagem, com o app aberto" */
const variationWhen = (ready: string | null) =>
  ready
    ? `a variação aparece em ${ready}`
    : "a variação aparece na próxima contagem, com o app aberto";

/**
 * Detalhe do KPI de seguidores enquanto a variação não sai: as mesmas datas do card de
 * crescimento (o prazo passado depende da próxima leitura, que vem com o app aberto).
 */
export function growthVariation(points: FollowerPoint[], days: number, now = new Date()): string {
  return variationWhen(growthSchedule(points, days, now)?.variacaoEm ?? null);
}

/** O KPI de Seguidores com crescimento: a variação e a janela dela, ou o que diz no lugar. */
export interface KpiDosSeguidores {
  /** percentual assinado (18,4); sem ele, a tela não mostra a pílula */
  variacao?: number;
  /** a janela da variação: "em 30 dias" (o período inteiro), "desde 07/11", "entre…" */
  periodo: string;
  detalhe?: string;
}

/**
 * O KPI de Seguidores. A janela é a do crescimento e do funil (quandoDaJanela): o
 * período inteiro diz "em 30 dias", nunca "desde" o 1º dia dele. Começando em 0
 * seguidores, a porcentagem não tem base: o saldo. Sem base, o total; se a última
 * leitura não é de hoje nem de ontem, com a data dela.
 */
export function kpiDosSeguidores(
  g: Growth,
  points: FollowerPoint[],
  days: number,
  now = new Date(),
): KpiDosSeguidores {
  const periodo = g.periodoInteiro ? `em ${days} dias` : g.quando;
  if (!g.conclusive) {
    return {
      periodo,
      detalhe: g.ate ? `em ${dayMonth(g.ate)}` : growthVariation(points, days, now),
    };
  }
  if (g.net === 0) {
    return { periodo, detalhe: g.periodoInteiro ? "estáveis no período" : `estáveis ${g.quando}` };
  }
  if (g.pct === null) {
    const saldo = `${g.net > 0 ? "+" : ""}${formatNumber(g.net, "full")}`;
    return { periodo, detalhe: `${saldo} ${g.net === 1 ? "seguidor" : "seguidores"} ${periodo}` };
  }
  const v = g.vsPrevious;
  return {
    variacao: Math.round(g.pct * 1000) / 10,
    periodo,
    detalhe:
      v === null
        ? undefined
        : v >= 1.2
          ? `${fmtX(v)} o crescimento do período anterior`
          : v > 0.83
            ? "no mesmo ritmo do período anterior"
            : "crescendo mais devagar que no período anterior",
  };
}

/** Card com o gráfico ainda sem variação: desde quando se conta (se o app sabe) e quando ela aparece. */
export function growthUnlock(points: FollowerPoint[], days: number, now = new Date()): string {
  const s = growthSchedule(points, days, now);
  if (!s) return "";
  const quando = variationWhen(s.variacaoEm);
  return s.comecou ? `${contagemComecou(s.comecou)}: ${quando}.` : `${maiuscula(quando)}.`;
}

// ── Eixos do gráfico de crescimento ─────────────────────────────────────────

/** Dias mínimos no eixo do gráfico de crescimento (ou o período inteiro, se menor). */
export const GROWTH_MIN_AXIS_DAYS = 7;

/**
 * Primeiro dia do eixo (índice na série do período). Começa na primeira leitura: sem
 * isso, 6 dias de dado ficavam espremidos num eixo de 30. Mas cobre ao menos 7 dias, com
 * ou sem base: com uma leitura só o ponto não tinha onde ficar, e o eixo não encolhe no
 * dia em que a variação aparece.
 */
export function growthAxisStart(series: Array<number | null>): number {
  const first = Math.max(
    0,
    series.findIndex((v) => v !== null),
  );
  return Math.min(first, Math.max(0, series.length - GROWTH_MIN_AXIS_DAYS));
}

/** Passo redondo do eixo Y para a faixa de valores (cerca de 4 divisões). */
export function niceStep(span: number): number {
  const raw = span / 4;
  const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
  const n = raw / pow;
  // seguidores são inteiros: o passo 2,5 só existe a partir da dezena (25, 250…)
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 && pow > 1 ? 2.5 : n <= 5 ? 5 : 10) * pow;
}

/**
 * Faixa do eixo Y em múltiplos do passo. Um valor só (a 1ª leitura, ou todos iguais num
 * múltiplo do passo): a faixa abre em volta dele, senão o ponto cai em cima do eixo.
 */
export function growthYRange(values: number[]): { lo: number; hi: number; step: number } {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const step = niceStep(max - min || 10);
  let lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (hi === lo) {
    lo = Math.max(0, lo - step);
    hi += step;
  }
  return { lo, hi, step };
}

// ── Publicar traz seguidores ────────────────────────────────────────────────

export interface PostDayLift {
  /** média de novos seguidores por dia com post e sem post */
  withPost: number;
  withoutPost: number;
  /** "dia com post traz N× mais": só com base para afirmar (P3); null quando é cedo */
  ratio: number | null;
  /** seguidores a mais por dia de publicação, com a conclusão; null quando é cedo */
  extra: number | null;
  /**
   * Sem base para afirmar (a mesma régua do funil): o pé do card com a janela, e o card
   * mostra só os dois números. null com base.
   */
  cedo: string | null;
}

/**
 * Novos seguidores por dia: o `gained` da leitura, ou a diferença para a leitura da
 * véspera (P1). Sem leitura no dia ou na véspera, o ganho dele é desconhecido e fica de
 * fora: leitura de 10 dias atrás não vira o ganho de hoje (antes, "+60 seguidores" no
 * melhor post), e a 1ª leitura não vira 0 inventado.
 */
function gainedByDay(raw: FollowerPoint[], days: number, now: Date): Map<string, number> {
  const porDia = leiturasPorDia(upToToday(raw, now));
  const out = new Map<string, number>();
  for (let i = days - 1; i >= 0; i--) {
    const key = isoDate(daysAgo(i, now));
    const point = porDia.get(key);
    if (!point) continue;
    if (typeof point.gained === "number") {
      out.set(key, point.gained);
      continue;
    }
    const vespera = porDia.get(somaDias(key, -1));
    if (vespera) out.set(key, Math.max(0, point.followers - vespera.followers));
  }
  return out;
}

/**
 * Dia com post contra dia sem post. Abaixo de 2 dias com post ou 5 sem, null (o card diz
 * o motivo). Com os mínimos, mas sem base para afirmar (P3), os dois números com "ainda
 * cedo para afirmar" e sem conclusão: a mesma régua do funil, na mesma tela.
 */
export function postDayLift(
  points: FollowerPoint[],
  posts: ZernioPost[],
  days: number,
  now = new Date(),
): PostDayLift | null {
  const { withPost, without } = liftSamples(points, posts, days, now);
  if (withPost.length < 2 || without.length < 5) return null;
  const a = avgOf(withPost);
  const b = avgOf(without);
  const j = janelaDaContagem(points, days, now);
  if (j && !baseParaAfirmar(j, days)) {
    // sem seguidor novo nenhum, o card diz o motivo (pendingReasons), sem dois zeros
    if (a <= 0 && b <= 0) return null;
    return {
      withPost: a,
      withoutPost: b,
      ratio: null,
      extra: null,
      cedo: `Contagem de seguidores ${quandoDaJanela(j, days, now).quando} · ainda cedo para afirmar.`,
    };
  }
  if (a <= b || b <= 0) return null;
  return { withPost: a, withoutPost: b, ratio: a / b, extra: a - b, cedo: null };
}

const avgOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Novos seguidores dos dias com leitura, separados em dia com post e sem post. `lidos`:
 * quantos dias do período têm leitura, com post e sem (o ganho do dia pode faltar por não
 * haver leitura na véspera).
 */
function liftSamples(points: FollowerPoint[], posts: ZernioPost[], days: number, now: Date) {
  const byDay = gainedByDay(points, days, now);
  const postDays = new Set(posts.filter((p) => p.date).map((p) => localDay(p.date as string)));
  const withPost: number[] = [];
  const without: number[] = [];
  for (const [day, value] of byDay) (postDays.has(day) ? withPost : without).push(value);
  const lidos = { withPost: 0, without: 0 };
  const porDia = leiturasPorDia(upToToday(points, now));
  for (let i = days - 1; i >= 0; i--) {
    const key = isoDate(daysAgo(i, now));
    if (porDia.has(key)) lidos[postDays.has(key) ? "withPost" : "without"]++;
  }
  return { withPost, without, lidos };
}

// ── Alcance contra a base ───────────────────────────────────────────────────

export function reachMultiple(
  daily: DailyPoint[],
  followers: number | null,
  days: number,
  now = new Date(),
) {
  const reach = periodDelta(daily, "reach", days, now);
  if (reach.current === null || !followers) return null;
  return { reach: reach.current, multiple: reach.current / followers, delta: reach.delta };
}

// ── Engajamento contra o mercado ────────────────────────────────────────────

/**
 * Por seguidor, conta pequena sempre "engaja mais": 1 curtida em 34 seguidores
 * é 2,9%; 140 em 978 mil é 0,014%. Só compara por seguidor com concorrente de
 * no máximo 10× o seu tamanho (para cima ou para baixo).
 */
export const COMPARABLE_SIZE = 10;

/** Os concorrentes são lidos no Instagram: do seu lado, só posts do Instagram (sem rede = mantém). */
export const isInstagramPost = (p: ZernioPost): boolean =>
  !p.platform || p.platform === "instagram";

/**
 * Curtidas + comentários: o que o Zernio e a leitura do concorrente sempre
 * trazem. Visualizações ficam fora: o carrossel do concorrente vem sem elas, e
 * do seu lado entra até a sua própria visualização.
 */
const interactionsOf = (likes: number | null, comments: number | null): number | null =>
  likes === null && comments === null ? null : (likes ?? 0) + (comments ?? 0);

const avg = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length;

export interface MarketCompetitor {
  handle: string;
  followers: number | null;
  /** curtidas + comentários por post */
  perPost: number;
  /** perPost ÷ seguidores; null sem seguidores */
  rate: number | null;
  perWeek: number;
  /** até 10× o seu tamanho: entra na comparação por seguidor */
  comparable: boolean;
}

export interface MarketPosition {
  /** seus seguidores (último ponto da série do Instagram) */
  followers: number;
  /** curtidas + comentários por post, a sua média */
  minePerPost: number;
  /** curtidas + comentários por seguidor, a sua média */
  mine: number;
  /** curtidas + comentários por post, média dos concorrentes */
  marketPerPost: number;
  /** por seguidor, média só dos concorrentes do seu tamanho; null sem nenhum */
  market: number | null;
  /** mine ÷ market, só quando a comparação por seguidor vale */
  ratio: number | null;
  /**
   * por que não compara por seguidor: tamanho diferente, seguidores dos
   * concorrentes não lidos ou concorrentes do seu tamanho sem interação lida
   */
  blocked: "size" | "followers" | "peers" | null;
  competitors: MarketCompetitor[];
  minePerWeek: number;
}

/**
 * O engajamento por seguidor da conta: curtidas + comentários de cada publicação
 * medida, sobre os seguidores do dia dela, na média. `posts` já vem filtrado (só as do
 * Instagram, na comparação com o mercado). null sem publicação medida, sem seguidores
 * no dia delas ou sem nenhuma interação.
 */
export function engajamentoDaConta(
  posts: ZernioPost[],
  followers: FollowerPoint[],
): { mine: number; minePerPost: number; medidas: number; comInteracao: number } | null {
  // só as medidas: post ainda sem leitura puxaria a média para zero
  const measured = posts
    .filter((p) => p.date && hasReach(p))
    .map((p) => ({
      inter: interactionsOf(p.analytics.likes, p.analytics.comments),
      base: followersAt(followers, localDay(p.date as string)),
    }))
    .filter((m): m is { inter: number; base: number | null } => m.inter !== null);
  if (!measured.length) return null;
  const minePerPost = avg(measured.map((m) => m.inter));
  const rates = measured.filter((m) => (m.base ?? 0) > 0).map((m) => m.inter / (m.base as number));
  if (!rates.length) return null;
  const mine = avg(rates);
  if (mine <= 0) return null;
  return {
    mine,
    minePerPost,
    medidas: measured.length,
    comInteracao: measured.filter((m) => m.inter > 0).length,
  };
}

export function marketPosition(
  posts: ZernioPost[],
  followers: FollowerPoint[],
  market: MarketInput | null,
  days: number,
): MarketPosition | null {
  if (!market?.summary) return null;
  const size = followers.at(-1)?.followers ?? 0;
  if (size <= 0) return null;
  const instagram = posts.filter(isInstagramPost);
  const proprio = engajamentoDaConta(instagram, followers);
  if (!proprio) return null;
  const { mine, minePerPost } = proprio;

  const competitors: MarketCompetitor[] = market.summary.competitors
    .map((c) => {
      const own = market.posts.filter((p) => p.competitor_id === c.id);
      const inter = own
        .map((p) => interactionsOf(p.likes, p.comments))
        .filter((v): v is number => v !== null);
      if (!inter.length) return null;
      const perPost = avg(inter);
      const f = c.followers ?? 0;
      return {
        handle: c.handle,
        followers: c.followers,
        perPost,
        rate: f > 0 ? perPost / f : null,
        perWeek: own.length / observedWeeks(own, market.days),
        comparable: f > 0 && Math.max(f, size) / Math.min(f, size) <= COMPARABLE_SIZE,
      };
    })
    .filter((c): c is MarketCompetitor => c !== null);
  if (!competitors.length) return null;

  const peers = competitors.filter((c) => c.comparable && c.rate !== null);
  const marketRate = peers.length ? avg(peers.map((c) => c.rate as number)) : null;
  const blocked: MarketPosition["blocked"] = !competitors.some((c) => (c.followers ?? 0) > 0)
    ? "followers"
    : !peers.length
      ? "size"
      : marketRate === null || marketRate <= 0
        ? "peers"
        : null;
  return {
    followers: size,
    minePerPost,
    mine,
    marketPerPost: avg(competitors.map((c) => c.perPost)),
    market: marketRate,
    ratio: !blocked && marketRate !== null && marketRate > 0 ? mine / marketRate : null,
    blocked,
    competitors,
    minePerWeek: instagram.length / Math.max(days / 7, 1),
  };
}

/** "34" · "978 mil" */
const fmtFollowers = (n: number) => formatNumber(n);

/** Faixa de tamanho que entra na comparação por seguidor: "de 4 a 340". */
export function comparableRange(followers: number): { lo: number; hi: number } {
  return {
    lo: Math.max(1, Math.ceil(followers / COMPARABLE_SIZE)),
    hi: followers * COMPARABLE_SIZE,
  };
}

/** Por que o card não compara por seguidor (frase inteira). */
/** `withRange`: termina com a faixa que compara (o card que já tem "Próximo:" passa false). */
export function marketBlockReason(mk: MarketPosition, withRange = true): string {
  if (mk.blocked === "followers") {
    return "A comparação por seguidor aparece quando os seguidores dos concorrentes forem lidos.";
  }
  if (mk.blocked === "peers") {
    return "Os concorrentes do seu tamanho ainda não têm curtidas nem comentários lidos.";
  }
  const { lo, hi } = comparableRange(mk.followers);
  const who =
    mk.competitors.length === 1 && mk.competitors[0].followers
      ? `@${mk.competitors[0].handle} tem ${fmtFollowers(mk.competitors[0].followers)} seguidores e você, ${fmtFollowers(mk.followers)}`
      : `nenhum concorrente tem tamanho parecido com o seu (${fmtFollowers(mk.followers)} seguidores)`;
  const range = withRange
    ? ` Compare com um concorrente de ${fmtFollowers(lo)} a ${fmtFollowers(hi)} seguidores.`
    : "";
  return `Por seguidor, conta pequena sempre parece engajar mais: ${who}.${range}`;
}

/** O mesmo motivo, curto, para o detalhe do número no topo. */
export function marketBlockShort(mk: MarketPosition): string {
  return mk.blocked === "followers"
    ? "seguidores dos concorrentes ainda não lidos"
    : mk.blocked === "peers"
      ? "concorrentes do seu tamanho sem curtidas lidas"
      : "sem concorrente do seu tamanho para comparar";
}

// ── Perfil do LinkedIn inteiro: o diário tem histórico, os seguidores não ───
//
// O diário do perfil (impressões e interações por dia) cobre o período inteiro; a
// contagem de seguidores só existe desde a primeira leitura do app (o LinkedIn não
// informa o histórico). Cada card diz o que falta só no que depende dos seguidores.

/** "16 de nov" de "2026-11-16". */
export const diaEMes = (key: string) =>
  new Date(`${key}T12:00:00`)
    .toLocaleDateString("pt-BR", { day: "numeric", month: "short" })
    .replace(".", "");

/** Nenhuma interação no período (o mesmo texto do funil de sempre). */
const semInteracoes = (period: string) =>
  `Nenhuma curtida, comentário, salvamento ou compartilhamento medido ${period}.`;

/** O card de impressões por dia sem número nenhum no período. */
export const semImpressoesNoPerfil = (days: number) =>
  `Nenhuma impressão medida no perfil ${periodPhrase(days)}.`;

export interface SeriePorDia {
  /** dias do período, do mais antigo para hoje (YYYY-MM-DD) */
  datas: string[];
  /** número do dia; null = o dia não veio na resposta (lacuna, nunca 0 inventado) */
  serie: Array<number | null>;
  /** curtidas + comentários + compartilhamentos + salvamentos do dia (o que vier) */
  interacoes: Array<number | null>;
  total: number;
  /** dias com número */
  diasComNumero: number;
  /** média por dia com número (lacuna não entra como zero) */
  media: number;
  /** o dia de maior número; null no empate (nenhum dia se destaca para o rótulo) */
  maior: { indice: number; valor: number } | null;
  /** o maior dia é um pico claro: único e ao menos 2× a média dos outros dias com número */
  picoClaro: boolean;
  titulo: string;
  /** null quando o título e o KPI ao lado já dizem tudo */
  sub: string | null;
}

/** As impressões por dia do perfil do LinkedIn (o mesmo formato da série genérica). */
export type ImpressoesPorDia = SeriePorDia;

/** O que a série conta, nas frases do card. */
export interface UnidadeDaSerie {
  /** "impressão", "conta alcançada", "visualização" */
  um: string;
  /** "impressões", "contas alcançadas", "visualizações" */
  varios: string;
  /** a rede que informa ("LinkedIn"): "nos 20 dias que o LinkedIn informou" */
  rede: string;
}

export const UNIDADE_IMPRESSOES: UnidadeDaSerie = {
  um: "impressão",
  varios: "impressões",
  rede: "LinkedIn",
};
export const UNIDADE_ALCANCE_INSTAGRAM: UnidadeDaSerie = {
  um: "conta alcançada",
  varios: "contas alcançadas",
  rede: "Instagram",
};
export const UNIDADE_VISUALIZACOES_TIKTOK: UnidadeDaSerie = {
  um: "visualização",
  varios: "visualizações",
  rede: "TikTok",
};

/** "1 impressão" · "1.234 contas alcançadas" */
export const rotuloDaUnidade = (n: number, u: UnidadeDaSerie) =>
  `${formatNumber(n, "full")} ${n === 1 ? u.um : u.varios}`;

/** Média por dia: inteira a partir de 10, com uma casa abaixo disso. */
const fmtMedia = (v: number) => (v >= 10 ? formatNumber(Math.round(v), "full") : fmt1(v));

/**
 * Um número por dia nos últimos `days` dias (hoje incluso). Dia sem número fica null;
 * 0 só quando a rede disse 0. null sem número positivo no período (o card espera, sem
 * gráfico zerado). O título nunca repete o total que o KPI mostra ao lado
 * (`totalNoKpi`): sem pico claro, a média por dia.
 */
export function seriePorDia(
  pontos: Array<{ date: string; value: number | null }>,
  days: number,
  unidade: UnidadeDaSerie,
  now = new Date(),
  totalNoKpi = false,
  interacoesPorData: Map<string, number | null> = new Map(),
): SeriePorDia | null {
  const porDia = new Map<string, number | null>();
  for (const p of pontos) porDia.set(p.date, p.value);
  const datas = Array.from({ length: days }, (_, k) => isoDate(daysAgo(days - 1 - k, now)));
  const serie = datas.map((key) => porDia.get(key) ?? null);
  const interacoes = datas.map((key) => interacoesPorData.get(key) ?? null);
  const valores = serie.flatMap((v, i) => (v === null ? [] : [{ i, v }]));
  const total = valores.reduce((a, x) => a + x.v, 0);
  if (!valores.length || total <= 0) return null;
  const media = total / valores.length;
  const max = Math.max(...valores.map((x) => x.v));
  const topo = valores.filter((x) => x.v === max);
  const indice = topo[0].i;
  const outros = valores.filter((x) => x.i !== indice);
  const mediaOutros = outros.length ? outros.reduce((a, x) => a + x.v, 0) / outros.length : 0;
  const picoClaro = valores.length >= 3 && topo.length === 1 && max >= 2 * mediaOutros;
  const rotulo = (n: number) => rotuloDaUnidade(n, unidade);
  // lacuna: a média é dos dias que vieram (o dia que não veio não vira zero)
  const lacuna = valores.length < days;
  const nosDias = lacuna ? ` nos ${valores.length} dias que o ${unidade.rede} informou` : "";
  const mediaLabel = `${fmtMedia(media)} ${media === 1 ? unidade.um : unidade.varios}`;
  let titulo: string;
  let sub: string | null;
  if (valores.length === 1) {
    // um dia só: o número dele, sem média inventada
    titulo = `${rotulo(max)} em ${diaEMes(datas[indice])}.`;
    sub = `O ${unidade.rede} informou só esse dia.`;
  } else if (picoClaro) {
    titulo = `Seu melhor dia foi ${diaEMes(datas[indice])}, com ${rotulo(max)}.`;
    sub = totalNoKpi
      ? `Média de ${fmtMedia(media)} por dia${nosDias}.`
      : `${rotulo(total)} em ${days} dias: média de ${fmtMedia(media)} por dia${nosDias}.`;
  } else {
    titulo = `Média de ${mediaLabel} por dia${lacuna ? nosDias : ` ${periodPhrase(days)}`}.`;
    sub = totalNoKpi ? null : `${rotulo(total)} ${periodPhrase(days)}.`;
  }
  return {
    datas,
    serie,
    interacoes,
    total,
    diasComNumero: valores.length,
    media,
    maior: topo.length === 1 ? { indice, valor: max } : null,
    picoClaro,
    titulo,
    sub,
  };
}

/**
 * Impressões por dia do perfil inteiro do LinkedIn (seriePorDia), com as interações do
 * dia na dica do gráfico.
 */
export function impressoesPorDia(
  daily: DailyPoint[],
  days: number,
  now = new Date(),
  totalNoKpi = false,
): ImpressoesPorDia | null {
  return seriePorDia(
    daily.map((d) => ({ date: d.date, value: d.impressions })),
    days,
    UNIDADE_IMPRESSOES,
    now,
    totalNoKpi,
    new Map(daily.map((d) => [d.date, interacoesDoDia(d)])),
  );
}

/**
 * O próximo passo dos cards do diário sem público no período (KPI, Impressões e Funil
 * diriam a mesma frase): um card só leva. `publicar`: publicar é o passo (o botão
 * "Criar uma publicação", se nenhum outro card da tela já o leva).
 */
export function proximoSemPublico(
  posts: ZernioPost[],
  now = new Date(),
): { texto: string; publicar: boolean } {
  return publicacoesSemAlcance(posts, now).recentes > 0
    ? { texto: "Volte aqui em até 2 dias: a rede leva esse tempo para contar.", publicar: false }
    : { texto: "Publique e volte aqui em até 2 dias.", publicar: true };
}

// ── Funil: público → interação → seguidor (toda rede) ───────────────────────
//
// Público (alcance, ou impressões no perfil do LinkedIn inteiro) e interações vêm do
// diário do período e aparecem já. A etapa dos seguidores novos depende da contagem de
// seguidores, que é esparsa (o app lê com ele aberto): ela usa a janela real da
// contagem (janelaDaContagem) dos dois lados, seguidores ganhos e interações. Nunca
// interações de 30 dias contra seguidores de 3, nem o ganho de 45 dias numa janela de 30.
// Aparece com 2 leituras na janela; sem base para afirmar (baseParaAfirmar), com o número
// e "ainda cedo para afirmar".

/** O que o diário mede como público: alcance, ou impressões (perfil do LinkedIn inteiro). */
export type PublicoDoFunil = "alcance" | "impressoes";

/** "1 seguidor novo" · "18 seguidores novos" */
const seguidoresNovos = (n: number) =>
  n === 1 ? "1 seguidor novo" : `${formatNumber(n, "full")} seguidores novos`;
/** "1 interação" · "120 interações" */
const interacoesLabel = (n: number) =>
  `${formatNumber(n, "full")} ${n === 1 ? "interação" : "interações"}`;

const AINDA_CEDO = "ainda cedo para afirmar a conversão";

/** A terceira etapa do funil: seguidores novos, ou o que falta para ela. */
export type SeguidoresDoFunil =
  | {
      /** base para afirmar (baseParaAfirmar): a conversão é conclusão */
      estado: "pronta" | "cedo";
      /** seguidores ganhos na janela (o ganho da leitura, ou o saldo) */
      seguidores: number;
      /** interações e público da MESMA janela dos seguidores */
      interacoes: number;
      publico: number;
      /** a cada 100 interações da janela, quantos seguem */
      por100: number;
      /** a janela começa depois do período (contagem recente ou parada): "23/11"; senão null */
      desde: string | null;
      /** a última leitura de seguidores é anterior a ontem: "05/12"; senão null */
      ate: string | null;
      /** a janela em palavras: "desde 23/11", "entre 05/11 e 20/11", "nos últimos 30 dias" */
      quando: string;
      /** a janela é o período inteiro: a 3ª barra pode ficar ao lado das outras duas */
      periodoInteiro: boolean;
      /** perfil do LinkedIn com dia sem linha no diário da janela: os dias informados */
      diasInformados: number | null;
    }
  | { estado: "espera"; texto: string };

export interface Funil {
  /** público (alcance ou impressões) e interações do período do diário */
  publico: number;
  interacoes: number;
  /** fração do público que virou interação */
  taxa: number;
  seguidores: SeguidoresDoFunil;
}

/**
 * Funil de qualquer rede. Sem público ou sem interações no período: o motivo, sem
 * funil (`falta` diz qual). Com os dois, as duas primeiras etapas já; a dos seguidores
 * diz o que tem.
 */
export function funil(
  daily: DailyPoint[],
  followers: FollowerPoint[],
  days: number,
  now = new Date(),
  publico: PublicoDoFunil = "alcance",
):
  | { funil: Funil; motivo: null; falta: null }
  | { funil: null; motivo: string; falta: "publico" | "interacoes" } {
  const period = periodPhrase(days);
  const campo = publico === "impressoes" ? "impressions" : "reach";
  const total = periodDelta(daily, campo, days, now).current ?? 0;
  if (total <= 0) {
    return {
      funil: null,
      motivo:
        publico === "impressoes"
          ? `Nenhuma impressão medida ${period}.`
          : `Nenhum alcance medido ${period}.`,
      falta: "publico",
    };
  }
  const interacoes = periodDelta(daily, "interactions", days, now).current ?? 0;
  if (interacoes <= 0) return { funil: null, motivo: semInteracoes(period), falta: "interacoes" };
  return {
    funil: {
      publico: total,
      interacoes,
      taxa: interacoes / total,
      seguidores: seguidoresDoFunil(daily, followers, days, now, campo),
    },
    motivo: null,
    falta: null,
  };
}

function seguidoresDoFunil(
  daily: DailyPoint[],
  raw: FollowerPoint[],
  days: number,
  now: Date,
  campo: "reach" | "impressions",
): SeguidoresDoFunil {
  // a agenda é a mesma do card de crescimento (o começo da contagem, se o app sabe)
  const agenda = growthSchedule(raw, days, now);
  if (!agenda) {
    return {
      estado: "espera",
      texto: `Seguidores novos: ${minuscula(SEM_LEITURA_DOS_SEGUIDORES)}`,
    };
  }
  const points = upToToday(raw, now);
  const j = janelaDaContagem(points, days, now);
  if (!j) {
    return {
      estado: "espera",
      texto: `Seguidores novos: ${minuscula(semContagemNoPeriodo(agenda, days))}`,
    };
  }
  // 2 leituras na janela: a do começo e uma depois dela
  if (j.leituras < 2) {
    return {
      estado: "espera",
      texto: `Seguidores novos: aparece na próxima contagem.${agenda.comecou ? ` ${contagemComecou(agenda.comecou)}.` : ""}`,
    };
  }
  const { desde, ate, quando } = quandoDaJanela(j, days, now);
  const naJanela = desde !== null || ate !== null;
  // quem entrou, com uma leitura por dia e o ganho em todas; senão o saldo entre as pontas
  // (a mesma regra do crescimento: movimentosDaJanela)
  const moves = movimentosDaJanela(points, j);
  const hasMoves = moves !== null;
  const seguidores = moves ? moves.gained : j.fim.followers - j.inicio.followers;
  // o diário dos mesmos dias do ganho: depois da leitura do começo até a do fim (a
  // tolerância de 1 dia da janela só decide a frase, não os dias somados)
  const janela = daily.filter((d) => d.date > j.inicio.date && d.date <= j.fim.date);
  const interacoes = janela.reduce((a, d) => a + (interacoesDoDia(d) ?? 0), 0);
  const publico = janela.reduce((a, d) => a + (d[campo] ?? 0), 0);
  const cedo = !baseParaAfirmar(j, days);
  if (interacoes <= 0) {
    return { estado: "espera", texto: `Seguidores novos: nenhuma interação medida ${quando}.` };
  }
  if (seguidores <= 0) {
    if (cedo) {
      const fato = hasMoves ? "Nenhum seguidor novo" : "O saldo de seguidores não cresceu";
      return { estado: "espera", texto: `${fato} ${quando} · ${AINDA_CEDO}.` };
    }
    const onde = naJanela ? quando : "no período";
    return {
      estado: "espera",
      texto: hasMoves
        ? `Sem seguidores novos ${onde}, não há conversão para medir. Peça para seguir no fim do post.`
        : `Seu saldo de seguidores não cresceu ${onde}; a conversão aparece quando ele crescer.`,
    };
  }
  // o diário do perfil do LinkedIn é por dia: dia sem linha é lacuna, não zero (nas outras
  // redes o diário soma no dia da publicação, e dia sem linha é dia sem post)
  const diasDaJanela = diasEntre(j.inicio.date, j.fim.date);
  const informados = new Set(janela.map((d) => d.date)).size;
  return {
    estado: cedo ? "cedo" : "pronta",
    seguidores,
    interacoes,
    publico,
    por100: (seguidores / interacoes) * 100,
    desde,
    ate,
    quando,
    periodoInteiro: !naJanela,
    diasInformados: campo === "impressions" && informados < diasDaJanela ? informados : null,
  };
}

/** "13,6%" · abaixo de 0,01%, "menos de 0,01%" (o "0%" escondia quem seguiu). */
const fmtSeguiram = (fraction: number) =>
  fraction > 0 && fraction < 0.0001 ? "menos de 0,01%" : fmtPct1(fraction);

export interface TextoDoFunil {
  titulo: string;
  sub: string;
  /**
   * linha sob as barras, no lugar da 3ª: o fato dos seguidores e a janela (com "ainda
   * cedo" se for o caso), ou o que falta na etapa
   */
  nota: string | null;
  /** pé do card: a base da conclusão, quando a 3ª barra está lá */
  pe: string | null;
  /**
   * a 3ª barra: fração do público que seguiu. Só com a conversão pronta e a janela do
   * período inteiro (ao lado das barras do período), nunca acima de 100%.
   */
  seguiram: { fracao: number; texto: string } | null;
}

/**
 * As frases do card do funil. "De cada 100 que interagem, N seguem" só com a conversão
 * pronta e N até 100: acima disso há quem siga sem interagir, e a frase diz o fato.
 */
export function textoDoFunil(
  f: Funil,
  days: number,
  publico: PublicoDoFunil = "alcance",
): TextoDoFunil {
  const s = f.seguidores;
  const taxa = {
    titulo:
      publico === "impressoes"
        ? `${fmtPct1(f.taxa)} das impressões viraram interação.`
        : `${fmtPct1(f.taxa)} do alcance virou interação.`,
    sub: `Curtidas, comentários, compartilhamentos e salvamentos ${periodPhrase(days)}.`,
  };
  if (s.estado === "espera") return { ...taxa, nota: s.texto, pe: null, seguiram: null };
  if (s.estado === "cedo") {
    return {
      ...taxa,
      nota: `${seguidoresNovos(s.seguidores)} ${s.quando} · ${AINDA_CEDO}.`,
      pe: null,
      seguiram: null,
    };
  }
  if (s.por100 > 100) {
    // o título já diz o fato e a janela: sem barra e sem linha repetida
    return {
      titulo: `${seguidoresNovos(s.seguidores)} e ${interacoesLabel(s.interacoes)} ${s.quando}.`,
      sub: "Mais gente seguiu do que interagiu: há quem siga sem interagir.",
      nota: null,
      pe: null,
      seguiram: null,
    };
  }
  const lacuna =
    s.diasInformados !== null
      ? ` (interações nos ${s.diasInformados} dias que a rede informou)`
      : "";
  const base = `${seguidoresNovos(s.seguidores)} de ${interacoesLabel(s.interacoes)} ${s.quando}${lacuna}.`;
  const fracao = s.publico > 0 ? s.seguidores / s.publico : null;
  const barra = s.periodoInteiro && fracao !== null && fracao <= 1 ? fracao : null;
  return {
    titulo: `De cada 100 que interagem, ${fmt1(s.por100)} ${s.por100 < 1.5 ? "segue" : "seguem"}.`,
    sub:
      s.por100 < 10
        ? "O conteúdo prende; falta pedir para seguir no fim do post."
        : "Quem interage vira seguidor: o próximo passo é alcançar mais gente.",
    // a janela não é o período: o fato e a janela no lugar da barra, e o pé não repete
    nota: barra === null ? base : null,
    pe: barra === null ? null : base,
    seguiram: barra === null ? null : { fracao: barra, texto: fmtSeguiram(barra) },
  };
}

// ── Funil com os números da conta (Instagram) ──────────────────────────────
//
// O Instagram informa as contas alcançadas e as contas que interagiram no período
// (pessoas únicas, não a soma por post). As duas primeiras etapas vêm daí; a dos
// seguidores segue a janela da contagem com as interações das publicações e é dita
// numa linha própria, com a base dela, nunca como barra ao lado das contas.

/**
 * Funil da conta: contas alcançadas → contas que interagiram. null quando a conta não
 * tem alcance ou contas engajadas no período (a tela fica com o funil das publicações).
 */
export function funilDaConta(
  conta: { alcance: number | null; engajadas: number | null },
  daily: DailyPoint[],
  followers: FollowerPoint[],
  days: number,
  now = new Date(),
): Funil | null {
  const alcance = conta.alcance ?? 0;
  const engajadas = conta.engajadas ?? 0;
  if (alcance <= 0 || engajadas <= 0) return null;
  return {
    publico: alcance,
    interacoes: engajadas,
    taxa: Math.min(engajadas / alcance, 1),
    seguidores: seguidoresDoFunil(daily, followers, days, now, "reach"),
  };
}

/** As frases do funil da conta (funilDaConta): a etapa dos seguidores vira uma linha. */
export function textoDoFunilDaConta(f: Funil, days: number): TextoDoFunil {
  const s = f.seguidores;
  const titulo = `${fmtPct1(f.taxa)} das contas alcançadas interagiram.`;
  const sub = `Contas que curtiram, comentaram, salvaram ou compartilharam, segundo o Instagram, ${periodPhrase(days)}.`;
  let nota: string;
  if (s.estado === "espera") {
    nota = s.texto;
  } else if (s.estado === "cedo") {
    nota = `${seguidoresNovos(s.seguidores)} ${s.quando} · ${AINDA_CEDO}.`;
  } else if (s.por100 > 100) {
    nota = `${seguidoresNovos(s.seguidores)} e ${interacoesLabel(s.interacoes)} nas publicações ${s.quando}: há quem siga sem interagir.`;
  } else {
    nota = `${seguidoresNovos(s.seguidores)} ${s.quando}: de cada 100 interações nas publicações, ${fmt1(s.por100)} ${s.por100 < 1.5 ? "virou seguidor" : "viraram seguidor"}.`;
  }
  return { titulo, sub, nota, pe: null, seguiram: null };
}

/**
 * Crescimento no perfil do LinkedIn sem base: a rede não informa o histórico de
 * seguidores, a contagem começa na primeira leitura do app. Dito uma vez, sem culpar a
 * pessoa, com as mesmas datas do KPI (growthSchedule).
 */
export function growthSemHistorico(
  points: FollowerPoint[],
  days: number,
  now = new Date(),
): string {
  const inicio = "O LinkedIn não informa o histórico de seguidores";
  const s = growthSchedule(points, days, now);
  if (!s) return `${inicio}: os seguidores aparecem na próxima contagem, com o app aberto.`;
  if (!s.noPeriodo) {
    return `${inicio}. ${semContagemNoPeriodo(s, days)} O gráfico aparece na próxima, com o app aberto.`;
  }
  const quando = maiuscula(variationWhen(s.variacaoEm));
  return s.comecou
    ? `${inicio}: ${contagemComecou(s.comecou, true)}. ${quando}.`
    : `${inicio}. ${quando}.`;
}

// ── Formato ─────────────────────────────────────────────────────────────────

export const FORMAT_NAMES: Record<MediaType, string> = {
  video: "Vídeo",
  carousel: "Carrossel",
  image: "Post",
  text: "Texto",
  document: "Documento",
  gif: "GIF",
  unknown: "Outro",
};

export interface FormatRow {
  type: MediaType;
  name: string;
  posts: number;
  avgReach: number;
  /** salvamentos por mil pessoas alcançadas */
  savesPer1k: number | null;
}

export interface Formats {
  rows: FormatRow[];
  /** quantas vezes o 1º alcança o 2º; null com um formato só (nada a comparar) */
  reachRatio: number | null;
  mostSaved: { name: string; ratio: number } | null;
}

export function formats(posts: ZernioPost[]): Formats | null {
  const groups = new Map<MediaType, ZernioPost[]>();
  for (const p of posts) {
    if (p.mediaType === "unknown" || !hasReach(p)) continue;
    groups.set(p.mediaType, [...(groups.get(p.mediaType) ?? []), p]);
  }
  const rows: FormatRow[] = [...groups].map(([type, list]) => {
    const reach = list.reduce((a, p) => a + (p.analytics.reach ?? 0), 0);
    const saves = list.reduce((a, p) => a + (p.analytics.saves ?? 0), 0);
    const hasSaves = list.some((p) => p.analytics.saves !== null);
    return {
      type,
      name: FORMAT_NAMES[type],
      posts: list.length,
      avgReach: reach / list.length,
      savesPer1k: hasSaves && reach > 0 ? (saves / reach) * 1000 : null,
    };
  });
  rows.sort((a, b) => b.avgReach - a.avgReach);
  if (!rows.length) return null;
  const bySaves = rows
    .filter((r) => r.savesPer1k !== null)
    .sort((a, b) => (b.savesPer1k ?? 0) - (a.savesPer1k ?? 0));
  const mostSaved =
    bySaves.length >= 2 && bySaves[0].type !== rows[0].type && (bySaves[1].savesPer1k ?? 0) > 0
      ? {
          name: bySaves[0].name,
          ratio: (bySaves[0].savesPer1k ?? 0) / (bySaves[1].savesPer1k ?? 1),
        }
      : null;
  const reachRatio =
    rows.length >= 2 && rows[1].avgReach > 0 ? rows[0].avgReach / rows[1].avgReach : null;
  return { rows, reachRatio, mostSaved };
}

// ── Horário ─────────────────────────────────────────────────────────────────

export const DAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const DAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
/** Linhas do mapa começam na segunda. */
export const HEAT_DAYS = [1, 2, 3, 4, 5, 6, 0];
export const HEAT_BLOCKS = 8; // faixas de 3h

export interface Timing {
  /** nível 0–5 por [linha (seg..dom)][faixa de 3h] */
  levels: number[][];
  /** faixas em que você publicou, "linha-faixa" */
  posted: Set<string>;
  best: { dayOfWeek: number; block: number };
  /** engajamento da melhor faixa ÷ média das faixas com dado; null com uma faixa só */
  ratio: number | null;
  /** quantos dos seus 2 posts de maior alcance saíram na melhor faixa */
  topPostsInBest: number;
  postsInBest: number;
}

export function timing(slots: BestTimeSlot[], posts: ZernioPost[]): Timing | null {
  const acc = new Map<string, number[]>();
  for (const s of slots) {
    if (s.hour === null || s.score === null) continue;
    const key = `${HEAT_DAYS.indexOf(s.dayOfWeek)}-${Math.floor(s.hour / 3)}`;
    acc.set(key, [...(acc.get(key) ?? []), s.score]);
  }
  if (!acc.size) return null;
  const cell = new Map([...acc].map(([k, xs]) => [k, avgOf(xs)]));
  const max = Math.max(...cell.values());
  // tudo zero: qualquer faixa seria a "melhor" por sorteio (e "engaja 1× a média")
  if (max <= 0) return null;
  const overall = avgOf([...cell.values()]);
  const levels = HEAT_DAYS.map((_, r) =>
    Array.from({ length: HEAT_BLOCKS }, (_, c) => {
      const v = cell.get(`${r}-${c}`);
      return v === undefined || max <= 0 ? 0 : Math.max(1, Math.ceil((v / max) * 5));
    }),
  );
  const [bestKey] = [...cell].sort((a, b) => b[1] - a[1])[0];
  const [row, block] = bestKey.split("-").map(Number);
  const where = (p: ZernioPost) => {
    const d = new Date(p.date as string);
    return `${HEAT_DAYS.indexOf(d.getDay())}-${Math.floor(d.getHours() / 3)}`;
  };
  const dated = posts.filter((p) => p.date);
  const posted = new Set(dated.map(where));
  const top2 = [...dated]
    .sort((a, b) => (b.analytics.reach ?? 0) - (a.analytics.reach ?? 0))
    .slice(0, 2);
  return {
    levels,
    posted,
    best: { dayOfWeek: HEAT_DAYS[row], block },
    ratio: cell.size >= 2 && overall > 0 ? max / overall : null,
    topPostsInBest: top2.filter((p) => where(p) === bestKey).length,
    postsInBest: dated.filter((p) => where(p) === bestKey).length,
  };
}

export const blockLabel = (block: number) => `${block * 3}h e ${block * 3 + 3}h`;

// ── Qualidade das interações ────────────────────────────────────────────────

export interface Quality {
  rows: Array<{ key: "likes" | "saves" | "shares" | "comments"; name: string; share: number }>;
  /** fração das interações que são salvar ou compartilhar */
  keepShare: number;
}

export function quality(daily: DailyPoint[], days: number, now = new Date()): Quality | null {
  const parts = {
    likes: periodDelta(daily, "likes", days, now).current,
    saves: periodDelta(daily, "saves", days, now).current,
    shares: periodDelta(daily, "shares", days, now).current,
    comments: periodDelta(daily, "comments", days, now).current,
  };
  const total = Object.values(parts).reduce<number>((a, v) => a + (v ?? 0), 0);
  if (total <= 0 || parts.saves === null || parts.shares === null) return null;
  const names = {
    likes: "Curtidas",
    saves: "Salvamentos",
    shares: "Compartilh.",
    comments: "Comentários",
  };
  const rows = (Object.keys(parts) as Array<keyof typeof parts>)
    .map((key) => ({ key, name: names[key], share: (parts[key] ?? 0) / total }))
    .sort((a, b) => b.share - a.share);
  return { rows, keepShare: ((parts.saves ?? 0) + (parts.shares ?? 0)) / total };
}

// ── Melhor publicação ───────────────────────────────────────────────────────

export interface BestPostInsight {
  post: ZernioPost;
  /** alcance ÷ a média das outras publicações medidas; null com uma publicação só */
  ratio: number | null;
  reach: number;
  followersThatDay: number | null;
  when: string;
}

export function bestPostInsight(
  posts: ZernioPost[],
  points: FollowerPoint[],
  now = new Date(),
): BestPostInsight | null {
  const withReach = posts.filter((p) => p.date && hasReach(p));
  if (!withReach.length) return null;
  const best = [...withReach].sort(
    (a, b) => (b.analytics.reach ?? 0) - (a.analytics.reach ?? 0),
  )[0];
  const others = withReach.filter((p) => p !== best);
  const avg = others.length
    ? others.reduce((a, p) => a + (p.analytics.reach ?? 0), 0) / others.length
    : 0;
  const date = new Date(best.date as string);
  const day = localDay(best.date as string);
  const gained = gainedByDay(points, 400, now).get(day) ?? null;
  return {
    post: best,
    ratio: avg > 0 ? (best.analytics.reach ?? 0) / avg : null,
    reach: best.analytics.reach ?? 0,
    followersThatDay: gained,
    when: `${date.toLocaleDateString("pt-BR", { day: "numeric", month: "short" }).replace(".", "")} · ${DAY_NAMES[date.getDay()]} · ${date.getHours()}h`,
  };
}

// ── Constância ──────────────────────────────────────────────────────────────

export interface Consistency {
  /**
   * semanas do período, da mais antiga para a de agora (janelas de 7 dias que terminam
   * hoje). `start`: o 1º dia da semana, ou o dia da 1ª contagem quando a semana não tem
   * contagem desde o começo (`parcial`).
   */
  weeks: Array<{ start: string; net: number; posts: number; parcial: boolean }>;
  /** o dia (YYYY-MM-DD) desde o qual as semanas contam */
  desde: string;
  /** quantas vezes as semanas com 2+ posts cresceram mais que as de 0–1 (2+ semanas) */
  ratio: number | null;
}

/**
 * Os seguidores líquidos de cada semana do período, desde a primeira contagem, a semana
 * de agora inclusive. Cada semana vai da leitura no começo dela (P1: a do dia ou a da
 * véspera), ou da primeira leitura dentro dela, até a última leitura dentro dela: com
 * duas leituras, a semana entra, mesmo pela metade (`parcial`). Semana sem duas leituras
 * fica de fora: uma leitura velha não vira semana de "0 seguidores".
 */
export function consistency(
  raw: FollowerPoint[],
  posts: ZernioPost[],
  days: number,
  now = new Date(),
): Consistency | null {
  const count = Math.max(1, Math.floor(days / 7));
  const points = upToToday(raw, now);
  const weeks: Consistency["weeks"] = [];
  for (let w = count - 1; w >= 0; w--) {
    const endKey = isoDate(daysAgo(w * 7, now));
    const startKey = isoDate(daysAgo(w * 7 + 7, now));
    const dentro = points.filter((p) => p.date > startKey && p.date <= endKey);
    const ancorada = leituraAncorada(points, startKey);
    const begin = ancorada ?? dentro[0] ?? null;
    const end = dentro.at(-1) ?? null;
    if (!begin || !end || begin.date >= end.date) continue;
    const n = posts.filter(
      (p) => p.date && localDay(p.date) > startKey && localDay(p.date) <= endKey,
    ).length;
    weeks.push({
      start: ancorada ? somaDias(startKey, 1) : begin.date,
      net: end.followers - begin.followers,
      posts: n,
      parcial: !ancorada || end.date < somaDias(endKey, -1),
    });
  }
  if (!weeks.length) return null;
  const hi = weeks.filter((w) => w.posts >= 2);
  const lo = weeks.filter((w) => w.posts <= 1);
  const avg = (xs: typeof weeks) => xs.reduce((a, w) => a + w.net, 0) / xs.length;
  const ratio =
    hi.length && lo.length && avg(lo) > 0 && avg(hi) > avg(lo) ? avg(hi) / avg(lo) : null;
  return { weeks, desde: weeks[0].start, ratio };
}

// ── O que falta, de verdade ─────────────────────────────────────────────────

export interface PendingReasons {
  post: string;
  formato: string;
  melhor: string;
  constancia: string;
  qualidade: string;
  volume: string;
  engajamento: string;
  horario: string;
  /**
   * O card por publicação vazio que leva o "Criar uma publicação" (um só): o melhor
   * post, quando não há publicação medida nem recente esperando a rede contar. null:
   * publicar não é o próximo passo.
   */
  publicar: "melhor" | null;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "nos últimos 30 dias" · "no último ano" (como o seletor de período). */
export const periodPhrase = (days: number) =>
  days >= 365 ? "no último ano" : `nos últimos ${days} dias`;

/** Instagram leva até 48 h para contar o alcance de um post novo. */
export const REACH_DELAY_HOURS = 48;

/**
 * Publicações ainda sem alcance: as recentes esperam a rede contar; as de mais de 48 h
 * não vão "contar em 2 dias" (a rede pode não medir aquele formato). `texto` null
 * quando toda publicação tem alcance.
 */
export function publicacoesSemAlcance(
  posts: ZernioPost[],
  now = new Date(),
): { texto: string | null; recentes: number } {
  const unreached = posts.filter((p) => !hasReach(p));
  const limit = now.getTime() - REACH_DELAY_HOURS * 3_600_000;
  const recentes = unreached.filter((p) => p.date && new Date(p.date).getTime() >= limit).length;
  const antigas = unreached.length - recentes;
  const parts: string[] = [];
  if (recentes > 0) {
    parts.push(
      `${plural(recentes, "publicação recente ainda não tem", "publicações recentes ainda não têm")} alcance; a rede leva até 2 dias para contar.`,
    );
  }
  if (antigas > 0) {
    parts.push(
      `${plural(antigas, "publicação segue", "publicações seguem")} sem alcance depois de 2 dias; a rede pode não medir esse tipo de publicação.`,
    );
  }
  return { texto: parts.length ? parts.join(" ") : null, recentes };
}

/**
 * Por que cada card ainda não conclui: o motivo real daquele card, pelo dado que ele
 * usa (nunca uma trava comum a todos). Quando falta contagem de seguidores que não
 * existe no passado, o motivo diz a data em que ela começou (growthSchedule, a mesma
 * do card de crescimento). Cada frase segue a mesma condição que deixou o card vazio.
 * O funil diz o motivo dele em funil().
 */
export function pendingReasons(input: {
  days: number;
  daily: DailyPoint[];
  posts: ZernioPost[];
  followers: FollowerPoint[];
  bestTime: BestTimeSlot[];
  market: MarketInput | null;
  /** seguidores só das contas do Instagram (a base do mercado); senão, followers */
  marketFollowers?: FollowerPoint[];
  /**
   * dias que o diário cobre (o perfil do LinkedIn é lido nos 90 mais recentes, também no
   * "1 ano"); senão, days
   */
  diasDoDiario?: number;
  /** a rede não informa alcance (Bluesky, Reddit): os cards por publicação dizem isso */
  redeSemAlcance?: boolean;
  now?: Date;
}): PendingReasons {
  const { days, daily, posts, followers, bestTime, market } = input;
  const now = input.now ?? new Date();
  const diasDoDiario = input.diasDoDiario ?? days;
  const interactions = periodDelta(daily, "interactions", diasDoDiario, now).current ?? 0;
  const measured = posts.filter(hasReach);
  const noFollowers = SEM_LEITURA_DOS_SEGUIDORES;
  const noInteractions = semInteracoes(periodPhrase(diasDoDiario));
  const nenhumaMedida = "Nenhuma publicação com alcance medido";

  // a contagem de seguidores começou dentro do período: o começo dele não tem contagem
  // (a rede não informa o histórico), e o motivo diz desde quando há. Se ela começou
  // antes da busca, o app não sabe a data e não diz nenhuma (growthSchedule).
  const agenda = growthSchedule(followers, days, now);
  const comecouNoPeriodo = agenda?.comecou ?? null;
  const desde = comecouNoPeriodo ? ` desde ${comecouNoPeriodo}` : "";
  const contagem = comecouNoPeriodo ? ` ${contagemComecou(comecouNoPeriodo)}.` : "";

  // ganho de cada dia (liftSamples): "sem seguidores novos" só quando todos são 0
  const lift = liftSamples(followers, posts, days, now);
  const samples = [...lift.withPost, ...lift.without];
  const noNewFollowers = samples.length > 0 && samples.every((v) => v <= 0);
  // os dias têm contagem, mas o ganho do dia pede a leitura da véspera (P1): leituras em
  // dias alternados não dão amostra, e "precisa de publicações" seria falso
  const diasSeguidos =
    "Precisa de contagem de seguidores em dias seguidos: ela continua com o app aberto.";

  // publicação: o ganho de cada dia, não o saldo do período
  const post = !agenda
    ? noFollowers
    : noNewFollowers
      ? `Sem seguidores novos${desde}, não há o que comparar entre dia com post e sem post.`
      : lift.withPost.length < 2
        ? lift.lidos.withPost >= 2
          ? diasSeguidos
          : `Precisa de publicações em pelo menos 2 dias com contagem de seguidores.${contagem}`
        : lift.without.length < 5
          ? days <= 7
            ? "Escolha 30 dias para comparar dias com post e sem post."
            : lift.lidos.without >= 5
              ? diasSeguidos
              : `Faltam dias sem post com contagem de seguidores (precisa de 5, há ${lift.without.length}).${contagem}`
          : avgOf(lift.without) <= 0
            ? `Só os dias com post trouxeram seguidores: ${fmt1(avgOf(lift.withPost))} por dia, nenhum nos outros.`
            : "Dias com post não trouxeram mais seguidores que os outros.";

  // melhor post e formato vêm só das publicações medidas; a nota das publicações ainda
  // sem alcance vai num card só (o melhor post, se vazio; senão o formato)
  const semAlcance = publicacoesSemAlcance(posts, now);
  const melhorVazio = measured.length === 0;
  // rede sem alcance (Bluesky, Reddit): nenhum post vai ter, então nada de "a rede leva
  // até 2 dias" nem de "Criar uma publicação"
  const semAlcanceNaRede = "Esta rede não informa o alcance das publicações.";
  const melhor = input.redeSemAlcance
    ? semAlcanceNaRede
    : melhorVazio
      ? [`${nenhumaMedida} ${periodPhrase(days)}.`, semAlcance.texto].filter(Boolean).join(" ")
      : "As publicações ainda não têm alcance para comparar.";

  const byType = new Map<MediaType, number>();
  for (const p of measured) {
    if (p.mediaType !== "unknown") byType.set(p.mediaType, (byType.get(p.mediaType) ?? 0) + 1);
  }
  // formats() mostra o formato com 1 publicação medida: vazio só sem nenhuma, ou quando
  // a rede não diz o formato das medidas
  const formatoMotivo = melhorVazio
    ? `${nenhumaMedida} ${periodPhrase(days)}.`
    : byType.size === 0
      ? "A rede não informa o formato destas publicações."
      : "Os formatos ainda não têm alcance para comparar.";
  const formato = input.redeSemAlcance
    ? semAlcanceNaRede
    : !melhorVazio && semAlcance.texto
      ? `${formatoMotivo} ${semAlcance.texto}`
      : formatoMotivo;
  // publicar é o próximo passo quando nenhuma publicação recente espera a rede contar
  const publicar: PendingReasons["publicar"] =
    !input.redeSemAlcance && melhorVazio && semAlcance.recentes === 0 ? "melhor" : null;

  // constância: as semanas com duas contagens de seguidores (consistency); vazio só sem
  // nenhuma, e o texto diz desde quando conta, sem prometer data
  const semanaCom =
    "cada semana aparece quando tiver duas contagens, e elas seguem com o app aberto.";
  const constancia = !agenda
    ? noFollowers
    : agenda.comecou
      ? `${contagemComecou(agenda.comecou)}: ${semanaCom}`
      : `Contagem de seguidores: ${semanaCom}`;

  // qualidade vem do diário (não das publicações nem dos seguidores): o motivo é o dado
  const qualidade =
    interactions <= 0
      ? noInteractions
      : "A rede não informa salvamentos e compartilhamentos desta conta.";

  // engajamento por seguidor: sem concorrentes lidos, a média da própria conta
  // (engajamentoDaConta, com as publicações da conta em qualquer rede); com eles, a
  // comparação (marketPosition), com as do Instagram. Precisa de 1 publicação medida,
  // alguma curtida ou comentário e os seguidores no dia.
  const semMercado = !market?.summary;
  const base = semMercado ? measured : measured.filter(isInstagramPost);
  const naRede = semMercado ? "" : " no Instagram";
  const engaged = base.some((p) => (p.analytics.likes ?? 0) + (p.analytics.comments ?? 0) > 0);
  const mkBase = semMercado ? followers : (input.marketFollowers ?? followers);
  const withBase = base.some((p) => p.date && (followersAt(mkBase, localDay(p.date)) ?? 0) > 0);
  const mk = marketPosition(posts, mkBase, market, days);
  const engageReason: [string, string] =
    base.length === 0
      ? [minuscula(nenhumaMedida) + naRede, `${nenhumaMedida}${naRede}.`]
      : !withBase
        ? [minuscula(noFollowers).replace(/\.$/, ""), noFollowers]
        : !engaged
          ? [
              "nenhuma curtida ou comentário medido",
              "Suas publicações ainda não tiveram curtidas nem comentários.",
            ]
          : semMercado
            ? ["aparece depois de ler os concorrentes", "Aparece depois de ler os concorrentes."]
            : mk && mk.ratio === null
              ? [marketBlockShort(mk), marketBlockReason(mk)]
              : [
                  "os concorrentes ainda não têm curtidas e comentários lidos",
                  "Os concorrentes ainda não têm curtidas e comentários lidos.",
                ];

  const scored = bestTime.filter((s) => s.hour !== null && s.score !== null);
  const horario =
    scored.length && scored.every((s) => (s.score ?? 0) <= 0)
      ? "Suas publicações ainda não tiveram interações para comparar horários."
      : "Aparece quando suas publicações tiverem interações em horários diferentes.";

  return {
    post,
    formato,
    melhor,
    constancia,
    qualidade,
    // o card do mercado compara com os concorrentes: sem eles, é isso que falta
    volume: semMercado ? "Aparece depois de ler os concorrentes." : engageReason[1],
    engajamento: engageReason[0],
    horario,
    publicar,
  };
}
