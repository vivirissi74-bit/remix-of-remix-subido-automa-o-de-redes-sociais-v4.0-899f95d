// _shared/zernio.ts — client HTTP da API Zernio (publicação/agendamento real).
// 4º módulo autorizado a falar com API externa (depois de llm.ts, web-search.ts
// e do gateway de imagem) — docs/10-plano-integracoes.md Eixo 1.
//
// Regras:
// - A key (ZERNIO_API_KEY, formato sk_<64hex>) vem SEMPRE do Vault via
//   get_vault_secret pelo caller; este módulo só recebe o valor já resolvido.
// - Nunca logar a key nem repassar o header Authorization em erros.
// - Base URL da spec (servers[0]): https://zernio.com/api — paths /v1/*.

import { destinosDoPost, type DestinoInstagram, type EstadoDoDestino } from './instagram-destinos.ts';

const ZERNIO_BASE = 'https://zernio.com/api';

/** Erro normalizado da API Zernio (envelope { error, ... } ou HTTP puro). */
export class ZernioError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ZernioError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export type ZernioFetchOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Headers extras (ex.: x-request-id para idempotência do createPost). */
  headers?: Record<string, string>;
  /** Query string (valores são URL-encoded). */
  query?: Record<string, string>;
};

/**
 * Chamada autenticada à API Zernio. Lança ZernioError em qualquer status não-2xx
 * — o CALLER decide o que é recuperável (ex.: 409 duplicate_content no publish).
 */
export async function zernioFetch(
  apiKey: string,
  path: string,
  options: ZernioFetchOptions = {},
): Promise<Record<string, unknown>> {
  const url = new URL(`${ZERNIO_BASE}${path}`);
  for (const [k, v] of Object.entries(options.query ?? {})) {
    url.searchParams.set(k, v);
  }

  const response = await fetch(url.toString(), {
    method: options.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  let payload: Record<string, unknown> = {};
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch (_err) {
      payload = { raw: text };
    }
  }

  if (!response.ok) {
    const err = (payload.error ?? payload) as Record<string, unknown>;
    const code = typeof err.code === 'string'
      ? err.code
      : `http_${response.status}`;
    // `{"error": "Add a payment method…"}`: a frase vem no próprio `error`; sem isto
    // ela virava o código e a tela só via "Zernio respondeu 402."
    const message = typeof err.message === 'string'
      ? err.message
      : typeof payload.message === 'string'
        ? (payload.message as string)
        : typeof payload.error === 'string'
          ? (payload.error as string)
          : `Zernio respondeu ${response.status}.`;
    throw new ZernioError(response.status, code, message, payload.details ?? err.details ?? payload);
  }

  return payload;
}

/**
 * Sobe um arquivo para a mídia do Zernio via presign e devolve a URL pública
 * ESTÁVEL (media.zernio.com). Necessário porque o bucket `renders` é privado e
 * signed URL de 1h não sobrevive a um post agendado.
 */
export async function uploadMedia(
  apiKey: string,
  file: { filename: string; contentType: string; bytes: Uint8Array },
): Promise<string> {
  const presign = await zernioFetch(apiKey, '/v1/media/presign', {
    method: 'POST',
    body: {
      filename: file.filename,
      contentType: file.contentType,
      size: file.bytes.byteLength,
    },
  });

  const uploadUrl = presign.uploadUrl as string | undefined;
  const publicUrl = presign.publicUrl as string | undefined;
  if (!uploadUrl || !publicUrl) {
    throw new ZernioError(502, 'presign_invalid', 'Resposta do presign sem uploadUrl/publicUrl.');
  }

  const put = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.contentType },
    // Uint8Array é BodyInit válido no Deno; cast pela definição DOM do tsc.
    body: file.bytes as unknown as BodyInit,
  });
  if (!put.ok) {
    throw new ZernioError(502, 'media_upload_failed', `Upload da mídia falhou (${put.status}).`);
  }

  return publicUrl;
}

