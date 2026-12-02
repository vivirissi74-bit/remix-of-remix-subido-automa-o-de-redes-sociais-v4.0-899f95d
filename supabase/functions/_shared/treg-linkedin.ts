// _shared/treg-linkedin.ts — todos os posts de um perfil pessoal do LinkedIn pelo Treg.
//
// O LinkedIn só informa ao Zernio os posts de perfil pessoal publicados pelo Zernio
// (docs do Zernio: "LinkedIn personal accounts report only posts published through
// Zernio"). Decisão do Samuel (30/11/2026, "Sim, constrói"): ler todos os posts do
// perfil pelo Treg do cliente e usar nos cards por publicação do Desempenho.
//
// Ferramenta roteada do Treg (catálogo conferido em 30/11/2026):
//   treg.linkedin.user.posts   POST { linkedin_handle | linkedin_url, limit, cursor }
//   resposta { output: { posts, next_cursor, has_more }, raw, _treg }
//   provedores, do mais barato: fetchinio.linkedin.user.posts (US$ 0,0015, até 50 por
//   página) e harvestapi.linkedin.user.posts (US$ 0,004). Os `posts` vêm no formato de
//   quem atendeu: o leitor abaixo aceita os dois (e nomes comuns de outros).
// Curtidas, comentários e compartilhamentos são públicos; alcance e impressões de cada
// post não: quem usa estes posts mede por interações, nunca por um número inventado.
// Puro (sem Deno): testado no vitest em src/lib/treg-linkedin.test.ts.

import { tregCall, TregError, type TregCallResult, type TregErrorCode } from './treg.ts';

export const TREG_LINKEDIN_POSTS_ENDPOINT = 'treg.linkedin.user.posts';
/** Posts por página (o Fetchin aceita até 50). */
export const LINKEDIN_PAGE_SIZE = 50;
/** Páginas por leitura: até 200 posts, o ano de quase todo perfil. */
export const LINKEDIN_MAX_PAGES = 4;
/**
 * Teto de cada página: o roteador pode tentar os dois provedores (US$ 0,0015 + 0,004)
 * antes de achar; bem abaixo do padrão do Treg (US$ 1).
 */
export const LINKEDIN_CEILING_PER_PAGE_USD = 0.02;
/** O máximo que uma leitura pode gastar (todas as páginas no teto). */
export const LINKEDIN_MAX_USD = LINKEDIN_CEILING_PER_PAGE_USD * LINKEDIN_MAX_PAGES;
/** O custo de costume de uma leitura (uma a quatro páginas pelo provedor mais barato). */
export const LINKEDIN_ESTIMATE_USD = 0.006;
/** Posts mais antigos que isto não entram em nenhum período da tela (o maior é 1 ano). */
export const LINKEDIN_MAX_DAYS = 366;
/** Tempo total da leitura: a função não passa do limite de tempo da plataforma. */
export const LINKEDIN_BUDGET_MS = 75_000;

export type LinkedinMediaType = 'image' | 'video' | 'carousel' | 'document' | 'text';

export interface LinkedinPost {
  /** id estável do post ("7508596155145043968", o número da atividade quando há) */
  id: string;
  /** todos os números de id do post (atividade, share, ugcPost): a junção com o Zernio */
  ids: string[];
  url: string | null;
  text: string | null;
  posted_at: string | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  media_type: LinkedinMediaType;
  thumbnail_url: string | null;
}

export interface LinkedinPage {
  posts: LinkedinPost[];
  next_cursor: string | null;
  has_more: boolean;
}

type Loose = Record<string, unknown>;

function rec(v: unknown): Loose {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Loose) : {};
}
function str(v: unknown, max = 4000): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}
/** Contador: ausente, negativo ou não numérico vira null, nunca 0. */
function count(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}
function first<T>(...values: Array<T | null>): T | null {
  for (const v of values) if (v !== null) return v;
  return null;
}
function httpsUrl(v: unknown): string | null {
  const s = str(v, 1200);
  if (!s) return null;
  try {
    return new URL(s).protocol === 'https:' ? s : null;
  } catch {
    return null;
  }
}

// o perfil pessoal ("maria-s") mora em linkedin-perfil.ts (o zernio-proxy também lê)
export { linkedinSlug } from './linkedin-perfil.ts';

/** O endereço do perfil, como a tela mostra e o Treg recebe. */
export const linkedinProfileUrl = (slug: string) =>
  `https://www.linkedin.com/in/${encodeURIComponent(slug)}/`;

