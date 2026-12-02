// _shared/heygen.ts — cliente da API v3 da HeyGen, compartilhado.
//
// Campos conferidos na spec oficial (developers.heygen.com/openapi/external-api.json,
// baixada em 2026-10-29) e em docs/catalogo-heygen.md. O que a spec não confirma
// está marcado TODO. Contrato com a tela: docs/hub-motor-contratos.md.
//
// A chave é a do workspace: HEYGEN_API_KEY no Vault (a mesma do Remake).
// Toda criação manda Idempotency-Key (a HeyGen repete a resposta original por
// 24 h): um retry de rede não paga duas vezes.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { NotConnectedError } from './not-connected.ts';

export const HEYGEN = 'https://api.heygen.com';

export class HeygenError extends Error {
  status: number | null;
  /** `error.code` do erro padrão da API (resource_limit_reached, invalid_parameter…) */
  code: string | null;
  /** corpo da resposta, para o log do servidor (nunca vai para a tela) */
  body: string | null;
  /** caminho chamado (/v3/avatars…), para o log dizer qual chamada falhou */
  path: string | null;
  constructor(
    message: string, status: number | null = null,
    extra: { code?: string | null; body?: string | null; path?: string | null } = {},
  ) {
    super(message);
    this.name = 'HeygenError';
    this.status = status;
    this.code = extra.code ?? null;
    this.body = extra.body ?? null;
    this.path = extra.path ?? null;
  }
}

/**
 * Tira de um texto o que dá acesso a um arquivo: assinatura de URL do
 * armazenamento (`token=`), do S3/CloudFront (`Signature=`, `X-Amz-…=`,
 * `Key-Pair-Id=`, `Policy=`). A HeyGen às vezes devolve na frase de erro a URL
 * que não conseguiu baixar; ela não vai nem para a tela nem para o log.
 */