/** Mapeia channel_type do Content Engine → platform do Zernio. */
export const CHANNEL_TO_PLATFORM: Record<string, string> = {
  instagram_post: 'instagram',
  instagram_carousel: 'instagram',
  instagram_stories: 'instagram',
  x_post: 'twitter',
  threads_post: 'threads',
  linkedin_post: 'linkedin',
  facebook_post: 'facebook',
  // Reel da Biblioteca com vídeo pronto (D6): publica pelo mesmo envio das peças
  instagram_reel: 'instagram',
};

// ── Carrossel no LinkedIn (23/11/2026, decisão do Samuel) ────────────────────
// Sem formato novo no banco: a peça de carrossel (instagram_carousel) também sai
// numa conta do LinkedIn, como DOCUMENTO PDF, uma página por slide. O navegador
// monta o PDF com as artes da prévia e o guarda no armazenamento do app
// (renders/<peça>/linkedin-documento-<ms>.pdf); daqui ele vai ao Zernio.
// Doc do Zernio (docs.zernio.com/platforms/linkedin, /platforms/linkedin/fields,
// /guides/media-uploads): um post leva um tipo de mídia só (até 20 imagens, OU 1
// vídeo, OU 1 documento); mediaItems[].type 'document'; o LinkedIn exige título
// (platformSpecificData.documentTitle); documento em PDF de até 100 MB; texto até
// 3.000 caracteres. A doc não diz limite de páginas.

/**
 * Em que redes cada formato sai (a primeira é a de origem, a de CHANNEL_TO_PLATFORM).
 * Espelho de REDES_DO_FORMATO em src/hooks/use-channels.ts.
 */
export const REDES_DO_FORMATO: Record<string, readonly string[]> = {
  instagram_post: ['instagram'],
  instagram_carousel: ['instagram', 'linkedin'],
  instagram_stories: ['instagram'],
  instagram_reel: ['instagram'],
  linkedin_post: ['linkedin'],
  x_post: ['twitter'],
  threads_post: ['threads'],
  facebook_post: ['facebook'],
};

/** O formato sai nesta rede? (o carrossel sai no Instagram e no LinkedIn) */
export function formatoSaiNaRede(canal: string, rede: string | null | undefined): boolean {
  return Boolean(rede) && (REDES_DO_FORMATO[canal] ?? []).includes(rede as string);
}

/**
 * A rede do envio de uma peça: a pedida, se o formato sai nela; sem pedido, a de
 * origem do formato. null = o formato não sai na rede pedida (ou não publica).
 */
export function redeDoEnvio(canal: string, pedida: unknown): string | null {
  if (pedida === undefined || pedida === null || pedida === '') return CHANNEL_TO_PLATFORM[canal] ?? null;
  return typeof pedida === 'string' && formatoSaiNaRede(canal, pedida) ? pedida : null;
}

/** O envio é o carrossel como documento PDF no LinkedIn? */
export function saiComoDocumento(canal: string, rede: string | null | undefined): boolean {
  return canal === 'instagram_carousel' && rede === 'linkedin';
}

/** Texto de um post do LinkedIn (docs.zernio.com/platforms/linkedin). */
export const LINKEDIN_TEXTO_MAX = 3000;
/** Documento do LinkedIn: PDF de até 100 MB (docs.zernio.com/guides/media-uploads). */
export const LINKEDIN_DOCUMENTO_MAX_BYTES = 100 * 1024 * 1024;
/** Título do documento: a doc não dá teto; curto, para caber no cartão do post. */
const TITULO_MAX = 100;

/**
 * O caminho do documento que o navegador guardou, se for o desta peça: só
 * `<id da peça>/linkedin-documento-<ms>.pdf`, no bucket renders. Qualquer outro
 * caminho (outra peça, outra pasta, `..`, outro nome) é recusado: o servidor só
 * baixa e manda ao Zernio o PDF da própria peça.
 */
export function caminhoDoDocumento(pieceId: string, valor: unknown): string | null {
  if (typeof valor !== 'string' || !/^[0-9a-f-]{36}$/i.test(pieceId)) return null;
  const esperado = new RegExp(`^${pieceId}/linkedin-documento-\\d{10,16}\\.pdf$`, 'i');
  return esperado.test(valor) ? valor : null;
}

/** Os bytes começam como um PDF (%PDF-)? */
export function pareceUmPdf(bytes: Uint8Array): boolean {
  return bytes.length > 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
}