/** Os números de id de um texto (urn:li:activity:123, …-activity-123-…, ugcPost:123). */
export function linkedinIds(...values: Array<unknown>): string[] {
  const out = new Set<string>();
  for (const v of values) {
    const s = typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '';
    if (!s) continue;
    for (const m of s.matchAll(/(?:activity|share|ugcPost)[:-](\d{15,22})/gi)) out.add(m[1]);
    if (/^\d{15,22}$/.test(s)) out.add(s);
  }
  return [...out];
}

function mediaOf(item: Loose): { type: LinkedinMediaType; thumb: string | null } {
  const postType = String(item.postType ?? item.type ?? item.media_type ?? '').toLowerCase();
  const images = Array.isArray(item.images)
    ? item.images
    : Array.isArray(item.postImages)
      ? item.postImages
      : [];
  const imageUrl = (v: unknown) => (typeof v === 'string' ? httpsUrl(v) : httpsUrl(rec(v).url));
  const firstImage = images.length ? imageUrl(images[0]) : null;
  const video = rec(item.video ?? item.postVideo);
  const hasVideo = Boolean(httpsUrl(item.videoUrl) || Object.keys(video).length || postType.includes('video'));
  const hasDoc = Boolean(
    httpsUrl(item.carouselPdfUrl) || Object.keys(rec(item.document)).length || postType.includes('document'),
  );
  const thumb = first(
    httpsUrl(item.imageUrl),
    firstImage,
    httpsUrl(video.thumbnailUrl ?? video.thumbnail ?? video.coverUrl),
    httpsUrl(rec(item.document).thumbnail),
  );
  if (hasVideo) return { type: 'video', thumb };
  // carrossel do LinkedIn é um PDF (documento): conta como carrossel, como no Zernio
  if (hasDoc || postType.includes('carousel')) return { type: 'carousel', thumb };
  if (images.length || httpsUrl(item.imageUrl) || postType.includes('image')) return { type: 'image', thumb };
  return { type: 'text', thumb };
}

/** Repost puro (sem texto do autor): não é publicação do perfil. */
function isPlainRepost(item: Loose): boolean {
  const postType = String(item.postType ?? '').toLowerCase();
  if (postType === 'repost') return true;
  if (item.isRepost === true) return true;
  if (Object.keys(rec(item.repostedBy)).length || str(item.repostedBy)) return true;
  return false;
}

function dateOf(item: Loose): string | null {
  const posted = item.postedAt ?? item.posted_at ?? item.date ?? item.publishedAt ?? item.createdAt ?? item.time;
  const p = rec(posted);
  const candidates: unknown[] = [p.date, p.timestamp, posted];
  for (const c of candidates) {
    if (c === null || c === undefined || typeof c === 'object') continue;
    const n = typeof c === 'number' ? c : /^\d{10,13}$/.test(String(c)) ? Number(c) : NaN;
    const d = Number.isFinite(n) ? new Date(n < 1e12 ? n * 1000 : n) : new Date(String(c));
    if (!Number.isNaN(d.getTime()) && d.getUTCFullYear() > 2002) return d.toISOString();
  }
  return null;
}

/** Um post no formato de quem atendeu (Fetchin, HarvestAPI ou parecido) → o post da tela. */
export function parseLinkedinPost(raw: unknown): LinkedinPost | null {
  const item = rec(raw);
  if (!Object.keys(item).length || isPlainRepost(item)) return null;
  const engagement = rec(item.engagement ?? item.stats ?? item.socialCounts);
  const url = first(
    httpsUrl(item.shareUrl),
    httpsUrl(item.linkedinUrl),
    httpsUrl(item.url),
    httpsUrl(item.postUrl),
    httpsUrl(item.post_url),
    httpsUrl(rec(item.socialContent).shareUrl),
  );
  const ids = linkedinIds(
    item.id,
    item.urn,
    item.activityUrn,
    item.shareUrn,
    item.entityUrn,
    item.postUrn,
    url,
    item.linkedinUrl,
    item.shareLinkedinUrl,
  );
  const id = ids[0] ?? str(item.id, 120) ?? url;
  if (!id) return null;
  const media = mediaOf(item);
  return {
    id,
    ids,
    url: url ?? (ids[0] ? `https://www.linkedin.com/feed/update/urn:li:activity:${ids[0]}/` : null),
    text: first(str(item.content, 3000), str(item.text, 3000), str(item.commentary, 3000), str(item.postText, 3000)),
    posted_at: dateOf(item),
    likes: first(
      count(item.reactionCount),
      count(engagement.likes),
      count(engagement.reactions),
      count(item.numLikes),
      count(item.likes),
      count(item.reactions),
      count(item.totalReactionCount),
    ),
    comments: first(
      count(item.commentCount),
      count(engagement.comments),
      count(item.numComments),
      count(item.comments),
    ),
    shares: first(
      count(item.sharesCount),
      count(item.repostCount),
      count(engagement.shares),
      count(engagement.reposts),
      count(item.numShares),
      count(item.shares),
      count(item.reposts),
    ),
    media_type: media.type,
    thumbnail_url: media.thumb,
  };
}