export function maskSecrets(text: string): string {
  return text.replace(
    /((?:[?&]|\b)(?:token|signature|sig|policy|key-pair-id|x-amz-[a-z-]+|awsaccesskeyid|expires)=)[^&\s"'<>]+/gi,
    '$1…',
  );
}

/** Linha de log de um erro da HeyGen: chamada, status e corpo. A chave nunca entra (vai só no cabeçalho). */
export function heygenLogLine(err: unknown): string {
  if (err instanceof HeygenError) {
    return maskSecrets(`${err.path ?? 'heygen'} status=${err.status ?? '-'} code=${err.code ?? '-'} body=${(err.body ?? err.message).slice(0, 2000)}`);
  }
  return maskSecrets(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
}

/** Resposta crua da HeyGen guardada no job para o diagnóstico (sem chave: ela só vai no cabeçalho). */
export interface HeygenRespostaCrua {
  provedor: 'heygen';
  em: string;
  caminho: string | null;
  status: number | null;
  codigo: string | null;
  corpo: string;
}

/** Erro da HeyGen → o que guardar no job; null quando o erro não veio da HeyGen. */
export function heygenRespostaCrua(err: unknown): HeygenRespostaCrua | null {
  const status = heygenStatus(err);
  if (!(err instanceof HeygenError) && status === null) return null;
  const he = err instanceof HeygenError ? err : null;
  const corpo = he?.body ?? (err instanceof Error ? err.message : String(err));
  return {
    provedor: 'heygen',
    em: new Date().toISOString(),
    caminho: he?.path ?? null,
    status,
    codigo: heygenErrorCode(err),
    corpo: maskSecrets(corpo).slice(0, 1500),
  };
}

export const HEYGEN_NOT_CONNECTED =
  'A HeyGen ainda não está conectada. Salve a chave em Ajustes › Integrações › HeyGen ' +
  'e clique em "Retomar produção".';

/** Chave do workspace, ou null quando não está salva. */
export async function heygenKeyOrNull(service: SupabaseClient): Promise<string | null> {
  const { data } = await service.rpc('get_vault_secret', { _name: 'HEYGEN_API_KEY' });
  return typeof data === 'string' && data ? data : null;
}

export async function heygenKey(service: SupabaseClient): Promise<string> {
  const key = await heygenKeyOrNull(service);
  if (!key) throw new NotConnectedError('heygen', HEYGEN_NOT_CONNECTED);
  return key;
}

/**
 * Idempotency-Key a partir das partes (id do job, etapa, tentativa). A spec
 * aceita 1-255 caracteres de [A-Za-z0-9_:.-].
 */
export function idempotencyKey(...parts: (string | number)[]): string {
  return parts
    .map((p) => String(p).replace(/[^A-Za-z0-9_.-]/g, '-'))
    .join(':')
    .slice(0, 255);
}

/** Hash curto e estável (FNV-1a 32 bits) — para chave idempotente a partir de texto (URL do site). */
export function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

interface RequestOpts {
  idempotencyKey?: string;
  /** devolve o corpo inteiro (listas: data + next_token), não só `data` */
  raw?: boolean;
  /** espera pela resposta (padrão 30 s); criar o clone de vídeo demora mais */
  timeoutMs?: number;
}

/** Pedido à API. Erro HTTP vira HeygenError "heygen <status>: <corpo>" (o tradutor da tela entende). */
export async function heygenRequest<T>(
  key: string,
  path: string,
  init?: RequestInit,
  opts: RequestOpts = {},
): Promise<T> {
  const headers: Record<string, string> = { 'X-Api-Key': key, 'Content-Type': 'application/json' };
  if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
  const res = await fetch(`${HEYGEN}${path}`, {
    ...init,
    headers: { ...headers, ...((init?.headers as Record<string, string> | undefined) ?? {}) },
    signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
  });
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  if (!res.ok) {
    const code = (body as { error?: { code?: unknown } } | null)?.error?.code;
    throw new HeygenError(`heygen ${res.status}: ${text.slice(0, 300)}`, res.status, {
      code: typeof code === 'string' ? code : null, body: text.slice(0, 2000), path,
    });
  }
  if (opts.raw) return body as T;
  return ((body as { data?: T } | null)?.data ?? body) as T;
}

/** Status HTTP de um erro da HeyGen (inclusive os lançados antes desta classe existir). */
export function heygenStatus(err: unknown): number | null {
  if (err instanceof HeygenError && err.status != null) return err.status;
  const m = /heygen (\d{3}):/.exec(err instanceof Error ? err.message : String(err));
  return m ? Number(m[1]) : null;
}

/** `error.code` de um erro da HeyGen (inclusive os que só têm o texto "heygen <status>: {json}"). */
export function heygenErrorCode(err: unknown): string | null {
  if (err instanceof HeygenError && err.code) return err.code;
  const raw = err instanceof Error ? err.message : String(err);
  const m = /"code"\s*:\s*"([a-z_]{3,60})"/.exec(/^heygen \d{3}:/.test(raw) ? raw : '');
  return m ? m[1] : null;
}

/** 429 (limite de jobs simultâneos ou de taxa): quem chama espera o próximo tick. */
export function heygenBusy(err: unknown): boolean {
  return heygenStatus(err) === 429;
}

/**
 * A HeyGen disse que falta crédito: HTTP 402, `error.code` insufficient_credit
 * ou a mesma frase no corpo/motivo da falha. Só isso vira "sem créditos".
 */
export function heygenSemCredito(err: unknown): boolean {
  if (heygenStatus(err) === 402) return true;
  if (heygenErrorCode(err) === 'insufficient_credit') return true;
  const raw = err instanceof Error ? err.message : String(err);
  return /insufficient[_ ]credit/i.test(raw);
}

/** Erro da HeyGen → frase com o que fazer. `retry` = o job pode ser retomado. */
export function heygenHumanError(err: unknown, retry = true): Error {
  const status = heygenStatus(err);
  const raw = err instanceof Error ? err.message : String(err);
  const tail = retry ? ' e clique em "Retomar produção".' : '.';
  if (status === 401 || status === 403) {
    return new NotConnectedError('heygen', `A chave da HeyGen foi recusada. Salve uma chave válida em Ajustes › Integrações › HeyGen${tail}`);
  }
  const code = heygenErrorCode(err);
  // teto do plano (avatares, clones, vozes): o código decide; a frase da HeyGen
  // vem em inglês e a tela a trocaria por "Algo falhou do nosso lado"
  if (code === 'resource_limit_reached') {
    return new Error(
      'A sua conta da HeyGen chegou a um limite do plano (por exemplo, o de avatares). ' +
        'Apague em app.heygen.com o que você não usa mais, ou suba de plano, e tente de novo.',
    );
  }
  if (code === 'usage_limit_reached') {
    return new Error('A sua conta da HeyGen chegou ao limite de uso definido para ela. Confira o limite em app.heygen.com e tente de novo.');
  }
  if (code === 'plan_upgrade_required') {
    return new Error('O plano da sua conta da HeyGen não inclui este recurso. Suba de plano em app.heygen.com e tente de novo.');
  }
  if (code === 'request_in_progress') {
    return new Error('A HeyGen ainda está processando o pedido anterior. Espere um minuto e tente de novo.');
  }
  if (heygenSemCredito(err)) {
    return new Error(`A HeyGen está sem créditos para este vídeo. Recarregue em app.heygen.com${tail}`);
  }
  if (status === 400 && /engine/i.test(raw)) {
    return new Error(
      'Este apresentador não aceita o motor escolhido na HeyGen. Escolha outro apresentador ou deixe o motor automático.',
    );
  }
  if (status === 429) {
    return new Error(`A HeyGen está com o limite de vídeos simultâneos ocupado. Espere os outros terminarem${tail}`);
  }
  // erro padrão da API ({ error: { code, message } }): a frase da HeyGen aparece
  // como motivo, sem o JSON cru (que a tela trocaria por uma frase genérica)
  const reason = heygenReason(err);
  // "não" no começo mantém a frase em português para o tradutor da tela, que
  // troca texto só em inglês pela frase genérica
  if (reason) return new Error(`A HeyGen não aceitou o pedido. Resposta da HeyGen: ${reason}`);
  // resposta sem o erro padrão (HTML de gateway, corpo vazio): nada cru na tela
  if (status !== null && status >= 500) {
    return new Error(`A HeyGen está instável agora (código ${status}). Tente de novo em alguns minutos${retry ? ' e clique em "Retomar produção".' : '.'}`);
  }
  if (status !== null) {
    return new Error(`A HeyGen não aceitou o pedido (código ${status}) e não disse o motivo. Tente de novo; se repetir, confira a conta em app.heygen.com.`);
  }
  return err instanceof Error ? err : new Error(raw);
}

/** A frase da HeyGen para um erro: do corpo inteiro quando há, senão do texto (cortado em 300). */
export function heygenReason(err: unknown): string | null {
  if (err instanceof HeygenError && err.body && err.status != null) {
    const full = heygenApiMessage(`heygen ${err.status}: ${err.body}`);
    if (full) return full;
  }
  return heygenApiMessage(err instanceof Error ? err.message : String(err));
}

/** `message` do erro padrão da HeyGen dentro de "heygen <status>: {json}", ou null. */
export function heygenApiMessage(raw: string): string | null {
  const start = raw.indexOf('{');
  if (!/^heygen \d{3}:/.test(raw) || start < 0) return null;
  try {
    const body = JSON.parse(raw.slice(start)) as { error?: { message?: unknown } | null; message?: unknown };
    const message = body?.error?.message ?? body?.message;
    return typeof message === 'string' && message.trim() ? maskSecrets(message.trim()).slice(0, 240) : null;
  } catch {
    return null; // corpo cortado em 300 caracteres: fica o texto original
  }
}

// ── Avatares e looks ─────────────────────────────────────────────────────────

export type HeygenEngine = 'avatar_v' | 'avatar_iv' | 'avatar_iii';
export const HEYGEN_ENGINES: HeygenEngine[] = ['avatar_v', 'avatar_iv', 'avatar_iii'];
export type HeygenAvatarStatus = 'processing' | 'pending_consent' | 'completed' | 'failed';

export interface HeygenLook {
  id: string;
  name: string;
  group_id: string | null;
  avatar_type: 'studio_avatar' | 'digital_twin' | 'photo_avatar' | string;
  preview_image_url: string | null;
  preview_video_url: string | null;
  gender: string | null;
  default_voice_id: string | null;
  supported_api_engines: HeygenEngine[];
  preferred_orientation: string | null;
  status: HeygenAvatarStatus | null;
  error: string | null;
}

export interface HeygenGroup {
  id: string;
  name: string;
  default_voice_id: string | null;
  consent_status: 'pending' | 'accepted' | 'rejected' | null;
  status: HeygenAvatarStatus | null;
  error: string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

function errText(v: unknown): string | null {
  if (!v || typeof v !== 'object') return str(v);
  const e = v as { code?: unknown; message?: unknown };
  return str(e.message) ?? str(e.code);
}

/** AvatarLookItem (spec) → forma estável para a tela e o motor. */
export function normalizeLook(raw: unknown): HeygenLook {
  const r = (raw ?? {}) as Record<string, unknown>;
  const engines = Array.isArray(r.supported_api_engines)
    ? (r.supported_api_engines as unknown[]).filter((e): e is HeygenEngine =>
      HEYGEN_ENGINES.includes(e as HeygenEngine))
    : [];
  return {
    id: String(r.id ?? ''),
    name: String(r.name ?? ''),
    group_id: str(r.group_id),
    avatar_type: String(r.avatar_type ?? ''),
    preview_image_url: str(r.preview_image_url),
    preview_video_url: str(r.preview_video_url),
    gender: str(r.gender),
    default_voice_id: str(r.default_voice_id),
    supported_api_engines: engines,
    preferred_orientation: str(r.preferred_orientation),
    status: (str(r.status) as HeygenAvatarStatus | null),
    error: errText(r.error),
  };
}

/**
 * consent_status do grupo. A spec só diz "string | null"; os valores pending/
 * accepted/rejected vêm da doc de guias (catalogo-heygen.md §1).
 * TODO: confirmar com um twin real; sinônimos tratados por segurança.
 */
export function consentState(v: unknown): HeygenGroup['consent_status'] {
  const s = typeof v === 'string' ? v.toLowerCase() : '';
  if (!s) return null;
  if (['accepted', 'approved', 'completed', 'granted'].includes(s)) return 'accepted';
  if (['rejected', 'declined', 'denied', 'failed'].includes(s)) return 'rejected';
  return 'pending';
}

export function normalizeGroup(raw: unknown): HeygenGroup {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    id: String(r.id ?? ''),
    name: String(r.name ?? ''),
    default_voice_id: str(r.default_voice_id),
    consent_status: consentState(r.consent_status),
    status: (str(r.status) as HeygenAvatarStatus | null),
    error: errText(r.error),
  };
}

const GROUP_VOICE_LOTS = 5;

/**
 * Preenche default_voice_id das looks que não a trazem com a voz do grupo
 * (GET /v3/avatars/{id}), um GET por grupo. Grupo que falhar deixa a look como
 * veio: a tela ainda pergunta por `heygen_group_voice`.
 */
export async function fillGroupVoices(
  looks: HeygenLook[],
  loadGroup: (groupId: string) => Promise<Pick<HeygenGroup, 'default_voice_id'>>,
): Promise<HeygenLook[]> {
  const groups = [...new Set(looks.flatMap((l) => (!l.default_voice_id && l.group_id ? [l.group_id] : [])))];
  const voices = new Map<string, string | null>();
  for (let i = 0; i < groups.length; i += GROUP_VOICE_LOTS) {
    const lot = groups.slice(i, i + GROUP_VOICE_LOTS);
    const settled = await Promise.allSettled(lot.map(loadGroup));
    settled.forEach((r, n) => {
      if (r.status === 'fulfilled') voices.set(lot[n], r.value.default_voice_id);
    });
  }
  return looks.map((l) =>
    l.default_voice_id || !l.group_id ? l : { ...l, default_voice_id: voices.get(l.group_id) ?? null }
  );
}

/**
 * Motor a mandar em POST /v3/videos: o pedido, se a look aceita; senão
 * avatar_iv, se aceita; senão o primeiro da lista. Lista vazia → null (não
 * manda `engine`; a HeyGen usa o padrão — mandar um não suportado dá 400).
 */
export function pickEngine(supported: string[], preferred?: string | null): HeygenEngine | null {
  const list = supported.filter((e): e is HeygenEngine => HEYGEN_ENGINES.includes(e as HeygenEngine));
  if (!list.length) return null;
  if (preferred && list.includes(preferred as HeygenEngine)) return preferred as HeygenEngine;
  if (list.includes('avatar_iv')) return 'avatar_iv';
  return list[0];
}

export interface LookQuery {
  ownership?: 'public' | 'private';
  avatar_type?: 'studio_avatar' | 'digital_twin' | 'photo_avatar';
  group_id?: string;
  limit?: number;
  token?: string;
}

export async function listLooks(key: string, q: LookQuery): Promise<{ looks: HeygenLook[]; next_token: string | null }> {
  const params = new URLSearchParams();
  if (q.ownership) params.set('ownership', q.ownership);
  if (q.avatar_type) params.set('avatar_type', q.avatar_type);
  if (q.group_id) params.set('group_id', q.group_id);
  params.set('limit', String(Math.min(50, Math.max(1, Math.round(q.limit ?? 24)))));
  if (q.token) params.set('token', q.token);
  const body = await heygenRequest<{ data?: unknown[]; has_more?: boolean; next_token?: string | null }>(
    key, `/v3/avatars/looks?${params}`, undefined, { raw: true },
  );
  return {
    looks: (body?.data ?? []).map(normalizeLook),
    next_token: body?.has_more === false ? null : str(body?.next_token),
  };
}

export async function getLook(key: string, lookId: string): Promise<HeygenLook> {
  return normalizeLook(await heygenRequest(key, `/v3/avatars/looks/${encodeURIComponent(lookId)}`));
}

export async function getGroup(key: string, groupId: string): Promise<HeygenGroup> {
  return normalizeGroup(await heygenRequest(key, `/v3/avatars/${encodeURIComponent(groupId)}`));
}

export type CreateAvatarInput =
  | { type: 'photo'; name: string; url: string; groupId?: string | null }
  /** twin: por `assetId` (upload direto, até 200 MB) ou `url` (a HeyGen baixa, até 32 MB) */
  | { type: 'digital_twin'; name: string; url?: string; assetId?: string; groupId?: string | null }
  | {
    type: 'prompt';
    name: string;
    prompt: string;
    referenceUrls?: string[];
    /** look de referência visual (novo visual do mesmo avatar) */
    avatarId?: string | null;
    groupId?: string | null;
    aspectRatio?: string | null;
  };

export const PROMPT_MAX_CHARS = 1000;
export const PROMPT_MAX_REFS = 3;
export const PROMPT_ASPECT_RATIOS = ['auto', '16:9', '9:16', '1:1', '4:5', '5:4'] as const;

/**
 * Corpo de POST /v3/avatars: CreatePhotoAvatarRequest / CreateDigitalTwinRequest
 * (type, name, file, avatar_group_id) ou CreatePromptAvatarRequest (type,
 * name, prompt ≤1000, reference_images ≤3, avatar_id, avatar_group_id, aspect_ratio).
 */
export function buildCreateAvatarBody(input: CreateAvatarInput): Record<string, unknown> {
  const body: Record<string, unknown> = { type: input.type, name: input.name.slice(0, 100) };
  if (input.type === 'prompt') {
    body.prompt = input.prompt.slice(0, PROMPT_MAX_CHARS);
    const refs = (input.referenceUrls ?? []).slice(0, PROMPT_MAX_REFS);
    if (refs.length) body.reference_images = refs.map((url) => ({ type: 'url', url }));
    if (input.avatarId) body.avatar_id = input.avatarId;
    if (input.aspectRatio && (PROMPT_ASPECT_RATIOS as readonly string[]).includes(input.aspectRatio)) {
      body.aspect_ratio = input.aspectRatio;
    }
  } else if (input.type === 'digital_twin' && input.assetId) {
    body.file = { type: 'asset_id', asset_id: input.assetId };
  } else {
    body.file = { type: 'url', url: input.url };
  }
  if (input.groupId) body.avatar_group_id = input.groupId;
  return body;
}

// ---------------------------------------------------------------------------
// Upload direto (POST /v3/assets/direct-uploads → PUT no S3 → complete).
// Link (`file.type:url`) a HeyGen baixa com teto de 32 MB; o vídeo do clone
// (~2 min em 1080p) passa disso. O upload direto aceita vídeo até 200 MB.
// Doc: developers.heygen.com/docs/direct-upload (conferida em 06/11/2026).
// ---------------------------------------------------------------------------

export const DIRECT_UPLOAD_VIDEO_MAX_BYTES = 209_715_200;
/** Abaixo disto, se o PUT em stream falhar, tenta de novo com o arquivo em memória. */
const BUFFERED_RETRY_MAX_BYTES = 120 * 1024 * 1024;

export class HeygenAssetTooLarge extends Error {
  constructor(public bytes: number) {
    super(`O vídeo tem ${Math.round(bytes / 1_048_576)} MB e o limite da HeyGen é 200 MB.`);
    this.name = 'HeygenAssetTooLarge';
  }
}

export interface DirectUpload {
  asset_id: string;
  upload_url: string;
  upload_headers?: Record<string, string>;
}

/** Corpo de POST /v3/assets/direct-uploads (filename, content_type, size_bytes). */
export function buildDirectUploadBody(filename: string, contentType: string, sizeBytes: number) {
  return { filename, content_type: contentType, size_bytes: sizeBytes };
}

/**
 * POST /v3/assets/direct-uploads: devolve `asset_id`, `upload_url` (S3
 * pré-assinado) e `upload_headers`, que o PUT tem de mandar exatamente. A
 * chave da HeyGen fica no servidor; quem faz o PUT pode ser o navegador.
 */
export async function createDirectUpload(
  key: string,
  opts: { filename: string; contentType: string; sizeBytes: number; idem: string; maxBytes?: number },
): Promise<DirectUpload> {
  if (opts.sizeBytes > (opts.maxBytes ?? DIRECT_UPLOAD_VIDEO_MAX_BYTES)) throw new HeygenAssetTooLarge(opts.sizeBytes);
  const up = await heygenRequest<DirectUpload>(
    key,
    '/v3/assets/direct-uploads',
    { method: 'POST', body: JSON.stringify(buildDirectUploadBody(opts.filename, opts.contentType, opts.sizeBytes)) },
    { idempotencyKey: opts.idem },
  );
  if (!up?.asset_id || !up.upload_url) throw new HeygenError('heygen 502: upload direto sem asset_id ou upload_url', 502);
  return up;
}

/** A HeyGen leu o arquivo enviado e não reconheceu o tipo declarado (400 no complete). */
export class HeygenAssetRejected extends Error {
  constructor() {
    super('A HeyGen não reconheceu o arquivo como vídeo MP4. Exporte o vídeo de novo em MP4 (H.264) e envie outra vez.');
    this.name = 'HeygenAssetRejected';
  }
}

/** Esperas entre as tentativas do complete enquanto o S3 ainda não mostra o arquivo (409). */
export const COMPLETE_RETRY_MS = [1_500, 3_000, 6_000];

/**
 * POST /v3/assets/{id}/complete depois do PUT. É idempotente: repetir devolve
 * o mesmo asset. 409 (`resource_not_ready`) NÃO é "já completado": o arquivo
 * ainda não apareceu no S3, então espera e tenta de novo; se continuar, o erro
 * sobe (criar o avatar com asset incompleto só troca o erro de lugar). 400 = os
 * bytes não batem com o tipo declarado. Doc: developers.heygen.com/docs/direct-upload
 * (tabela de erros, conferida em 12/11/2026).
 */
export async function completeDirectUpload(
  key: string, assetId: string, waits: number[] = COMPLETE_RETRY_MS,
): Promise<void> {
  for (let i = 0; ; i++) {
    try {
      await heygenRequest(key, `/v3/assets/${encodeURIComponent(assetId)}/complete`, { method: 'POST', body: '{}' });
      return;
    } catch (err) {
      const status = heygenStatus(err);
      if (status === 400) throw new HeygenAssetRejected();
      if (status !== 409 || i >= waits.length) throw err;
      await new Promise((r) => setTimeout(r, waits[i]));
    }
  }
}

/**
 * O arquivo não chegou à HeyGen: `source` = não deu para ler o arquivo no
 * armazenamento do app; `put` = o envio dos bytes foi recusado ou caiu;
 * `timeout` = o envio passou do prazo (nada foi criado na HeyGen). Classe
 * própria porque o PUT vai ao S3 da HeyGen: um 403 de lá é link vencido, não
 * chave recusada (o que `heygenHumanError` diria de um HeygenError 403).
 */
export class HeygenUploadFailed extends Error {
  constructor(public stage: 'source' | 'put' | 'timeout', public detail: string) {
    super(`envio do arquivo para a HeyGen (${stage}): ${detail}`);
    this.name = 'HeygenUploadFailed';
  }
}

/** asset_id devolvido pela HeyGen (opaco): só o formato, para não virar caminho de URL. */
export const ASSET_ID_RE = /^[A-Za-z0-9_-]{6,128}$/;

/**
 * Leva um arquivo de uma URL (assinada do Storage) para a HeyGen e devolve o
 * `asset_id`. O PUT vai em stream, com o tamanho exato que foi assinado; se o
 * S3 recusar o stream e o arquivo couber na memória, repete com o arquivo
 * inteiro. `idem` torna a criação idempotente (mesmo asset em 24 h).
 */
export async function uploadAssetFromUrl(
  key: string,
  sourceUrl: string,
  opts: {
    filename: string; contentType: string; idem: string; maxBytes?: number;
    /** instante (ms) em que o envio inteiro tem de ter terminado; sem ele, 300 s por pedido */
    deadline?: number;
  },
): Promise<string> {
  try {
    return await uploadAsset(key, sourceUrl, opts);
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') throw new HeygenUploadFailed('timeout', 'prazo do envio');
    throw err;
  }
}

async function uploadAsset(
  key: string,
  sourceUrl: string,
  opts: { filename: string; contentType: string; idem: string; maxBytes?: number; deadline?: number },
): Promise<string> {
  // o prazo é do envio inteiro: cada pedido recebe o que ainda sobra
  const left = () => AbortSignal.timeout(opts.deadline ? Math.max(1_000, opts.deadline - Date.now()) : 300_000);
  const source = await fetch(sourceUrl, { signal: left() });
  if (!source.ok || !source.body) {
    await source.body?.cancel();
    throw new HeygenUploadFailed('source', `status ${source.status}`);
  }
  const size = Number(source.headers.get('content-length'));
  if (!Number.isFinite(size) || size <= 0) {
    await source.body.cancel();
    throw new HeygenUploadFailed('source', 'sem tamanho');
  }
  if (size > (opts.maxBytes ?? DIRECT_UPLOAD_VIDEO_MAX_BYTES)) {
    await source.body.cancel();
    throw new HeygenAssetTooLarge(size);
  }
  const up = await createDirectUpload(key, {
    filename: opts.filename, contentType: opts.contentType, sizeBytes: size, idem: opts.idem, maxBytes: opts.maxBytes,
  });
  const headers = { ...(up.upload_headers ?? {}), 'content-length': String(size) };
  let put = await fetch(up.upload_url, {
    method: 'PUT',
    headers,
    body: source.body,
    signal: left(),
  }).catch((err) => err as Error);
  if ((put instanceof Error || !put.ok) && size <= BUFFERED_RETRY_MAX_BYTES) {
    if (!(put instanceof Error)) await put.body?.cancel();
    const again = await fetch(sourceUrl, { signal: left() });
    if (!again.ok) {
      await again.body?.cancel();
      throw new HeygenUploadFailed('source', `status ${again.status}`);
    }
    put = await fetch(up.upload_url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(await again.arrayBuffer()),
      signal: left(),
    }).catch((err) => err as Error);
  }
  if (put instanceof Error) {
    if (put.name === 'TimeoutError' || put.name === 'AbortError') throw put;
    throw new HeygenUploadFailed('put', `${put.name}: ${put.message}`);
  }
  if (!put.ok) {
    const text = await put.text().catch(() => '');
    throw new HeygenUploadFailed('put', `status ${put.status} ${text.slice(0, 500)}`);
  }
  await completeDirectUpload(key, up.asset_id);
  return up.asset_id;
}

/** POST /v3/avatars. Resposta: avatar_item (look) + avatar_group. */
export async function createAvatar(
  key: string,
  input: CreateAvatarInput,
  idem: string,
  opts: { timeoutMs?: number } = {},
): Promise<{ look: HeygenLook; group: HeygenGroup | null }> {
  const data = await heygenRequest<{ avatar_item?: unknown; avatar_group?: unknown }>(key, '/v3/avatars', {
    method: 'POST',
    body: JSON.stringify(buildCreateAvatarBody(input)),
    // o clone de vídeo é conferido na hora (arquivo de até 200 MB): mais folga que os 30 s padrão
  }, { idempotencyKey: idem, timeoutMs: opts.timeoutMs ?? (input.type === 'digital_twin' ? 60_000 : undefined) });
  const look = normalizeLook(data?.avatar_item);
  if (!look.id) throw new HeygenError('A HeyGen não devolveu o id do avatar criado.');
  const group = data?.avatar_group ? normalizeGroup(data.avatar_group) : null;
  if (!look.group_id && group?.id) look.group_id = group.id;
  return { look, group };
}

/** Apaga um arquivo enviado (DELETE /v3/assets/{id}); false quando já não existe. */
export const deleteAsset = (key: string, assetId: string) =>
  heygenDelete(key, `/v3/assets/${encodeURIComponent(assetId)}`);

/** Não deu para saber se a HeyGen criou o clone (resposta perdida) nem achá-lo na conta. */
export class HeygenTwinUncertain extends Error {
  constructor(public avatarName: string, public original: unknown) {
    super(`clone sem confirmação: ${original instanceof Error ? original.message : String(original)}`);
    this.name = 'HeygenTwinUncertain';
  }
}

/** A resposta se perdeu (tempo esgotado, rede) ou a HeyGen caiu (5xx): o pedido pode ter sido cumprido. */
export function heygenResponseLost(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') return true;
  const status = heygenStatus(err);
  if (status !== null) return status >= 500;
  // HeygenError sem status = resposta 200 sem o avatar; TypeError = a conexão caiu
  return err instanceof HeygenError || err instanceof TypeError;
}

/**
 * Grupo criado há pouco com este nome (GET /v3/avatars, os da conta, mais
 * novos primeiro) e a look principal dele. É como se acha o clone quando a
 * resposta da criação se perdeu. `sinceMs` = instante em que a criação começou.
 */
export async function findRecentAvatar(
  key: string, name: string, sinceMs: number, timeoutMs = 10_000,
): Promise<{ look: HeygenLook; group: HeygenGroup } | null> {
  const body = await heygenRequest<{ data?: unknown[] }>(
    key, '/v3/avatars?ownership=private&limit=50', undefined, { raw: true, timeoutMs },
  );
  const wanted = name.slice(0, 100).trim();
  // 60 s de folga para relógios diferentes; created_at vem em segundos
  const floor = Math.floor(sinceMs / 1000) - 60;
  const hit = (body?.data ?? []).find((raw) => {
    const r = (raw ?? {}) as { name?: unknown; created_at?: unknown };
    return String(r.name ?? '').trim() === wanted && typeof r.created_at === 'number' && r.created_at >= floor;
  });
  if (!hit) return null;
  const group = normalizeGroup(hit);
  if (!group.id) return null;
  const page = await heygenRequest<{ data?: unknown[] }>(
    key, `/v3/avatars/looks?ownership=private&group_id=${encodeURIComponent(group.id)}&limit=5`, undefined,
    { raw: true, timeoutMs },
  );
  // só clone de vídeo: um avatar de foto ou descrição com o mesmo nome, criado
  // na mesma hora, não é o clone que se procura
  const look = (page?.data ?? []).map(normalizeLook).find((l) => l.id && l.avatar_type === 'digital_twin');
  if (!look) return null;
  if (!look.group_id) look.group_id = group.id;
  return { look, group };
}

/** Prazo padrão de envio + criação do clone numa chamada (a edge function cai perto de 150 s). */
export const TWIN_BUDGET_MS = 120_000;
/** Quanto do prazo o envio do arquivo pode gastar; o resto é da criação. */
export const TWIN_UPLOAD_SHARE_MS = 80_000;

/**
 * Cria o clone sem deixar um clone solto quando a resposta se perde:
 * 1. POST /v3/avatars com o tempo que sobra até `deadline` (menos ~25 s da repetição e da busca; teto `firstCapMs`, 60 s por padrão);
 * 2. tempo esgotado, rede ou 5xx → repete UMA vez com a MESMA Idempotency-Key
 *    (a HeyGen devolve o clone já criado, ou cria agora);
 * 3. ainda sem resposta → procura na conta o grupo criado há pouco com este nome;
 * 4. não achou → HeygenTwinUncertain: a tela manda conferir na HeyGen antes de reenviar.
 * Recusa (4xx) sobe como veio: nada foi criado.
 */
export async function createTwinWithRecovery(
  key: string,
  input: { name: string; assetId: string; groupId?: string | null },
  idem: string,
  opts: {
    deadline?: number; retryWaitMs?: number;
    /** teto da primeira tentativa; sem envio antes na mesma chamada, pode ser o prazo inteiro */
    firstCapMs?: number;
  } = {},
): Promise<{ look: HeygenLook; group: HeygenGroup | null; recovered: boolean }> {
  const started = Date.now();
  const deadline = opts.deadline ?? started + 90_000;
  const left = () => deadline - Date.now();
  const create = (timeoutMs: number) =>
    createAvatar(key, { type: 'digital_twin', name: input.name, assetId: input.assetId, groupId: input.groupId }, idem, { timeoutMs });
  let failure: unknown;
  try {
    // guarda ~25 s para a segunda tentativa e a busca
    return { ...(await create(Math.min(opts.firstCapMs ?? 60_000, Math.max(10_000, left() - 25_000)))), recovered: false };
  } catch (err) {
    if (!heygenResponseLost(err)) throw err;
    failure = err;
  }
  console.warn('[heygen] criação do clone sem resposta:', heygenLogLine(failure));
  if (left() > 12_000) {
    await new Promise((r) => setTimeout(r, opts.retryWaitMs ?? 2_000));
    try {
      return { ...(await create(Math.min(30_000, Math.max(5_000, left() - 10_000)))), recovered: true };
    } catch (err) {
      // 409 request_in_progress = o primeiro pedido ainda roda: segue para a busca
      if (!heygenResponseLost(err) && heygenErrorCode(err) !== 'request_in_progress') throw err;
      failure = err;
    }
  }
  try {
    const found = await findRecentAvatar(key, input.name, started, Math.min(10_000, Math.max(4_000, left())));
    if (found) return { ...found, recovered: true };
  } catch (err) {
    console.warn('[heygen] busca do clone recém-criado:', heygenLogLine(err));
  }
  throw new HeygenTwinUncertain(input.name, failure);
}

export interface HeygenFailure {
  status: number;
  code: string;
  message: string;
}

const TWIN_VIDEO_TIP = 'Confira o vídeo (MP4, de 15 s a 10 min, só você falando para a câmera) e envie de novo.';

/**
 * Falha ao criar o clone de vídeo → resposta para a tela: o motivo real em
 * português e o próximo passo. Cobre o que NÃO é só "a HeyGen recusou": envio
 * que não chegou, tempo esgotado, rede. Nunca devolve `internal_error`, que a
 * tela troca por "Algo falhou do nosso lado". Só afirma que o clone não foi
 * criado quando isso é certo (recusa 4xx ou falha antes da criação).
 */
export function heygenTwinFailure(err: unknown): HeygenFailure {
  if (err instanceof HeygenAssetTooLarge) {
    return { status: 400, code: 'invalid_input', message: `${err.message} Exporte em qualidade menor ou grave cerca de 2 min.` };
  }
  if (err instanceof HeygenAssetRejected) return { status: 400, code: 'invalid_input', message: err.message };
  if (err instanceof HeygenUploadFailed) {
    if (err.stage === 'source') {
      return { status: 400, code: 'upload_failed', message: 'O vídeo enviado não está mais no armazenamento do app. Envie o vídeo de novo.' };
    }
    if (err.stage === 'timeout') {
      return {
        status: 504, code: 'upload_failed',
        message: 'O envio do vídeo para a HeyGen demorou demais e foi interrompido; nada foi criado. Envie de novo; se repetir, exporte o vídeo em qualidade menor (cerca de 2 min).',
      };
    }
    return {
      status: 502, code: 'upload_failed',
      message: 'O envio do vídeo para a HeyGen falhou no meio do caminho; nada foi criado. Envie o vídeo de novo; se repetir, exporte em qualidade menor.',
    };
  }
  if (err instanceof HeygenTwinUncertain) {
    return {
      status: 504, code: 'heygen_unconfirmed',
      message: `A HeyGen não respondeu e não deu para confirmar se o clone foi criado. Antes de enviar de novo, abra app.heygen.com e veja se o avatar "${err.avatarName}" apareceu: se apareceu, apague-o lá (ele ocupa uma vaga do plano) e envie o vídeo de novo em alguns minutos.`,
    };
  }
  // sem a recuperação (createTwinWithRecovery): resposta perdida também não garante nada
  const name = err instanceof Error ? err.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') {
    return {
      status: 504, code: 'heygen_timeout',
      message: 'A HeyGen demorou demais para responder. Antes de enviar de novo, confira em app.heygen.com se o avatar já apareceu; se não, envie o vídeo de novo em alguns minutos.',
    };
  }
  const status = heygenStatus(err);
  if (status !== null) {
    const code = heygenErrorCode(err);
    if (code === 'resource_limit_reached') {
      return {
        status: 409, code: 'heygen_limit',
        message: 'A sua conta da HeyGen chegou ao limite de clones de vídeo do plano. Apague em app.heygen.com um avatar de vídeo que você não usa mais, ou suba de plano, e envie o vídeo de novo.',
      };
    }
    if (status === 401 || status === 403) {
      return { status: 412, code: 'not_connected', message: heygenHumanError(err, false).message };
    }
    if (status === 402 || code === 'insufficient_credit' || code === 'plan_upgrade_required' || code === 'usage_limit_reached') {
      return {
        status: 402, code: 'heygen_plan',
        message: 'A sua conta da HeyGen não tem crédito ou plano para criar o clone de vídeo. Confira o plano e o saldo em app.heygen.com e envie o vídeo de novo.',
      };
    }
    if (status === 429) {
      return {
        status: 429, code: 'heygen_busy',
        message: 'A HeyGen está recebendo pedidos demais desta conta agora; o clone não foi criado. Espere um minuto e envie o vídeo de novo.',
      };
    }
    if (code === 'request_in_progress') {
      return { status: 409, code: 'heygen_busy', message: 'A HeyGen ainda está processando o envio anterior deste vídeo. Espere um minuto e confira em Marca › Apresentadores antes de enviar de novo.' };
    }
    if (status >= 500) {
      return {
        status: 502, code: 'heygen_error',
        message: 'A HeyGen está instável agora. Antes de enviar de novo, confira em app.heygen.com se o avatar já apareceu; se não, envie o vídeo de novo em alguns minutos.',
      };
    }
    const reason = heygenReason(err);
    return {
      status: 502, code: 'heygen_error',
      message: reason
        ? `A HeyGen não aceitou este vídeo para o clone. Resposta da HeyGen: ${/[.!?]$/.test(reason) ? reason : `${reason}.`} ${TWIN_VIDEO_TIP}`
        : `A HeyGen não aceitou este vídeo para o clone (código ${status}) e não disse o motivo. ${TWIN_VIDEO_TIP}`,
    };
  }
  if (err instanceof HeygenError) {
    // a HeyGen respondeu, mas sem o avatar: pode ter criado
    return {
      status: 502, code: 'heygen_unconfirmed',
      message: 'A HeyGen respondeu sem os dados do clone. Antes de enviar de novo, confira em app.heygen.com se o avatar apareceu; se apareceu, apague-o lá e envie o vídeo de novo.',
    };
  }
  if (err instanceof TypeError && /error sending request|connection (?:refused|reset|closed|error)|dns error|tls handshake/i.test(err.message)) {
    return { status: 502, code: 'heygen_unreachable', message: 'Não deu para falar com a HeyGen agora. Envie o vídeo de novo em instantes.' };
  }
  return {
    status: 500, code: 'twin_failed',
    message: 'O clone não foi criado: o servidor do app falhou ao preparar o envio. Envie o vídeo de novo; se repetir, avise o administrador.',
  };
}