/** Título do documento: a manchete (ou o texto) do primeiro slide, sem marcação; senão "Carrossel". */
export function tituloDoDocumento(adapted: Record<string, unknown> | null | undefined): string {
  const slides = Array.isArray(adapted?.slides) ? (adapted!.slides as Array<Record<string, unknown>>) : [];
  const primeiro = [...slides].sort((a, b) => Number(a.index ?? 0) - Number(b.index ?? 0))[0];
  const bruto = typeof primeiro?.title === 'string' && primeiro.title.trim()
    ? primeiro.title
    : typeof primeiro?.text === 'string'
      ? primeiro.text
      : '';
  const limpo = bruto.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  if (!limpo) return 'Carrossel';
  return limpo.length > TITULO_MAX ? `${limpo.slice(0, TITULO_MAX - 1).trimEnd()}…` : limpo;
}

/**
 * O que muda no POST /v1/posts quando o carrossel sai no LinkedIn: a legenda (até
 * 3.000 caracteres; o teto e as hashtags do Instagram não valem lá), UM documento
 * PDF em mediaItems e o título que o LinkedIn exige.
 */
export function carrosselComoDocumento(
  adapted: Record<string, unknown> | null | undefined,
  documentoUrl: string,
): { content: string; mediaItems: Array<Record<string, unknown>>; platformSpecificData: Record<string, unknown> } {
  const legenda = typeof adapted?.caption === 'string' ? adapted.caption : '';
  const titulo = tituloDoDocumento(adapted);
  return {
    content: legenda.slice(0, LINKEDIN_TEXTO_MAX),
    mediaItems: [{ type: 'document', url: documentoUrl, title: titulo }],
    platformSpecificData: { documentTitle: titulo },
  };
}

/**
 * Normaliza o status de post do Zernio → publish_status do banco.
 * O vocabulário do Zernio é livre na spec (examples: scheduled/published/
 * failed/partial/publishing/draft/cancelled) — desconhecido vira 'publishing'
 * (estado não-terminal; o webhook/get-status corrige depois).
 */
export function toPublishStatus(zernioStatus: string | undefined): string {
  switch ((zernioStatus ?? '').toLowerCase()) {
    case 'published':
      return 'published';
    case 'scheduled':
    case 'draft':
      return 'scheduled';
    case 'failed':
      return 'failed';
    case 'partial':
      return 'partial';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    default:
      return 'publishing';
  }
}

/**
 * Extrai a URL pública e o erro de um post Zernio. Com vários destinos (o Feed e os
 * stories do Instagram, 30/11/2026), a URL é a do primeiro destino que tem link (o
 * Feed vem primeiro) e o erro, o do primeiro destino que falhou.
 */
export function extractPlatformResult(post: Record<string, unknown>): {
  publishedUrl: string | null;
  error: string | null;
} {
  const platforms = Array.isArray(post.platforms)
    ? (post.platforms as Array<Record<string, unknown>>)
    : [];
  const texto = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const urlDe = (p: Record<string, unknown>) =>
    texto(p.publishedUrl) ??
    // é aqui que o Zernio devolve o link (resposta real de 11/11/2026)
    texto(p.platformPostUrl);
  const erroDe = (p: Record<string, unknown>) => texto(p.error) ?? texto(p.errorMessage);
  let publishedUrl: string | null = null;
  let error: string | null = null;
  for (const p of platforms) {
    publishedUrl ??= urlDe(p);
    error ??= erroDe(p);
  }
  return { publishedUrl: publishedUrl ?? texto(post.platformPostUrl), error };
}

// ── Vídeo pronto (Vídeos) → Reel no Instagram ou vídeo no TikTok ─────────────
// Sem linha em published_posts (piece_id é NOT NULL): o estado mora em
// director_jobs.artifacts.instagram e artifacts.tiktok (D8: o TikTok também
// sai pelo Zernio, com a mesma reserva e o mesmo request_id).

/** Redes em que um vídeo pronto de Vídeos publica pelo Zernio (LinkedIn: 17/11/2026). */
export type DirectorPlatform = 'instagram' | 'tiktok' | 'linkedin';
export const DIRECTOR_PLATFORMS: readonly DirectorPlatform[] = ['instagram', 'tiktok', 'linkedin'];