/** Uma página de treg.linkedin.user.posts (ou a resposta crua de um provedor). */
export function parseLinkedinPage(body: unknown): LinkedinPage {
  const root = rec(body);
  const out = Object.keys(rec(root.output)).length ? rec(root.output) : root;
  const list = Array.isArray(out.posts)
    ? out.posts
    : Array.isArray(out.elements)
      ? out.elements
      : Array.isArray(out.items)
        ? out.items
        : Array.isArray(out.data)
          ? out.data
          : [];
  const cursor = str(out.next_cursor, 2000) ?? str(out.paginationToken, 2000) ?? str(rec(out.pagination).paginationToken, 2000);
  const hasMore = typeof out.has_more === 'boolean' ? out.has_more : typeof out.hasMore === 'boolean' ? out.hasMore : Boolean(cursor);
  return {
    posts: list.map(parseLinkedinPost).filter((p): p is LinkedinPost => p !== null),
    next_cursor: hasMore ? cursor : null,
    has_more: hasMore && Boolean(cursor),
  };
}

/** Mensagem para a tela do Desempenho: o motivo e o próximo passo. */
const MENSAGENS: Record<TregErrorCode, string> = {
  invalid_token: 'O Treg recusou o token. Conecte o Treg AI de novo e tente outra vez.',
  no_balance: 'Sua conta do Treg AI está sem saldo. Recarregue no Treg e tente de novo.',
  ceiling: 'A leitura passou do teto de custo e parou sem gastar mais. Tente de novo mais tarde.',
  rate_limited: 'O Treg pediu para esperar um pouco. Tente de novo em um minuto.',
  upstream: 'O LinkedIn não respondeu agora. Tente de novo em alguns minutos.',
  timeout: 'A leitura demorou demais. Tente de novo em alguns minutos.',
  failed: 'Não deu para ler os posts deste perfil. Confira o endereço do perfil e tente de novo.',
};

export function mensagemDoTreg(error: TregError): string {
  return MENSAGENS[error.code];
}

export interface LeituraDoLinkedin {
  posts: LinkedinPost[];
  paginas: number;
  /** a leitura parou antes do fim (uma página depois da primeira falhou ou o tempo acabou) */
  incompleta: boolean;
  /** o que o Treg cobrou; null quando ele não informou */
  custo_usd: number | null;
}

type Call = (body: Record<string, unknown>) => Promise<TregCallResult>;

/**
 * Lê o perfil página a página, do post mais novo ao mais antigo, até acabar, passar de
 * um ano, chegar a LINKEDIN_MAX_PAGES ou ao tempo. A 1ª página falhando, o erro sobe (a
 * tela diz o motivo); uma página depois dela falhando, fica o que já veio (`incompleta`).
 * Um post repetido entre páginas entra uma vez.
 */
