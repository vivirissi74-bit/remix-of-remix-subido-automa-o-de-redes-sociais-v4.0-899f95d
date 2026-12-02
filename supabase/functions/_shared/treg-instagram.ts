// _shared/treg-instagram.ts — perfil e posts públicos de um Instagram pelo Treg.
//
// Serve à leitura da marca (onboarding) e ao Mercado: a mesma chave do Treg que
// já lê os posts dos modelos de referência lê o perfil inteiro, e a pessoa não
// precisa de outra conta (decisão do Samuel, 11/11/2026: Treg no lugar do Apify).
//
// Duas chamadas por conta, conferidas no catálogo do Treg e com resposta real do
// @petz em 11/11/2026:
//   tikhub.instagram.user.profile        ?username=   US$ 0,001   bio, seguidores
//   scrapecreators.instagram.user.posts  ?handle=     US$ 0,00188 12 posts recentes
// O formato de saída é o mesmo do Mercado (market-apify.ts), para a troca não
// mexer em quem consome. Os parsers são puros (sem rede e sem Deno), testados no
// vitest em src/lib/treg-instagram.test.ts.

import { tregCall, TregError, type TregCallResult } from './treg.ts';
import type { ApifyPost, ApifyProfile, MarketMediaType } from './market-apify.ts';

export const TREG_PROFILE_ENDPOINT = 'tikhub.instagram.user.profile';
export const TREG_POSTS_ENDPOINT = 'scrapecreators.instagram.user.posts';
/** Teto por chamada: bem acima do preço de tabela, bem abaixo do padrão do Treg (US$ 1). */
export const TREG_INSTAGRAM_CEILING_USD = 0.02;
/** Estimativa mostrada antes de gastar: perfil + uma página de posts. */
export const TREG_INSTAGRAM_ESTIMATE_USD = 0.003;

export interface TregInstagramProfile extends ApifyProfile {
  bio: string | null;
  /** quanto as chamadas custaram de fato; null quando o Treg não informou */
  cost_usd: number | null;
}

type Loose = Record<string, unknown>;

function rec(v: unknown): Loose {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Loose) : {};
}
function str(v: unknown, max = 4000): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
}
/** Contador: ausente, negativo (escondido pelo autor) ou não numérico vira null, nunca 0. */
function count(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

export interface ParsedProfile {
  name: string | null;
  avatar_url: string | null;
  followers: number | null;
  bio: string | null;
  is_private: boolean;
}

/** Corpo de tikhub.instagram.user.profile → o que a tela usa. Null quando não há usuário. */
export function parseTregProfile(body: unknown): ParsedProfile | null {
  const user = rec(rec(rec(rec(body).data).data).user);
  if (!str(user.username, 60) && !str(user.id, 60)) return null;
  return {
    name: str(user.full_name, 120),
    avatar_url: str(user.profile_pic_url_hd, 1200) ?? str(user.profile_pic_url, 1200),
    followers: count(rec(user.edge_followed_by).count),
    bio: str(user.biography, 600),
    is_private: user.is_private === true,
  };
}

function mediaType(item: Loose): MarketMediaType {
  const product = String(item.product_type ?? '').toLowerCase();
  if (item.media_type === 8 || product.includes('carousel')) return 'carousel';
  if (item.media_type === 2 || product === 'clips' || product === 'igtv') return 'reel';
  return 'image';
}

/** Um item de scrapecreators.instagram.user.posts → post do Mercado. */
export function parseTregPost(raw: unknown, owner: string | null): ApifyPost | null {
  const item = rec(raw);
  const code = str(item.code, 80);
  const id = code ?? str(item.pk, 80) ?? str(item.id, 80);
  if (!id) return null;
  const type = mediaType(item);
  const candidates = rec(item.image_versions2).candidates;
  const thumb = Array.isArray(candidates) ? str(rec(candidates[0]).url, 1200) : null;
  const taken = count(item.taken_at);
  const hidden = item.like_and_view_counts_disabled === true;
  return {
    platform_post_id: id,
    url: code ? `https://www.instagram.com/${type === 'reel' ? 'reel' : 'p'}/${code}/` : null,
    caption: str(rec(item.caption).text),
    media_type: type,
    thumbnail_url: thumb ?? str(item.display_uri, 1200),
    posted_at: taken ? new Date(taken * 1000).toISOString() : null,
    likes: hidden ? null : count(item.like_count),
    comments: count(item.comment_count),
    views: type === 'reel' ? count(item.play_count) ?? count(item.ig_play_count) : null,
    owner,
  };
}

/** Corpo de scrapecreators.instagram.user.posts → posts, do mais novo para o mais antigo. */
export function parseTregPosts(body: unknown): ApifyPost[] {
  const root = rec(body);
  const owner = str(rec(root.user).username, 60);
  const items = Array.isArray(root.items) ? root.items : [];
  return items
    .map((item) => parseTregPost(item, owner))
    .filter((post): post is ApifyPost => post !== null);
}

type Call = (endpoint: string, query: Record<string, string>) => Promise<TregCallResult>;

/**
 * Lê uma conta: perfil e posts em paralelo. Perfil que falha não derruba os
 * posts (e vice-versa); as duas falhando, o erro do Treg sobe para a tela dizer
 * o motivo (sem saldo, token recusado). Conta privada volta com `error`.
 */
export async function readInstagramByTreg(
  token: string,
  handle: string,
  call: Call = (endpoint, query) =>
    tregCall(token, { endpoint, query, maxUsd: TREG_INSTAGRAM_CEILING_USD }),
): Promise<TregInstagramProfile> {
  const [profile, posts] = await Promise.allSettled([
    call(TREG_PROFILE_ENDPOINT, { username: handle }),
    call(TREG_POSTS_ENDPOINT, { handle }),
  ]);
  if (profile.status === 'rejected' && posts.status === 'rejected') {
    throw posts.reason instanceof TregError ? posts.reason : profile.reason;
  }
  const parsed = profile.status === 'fulfilled' ? parseTregProfile(profile.value.body) : null;
  const list = posts.status === 'fulfilled' ? parseTregPosts(posts.value.body) : [];
  const costs = [profile, posts]
    .map((r) => (r.status === 'fulfilled' ? r.value.cost_usd : null))
    .filter((c): c is number => c !== null);
  const error = parsed?.is_private
    ? 'Esta conta é privada. Só perfis públicos podem ser lidos.'
    : !parsed && list.length === 0
      ? `Não encontramos o perfil @${handle}. Confira o @.`
      : null;
  return {
    handle,
    name: parsed?.name ?? null,
    avatar_url: parsed?.avatar_url ?? null,
    followers: parsed?.followers ?? null,
    bio: parsed?.bio ?? null,
    posts: list,
    error,
    cost_usd: costs.length ? Math.round(costs.reduce((a, b) => a + b, 0) * 1e6) / 1e6 : null,
  };
}