/**
 * Chave da metadata do post que leva o job de volta no webhook. A do Instagram
 * é a de sempre (director_job_id); as outras redes levam o nome no meio.
 */
export const DIRECTOR_METADATA_KEY: Record<DirectorPlatform, string> = {
  instagram: 'director_job_id',
  tiktok: 'director_tiktok_job_id',
  linkedin: 'director_linkedin_job_id',
};

/** A rede e o job de um post de vídeo, pela metadata ecoada no webhook; null = não é de vídeo. */
export function directorJobFromMetadata(
  metadata: Record<string, unknown>,
): { platform: DirectorPlatform; jobId: string } | null {
  for (const platform of ['tiktok', 'linkedin', 'instagram'] as const) {
    const value = metadata[DIRECTOR_METADATA_KEY[platform]];
    if (typeof value === 'string' && value) return { platform, jobId: value };
  }
  return null;
}

/** Antecedência mínima de um agendamento: o envio do vídeo ao Zernio leva alguns minutos. */
export const DIRECTOR_SCHEDULE_MIN_MS = 10 * 60_000;
/** Até quando dá para agendar um vídeo. */
export const DIRECTOR_SCHEDULE_MAX_MS = 180 * 24 * 60 * 60_000;

/**
 * O horário pedido para agendar o vídeo: ISO válido, pelo menos 10 min à frente
 * e até 180 dias. Sem horário (undefined, null, ''), publica agora.
 */
export function directorScheduleFrom(
  value: unknown,
  now = Date.now(),
): { at: string | null } | { error: string } {
  if (value === undefined || value === null || value === '') return { at: null };
  if (typeof value !== 'string') return { error: 'scheduled_for inválido (ISO 8601).' };
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return { error: 'scheduled_for inválido (ISO 8601).' };
  if (ms < now + DIRECTOR_SCHEDULE_MIN_MS) {
    return { error: 'Escolha um horário a pelo menos 10 minutos de agora.' };
  }
  if (ms > now + DIRECTOR_SCHEDULE_MAX_MS) {
    return { error: 'Escolha um horário nos próximos 180 dias.' };
  }
  return { at: new Date(ms).toISOString() };
}

export type DirectorPublishState = {
  /**
   * 'cancelled': o agendamento foi cancelado ou apagado no Zernio. 'expired': passou
   * da hora (com folga) e o Zernio não confirmou. Os dois liberam a rede (17/11/2026).
   * 'partial': Reel e Story no mesmo envio, um saiu e o outro não (30/11/2026).
   */
  status: 'pending' | 'publishing' | 'scheduled' | 'published' | 'partial' | 'failed' | 'cancelled' | 'expired';
  request_id: string;
  account_id?: string;
  zernio_post_id?: string | null;
  url?: string | null;
  error?: string | null;
  published_at?: string | null;
  /** quando o envio começou (ms): reserva 'pending' sem post depois do prazo pode ser retomada */
  started_at?: number | null;
  /** versão que foi ao ar (D7): a editada ou o original */
  version?: 'edited' | 'original' | null;
  /** agendado: quando o Zernio publica (ISO) */
  scheduled_for?: string | null;
  /** Instagram: onde o vídeo sai (Reel, Story ou os dois); sem o campo, Reel */
  destino?: DestinoInstagram | null;
  /** Instagram com mais de um destino: o estado de cada um (Reel e Story) */
  destinos?: EstadoDoDestino[] | null;
};
/** Nome antigo, mantido para o zernio-webhook. */
export type DirectorInstagramState = DirectorPublishState;

/** Prazo de uma reserva 'pending' sem post: a função caiu no meio do envio. */
export const IG_PENDING_STALE_MS = 15 * 60_000;

/**
 * A publicação ainda está em andamento (bloqueia um novo envio)? 'pending' sem post
 * depois do prazo não está: a função caiu entre a reserva e o post, e o novo envio
 * reaproveita o request_id (o Zernio devolve o post existente se ele chegou a nascer).
 * Estados de outro formato (o TikTok antigo gravava 'processing', 'error', 'timeout')
 * não bloqueiam, exceto 'published'.
 */
