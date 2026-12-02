// ---------------------------------------------------------------------------
// Números da CONTA escolhida no Desempenho (não das publicações), lidos pela
// zernio-proxy. Regras puras, com teste (insights-da-conta.test.ts); a leitura
// mora em useInsightsDaConta (hooks/use-zernio.ts).
//
// Por quê: o daily-metrics soma os números no dia da PUBLICAÇÃO. No Instagram, o
// "alcance" da tela era a soma do alcance de cada post (a mesma pessoa contada uma
// vez por post) e não existia gráfico de alcance por dia. A rede informa as contas
// alcançadas no período e por dia (account-insights); o TikTok informa as
// visualizações por dia; o LinkedIn, as pessoas alcançadas no total do período.
//
// Contratos (docs.zernio.com, conferidos em 30/11/2026):
// - Instagram (report ig-insights): metricType total_value | time_series (só `reach`
//   aceita time_series); até 90 dias (30 se a conta entrou pelo login do Facebook,
//   acima disso volta 400 "cannot exceed"). Atraso de até 48 h.
// - TikTok (report tiktok-insights): time_series por dia, até 89 dias. Métrica sem
//   permissão vem em `unavailableMetrics` (some de `metrics`); sem o escopo, 412.
// - LinkedIn (report linkedin-aggregate, TOTAL): {analytics: {impressions, reach, ...}}.
// ---------------------------------------------------------------------------

import { daysAgo, isoDate, toDateKey } from "@/lib/zernio-analytics";

/** As redes que têm leitura da conta. */
export type RedeDaLeitura = "instagram" | "tiktok" | "linkedin";

export function redeDaLeitura(platform: string | null | undefined): RedeDaLeitura | null {
  const p = (platform ?? "").toLowerCase();
  return p === "instagram" || p === "tiktok" || p === "linkedin" ? p : null;
}

/** Instagram: até 90 dias por pedido. */
export const INSTAGRAM_MAX_DIAS = 90;
/** Instagram de conta que entrou pelo login do Facebook: até 30 dias. */
export const INSTAGRAM_DIAS_RESERVA = 30;
/** TikTok: até 89 dias por pedido. */
export const TIKTOK_MAX_DIAS = 89;

export const METRICAS_IG_SERIE = "reach";
export const METRICAS_IG_TOTAL =
  "reach,views,accounts_engaged,total_interactions,likes,comments,saves,shares";
export const METRICAS_TIKTOK = "follower_count,video_views,likes,comments,shares,profile_views";

export interface PeriodoDaConta {
  fromDate: string;
  /** inclusivo (hoje) */
  toDate: string;
  dias: number;
}

/** Os últimos `days` dias (hoje incluso); acima do teto da rede, os mais recentes. */
export function periodoDaConta(days: number, maxDias: number, now = new Date()): PeriodoDaConta {
  const dias = Math.max(1, Math.min(days, maxDias));
  return { fromDate: isoDate(daysAgo(dias - 1, now)), toDate: isoDate(now), dias };
}

export interface PontoDoDia {
  date: string;
  value: number;
}

export interface MetricasDaConta {
  totais: Record<string, number>;
  porDia: Record<string, PontoDoDia[]>;
  /** métricas que a rede não liberou (falta de permissão, conta sem o recurso) */
  indisponiveis: string[];
}

type Loose = Record<string, unknown>;
const isRecord = (v: unknown): v is Loose =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
};

/** Um par dia/número: {date, value}, {end_time, value} ou [dia, número]. */
function pontoDe(item: unknown): PontoDoDia | null {
  if (Array.isArray(item)) {
    const date = toDateKey(item[0]);
    const value = num(item[1]);
    return date && value !== null ? { date, value } : null;
  }
  if (!isRecord(item)) return null;
  const date = toDateKey(item.date ?? item.day ?? item.end_time ?? item.endTime);
  const value = num(item.value ?? item.count ?? item.total);
  return date && value !== null ? { date, value } : null;
}

/**
 * Os dados atrasam até 48 h: um 0 de hoje ou de ontem é "sem número ainda", não zero
 * (a linha do gráfico não desce a um 0 que a rede ainda não contou).
 */
function semAtraso(pontos: PontoDoDia[], now: Date): PontoDoDia[] {
  const ontem = isoDate(daysAgo(1, now));
  return pontos.filter((p) => !(p.value === 0 && p.date >= ontem));
}

/**
 * Resposta dos account-insights → totais, séries por dia e o que a rede não liberou.
 * Métrica ausente não vira zero; série sem nenhum par entendido fica de fora.
 */
export function lerMetricas(raw: unknown, now = new Date()): MetricasDaConta {
  const out: MetricasDaConta = { totais: {}, porDia: {}, indisponiveis: [] };
  if (!isRecord(raw)) return out;
  const corpo = isRecord(raw.data) && !raw.metrics ? raw.data : raw;
  const metricas = corpo.metrics;
  if (isRecord(metricas)) {
    for (const [nome, valor] of Object.entries(metricas)) {
      if (typeof valor === "number" || typeof valor === "string") {
        const n = num(valor);
        if (n !== null) out.totais[nome] = n;
        continue;
      }
      if (!isRecord(valor)) continue;
      const total = num(valor.total ?? valor.value);
      if (total !== null) out.totais[nome] = total;
      const lista = valor.values ?? valor.series ?? valor.daily;
      if (Array.isArray(lista)) {
        const pontos = semAtraso(
          lista.map(pontoDe).filter((p): p is PontoDoDia => p !== null),
          now,
        ).sort((a, b) => a.date.localeCompare(b.date));
        if (pontos.length) out.porDia[nome] = pontos;
      }
    }
  }
  const faltam = corpo.unavailableMetrics ?? corpo.unavailable_metrics;
  if (Array.isArray(faltam)) {
    for (const f of faltam) {
      const nome = typeof f === "string" ? f : isRecord(f) ? f.metric : null;
      if (typeof nome === "string" && nome) out.indisponiveis.push(nome);
    }
  }
  return out;
}