// ── Looks extras (Look Packs / templates) ────────────────────────────────────

export interface LookTemplate {
  id: string;
  type: 'look_pack' | 'template' | string;
  name: string | null;
  gender: string | null;
  preview_image_url: string | null;
  looks_count: number;
}

export async function listLookTemplates(
  key: string,
  q: { type?: 'look_pack' | 'template'; gender?: 'male' | 'female'; limit?: number; token?: string },
): Promise<{ templates: LookTemplate[]; next_token: string | null }> {
  const params = new URLSearchParams();
  if (q.type) params.set('type', q.type);
  if (q.gender) params.set('gender', q.gender);
  params.set('limit', String(Math.min(50, Math.max(1, Math.round(q.limit ?? 20)))));
  if (q.token) params.set('token', q.token);
  const body = await heygenRequest<{ data?: Record<string, unknown>[]; has_more?: boolean; next_token?: string | null }>(
    key, `/v3/avatars/look-templates?${params}`, undefined, { raw: true },
  );
  return {
    templates: (body?.data ?? []).map((t) => ({
      id: String(t.id ?? ''),
      type: String(t.type ?? ''),
      name: str(t.name),
      gender: str(t.gender),
      preview_image_url: str(t.preview_image_url),
      looks_count: typeof t.looks_count === 'number' ? t.looks_count : 0,
    })),
    next_token: body?.has_more === false ? null : str(body?.next_token),
  };
}