export function igPublishInFlight(
  state: Partial<DirectorPublishState> | undefined,
  jobUpdatedAt: string,
  now = Date.now(),
): boolean {
  if (!state) return false;
  if (state.status === 'scheduled') return !scheduleLapsed(state.scheduled_for, now);
  // 'partial': um dos destinos já está no ar; mandar de novo duplicaria esse destino
  if (state.status === 'publishing' || state.status === 'published' || state.status === 'partial') return true;
  if (state.status !== 'pending') return false;
  if (state.zernio_post_id) return true;
  const since = state.started_at ?? Date.parse(jobUpdatedAt);
  return !(Number.isFinite(since) && now - since > IG_PENDING_STALE_MS);
}
export const publishInFlight = igPublishInFlight;

/** Folga depois da hora marcada antes de o agendado sem confirmação deixar de travar a rede. */
export const DIRECTOR_SCHEDULE_GRACE_MS = 15 * 60_000;

/**
 * A hora do agendamento já passou, com folga, sem confirmação? O "Agendado" nunca
 * trava a rede para sempre: se o Zernio não publicou nem avisou, a rede fica livre.
 * Sem data conhecida, ainda vale (a conferência no Zernio resolve).
 */
export function scheduleLapsed(scheduledFor: unknown, now = Date.now()): boolean {
  if (typeof scheduledFor !== 'string' || !scheduledFor) return false;
  const at = Date.parse(scheduledFor);
  return Number.isFinite(at) && now > at + DIRECTOR_SCHEDULE_GRACE_MS;
}

/**
 * O estado de agora de um vídeo, pelo post do Zernio (director-status). `post` null =
 * o Zernio não tem mais o post (404): agendamento apagado. Agendado com a hora
 * passada (e a folga) vira 'expired'; cancelado, 'cancelled'.
 */
export function directorStatusFromPost(
  post: Record<string, unknown> | null,
  current: Partial<DirectorPublishState>,
  now = Date.now(),
): Partial<DirectorPublishState> {
  if (!post) return { status: 'cancelled' };
  const status = toPublishStatus(post.status as string | undefined);
  const { publishedUrl, error } = extractPlatformResult(post);
  // Reel e Story no mesmo envio: o estado de cada destino vai junto
  const destinos = destinosDoPost(post);
  const varios = destinos.length > 1;
  const comDestinos = varios ? { destinos } : {};
  switch (status) {
    case 'published':
      return { status: 'published', url: publishedUrl, published_at: new Date(now).toISOString(), ...comDestinos };
    case 'partial':
      // com Reel e Story, "em parte" é um destino no ar e o outro recusado
      if (varios) return { status: 'partial', url: publishedUrl, error, destinos };
      // vídeo a um destino só: "saiu em parte" é a rede recusando
      return { status: 'failed', url: publishedUrl, error };
    case 'failed':
      return { status: 'failed', url: publishedUrl, error, ...comDestinos };
    case 'cancelled':
      return { status: 'cancelled' };
    case 'scheduled': {
      const quando = typeof post.scheduledFor === 'string' && post.scheduledFor
        ? post.scheduledFor
        : current.scheduled_for ?? null;
      return scheduleLapsed(quando, now)
        ? { status: 'expired', scheduled_for: quando }
        : { status: 'scheduled', scheduled_for: quando };
    }
    default:
      return { status: 'publishing', url: publishedUrl, ...comDestinos };
  }
}

/**
 * O evento do webhook é de outro post (um envio antigo) que não o desta rede agora?
 * Um `post.failed` velho não derruba um agendamento novo.
 */
export function directorEventIsStale(
  current: Partial<DirectorPublishState> | undefined,
  eventPostId: string | undefined,
): boolean {
  return Boolean(current?.zernio_post_id && eventPostId && current.zernio_post_id !== eventPostId);
}

/**
 * O webhook de cancelamento vale para este vídeo? Só para o agendamento de agora
 * (mesmo post, ou sem post gravado) e enquanto a rede ainda espera por ele: um
 * cancelamento atrasado de um post antigo não derruba um envio novo.
 */
export function directorCancelApplies(
  current: Partial<DirectorPublishState> | undefined,
  eventPostId: string | undefined,
): boolean {
  if (!current || directorEventIsStale(current, eventPostId)) return false;
  return current.status === 'scheduled' || current.status === 'expired' || current.status === 'publishing';
}

