// Onde a peça ou o vídeo sai no Instagram: Feed (Reel, no vídeo), Story ou os dois
// (30/11/2026, decisão do Samuel). Regras puras, usadas pelo zernio-proxy, pelo
// zernio-webhook e pela tela (src/ importa este arquivo).
//
// Zernio (docs.zernio.com/platforms/instagram/posts):
// - Story = platformSpecificData.contentType 'story' na entrada do Instagram em
//   `platforms`. Feed e Reel não levam contentType (vídeo único sem ele vira Reel).
// - Story é de UMA mídia: com várias, só a primeira sai. Por isso cada story (cada
//   slide do carrossel, cada tela do formato Stories) é uma entrada própria em
//   `platforms`, com a mesma conta e `customMedia` só com a sua mídia.
// - Feed e Story na mesma chamada: a mesma conta repetida em `platforms`; cada
//   entrada publica e devolve o próprio status (post.platforms[i]).
// - Story não tem legenda nem link e some em 24 h; agenda como os outros.
//
// Desenho: UM post do Zernio por envio, com uma entrada por destino (o feed e cada
// story). O envio inteiro nasce numa chamada só, com o x-request-id estável da linha
// (published_posts.request_id ou artifacts.instagram.request_id): repetir não duplica
// nenhum destino, e o status de cada destino volta em post.platforms, na ordem enviada.

/** 'principal' = Feed (peça) ou Reel (vídeo); 'ambos' = principal + Story. */
export type DestinoInstagram = 'principal' | 'story' | 'ambos';
export const DESTINOS_INSTAGRAM: readonly DestinoInstagram[] = ['principal', 'story', 'ambos'];

/** O destino pedido no corpo; sem pedido, o principal. null = valor inválido. */
export function lerDestinoInstagram(valor: unknown): DestinoInstagram | null {
  if (valor === undefined || valor === null || valor === '') return 'principal';
  return (DESTINOS_INSTAGRAM as readonly unknown[]).includes(valor) ? (valor as DestinoInstagram) : null;
}

export function saiNoPrincipal(destino: DestinoInstagram): boolean {
  return destino !== 'story';
}

export function saiNoStory(destino: DestinoInstagram): boolean {
  return destino !== 'principal';
}

export type MidiaDoPost = { url: string; type: 'image' | 'video' };
type Json = Record<string, unknown>;

/**
 * As entradas do Instagram em `platforms`: a do feed/Reel (com o
 * platformSpecificData de sempre) e uma por story, cada uma com a sua mídia, na ordem.
 */
export function entradasDoInstagram(opts: {
  accountId: string;
  destino: DestinoInstagram;
  midias: readonly MidiaDoPost[];
  /** platformSpecificData da entrada do feed/Reel (ex.: { isAiGenerated: true }) */
  principal?: Json;
}): Json[] {
  const entradas: Json[] = [];
  if (saiNoPrincipal(opts.destino)) {
    entradas.push({
      platform: 'instagram',
      accountId: opts.accountId,
      ...(opts.principal ? { platformSpecificData: opts.principal } : {}),
    });
  }
  if (saiNoStory(opts.destino)) {
    for (const midia of opts.midias) {
      entradas.push({
        platform: 'instagram',
        accountId: opts.accountId,
        platformSpecificData: { contentType: 'story' },
        customMedia: [{ url: midia.url, type: midia.type }],
      });
    }
  }
  return entradas;
}

/** O que vai na metadata do post: o destino e o tipo de cada entrada, na ordem. */
export function metadataDosDestinos(destino: DestinoInstagram, quadros: number): Json {
  const tipos: string[] = [];
  if (saiNoPrincipal(destino)) tipos.push('principal');
  if (saiNoStory(destino)) for (let i = 0; i < quadros; i++) tipos.push('story');
  return { instagram_destino: destino, instagram_entradas: tipos };
}

export type StatusDoDestino = 'esperando' | 'publicado' | 'falhou';

