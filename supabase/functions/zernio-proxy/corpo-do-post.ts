// Corpo do POST /v1/posts do Zernio: o da peça (buildPostBody) e o do vídeo pronto
// (corpoDoVideo). Separado do index.ts para os testes (supabase/tests/zernio-proxy/).
// Instagram com Story: uma entrada por story em `platforms` (_shared/instagram-destinos.ts).

import { carrosselComoDocumento, DIRECTOR_METADATA_KEY, type DirectorPlatform } from '../_shared/zernio.ts';
import {
  entradasDoInstagram,
  metadataDosDestinos,
  saiNoStory,
  type DestinoInstagram,
} from '../_shared/instagram-destinos.ts';

type Json = Record<string, unknown>;

/** O que o corpo lê da peça (content_pieces). */
export type PecaDoPost = {
  id: string;
  channel_type: string;
  adapted_content: Json | null;
};

/** Monta o body do POST /v1/posts por canal (docs/10 Eixo 1, mapa canal→plataforma). */
export function buildPostBody(
  piece: PecaDoPost,
  platform: string,
  accountId: string,
  mediaUrls: string[],
  opts: {
    mode: 'now' | 'schedule'; scheduledAt: string | null; timezone: string; publishedPostId: string;
    /** tipo de cada mídia, na ordem (o slide com movimento é vídeo) */
    mediaTypes?: ('image' | 'video')[];
    /** carrossel no LinkedIn: mediaUrls[0] é o documento PDF */
    comoDocumento?: boolean;
    /** Instagram: Feed/Reel, Story ou os dois (o formato Stories chega aqui como 'story') */
    destino?: DestinoInstagram;
  },
): Json {
  const adapted = piece.adapted_content ?? {};
  let content = '';
  let platformSpecificData: Json | undefined;
  let mediaItems: Json[] | null = null;

  switch (piece.channel_type) {
    case 'instagram_post':
    case 'instagram_carousel':
      if (opts.comoDocumento && mediaUrls[0]) {
        const documento = carrosselComoDocumento(adapted, mediaUrls[0]);
        content = documento.content;
        mediaItems = documento.mediaItems;
        platformSpecificData = documento.platformSpecificData;
        break;
      }
      content = typeof adapted.caption === 'string' ? adapted.caption : '';
      break;
    case 'instagram_reel':
      // vídeo único no Instagram vira Reel sozinho; o selo de IA vai junto
      content = typeof adapted.caption === 'string' ? adapted.caption.slice(0, 2200) : '';
      platformSpecificData = { isAiGenerated: true };
      break;
    case 'instagram_stories':
      // Stories não têm legenda. O Zernio usa só a primeira mídia de uma entrada de
      // story: cada tela vira a própria entrada (entradasDoInstagram, abaixo), senão
      // saía 1 tela de 4 (defeito corrigido em 30/11/2026).
      content = '';
      break;
    case 'x_post':
    case 'threads_post': {
      const text = typeof adapted.text === 'string' ? adapted.text : '';
      const thread = Array.isArray(adapted.thread) ? (adapted.thread as string[]) : [];
      content = text;
      if (thread.length > 0) {
        // threadItems[0] é o post raiz; o content de topo vira só display.
        platformSpecificData = {
          threadItems: [text, ...thread].map((t) => ({ content: t })),
        };
      }
      break;
    }
    case 'linkedin_post':
    case 'facebook_post':
      content = typeof adapted.text === 'string' ? adapted.text : '';
      break;
  }

  const type = piece.channel_type === 'instagram_reel' ? 'video' : 'image';
  const midias = mediaUrls.map((url, i) => ({ url, type: opts.mediaTypes?.[i] ?? type }));
  // Instagram com Story (ou o formato Stories): uma entrada por story, cada uma com a sua
  // mídia, e a do Feed/Reel quando ela também sai. Story não tem legenda.
  const destino: DestinoInstagram | null =
    platform === 'instagram' && !opts.comoDocumento && midias.length > 0
      ? piece.channel_type === 'instagram_stories' ? 'story' : opts.destino ?? 'principal'
      : null;
  const comStory = destino !== null && saiNoStory(destino) ? destino : null;
  if (destino === 'story') content = '';

  const body: Json = {
    content,
    platforms: comStory
      ? entradasDoInstagram({ accountId, destino: comStory, midias, principal: platformSpecificData })
      : [
        {
          platform,
          accountId,
          ...(platformSpecificData ? { platformSpecificData } : {}),
        },
      ],
    // metadata ecoada nos webhooks — mapeia o evento de volta à nossa linha.
    metadata: {
      piece_id: piece.id,
      published_post_id: opts.publishedPostId,
      ...(comStory ? metadataDosDestinos(comStory, midias.length) : {}),
    },
  };
  if (mediaItems) {
    body.mediaItems = mediaItems;
  } else if (midias.length > 0) {
    body.mediaItems = midias;
  }
  if (opts.mode === 'schedule') {
    body.scheduledFor = opts.scheduledAt;
    body.timezone = opts.timezone;
  } else {
    body.publishNow = true;
  }
  return body;
}

/**
 * Corpo do vídeo pronto de Vídeos. No Instagram, `destino` escolhe Reel, Story ou os
 * dois: o Reel leva a legenda e o selo de IA; o Story sai sem legenda, com o mesmo vídeo.
 */
export function corpoDoVideo(opts: {
  platform: DirectorPlatform;
  accountId: string;
  jobId: string;
  caption: string;
  videoUrl: string;
  destino?: DestinoInstagram;
  scheduledFor: string | null;
  timezone: string;
  tiktokSettings?: Json | null;
}): Json {
  const midias = [{ type: 'video' as const, url: opts.videoUrl }];
  const destino = opts.platform === 'instagram' ? opts.destino ?? 'principal' : 'principal';
  const body: Json = {
    content: destino === 'story' ? '' : opts.caption,
    mediaItems: midias,
    platforms: opts.platform === 'instagram'
      ? entradasDoInstagram({
        accountId: opts.accountId,
        destino,
        midias,
        principal: { isAiGenerated: true },
      })
      : [{ platform: opts.platform, accountId: opts.accountId }],
    metadata: {
      [DIRECTOR_METADATA_KEY[opts.platform]]: opts.jobId,
      ...(saiNoStory(destino) ? metadataDosDestinos(destino, 1) : {}),
    },
  };
  if (opts.scheduledFor) {
    body.scheduledFor = opts.scheduledFor;
    body.timezone = opts.timezone;
  } else {
    body.publishNow = true;
  }
  if (opts.tiktokSettings) body.tiktokSettings = opts.tiktokSettings;
  return body;
}