/**
 * Corpo de POST /v3/avatars/looks: CreateLookPackLooksRequest (type look_pack,
 * reference_look_id, template_id, aspect_ratio 16:9|9:16) ou
 * CreateTemplateLooksRequest (type template, reference_look_id, template_id).
 * TODO: a spec só documenta aspect_ratio no look_pack; no template não vai.
 */
export function buildCreateLooksBody(input: {
  type: 'look_pack' | 'template'; referenceLookId: string; templateId: string; aspectRatio?: string | null;
}): Record<string, unknown> {
  const body: Record<string, unknown> = {
    type: input.type,
    reference_look_id: input.referenceLookId.slice(0, 128),
    template_id: input.templateId.slice(0, 128),
  };
  if (input.type === 'look_pack' && (input.aspectRatio === '16:9' || input.aspectRatio === '9:16')) {
    body.aspect_ratio = input.aspectRatio;
  }
  return body;
}

export async function createLooks(
  key: string, body: Record<string, unknown>, idem: string,
): Promise<{ group_id: string | null; look_ids: string[] }> {
  const data = await heygenRequest<{ group_id?: string; looks?: { id?: string }[] }>(key, '/v3/avatars/looks', {
    method: 'POST',
    body: JSON.stringify(body),
  }, { idempotencyKey: idem });
  const ids = (data?.looks ?? []).map((l) => String(l?.id ?? '')).filter(Boolean);
  if (!ids.length) throw new HeygenError('A HeyGen não devolveu os visuais criados.');
  return { group_id: str(data?.group_id), look_ids: ids };
}

