// _shared/hf-api.ts — API do Higgsfield pela chave (HIGGSFIELD_API_KEY no Vault),
// na mesma lógica do Replicate e da HeyGen: a pessoa cola a chave e o servidor gera.
//
// Fonte (conferida em 11/11/2026): docs.higgsfield.ai/docs
// - Autenticação: `Authorization: Key <id>:<segredo>` em https://api.higgsfield.ai
// - Pedido assíncrono: POST /<endpoint do modelo> → request_id;
//   GET /requests/{id}/status → queued | in_progress | completed | failed | nsfw | canceled
// - Custo antes: POST /estimate/<endpoint> com os mesmos parâmetros → { usd }
// - Mídia de entrada: URL https pública (a URL assinada do nosso bucket serve)
// - Saldo: pré-pago em dólar no console.higgsfield.ai; não há endpoint de saldo.
//
// O que a API NÃO tem (segue dependendo do login antigo ou do Claude da pessoa):
// sandbox (montagem, legenda, análise, medição), TikTok e elementos de identidade.

import { NotConnectedError } from './not-connected.ts';

export const HF_API_URL = 'https://api.higgsfield.ai';
/** Prefixo do id guardado em Pending.hf_job quando o pedido foi feito pela chave. */
export const HF_API_PREFIX = 'api:';

/** Cena: Cinema Studio 4.0. `duration` inteiro de 4 a 30 s; resolução 480p ou 720p. */
export const HF_API_VIDEO = 'higgsfield/cinema-studio/4.0';
export const HF_API_VIDEO_MIN_S = 4;
export const HF_API_VIDEO_MAX_S = 30;
/**
 * Resolução da cena pela chave. Fonte única: o pedido vai com ela e a tela lê o
 * mesmo valor (campo `resolucao_da_cena` do estado em higgsfield-oauth).
 */
export const HF_API_VIDEO_RESOLUTION = '720p';
/** Quadro: Grok Image 2.0 (aceita até 10 fotos de referência; 1k ou 2k; 9:16). */
export const HF_API_IMAGE = 'xai/grok-imagine-image-2.0';

const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}:\S{8,}$/i;

type VaultReader = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown }> };

/** Chave do Vault no formato "id:segredo"; null quando não há (ou está malformada). */
export async function hfApiKey(service: VaultReader): Promise<string | null> {
  const { data } = await service.rpc('get_vault_secret', { _name: 'HIGGSFIELD_API_KEY' });
  const key = typeof data === 'string' ? data.trim() : '';
  return KEY_RE.test(key) ? key : null;
}

export const isApiJob = (id: string | null | undefined): boolean => Boolean(id?.startsWith(HF_API_PREFIX));

type Media = { value?: unknown; role?: unknown };