export async function readLinkedinPostsByTreg(
  token: string,
  slug: string,
  options: { call?: Call; now?: Date; maxPages?: number; budgetMs?: number } = {},
): Promise<LeituraDoLinkedin> {
  const call: Call =
    options.call ??
    ((body) =>
      tregCall(
        token,
        { endpoint: TREG_LINKEDIN_POSTS_ENDPOINT, query: {}, body, maxUsd: LINKEDIN_CEILING_PER_PAGE_USD },
        { timeoutMs: 30_000 },
      ));
  const now = options.now ?? new Date();
  const maxPages = options.maxPages ?? LINKEDIN_MAX_PAGES;
  const budget = options.budgetMs ?? LINKEDIN_BUDGET_MS;
  const since = now.getTime() - LINKEDIN_MAX_DAYS * 86_400_000;
  const started = Date.now();

  const byId = new Map<string, LinkedinPost>();
  let cursor: string | null = null;
  let paginas = 0;
  let incompleta = false;
  let custo = 0;
  let custoInformado = false;

  while (paginas < maxPages) {
    const body: Record<string, unknown> = { linkedin_handle: slug, limit: LINKEDIN_PAGE_SIZE };
    if (cursor) body.cursor = cursor;
    let result: TregCallResult;
    try {
      result = await call(body);
    } catch (error) {
      if (paginas === 0) throw error;
      incompleta = true;
      break;
    }
    paginas++;
    if (result.cost_usd !== null) {
      custo += result.cost_usd;
      custoInformado = true;
    }
    const page = parseLinkedinPage(result.body);
    for (const post of page.posts) if (!byId.has(post.id)) byId.set(post.id, post);
    const oldest = page.posts
      .map((p) => (p.posted_at ? new Date(p.posted_at).getTime() : NaN))
      .filter((t) => Number.isFinite(t))
      .reduce((a, b) => Math.min(a, b), Infinity);
    if (!page.has_more || !page.next_cursor || oldest < since) break;
    if (Date.now() - started > budget) {
      incompleta = true;
      break;
    }
    cursor = page.next_cursor;
  }

  const posts = [...byId.values()]
    .filter((p) => !p.posted_at || new Date(p.posted_at).getTime() >= since)
    .sort((a, b) => (b.posted_at ?? '').localeCompare(a.posted_at ?? ''));
  return {
    posts,
    paginas,
    incompleta,
    custo_usd: custoInformado ? Math.round(custo * 1e6) / 1e6 : null,
  };
}

export { TregError };

// ── O que fica guardado (app_settings `linkedin_posts:<conta do Zernio>`) ─────────

/** Posts guardados por conta e tamanho do texto: a linha fica pequena. */
export const LINKEDIN_POSTS_GUARDADOS = 200;
const TEXTO_GUARDADO = 1000;

export const LINKEDIN_POSTS_PREFIXO = 'linkedin_posts:';
export const chaveDosPostsDoLinkedin = (accountId: string) => `${LINKEDIN_POSTS_PREFIXO}${accountId}`;
/** Id de conta do Zernio aceito na chave (o mesmo formato do zernio-proxy). */
export const contaDoZernioValida = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(v);

export interface PostsDoLinkedinGuardados {
  /** o perfil lido ("maria-s") */
  perfil: string;
  lido_em: string;
  posts: LinkedinPost[];
  paginas: number;
  incompleta: boolean;
  custo_usd: number | null;
}

export function paraGuardar(perfil: string, leitura: LeituraDoLinkedin, now = new Date()): PostsDoLinkedinGuardados {
  return {
    perfil,
    lido_em: now.toISOString(),
    posts: leitura.posts.slice(0, LINKEDIN_POSTS_GUARDADOS).map((p) => ({
      ...p,
      text: p.text ? p.text.slice(0, TEXTO_GUARDADO) : null,
    })),
    paginas: leitura.paginas,
    incompleta: leitura.incompleta,
    custo_usd: leitura.custo_usd,
  };
}

/** O valor guardado, conferido (linha antiga ou estranha vira null, nunca quebra a tela). */
export function lerPostsGuardados(value: unknown): PostsDoLinkedinGuardados | null {
  const v = rec(value);
  const perfil = str(v.perfil, 120);
  const lidoEm = str(v.lido_em, 40);
  if (!perfil || !lidoEm || Number.isNaN(new Date(lidoEm).getTime()) || !Array.isArray(v.posts)) return null;
  const posts = v.posts
    .map((raw): LinkedinPost | null => {
      const p = rec(raw);
      const id = str(p.id, 200);
      if (!id) return null;
      const tipo = p.media_type;
      return {
        id,
        ids: Array.isArray(p.ids) ? p.ids.filter((x): x is string => typeof x === 'string') : [],
        url: httpsUrl(p.url),
        text: str(p.text, TEXTO_GUARDADO),
        posted_at: str(p.posted_at, 40),
        likes: count(p.likes),
        comments: count(p.comments),
        shares: count(p.shares),
        media_type:
          tipo === 'image' || tipo === 'video' || tipo === 'carousel' || tipo === 'document' ? tipo : 'text',
        thumbnail_url: httpsUrl(p.thumbnail_url),
      };
    })
    .filter((p): p is LinkedinPost => p !== null);
  return {
    perfil,
    lido_em: lidoEm,
    posts,
    paginas: count(v.paginas) ?? 0,
    incompleta: v.incompleta === true,
    custo_usd: typeof v.custo_usd === 'number' && Number.isFinite(v.custo_usd) ? v.custo_usd : null,
  };
}