// ── Apagar ───────────────────────────────────────────────────────────────────

/** DELETE idempotente: 404 (já apagado) conta como sucesso. Devolve se apagou agora. */
async function heygenDelete(key: string, path: string): Promise<boolean> {
  try {
    await heygenRequest(key, path, { method: 'DELETE' });
    return true;
  } catch (err) {
    if (heygenStatus(err) === 404) return false;
    throw err;
  }
}

export const deleteAvatarGroup = (key: string, groupId: string) =>
  heygenDelete(key, `/v3/avatars/${encodeURIComponent(groupId)}`);
export const deleteAvatarLook = (key: string, lookId: string) =>
  heygenDelete(key, `/v3/avatars/looks/${encodeURIComponent(lookId)}`);
/** Só voz clonada nossa (a do twin): a de catálogo não é nossa e daria erro. */
export const deleteVoice = (key: string, voiceId: string) =>
  heygenDelete(key, `/v3/voices/${encodeURIComponent(voiceId)}`);

// ── Fala de teste ────────────────────────────────────────────────────────────

/** POST /v3/voices/speech (CreateSpeechV3Request): devolve a URL do áudio. */
export async function createSpeech(
  key: string, input: { text: string; voiceId: string; language?: string | null },
): Promise<{ audio_url: string; duration: number | null }> {
  const data = await heygenRequest<{ audio_url?: string; duration?: number }>(key, '/v3/voices/speech', {
    method: 'POST',
    body: JSON.stringify({
      text: input.text.slice(0, 5000),
      voice_id: input.voiceId,
      ...(input.language ? { language: input.language } : {}),
    }),
  });
  if (!data?.audio_url) throw new HeygenError('A HeyGen não devolveu o áudio de teste.');
  return { audio_url: data.audio_url, duration: typeof data.duration === 'number' ? data.duration : null };
}