export interface EstadoDoDestino {
  tipo: 'principal' | 'story';
  /** o story de número N (1, 2…) quando há mais de um; null no principal */
  quadro: number | null;
  status: StatusDoDestino;
  url: string | null;
  erro: string | null;
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

function statusDaEntrada(entrada: Json, statusDoPost: string): StatusDoDestino {
  const s = String(entrada.status ?? '').toLowerCase();
  if (s === 'published' || s === 'success' || s === 'posted') return 'publicado';
  if (s === 'failed' || s === 'error') return 'falhou';
  if (s) return 'esperando';
  // entrada sem status: herda o do post quando ele já terminou
  if (statusDoPost === 'published') return 'publicado';
  if (statusDoPost === 'failed') return 'falhou';
  return 'esperando';
}

/**
 * O estado de cada destino do post do Zernio (post.platforms, na ordem enviada).
 * O tipo vem do contentType da entrada; sem ele, da metadata que enviamos.
 */
export function destinosDoPost(post: Json | null | undefined): EstadoDoDestino[] {
  if (!post) return [];
  const entradas = Array.isArray(post.platforms) ? (post.platforms as Json[]) : [];
  const metadata = (post.metadata ?? {}) as Json;
  const tipos = Array.isArray(metadata.instagram_entradas) ? (metadata.instagram_entradas as unknown[]) : [];
  const statusDoPost = String(post.status ?? '').toLowerCase();
  const brutos = entradas.map((entrada, i) => {
    const psd = (entrada.platformSpecificData ?? {}) as Json;
    const story = psd.contentType === 'story' || entrada.contentType === 'story' || tipos[i] === 'story';
    return {
      tipo: story ? ('story' as const) : ('principal' as const),
      status: statusDaEntrada(entrada, statusDoPost),
      url: texto(entrada.platformPostUrl) ?? texto(entrada.publishedUrl),
      erro: texto(entrada.error) ?? texto(entrada.errorMessage),
    };
  });
  const totalDeStories = brutos.filter((d) => d.tipo === 'story').length;
  let n = 0;
  return brutos.map((d) => ({
    ...d,
    quadro: d.tipo === 'story' && totalDeStories > 1 ? ++n : null,
  }));
}

/**
 * O status do envio pelo estado dos destinos: algum esperando = 'publishing'; todos
 * publicados = 'published'; todos falharam = 'failed'; o resto = 'partial'. Sem
 * destinos, null (quem chama fica com o status do post).
 */
export function statusDosDestinos(destinos: readonly EstadoDoDestino[]): string | null {
  if (destinos.length === 0) return null;
  if (destinos.some((d) => d.status === 'esperando')) return 'publishing';
  if (destinos.every((d) => d.status === 'publicado')) return 'published';
  if (destinos.every((d) => d.status === 'falhou')) return 'failed';
  return 'partial';
}

/**
 * O destino gravado numa tentativa (published_posts.raw antes do post nascer, ou a
 * metadata ecoada pelo Zernio depois). null = tentativa sem destino gravado (antiga).
 * A tentativa reaproveitada sai com o destino DELA, não com o da tela: o request_id é
 * o mesmo, e o Zernio devolveria o post da primeira tentativa se ele chegou a nascer.
 */
export function destinoGravado(raw: unknown): DestinoInstagram | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Json;
  const metadata = (r.metadata && typeof r.metadata === 'object' ? r.metadata : {}) as Json;
  const valor = r.instagram_destino ?? metadata.instagram_destino;
  return (DESTINOS_INSTAGRAM as readonly unknown[]).includes(valor) ? (valor as DestinoInstagram) : null;
}

/**
 * O destino do envio: o gravado na tentativa reaproveitada, senão o pedido agora. Tentativa
 * reaproveitada sem destino gravado é de antes da escolha (30/11/2026): saiu no principal.
 */
export function destinoDoEnvio(
  reaproveitada: boolean,
  gravado: unknown,
  pedido: DestinoInstagram,
): DestinoInstagram {
  if (!reaproveitada) return pedido;
  return destinoGravado(gravado) ?? 'principal';
}
