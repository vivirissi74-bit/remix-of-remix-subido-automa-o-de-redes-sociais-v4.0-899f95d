// _shared/post-reader.ts — transforma a resposta de cada provedor (via Treg) no
// mesmo formato: autor, legenda, data, números públicos e a imagem de TODOS os
// slides. Puro (sem rede e sem Deno), testado no vitest em
// src/lib/post-reader.test.ts com o formato real de cada resposta.
//
// O que vem daqui é conteúdo de terceiros: serve para medir e entender o
// modelo, nunca para entrar numa peça (docs/modelos-de-referencia.md).

import {
  READ_ROUTES,
  routeCeiling,
  type ReferenceParser,
  type ReferencePlatform,
  type TregRoute,
} from './reference-costs.ts';

export interface ReadSlide {
  url: string;
  width: number | null;
  height: number | null;
  kind: 'image' | 'video';
}

export interface ReadStats {
  likes: number | null;
  comments: number | null;
  reposts: number | null;
  views: number | null;
}

export interface ReadPost {
  platform: ReferencePlatform;
  url: string;
  owner: string | null;
  caption: string;
  /** ISO 8601 */
  posted_at: string | null;
  slides: ReadSlide[];
  stats: ReadStats;
}

type Loose = Record<string, unknown>;

const obj = (v: unknown): Loose | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Loose) : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);
const count = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
const httpsUrl = (v: unknown): string | null => {
  const text = str(v);
  return text && /^https:\/\//i.test(text) ? text : null;
};

const MAX_SLIDES = 20;
const MAX_CAPTION = 5000;

function isoFromSeconds(v: unknown): string | null {
  const seconds = typeof v === 'string' ? Number(v) : v;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString();
}