/** Link de consentimento do twin (vale 24 h, uma gravação). */
export async function createConsent(
  key: string, groupId: string, idem: string,
): Promise<{ url: string | null; group: HeygenGroup }> {
  const data = await heygenRequest<{ url?: string | null; avatar_group?: unknown }>(
    key, `/v3/avatars/${encodeURIComponent(groupId)}/consent`,
    { method: 'POST', body: JSON.stringify({}) },
    { idempotencyKey: idem },
  );
  return { url: str(data?.url), group: normalizeGroup(data?.avatar_group) };
}

// ── Vídeo com avatar ─────────────────────────────────────────────────────────

export const ASPECT_RATIOS = ['9:16', '1:1', '4:5', '16:9'] as const;
export const RESOLUTIONS = ['720p', '1080p', '4k'] as const;
export const SCRIPT_MAX_CHARS = 5000;

export interface AvatarVideoInput {
  look: Pick<HeygenLook, 'id' | 'avatar_type' | 'supported_api_engines'>;
  engine?: string | null;
  script?: string | null;
  voice_id?: string | null;
  audio_url?: string | null;
  aspect_ratio?: string | null;
  resolution?: string | null;
  motion_prompt?: string | null;
  /** queimar legenda no próprio vídeo (estilo HeyGen) */
  burn_captions?: boolean;
  title?: string | null;
}