const somaDe = (pontos: PontoDoDia[] | undefined): number | null =>
  pontos?.length ? pontos.reduce((a, p) => a + p.value, 0) : null;

/** Só os dias do período (a rede pode devolver o dia anterior ao pedido). */
const noPeriodo = (pontos: PontoDoDia[] | undefined, p: PeriodoDaConta) =>
  (pontos ?? []).filter((x) => x.date >= p.fromDate && x.date <= p.toDate);

export type LeituraDaConta =
  | {
      rede: "instagram";
      estado: "ok";
      /** contas alcançadas no período (únicas, segundo a rede); null = não veio */
      alcance: number | null;
      /** contas que interagiram no período */
      engajadas: number | null;
      /** curtidas, comentários, salvamentos e compartilhamentos (eventos, não pessoas) */
      interacoes: number | null;
      alcancePorDia: PontoDoDia[];
      /** dias do período lido (até 90) */
      dias: number;
      /** a rede só aceitou os últimos 30 dias (conta do login do Facebook) */
      encurtado: boolean;
    }
  | {
      rede: "tiktok";
      estado: "ok";
      visualizacoes: number | null;
      visualizacoesPorDia: PontoDoDia[];
      seguidoresPorDia: PontoDoDia[];
      dias: number;
    }
  /** o TikTok não liberou as estatísticas da conta (falta a permissão) */
  | { rede: "tiktok"; estado: "sem-permissao" }
  | {
      rede: "linkedin";
      estado: "ok";
      /** pessoas alcançadas no período (só no total; o LinkedIn não dá por dia) */
      alcance: number | null;
      impressoes: number | null;
    };

/** As duas leituras do Instagram (série de `reach` e totais) → a leitura da conta. */
export function leituraDoInstagram(
  serie: unknown,
  totais: unknown,
  periodo: PeriodoDaConta,
  encurtado: boolean,
  now = new Date(),
): LeituraDaConta {
  const s = lerMetricas(serie, now);
  const t = lerMetricas(totais, now);
  return {
    rede: "instagram",
    estado: "ok",
    alcance: t.totais.reach ?? null,
    engajadas: t.totais.accounts_engaged ?? null,
    interacoes: t.totais.total_interactions ?? null,
    alcancePorDia: noPeriodo(s.porDia.reach, periodo),
    dias: periodo.dias,
    encurtado,
  };
}

/**
 * A série do TikTok → a leitura da conta. As visualizações são a soma do dia a dia
 * (o total da rede quando a série não veio). Sem visualizações e com a métrica entre
 * as que a rede não liberou: falta a permissão de estatísticas.
 */
export function leituraDoTiktok(
  raw: unknown,
  periodo: PeriodoDaConta,
  now = new Date(),
): LeituraDaConta {
  const m = lerMetricas(raw, now);
  const porDia = noPeriodo(m.porDia.video_views, periodo);
  const visualizacoes = somaDe(porDia) ?? m.totais.video_views ?? null;
  if (visualizacoes === null && m.indisponiveis.includes("video_views")) {
    return { rede: "tiktok", estado: "sem-permissao" };
  }
  return {
    rede: "tiktok",
    estado: "ok",
    visualizacoes,
    visualizacoesPorDia: porDia,
    seguidoresPorDia: noPeriodo(m.porDia.follower_count, periodo),
    dias: periodo.dias,
  };
}

/**
 * O relatório TOTAL do perfil do LinkedIn → pessoas alcançadas e impressões do
 * período. Recusa (`{ blocked }`) ou formato que não é entendido: null (a tela fica
 * com o que já mostra).
 */
export function leituraDoLinkedin(raw: unknown): LeituraDaConta | null {
  if (!isRecord(raw) || raw.blocked) return null;
  const analytics = raw.analytics;
  if (!isRecord(analytics)) return null;
  const valor = (v: unknown) => (isRecord(v) ? num(v.total ?? v.value ?? v.count) : num(v));
  const alcance = valor(analytics.reach ?? analytics.REACH ?? analytics.members_reached);
  const impressoes = valor(analytics.impressions ?? analytics.IMPRESSION);
  if (alcance === null && impressoes === null) return null;
  return { rede: "linkedin", estado: "ok", alcance, impressoes };
}

/**
 * O que fazer com a recusa da rede: "limite" (o período passou do que a conta aceita:
 * tente com 30 dias), "sem-permissao" (412: falta o escopo de estatísticas) ou "erro"
 * (a tela segue com os números das publicações).
 */
export function tipoDoErro(
  status: number | null,
  mensagem: string,
): "limite" | "sem-permissao" | "erro" {
  if (status === 412) return "sem-permissao";
  if (
    status === 400 &&
    /exceed|maximum|max(imum)? (range|period)|too (long|large)|30 days/i.test(mensagem)
  ) {
    return "limite";
  }
  return "erro";
}

/** Seguidores por dia do TikTok (follower_count), no formato da série de seguidores. */
export function seguidoresDoTiktok(
  pontos: PontoDoDia[],
): Array<{ date: string; followers: number }> {
  return pontos.filter((p) => p.value > 0).map((p) => ({ date: p.date, followers: p.value }));
}
