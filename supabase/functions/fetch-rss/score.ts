// fetch-rss/score.ts — nota por notícia, calculada logo após a coleta.
//
// App neutro (F1 de docs/plano-multicontas.md, 22/11/2026): a nota não compara
// mais a notícia com a marca nem com o nicho do onboarding. Fica só o "em alta":
// virality (0–100) · tendência: recência + repetição do assunto entre as fontes
//   nas últimas 48h + palavras de tração no título.
// relevance fica nula e não há aviso de marca. Sem marca nem nicho, o Radar mostra
// o que está em alta nas fontes; as fontes são a forma de focar.
//
// Limite por execução (SCORE_LIMIT_PER_RUN) para não estourar o tempo da
// função: o que sobrar entra na próxima atualização (a cada 30 min).

import type { createServiceClient } from '../_shared/supabase.ts';

type Service = ReturnType<typeof createServiceClient>;

export const SCORE_LIMIT_PER_RUN = 45;
const RECENT_WINDOW_HOURS = 48;

type Row = {
  id: string;
  title: string;
  description: string | null;
  published_at: string | null;
  created_at: string;
  feed_id: string;
};

type RecentRow = {
  id: string;
  title: string;
  topics: string[] | null;
  feed_id: string;
};

export type ScoreSummary = {
  scored: number;
  pending: number;
  /** Sempre null desde a F1 (sem nota de marca, nada a avisar). Fica para quem lê o resumo. */
  warning: string | null;
};

const STOP = new Set([
  'para', 'como', 'com', 'sem', 'por', 'que', 'uma', 'dos', 'das', 'nos', 'nas', 'mais', 'menos', 'sobre',
  'entre', 'após', 'apos', 'ante', 'até', 'ate', 'quando', 'onde', 'quem', 'qual', 'quais', 'pelo', 'pela',
  'pelos', 'pelas', 'este', 'esta', 'esse', 'essa', 'isso', 'isto', 'aqui', 'ainda', 'veja', 'saiba', 'diz',
  'tem', 'têm', 'ser', 'são', 'sao', 'foi', 'era', 'vai', 'the', 'and', 'for', 'with', 'from', 'that', 'this',
  'anos', 'ano', 'dia', 'dias', 'hoje', 'nova', 'novo', 'novas', 'novos', 'contra', 'depois', 'antes',
]);

const TRACTION = [
  /\brecorde\b/i, /\bin[eé]dit[oa]\b/i, /\bpol[eê]mic[oa]\b/i, /\bviraliz/i, /\bviral\b/i, /\bexplod/i,
  /\bdispar/i, /\bdespenc/i, /\bbomba\b/i, /\burgente\b/i, /\bao vivo\b/i, /\bexclusiv/i, /\bescândalo\b/i,
  /\banuncia\b/i, /\blança\b/i, /\bproíbe\b/i, /\bdemite\b/i, /\bbilh(ão|ões)\b/i, /\bmilh(ão|ões)\b/i,
  /\bgr[aá]tis\b/i, /\bchatgpt\b/i, /\bopenai\b/i, /\binteligência artificial\b/i, /\bIA\b/, /\bagentes?\b/i,
  /\btiktok\b/i, /\binstagram\b/i, /\bwhatsapp\b/i, /\bmeta\b/i, /\bgoogle\b/i, /\bapple\b/i, /\bnvidia\b/i,
];

function tokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9 ]+/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4 && !STOP.has(w)),
  );
}

function hoursSince(iso: string | null, fallbackIso: string): number {
  const t = new Date(iso ?? fallbackIso).getTime();
  if (Number.isNaN(t)) return 72;
  return Math.max(0, (Date.now() - t) / 3_600_000);
}

function recencyScore(hours: number): number {
  // 0h → 100 · 12h → 72 · 24h → 51 · 48h → 26 · 96h → 7
  return Math.round(100 * Math.exp(-hours / 36));
}

function repetitionScore(count: number): number {
  if (count <= 0) return 8;
  if (count === 1) return 38;
  if (count === 2) return 58;
  if (count === 3) return 72;
  if (count === 4) return 82;
  return 94;
}

function tractionBonus(title: string): number {
  let hits = 0;
  for (const rx of TRACTION) if (rx.test(title)) hits++;
  return Math.min(12, hits * 4);
}

/** Quantas outras notícias (48h) falam do mesmo assunto: ≥2 palavras fortes em comum ou um assunto igual. */
function countEchoes(item: { id: string; title: string; topics: string[] }, recent: RecentRow[]): number {
  const mine = tokens(item.title);
  const myTopics = new Set(item.topics);
  let n = 0;
  for (const other of recent) {
    if (other.id === item.id) continue;
    let shared = 0;
    for (const w of tokens(other.title)) if (mine.has(w)) shared++;
    const topicHit = (other.topics ?? []).some((t) => myTopics.has(t));
    if (shared >= 2 || topicHit) n++;
  }
  return n;
}

function clamp(n: unknown, fallback = 0): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : fallback;
  return Math.max(0, Math.min(100, Math.round(v)));
}

export function virality(input: {
  hours: number;
  echoes: number;
  title: string;
  heat: number | null;
}): number {
  const r = recencyScore(input.hours);
  const e = repetitionScore(input.echoes);
  const bonus = tractionBonus(input.title);
  const base = input.heat === null ? 0.55 * r + 0.45 * e : 0.4 * r + 0.33 * e + 0.27 * input.heat;
  return clamp(base + bonus);
}

// ── IA: relevância + assuntos + calor (em lote) ──────────────────────────────

// ── Orquestração ─────────────────────────────────────────────────────────────

export async function scorePendingItems(service: Service, limit = SCORE_LIMIT_PER_RUN): Promise<ScoreSummary> {
  const { data: pendingRaw, count } = await service
    .from('rss_items')
    .select('id, title, description, published_at, created_at, feed_id', { count: 'exact' })
    .is('scored_at', null)
    .is('dismissed_at', null)
    .order('published_at', { ascending: false, nullsFirst: false })
    .limit(limit);
  const pending = (pendingRaw ?? []) as Row[];
  if (pending.length === 0) return { scored: 0, pending: 0, warning: null };

  const since = new Date(Date.now() - RECENT_WINDOW_HOURS * 3_600_000).toISOString();
  const { data: recentRaw } = await service
    .from('rss_items')
    .select('id, title, topics, feed_id')
    .gte('created_at', since)
    .limit(600);
  const recent = (recentRaw ?? []) as RecentRow[];

  const now = new Date().toISOString();
  const updates = pending.map((row) => {
    const echoes = countEchoes({ id: row.id, title: row.title, topics: [] }, recent);
    const v = virality({
      hours: hoursSince(row.published_at, row.created_at),
      echoes,
      title: row.title,
      heat: null,
    });
    return {
      id: row.id,
      patch: {
        relevance: null,
        virality: v,
        topics: [],
        score_reason: echoes > 0 ? `${echoes} fonte${echoes === 1 ? '' : 's'} falando disso nas últimas 48h` : null,
        scored_at: now,
      },
    };
  });

  let scored = 0;
  for (let i = 0; i < updates.length; i += 10) {
    const slice = updates.slice(i, i + 10);
    const results = await Promise.all(
      slice.map((u) => service.from('rss_items').update(u.patch).eq('id', u.id)),
    );
    for (const r of results) if (!r.error) scored++;
    for (const r of results) if (r.error) console.warn('[fetch-rss] score: update falhou:', r.error.message);
  }

  return { scored, pending: Math.max(0, (count ?? pending.length) - pending.length), warning: null };
}