/**
 * Corpo de POST /v3/videos type 'avatar' (CreateVideoFromAvatar), só com o que
 * a combinação look × motor aceita:
 *   - script + voice_id OU audio_url (mutuamente exclusivos)
 *   - engine só se suportado (pickEngine); 4k só com avatar_iii
 *   - motion_prompt: photo avatar, ou twin com avatar_v
 *   - expressiveness: photo avatar com avatar_iv (rejeitado no avatar_v)
 */
export function buildAvatarVideoBody(input: AvatarVideoInput): { body: Record<string, unknown>; engine: HeygenEngine | null } {
  const engine = pickEngine(input.look.supported_api_engines, input.engine);
  const isPhoto = input.look.avatar_type === 'photo_avatar';
  const isTwin = input.look.avatar_type === 'digital_twin';
  const body: Record<string, unknown> = { type: 'avatar', avatar_id: input.look.id };
  if (input.title) body.title = input.title.slice(0, 200);
  if (input.audio_url) {
    body.audio_url = input.audio_url;
  } else {
    body.script = (input.script ?? '').slice(0, SCRIPT_MAX_CHARS);
    if (input.voice_id) body.voice_id = input.voice_id;
  }
  const aspect = (ASPECT_RATIOS as readonly string[]).includes(input.aspect_ratio ?? '') ? input.aspect_ratio : '9:16';
  body.aspect_ratio = aspect;
  // sem `fit`, a HeyGen escolhe: look deitado num vídeo vertical saía com faixas em cima e embaixo
  // (teste de 12/11/2026). O vídeo é para Reels/TikTok: preenche o quadro (corta as bordas).
  body.fit = 'cover';
  let resolution = (RESOLUTIONS as readonly string[]).includes(input.resolution ?? '') ? input.resolution : '1080p';
  // 4k só no avatar_iii de twin ou estúdio; photo avatar no III não tem 4k
  if (resolution === '4k' && (engine !== 'avatar_iii' || isPhoto)) resolution = '1080p';
  body.resolution = resolution;
  if (engine) body.engine = { type: engine };
  const motion = (input.motion_prompt ?? '').trim().slice(0, 500);
  // o avatar_iii recusa motion_prompt e expressiveness (spec /v3/videos)
  if (motion && engine !== 'avatar_iii' && (isPhoto || (isTwin && engine === 'avatar_v'))) body.motion_prompt = motion;
  if (isPhoto && (engine === 'avatar_iv' || engine === null)) body.expressiveness = 'medium';
  // sem `caption` a HeyGen já devolve o SRT (subtitle_url); `style` também queima
  if (input.burn_captions) body.caption = { file_format: 'srt', style: 'default' };
  return { body, engine };
}

export async function createAvatarVideo(key: string, body: Record<string, unknown>, idem: string): Promise<string> {
  const data = await heygenRequest<{ video_id?: string }>(key, '/v3/videos', {
    method: 'POST',
    body: JSON.stringify(body),
  }, { idempotencyKey: idem });
  if (!data?.video_id) throw new HeygenError('A HeyGen não devolveu o id do vídeo.');
  return data.video_id;
}

export interface HeygenVideo {
  id: string;
  status: 'pending' | 'processing' | 'completed' | 'failed' | string;
  video_url: string | null;
  captioned_video_url: string | null;
  duration: number | null;
  failure_code: string | null;
  failure_message: string | null;
}

export async function getVideo(key: string, id: string): Promise<HeygenVideo> {
  const r = (await heygenRequest<Record<string, unknown>>(key, `/v3/videos/${encodeURIComponent(id)}`)) ?? {};
  return {
    id: String(r.id ?? id),
    status: String(r.status ?? ''),
    video_url: str(r.video_url),
    captioned_video_url: str(r.captioned_video_url),
    duration: typeof r.duration === 'number' ? r.duration : null,
    failure_code: str(r.failure_code),
    failure_message: str(r.failure_message),
  };
}