const urlsOf = (medias: unknown, role: string): string[] =>
  (Array.isArray(medias) ? (medias as Media[]) : [])
    .filter((m) => m?.role === role && typeof m.value === 'string' && /^https:\/\//.test(m.value as string))
    .map((m) => m.value as string);

/**
 * Traduz o pedido que o motor montava para o MCP (generate_image / generate_video,
 * com `medias`) no corpo da API. Função pura: é o que os testes conferem.
 */
export function apiRequestFor(
  tool: string,
  params: Record<string, unknown>,
): { endpoint: string; body: Record<string, unknown> } {
  const prompt = String(params.prompt ?? '').trim();
  const aspect = typeof params.aspect_ratio === 'string' ? params.aspect_ratio : '9:16';
  if (tool === 'generate_image') {
    const refs = urlsOf(params.medias, 'image_references').slice(0, 10);
    return {
      endpoint: HF_API_IMAGE,
      body: { prompt, aspect_ratio: aspect, resolution: '2k', quality: 'medium', ...(refs.length ? { image_urls: refs } : {}) },
    };
  }
  if (tool === 'generate_video') {
    const start = urlsOf(params.medias, 'start_image');
    const refs = [...start, ...urlsOf(params.medias, 'image_references')].slice(0, 30);
    // duração como parâmetro (critério do tempo): inteiro dentro da faixa do modelo
    const seconds = Math.round(Number(params.duration) || 5);
    const duration = Math.min(HF_API_VIDEO_MAX_S, Math.max(HF_API_VIDEO_MIN_S, seconds));
    return {
      endpoint: HF_API_VIDEO,
      body: {
        // o Cinema Studio 4.0 recebe o quadro como referência; o prompt o fixa como abertura
        prompt: start.length ? `Use <<<image_1>>> as the exact opening frame of the shot. ${prompt}` : prompt,
        duration,
        aspect_ratio: aspect,
        resolution: HF_API_VIDEO_RESOLUTION,
        // o áudio nativo não entra na montagem (narração e trilha cobrem tudo)
        generate_audio: false,
        ...(refs.length ? { image_urls: refs } : {}),
      },
    };
  }
  throw new Error(`Higgsfield pela chave: "${tool}" não existe na API.`);
}

const headers = (key: string) => ({ Authorization: `Key ${key}`, 'Content-Type': 'application/json' });

const detailOf = (json: unknown, status: number): string => {
  const d = (json as { detail?: unknown } | null)?.detail;
  return (typeof d === 'string' ? d : d ? JSON.stringify(d) : `HTTP ${status}`).slice(0, 240);
};

/** Erro HTTP da API → frase com o próximo passo (a tela ainda passa por humanizeError). */
export function apiError(status: number, json: unknown): Error {
  if (status === 401) {
    return new NotConnectedError('higgsfield', 'O Higgsfield recusou a chave da API. Confira a chave em Ajustes › Integrações.');
  }
  if (status === 403) {
    return new Error(
      'Higgsfield: a conta da API está sem saldo. Recarregue em console.higgsfield.ai e clique em "Retomar produção".',
    );
  }
  // fila da conta cheia: o motor espera o próximo tick (HF_CONCURRENCY_RE casa com este texto)
  if (status === 429) return new Error(`account_queue_full: ${detailOf(json, status)}`);
  return new Error(`Higgsfield (${status}): ${detailOf(json, status)}`);
}

/** Envia o pedido; devolve o id já com o prefixo `api:`. */
export async function apiSubmit(
  key: string,
  tool: string,
  params: Record<string, unknown>,
  idempotencyKey: string = crypto.randomUUID(),
): Promise<string> {
  const { endpoint, body } = apiRequestFor(tool, params);
  const r = await fetch(`${HF_API_URL}/${endpoint}`, {
    method: 'POST',
    headers: { ...headers(key), 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(body),
  });
  const json = await r.json().catch(() => null);
  if (!r.ok) throw apiError(r.status, json);
  const id = (json as { request_id?: unknown } | null)?.request_id;
  if (typeof id !== 'string' || !id) throw new Error(`Higgsfield: pedido aceito sem request_id (${endpoint}).`);
  return `${HF_API_PREFIX}${id}`;
}

/** Lê a resposta de status: URL quando pronto, null enquanto roda, lança em falha. */
export function readApiStatus(json: unknown, id: string): string | null {
  const s = (json ?? {}) as {
    status?: string; error?: string | null;
    video?: { url?: string }; images?: { url?: string }[]; audio?: { url?: string };
  };
  if (s.status === 'completed') {
    const url = s.video?.url ?? s.images?.[0]?.url ?? s.audio?.url;
    if (!url) throw new Error(`HF job ${id}: completed sem url`);
    return url;
  }
  if (s.status === 'nsfw') throw new Error(`HF job ${id}: nsfw (barrado pela moderação do Higgsfield)`);
  if (s.status === 'failed' || s.status === 'canceled') {
    throw new Error(`HF job ${id}: ${s.status}${s.error ? ` (${String(s.error).slice(0, 120)})` : ''}`);
  }
  return null;
}

export async function apiCheck(key: string, jobId: string): Promise<string | null> {
  const id = jobId.slice(HF_API_PREFIX.length);
  const r = await fetch(`${HF_API_URL}/requests/${encodeURIComponent(id)}/status`, { headers: headers(key) });
  const json = await r.json().catch(() => null);
  if (!r.ok) throw apiError(r.status, json);
  return readApiStatus(json, id);
}

/** Custo em dólar do pedido, antes de gastar; null quando a API não responde um número. */
export async function apiEstimate(key: string, tool: string, params: Record<string, unknown>): Promise<number | null> {
  const { endpoint, body } = apiRequestFor(tool, params);
  const r = await fetch(`${HF_API_URL}/estimate/${endpoint}`, {
    method: 'POST', headers: headers(key), body: JSON.stringify(body),
  });
  if (!r.ok) return null;
  const usd = Number(((await r.json().catch(() => null)) as { usd?: unknown } | null)?.usd);
  return Number.isFinite(usd) ? usd : null;
}