/**
 * A linha de published_posts da peça pode ser reaproveitada num novo envio?
 * `failed` sem post: sempre. `pending` sem post e sem notícia há mais que o
 * prazo: a função caiu durante o envio da mídia, e sem isto toda tentativa
 * seguinte dava 409 até alguém cancelar. Mesmo prazo do vídeo.
 */
export function pieceAttemptReusable(
  row: { status?: unknown; zernio_post_id?: unknown; updated_at?: unknown; created_at?: unknown } | null | undefined,
  now = Date.now(),
): boolean {
  if (!row || row.zernio_post_id) return false;
  if (row.status === 'failed') return true;
  if (row.status !== 'pending') return false;
  const since = Date.parse(String(row.updated_at ?? row.created_at ?? ''));
  return Number.isFinite(since) && now - since > IG_PENDING_STALE_MS;
}

/**
 * Cancelar esta linha agora seria mentir? `pending` sem post e ainda recente:
 * o publish está enviando as artes e vai criar o post no Zernio mesmo com a
 * linha marcada `cancelled`. Linha vencida (mesma regra do reaproveitamento)
 * pode ser cancelada: a função caiu no meio do envio.
 */
export function pieceCancelBlocked(
  row: { status?: unknown; zernio_post_id?: unknown; updated_at?: unknown; created_at?: unknown } | null | undefined,
  now = Date.now(),
): boolean {
  if (!row || row.status !== 'pending' || row.zernio_post_id) return false;
  return !pieceAttemptReusable(row, now);
}

/**
 * A conferência no Zernio pode gravar `nextStatus` sobre a linha? Linha
 * cancelada não volta; linha publicada só aceita outra leitura de publicada
 * (link, data), nunca regride.
 */
export function syncMayOverwrite(rowStatus: unknown, nextStatus: string): boolean {
  if (rowStatus === 'cancelled') return false;
  if (rowStatus === 'published') return nextStatus === 'published';
  return true;
}

/**
 * request_id do novo envio: falha ou reserva vencida SEM post reaproveita o id
 * (idempotência do Zernio); o resto ganha um novo.
 */
export function reuseRequestId(state: Partial<DirectorPublishState> | undefined): string {
  return envioReaproveitado(state) ? (state?.request_id as string) : crypto.randomUUID();
}

/** O novo envio reaproveita o request_id (e por isso o destino) da tentativa anterior? */
export function envioReaproveitado(state: Partial<DirectorPublishState> | undefined): boolean {
  return Boolean(
    (state?.status === 'failed' || state?.status === 'pending') &&
      !state.zernio_post_id && typeof state.request_id === 'string' && state.request_id,
  );
}

/** Estados que um retrato "ainda publicando" (ou "agendado") não pode desfazer. */
const DIRECTOR_JA_DECIDIDO = ['published', 'partial', 'failed'];

/**
 * Campos do TikTok no POST /v1/posts (docs.zernio.com/platforms/tiktok/fields),
 * a partir do creator-info da conta (GET /v1/accounts/{id}/tiktok/creator-info).
 * Padrões: público quando a conta permite (conta pelo app Business só publica
 * vídeo público), comentário/dueto/stitch ligados onde o criador não desligou,
 * e o selo de conteúdo feito com IA. Os dois consentimentos são exigência do
 * TikTok: a tela mostra o vídeo e confirma antes de enviar.
 */
export function tiktokSettingsFrom(creatorInfo: unknown): Record<string, unknown> {
  const info = (creatorInfo && typeof creatorInfo === 'object' ? creatorInfo : {}) as Record<string, unknown>;
  const levels = (Array.isArray(info.privacyLevels) ? info.privacyLevels : [])
    .map((l) => (l && typeof l === 'object' ? (l as Record<string, unknown>).value : l))
    .filter((v): v is string => typeof v === 'string' && v.length > 0);
  const privacy = levels.length === 0 || levels.includes('PUBLIC_TO_EVERYONE')
    ? 'PUBLIC_TO_EVERYONE'
    : levels[0];
  const limits = (info.postingLimits ?? {}) as Record<string, unknown>;
  const interaction = (limits.interactionSettings ?? {}) as Record<string, unknown>;
  const allowed = (key: string) => (interaction[key] as { enabled?: unknown } | undefined)?.enabled !== false;
  return {
    privacy_level: privacy,
    allow_comment: allowed('allow_comment'),
    allow_duet: allowed('allow_duet'),
    allow_stitch: allowed('allow_stitch'),
    content_preview_confirmed: true,
    express_consent_given: true,
    video_made_with_ai: true,
  };
}