function isoFromText(v: unknown): string | null {
  const text = str(v);
  if (!text) return null;
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

// ── Instagram (formato GraphQL, comum aos dois provedores) ───────────────────

/**
 * O TikHub manda em `display_url` a imagem cortada em quadrado (o endereço leva
 * `stp=c<x>.<y>.<l>.<a>`). A imagem inteira está em `display_resources`: fica a
 * maior entre as que não têm corte.
 */
function uncroppedResource(node: Loose): ReadSlide | null {
  const resources = arr(node.display_resources)
    .map(obj)
    .filter((r): r is Loose => !!r && !!httpsUrl(r.src));
  if (!resources.length) return null;
  const cropped = (r: Loose) => /[?&]stp=c\d/.test(String(r.src));
  const pool = resources.some((r) => !cropped(r)) ? resources.filter((r) => !cropped(r)) : resources;
  const best = pool.reduce((a, b) => ((count(b.config_width) ?? 0) > (count(a.config_width) ?? 0) ? b : a));
  return {
    url: httpsUrl(best.src)!,
    width: count(best.config_width),
    height: count(best.config_height),
    kind: 'image',
  };
}

function instagramSlide(node: Loose, preferResources: boolean): ReadSlide | null {
  if (node.is_video === true) {
    const video = httpsUrl(node.video_url);
    if (video) return { url: video, width: null, height: null, kind: 'video' };
  }
  if (preferResources) {
    const resource = uncroppedResource(node);
    if (resource) return resource;
  }
  const url = httpsUrl(node.display_url);
  if (!url) return null;
  const dimensions = obj(node.dimensions);
  return { url, width: count(dimensions?.width), height: count(dimensions?.height), kind: 'image' };
}

function instagramPost(media: Loose | null, url: string, preferResources: boolean): ReadPost | null {
  if (!media || !str(media.shortcode)) return null;
  const children = arr(obj(media.edge_sidecar_to_children)?.edges)
    .map((edge) => obj(obj(edge)?.node))
    .filter((node): node is Loose => !!node);
  const nodes = children.length ? children : [media];
  const slides = nodes
    .map((node) => instagramSlide(node, preferResources))
    .filter((slide): slide is ReadSlide => !!slide)
    .slice(0, MAX_SLIDES);
  if (!slides.length) return null;
  const caption = str(obj(obj(arr(obj(media.edge_media_to_caption)?.edges)[0])?.node)?.text) ?? '';
  return {
    platform: 'instagram',
    url,
    owner: str(obj(media.owner)?.username)?.toLowerCase() ?? null,
    caption: caption.slice(0, MAX_CAPTION),
    posted_at: isoFromSeconds(media.taken_at_timestamp),
    slides,
    stats: {
      likes: count(obj(media.edge_media_preview_like)?.count),
      comments:
        count(obj(media.edge_media_to_parent_comment)?.count) ?? count(obj(media.edge_media_preview_comment)?.count),
      reposts: null,
      views: count(media.video_play_count) ?? count(media.video_view_count),
    },
  };
}

// ── LinkedIn (TikHub) ────────────────────────────────────────────────────────

function linkedinPost(data: Loose | null, url: string): ReadPost | null {
  if (!data || !str(data.id)) return null;
  const slides = arr(data.images)
    .map(httpsUrl)
    .filter((image): image is string => !!image)
    .slice(0, MAX_SLIDES)
    .map((image): ReadSlide => ({ url: image, width: null, height: null, kind: 'image' }));
  if (!slides.length) return null;
  return {
    platform: 'linkedin',
    url,
    owner: str(data.user_id)?.toLowerCase() ?? null,
    caption: (str(data.post_text) ?? '').slice(0, MAX_CAPTION),
    posted_at: isoFromText(data.date_posted),
    slides,
    stats: {
      likes: count(data.num_likes),
      comments: count(data.num_comments),
      reposts: count(data.num_reposts),
      views: null,
    },
  };
}

/** null = a resposta não trouxe um post com imagem (apagado, privado, só texto). */
export function parsePost(parser: ReferenceParser, body: unknown, url: string): ReadPost | null {
  const root = obj(body);
  if (!root) return null;
  switch (parser) {
    case 'scrapecreators_instagram':
      return instagramPost(obj(root.xdt_shortcode_media), url, false);
    case 'tikhub_instagram':
      return instagramPost(obj(root.data), url, true);
    case 'tikhub_linkedin':
      return linkedinPost(obj(root.data), url);
  }
}

// ── Leitura com reserva ──────────────────────────────────────────────────────

export interface RouteAnswer {
  body: unknown;
  /** o que o Treg cobrou por esta chamada; null quando ele não informou */
  cost_usd: number | null;
}

/** Quem chama o Treg de verdade (injetado: aqui não há rede). */
export type CallRoute = (route: TregRoute, query: Record<string, string>, ceilingUsd: number) => Promise<RouteAnswer>;

export interface ReadResult {
  post: ReadPost;
  provider: string;
  /** soma do que foi cobrado em todas as tentativas */
  cost_usd: number;
  /** rotas tentadas, na ordem */
  tried: string[];
}

export class PostNotReadError extends Error {
  cost_usd: number;
  tried: string[];
  constructor(cost_usd: number, tried: string[]) {
    super('Nenhum provedor devolveu as imagens desse post.');
    this.name = 'PostNotReadError';
    this.cost_usd = cost_usd;
    this.tried = tried;
  }
}

/**
 * Tenta a rota principal e, se ela não trouxer o post, as reservas. Erro que
 * não adianta repetir em outro provedor (sem chave, sem saldo) sobe na hora:
 * `fatal` diz quais são.
 */
export async function readPost(
  platform: ReferencePlatform,
  url: string,
  call: CallRoute,
  fatal: (error: unknown) => boolean = () => false,
): Promise<ReadResult> {
  let cost = 0;
  const tried: string[] = [];
  for (const route of READ_ROUTES[platform]) {
    tried.push(route.endpoint);
    let answer: RouteAnswer;
    try {
      answer = await call(route, { ...(route.extra ?? {}), [route.param]: url }, routeCeiling(route));
    } catch (error) {
      if (fatal(error)) throw error;
      continue;
    }
    cost += answer.cost_usd ?? route.usd;
    const post = parsePost(route.parser, answer.body, url);
    if (post) return { post, provider: route.provider, cost_usd: Math.round(cost * 1e6) / 1e6, tried };
  }
  throw new PostNotReadError(Math.round(cost * 1e6) / 1e6, tried);
}