/** URL quando terminou (a legendada, se pedida e presente), null enquanto roda, erro na falha. */
export function videoResult(v: HeygenVideo, what: string, preferCaptioned = false): string | null {
  if (v.status === 'completed') {
    const url = (preferCaptioned ? v.captioned_video_url : null) ?? v.video_url;
    if (!url) throw new HeygenError(`A HeyGen terminou ${what} sem devolver o vídeo.`);
    return url;
  }
  if (v.status === 'failed') {
    const code = v.failure_code ? ` [${v.failure_code}]` : '';
    throw new HeygenError(`A HeyGen não conseguiu gerar ${what}${code}: ${v.failure_message ?? 'sem motivo informado'}.`);
  }
  return null;
}

// ── Video Agent ──────────────────────────────────────────────────────────────

export const AGENT_PROMPT_MAX = 10_000;
export const AGENT_MAX_FILES = 20;

export interface VideoAgentInput {
  prompt: string;
  avatar_id?: string | null;
  voice_id?: string | null;
  style_id?: string | null;
  brand_kit_id?: string | null;
  orientation?: 'portrait' | 'landscape' | null;
  file_urls?: string[];
}

/** Corpo de POST /v3/video-agents (CreateVideoAgentRequest), modo generate, sessão privada. */
export function buildVideoAgentBody(input: VideoAgentInput): Record<string, unknown> {
  const body: Record<string, unknown> = {
    prompt: input.prompt.slice(0, AGENT_PROMPT_MAX),
    mode: 'generate',
    visibility: 'private',
  };
  if (input.avatar_id) body.avatar_id = input.avatar_id;
  if (input.voice_id) body.voice_id = input.voice_id;
  if (input.style_id) body.style_id = input.style_id;
  if (input.brand_kit_id) body.brand_kit_id = input.brand_kit_id;
  body.orientation = input.orientation === 'landscape' ? 'landscape' : 'portrait';
  const files = (input.file_urls ?? []).slice(0, AGENT_MAX_FILES);
  if (files.length) body.files = files.map((url) => ({ type: 'url', url }));
  return body;
}

export interface AgentSession {
  session_id: string;
  status: 'thinking' | 'waiting_for_input' | 'reviewing' | 'generating' | 'completed' | 'failed' | string;
  progress: number;
  video_id: string | null;
  error: string | null;
}

function toSession(r: Record<string, unknown> | null): AgentSession {
  const x = r ?? {};
  return {
    session_id: String(x.session_id ?? ''),
    status: String(x.status ?? ''),
    progress: typeof x.progress === 'number' ? x.progress : 0,
    video_id: str(x.video_id),
    error: errText(x.error),
  };
}

/**
 * TODO: a spec não lista Idempotency-Key em POST /v3/video-agents; o header vai
 * mesmo assim (inócuo se ignorado). A proteção real é o checkpoint do
 * session_id em artifacts antes do próximo passo.
 */
export async function createVideoAgent(key: string, body: Record<string, unknown>, idem: string): Promise<AgentSession> {
  const s = toSession(await heygenRequest<Record<string, unknown>>(key, '/v3/video-agents', {
    method: 'POST',
    body: JSON.stringify(body),
  }, { idempotencyKey: idem }));
  if (!s.session_id) throw new HeygenError('A HeyGen não devolveu o id da sessão do Video Agent.');
  return s;
}

export async function getVideoAgent(key: string, sessionId: string): Promise<AgentSession> {
  return toSession(await heygenRequest<Record<string, unknown>>(key, `/v3/video-agents/${encodeURIComponent(sessionId)}`));
}

// ── Brand Kit ────────────────────────────────────────────────────────────────

export interface BrandKitState {
  id: string;
  status: 'loading' | 'completed' | 'error' | string;
}

export async function createBrandKit(key: string, url: string, name: string | null, idem: string): Promise<BrandKitState> {
  const data = await heygenRequest<{ brand_kit_id?: string; status?: string }>(key, '/v3/brand-kits', {
    method: 'POST',
    body: JSON.stringify({ url: url.slice(0, 2048), ...(name ? { name: name.slice(0, 256) } : {}) }),
  }, { idempotencyKey: idem });
  if (!data?.brand_kit_id) throw new HeygenError('A HeyGen não devolveu o id do brand kit.');
  return { id: data.brand_kit_id, status: data.status ?? 'loading' };
}

export async function getBrandKit(key: string, id: string): Promise<BrandKitState> {
  const data = await heygenRequest<{ brand_kit_id?: string; status?: string }>(key, `/v3/brand-kits/${encodeURIComponent(id)}`);
  return { id: data?.brand_kit_id ?? id, status: data?.status ?? 'loading' };
}

export interface ColorRoles {
  primary?: string;
  secondary?: string;
  tertiary?: string;
  accent?: string;
}

/**
 * Papéis de cor a partir da paleta do brand kit do app ({nome: hex}). Só hex
 * válido; nada → objeto vazio (quem chama não faz PATCH: color_roles substitui
 * tudo e um objeto vazio apagaria as cores lidas do site).
 */
export function colorRolesFromPalette(palette: Record<string, unknown> | null | undefined): ColorRoles {
  const p = palette ?? {};
  const hex = (k: string): string | undefined => {
    const v = typeof p[k] === 'string' ? (p[k] as string).trim() : '';
    const h = v.replace(/^#/, '');
    const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    return /^[0-9a-fA-F]{6}$/.test(full) ? `#${full.toUpperCase()}` : undefined;
  };
  const roles: ColorRoles = {};
  const primary = hex('primary') ?? hex('brand');
  if (primary) roles.primary = primary;
  const secondary = hex('secondary');
  if (secondary) roles.secondary = secondary;
  const tertiary = hex('tertiary');
  if (tertiary) roles.tertiary = tertiary;
  const accent = hex('accent');
  if (accent) roles.accent = accent;
  return roles;
}

export async function patchBrandKitColors(key: string, id: string, roles: ColorRoles): Promise<void> {
  await heygenRequest(key, `/v3/brand-kits/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ color_roles: roles }),
  });
}

// ── Vozes ────────────────────────────────────────────────────────────────────

export interface HeygenVoice {
  voice_id: string;
  name: string;
  language: string;
  gender: string;
  preview_audio_url: string | null;
  /** motor salvo da voz; null = sem padrão utilizável para fala */
  default_engine: string | null;
  available_engines: string[];
}

export async function listVoices(
  key: string,
  q: { type?: 'public' | 'private'; language?: string; gender?: string; limit?: number; token?: string },
): Promise<{ voices: HeygenVoice[]; next_token: string | null }> {
  const params = new URLSearchParams();
  if (q.type) params.set('type', q.type);
  if (q.language) params.set('language', q.language);
  if (q.gender) params.set('gender', q.gender);
  params.set('limit', String(Math.min(100, Math.max(1, Math.round(q.limit ?? 50)))));
  if (q.token) params.set('token', q.token);
  const body = await heygenRequest<{ data?: Record<string, unknown>[]; has_more?: boolean; next_token?: string | null }>(
    key, `/v3/voices?${params}`, undefined, { raw: true },
  );
  return {
    voices: (body?.data ?? []).map((v) => ({
      voice_id: String(v.voice_id ?? ''),
      name: String(v.name ?? ''),
      language: String(v.language ?? ''),
      gender: String(v.gender ?? ''),
      preview_audio_url: str(v.preview_audio_url),
      default_engine: str(v.default_engine),
      available_engines: Array.isArray(v.available_engines) ? v.available_engines.map(String) : [],
    })),
    next_token: body?.has_more === false ? null : str(body?.next_token),
  };
}