/** O creator-info diz que a conta não pode postar mais agora? */
export function tiktokCannotPost(creatorInfo: unknown): boolean {
  const creator = ((creatorInfo ?? {}) as Record<string, unknown>).creator as Record<string, unknown> | undefined;
  return creator?.canPostMore === false;
}

type DirectorJobsClient = {
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- cliente do Supabase sem tipos gerados no Deno
  from: (table: string) => any;
};

/**
 * Mescla `patch` em artifacts.<platform> do job. 'published' é terminal: uma
 * escrita atrasada (proxy depois do webhook) só completa campos, nunca rebaixa.
 */
export async function mergeDirectorPublish(
  service: DirectorJobsClient,
  jobId: string,
  platform: DirectorPlatform,
  patch: Partial<DirectorPublishState>,
  /**
   * semRebaixar: o proxy grava o retrato da resposta do POST, que pode chegar depois do
   * webhook. 'publishing'/'scheduled' não desfazem 'partial'/'failed'/'published' já gravados,
   * nem os destinos deles. O "Tentar de novo" (director-retry) não usa: ele volta de propósito.
   */
  opts: { semRebaixar?: boolean } = {},
): Promise<DirectorPublishState | null> {
  const { data: job } = await service
    .from('director_jobs')
    .select('artifacts')
    .eq('id', jobId)
    .maybeSingle();
  if (!job) return null;
  const artifacts = (job.artifacts ?? {}) as Record<string, unknown>;
  const current = (artifacts[platform] ?? {}) as Partial<DirectorPublishState>;
  const next = { ...current } as DirectorPublishState;
  if (opts.semRebaixar && retratoMaisVelho(current.status, patch.status)) {
    // só completa o que o estado gravado não tem (o id do post, o link, a hora)
    patch = Object.fromEntries(
      Object.entries(patch).filter(([key]) => !['status', 'destinos', 'error'].includes(key)),
    );
  }
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'status' && current.status === 'published' && value !== 'published') continue;
    if (value !== undefined && value !== null) (next as Record<string, unknown>)[key] = value;
    else if (key === 'error') next.error = null;
  }
  await service
    .from('director_jobs')
    .update({ artifacts: { ...artifacts, [platform]: next } })
    .eq('id', jobId);
  return next;
}

/**
 * O retrato novo é mais velho que o estado gravado? 'publishing'/'scheduled' depois de
 * 'partial'/'failed'/'published', ou qualquer coisa que não 'published' depois de 'published'.
 */
export function retratoMaisVelho(gravado: unknown, novo: unknown): boolean {
  if (gravado === 'published') return novo !== 'published';
  return DIRECTOR_JA_DECIDIDO.includes(String(gravado)) && (novo === 'publishing' || novo === 'scheduled');
}

/** Instagram (nome antigo, usado pelo zernio-webhook). */
export function mergeDirectorInstagram(
  service: DirectorJobsClient,
  jobId: string,
  patch: Partial<DirectorPublishState>,
): Promise<DirectorPublishState | null> {
  return mergeDirectorPublish(service, jobId, 'instagram', patch);
}

// ── Webhook: evento velho não regride a linha ────────────────────────────────

/** Estados que um `post.scheduled` atrasado não pode desfazer. */
const AFTER_SCHEDULED = ['publishing', 'partial', 'failed'];

/** O evento é notícia velha (ou de outro post) para esta linha? */
export function staleTransition(
  row: { status?: unknown; zernio_post_id?: unknown },
  nextStatus: string,
  eventPostId: string | undefined,
): boolean {
  if (row.zernio_post_id && eventPostId && row.zernio_post_id !== eventPostId) return true;
  return nextStatus === 'scheduled' && AFTER_SCHEDULED.includes(String(row.status));
}
