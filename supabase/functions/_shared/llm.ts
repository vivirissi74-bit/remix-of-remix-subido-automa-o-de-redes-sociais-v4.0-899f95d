// _shared/llm.ts — abstração de provider de IA (fonte: docs/06-arquitetura-ia.md §6).
// Nenhuma edge function fala com API de LLM diretamente — sempre via este módulo.
//
// - resolveProvider(role): lê app_settings.ai_providers (shape {driver, model} por papel;
//   fallback voice_extractor→generator) via service role. Ver 04-modelo-de-dados.md §8.9.
// - drivers: lovable-gateway (default, zero-config) · openai (BYO) · xai (BYO; Grok,
//   API compatível com a da OpenAI — só chat) · anthropic (BYO; "Claude · chave de
//   API", só texto, desde 11/11/2026). O conector da assinatura continua existindo
//   e nunca usa chave de API (semApiPaga).
// - keys BYO lidas do Vault via rpc get_vault_secret (service role), fallback para env.
// - erros normalizados: 402 do gateway = créditos esgotados; 429 = retry 1x com backoff.
//
// NOTA: streaming ainda não é implementado aqui — chat() é sempre não-streaming.
// O papel 'image' (F3) entra por generateImage(), consumido por generate-image.

import { AsyncLocalStorage } from 'node:async_hooks';

import {
  carimbaAChave, chaveDoCarimbo, mensagemDaRecusa, motivoDaRecusa, provedorDoRotulo, semChave, valorDoCarimbo,
  type MotivoDaChave, type ProvedorDaChave,
} from './chave-recusada.ts';
import { INCLUSO_IMAGEM, INCLUSO_TEXTO, modeloVigente } from './modelos-inclusos.ts';
import { createServiceClient } from './supabase.ts';

// ── Tipos ────────────────────────────────────────────────────────────────────

export type RoleHint =
  | 'router'
  | 'assistant'
  | 'generator'
  | 'judge'
  | 'voice_extractor'
  | 'embeddings'
  | 'image';

export type DriverName = 'lovable-gateway' | 'openai' | 'xai' | 'anthropic';

export const DRIVER_NAMES: readonly DriverName[] = ['lovable-gateway', 'openai', 'xai', 'anthropic'];

export interface ProviderConfig {
  driver: DriverName;
  model: string;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatParams {
  role_hint: RoleHint;
  messages: ChatMessage[];
  /**
   * Imagens opcionais (13/11/2026: a IA passa a enxergar o slide), anexadas à
   * ÚLTIMA mensagem do usuário, antes do texto dela. Uma parte `text` serve de
   * rótulo da imagem que vem em seguida. Sem o campo (ou sem nenhuma imagem) o
   * pedido ao provedor sai exatamente como sempre saiu. Modelo que não lê
   * imagem devolve erro claro (invalid_config); nunca responde só pelo texto.
   */
  images?: VisionPart[];
  /** JSON Schema → structured output do driver (objetos devem ter additionalProperties:false). */
  schema?: Record<string, unknown>;
  max_tokens?: number;
  /** Não implementado na F1 — reservado para a saga (F2). */
  stream?: boolean;
  /**
   * Provedor escolhido pelo usuário NESTA chamada (ex.: identidade visual
   * "gerada pela IA" com o provedor que ele apontou). Quando presente, ignora
   * app_settings.ai_providers; sem `model`, cai no padrão do driver no papel.
   */
  provider?: { driver: DriverName; model?: string };
  /**
   * Raciocínio do modelo nesta chamada (17/11/2026). 'minimo': só o gateway do Lovable traduz,
   * para `reasoning_effort` (ESFORCO_MINIMO_NO_GATEWAY); os outros drivers ignoram. O gateway
   * recusou (400): a chamada repete uma vez sem o parâmetro. Sem o campo, o pedido sai como
   * sempre saiu.
   */
  raciocinio?: 'minimo';
}

/** O raciocínio do pedido que respondeu: 'minimo' (levou o parâmetro) ou 'padrao' (sem ele). */
export type RaciocinioDaChamada = 'minimo' | 'padrao';

export interface ChatUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

export interface ChatResult {
  content: string;
  /** Objeto parseado quando `schema` foi passado. */
  parsed?: unknown;
  usage: ChatUsage;
  provider: DriverName;
  model: string;
  /**
   * Só quando `raciocinio` foi pedido: 'minimo' se o pedido que respondeu levou o parâmetro;
   * 'padrao' se o driver não é o gateway ou se o gateway recusou e a chamada repetiu sem ele.
   */
  raciocinio?: RaciocinioDaChamada;
}

export type LlmErrorCode =
  | 'credits_exhausted'
  | 'rate_limited'
  | 'provider_error'
  | 'invalid_config'
  /** o provedor de imagem recusou o PEDIDO (segurança, moderação): repetir igual não resolve */
  | 'image_refused';

export class LlmError extends Error {
  code: LlmErrorCode;
  /** HTTP status sugerido para repassar ao frontend (07-contratos-backend.md §1). */
  status: number;
  /** O que o provedor respondeu, para diagnóstico (nunca vai para a tela). */
  detail?: string;

  constructor(code: LlmErrorCode, status: number, message: string, detail?: string) {
    super(message);
    this.name = 'LlmError';
    this.code = code;
    this.status = status;
    if (detail) this.detail = detail;
  }
}

/**
 * O provedor recusou a CHAVE do cliente (vencida, inválida, restrita) ou o modelo
 * escolhido para ela. O código e o status seguem os de antes (a OpenAI e o Grok
 * em `provider_error`, o Claude em `invalid_config`), para nenhum chamador mudar
 * de comportamento; a mensagem é o formato estável de _shared/chave-recusada.ts,
 * que a tela traduz pelo código, sem o texto cru do provedor.
 */
export class ChaveRecusadaError extends LlmError {
  motivo: MotivoDaChave;
  provedor: ProvedorDaChave;

  constructor(
    code: LlmErrorCode,
    status: number,
    recusa: { provedor: ProvedorDaChave; motivo: MotivoDaChave; modelo?: string },
    httpStatus: number,
    detail?: string,
  ) {
    super(code, status, mensagemDaRecusa(recusa, httpStatus), detail);
    this.name = 'ChaveRecusadaError';
    this.motivo = recusa.motivo;
    this.provedor = recusa.provedor;
  }
}

// ── Carimbo da chave recusada (app_settings `chave_recusada:<provedor>`) ─────
// Gravado quando o provedor diz que a chave venceu ou não vale; apagado quando
// uma chamada com a chave dá certo (e por store-secret, ao salvar ou apagar a
// chave). Nunca derruba a chamada: falhou o banco, só fica no registro.

/**
 * Quando este processo conferiu que não havia carimbo: por CARIMBO_CONFERIDO_MS
 * ele não apaga a cada chamada. Passado o prazo, confere de novo: um carimbo
 * gravado por outro processo (ou por uma chamada que saiu com a chave antiga
 * logo depois da troca) não fica preso.
 */
const carimboConferidoEm = new Map<ProvedorDaChave, number>();
const CARIMBO_CONFERIDO_MS = 60_000;

export async function carimbarChave(provedor: ProvedorDaChave, motivo: MotivoDaChave): Promise<void> {
  if (!carimbaAChave(motivo)) return;
  carimboConferidoEm.delete(provedor);
  try {
    const { error } = await createServiceClient()
      .from('app_settings')
      .upsert({ key: chaveDoCarimbo(provedor), value: valorDoCarimbo(motivo) }, { onConflict: 'key' });
    if (error) console.warn(`[llm] carimbo da chave ${provedor} não gravou: ${error.message}`);
  } catch (err) {
    console.warn(`[llm] carimbo da chave ${provedor} não gravou:`, err instanceof Error ? err.message : err);
  }
}

/**
 * A chave respondeu: o carimbo sai. Só o carimbo gravado ANTES de esta chamada
 * começar (`desde`): uma recusa que chegou no meio dela continua valendo.
 */
export async function descarimbarChave(provedor: ProvedorDaChave, desde: string): Promise<void> {
  const conferido = carimboConferidoEm.get(provedor);
  if (conferido !== undefined && Date.now() - conferido < CARIMBO_CONFERIDO_MS) return;
  try {
    const { error } = await createServiceClient()
      .from('app_settings')
      .delete()
      .eq('key', chaveDoCarimbo(provedor))
      .lt('value->>em', desde);
    if (error) {
      console.warn(`[llm] carimbo da chave ${provedor} não saiu: ${error.message}`);
      return;
    }
    carimboConferidoEm.set(provedor, Date.now());
  } catch (err) {
    console.warn(`[llm] carimbo da chave ${provedor} não saiu:`, err instanceof Error ? err.message : err);
  }
}

/**
 * Um 429 que é falta de saldo, não pressa. A OpenAI responde 429 com
 * `insufficient_quota` quando o crédito da conta acabou: esperar um minuto não
 * resolve, e a tela dizia "a IA está ocupada" para sempre (troca de foto do
 * slide, 13/11/2026).
 */
export function semSaldoNoProvedor(detail: string, providerLabel = 'openai'): boolean {
  // No gateway incluso e nos modelos do Google, "exceeded your current quota" é o
  // texto do limite por minuto, não falta de saldo: aí nunca vale.
  if (providerLabel === 'lovable-gateway') return false;
  if (/insufficient_quota/i.test(detail)) return true;
  return (providerLabel === 'openai' || providerLabel === 'xai') && /exceeded your current quota|check your plan and billing/i.test(detail);
}

/** O erro é a conta de um provedor com chave própria sem saldo (e não o crédito da IA inclusa)? */
export function contaPropriaSemSaldo(err: unknown): boolean {
  return err instanceof LlmError && err.code === 'credits_exhausted' && /^A conta do provedor de IA/.test(err.message);
}

/** O detalhe do provedor sem o identificador da organização (vai para o registro da peça). */
export function detalheDoProvedor(detail: string): string {
  return detail.replace(/\borg-[A-Za-z0-9]+/g, 'org-…').replace(/\s+/g, ' ').trim().slice(0, 240);
}

// ── Constantes ───────────────────────────────────────────────────────────────

const GATEWAY_CHAT_URL = 'https://ai.gateway.lovable.dev/v1/chat/completions';
const GATEWAY_EMBEDDINGS_URL = 'https://ai.gateway.lovable.dev/v1/embeddings';
const GATEWAY_IMAGES_URL = 'https://ai.gateway.lovable.dev/v1/images/generations';
const OPENAI_IMAGES_URL = 'https://api.openai.com/v1/images/generations';
/** Edição a partir de imagem (multipart, campo `image[]`): guia de imagens da OpenAI, conferido em 13/11/2026. */
const OPENAI_IMAGES_EDITS_URL = 'https://api.openai.com/v1/images/edits';
const OPENAI_CHAT_URL = 'https://api.openai.com/v1/chat/completions';
const OPENAI_EMBEDDINGS_URL = 'https://api.openai.com/v1/embeddings';
// xAI (Grok): chat completions compatível com a OpenAI (docs.x.ai, verificado 2026-10-28).
const XAI_CHAT_URL = 'https://api.x.ai/v1/chat/completions';
/** Grok Imagine (docs.x.ai/docs/guides/image-generations): mesmo formato do endpoint de imagens da OpenAI. */
const XAI_IMAGES_URL = 'https://api.x.ai/v1/images/generations';
/** Modelo padrão do Grok quando o papel não fixa um (flagship em docs.x.ai/docs/models). */
const XAI_DEFAULT_MODEL = 'grok-4.7';
/**
 * Claude pela chave de API da Anthropic (decisão do Samuel, 11/11/2026: entra
 * como opção ao lado do GPT; o conector da assinatura continua existindo).
 * Modelo padrão quando o papel não fixa um.
 */
const ANTHROPIC_DEFAULT_MODEL = 'claude-opus-5-5';
/** Modelos que aceitam o fallback do servidor quando recusam por segurança. */
const ANTHROPIC_FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']);

/** Dimensão dos embeddings — precisa bater com context_chunks.embedding vector(768). */
export const EMBEDDING_DIM = 768;

const DEFAULT_MAX_TOKENS = 16000;
/** Claude por streaming: o raciocínio adaptativo divide este limite com a resposta. */
const ANTHROPIC_MAX_TOKENS = 64000;
/** Piso do limite no Claude: o raciocínio adaptativo gasta do mesmo orçamento da resposta. */
const ANTHROPIC_MIN_TOKENS = 16000;
const RETRY_BACKOFF_MS = 2000;

// Fallbacks SENSATOS quando app_settings.ai_providers está ausente/incompleta.
// A fonte da verdade é SEMPRE a setting (seed em 04-modelo-de-dados.md §12.3);
// IDs de modelo do gateway são indicativos — o código nunca hardcoda modelo
// fora destes fallbacks comentados.
// Os nomes vêm de _shared/modelos-inclusos.ts (conferidos no gateway em
// 14/11/2026): o texto incluso é o Gemini 3.8 Flash, que já atendia os pedidos
// feitos com os nomes aposentados "gemini-2.5-pro" e "gemini-2.5-flash".
const DEFAULT_PROVIDERS: Record<RoleHint, ProviderConfig> = {
  router: { driver: 'lovable-gateway', model: INCLUSO_TEXTO },
  // Assistente do app (assistant-chat): conversa curta, ferramentas por JSON.
  // Sem config própria herda a do router (ver resolveProvider).
  assistant: { driver: 'lovable-gateway', model: INCLUSO_TEXTO },
  generator: { driver: 'lovable-gateway', model: INCLUSO_TEXTO },
  judge: { driver: 'lovable-gateway', model: INCLUSO_TEXTO },
  voice_extractor: { driver: 'lovable-gateway', model: INCLUSO_TEXTO },
  embeddings: { driver: 'lovable-gateway', model: 'google/gemini-embedding-001' },
  image: { driver: 'lovable-gateway', model: INCLUSO_IMAGEM },
};

/**
 * Configuração salva com nome que o gateway aposentou (o seed das instâncias
 * gravava "google/gemini-2.5-pro") é chamada pelo nome vigente: é o modelo que
 * o gateway já usava para atender, agora dito às claras no pedido e no registro.
 */
export function comModeloVigente(cfg: ProviderConfig): ProviderConfig {
  if (cfg.driver !== 'lovable-gateway') return cfg;
  const model = modeloVigente(cfg.model);
  return model === cfg.model ? cfg : { ...cfg, model };
}

/** Sem saldo na API, o trabalho segue pelo incluso em vez de parar a tela. */
// ── Conector: nunca API paga ─────────────────────────────────────────────────

const semApi = new AsyncLocalStorage<true>();

/**
 * Quem trabalha pelo conector é o Claude da assinatura da pessoa: o que o servidor
 * ainda gerar nessa chamada sai pelo gateway incluso, nunca por chave de API.
 */
export const semApiPaga = <T>(tarefa: () => Promise<T>): Promise<T> => semApi.run(true, tarefa);

export function provedorDaChamada(cfg: ProviderConfig, role: RoleHint, soIncluso: boolean): ProviderConfig {
  return soIncluso && cfg.driver !== 'lovable-gateway' ? DEFAULT_PROVIDERS[role] : cfg;
}

// ── resolveProvider ──────────────────────────────────────────────────────────

type AiProvidersSetting = Partial<Record<RoleHint, ProviderConfig>>;

let providersCache: { value: AiProvidersSetting; loadedAt: number } | null = null;
const PROVIDERS_CACHE_TTL_MS = 30_000;

function isValidConfig(cfg: unknown): cfg is ProviderConfig {
  if (!cfg || typeof cfg !== 'object') return false;
  const c = cfg as Record<string, unknown>;
  return (
    typeof c.driver === 'string' &&
    (DRIVER_NAMES as readonly string[]).includes(c.driver) &&
    typeof c.model === 'string' &&
    c.model.length > 0
  );
}

async function loadAiProviders(): Promise<AiProvidersSetting> {
  const now = Date.now();
  if (providersCache && now - providersCache.loadedAt < PROVIDERS_CACHE_TTL_MS) {
    return providersCache.value;
  }
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', 'ai_providers')
    .maybeSingle();
  const value =
    !error && data?.value && typeof data.value === 'object'
      ? (data.value as AiProvidersSetting)
      : {};
  providersCache = { value, loadedAt: now };
  return value;
}

/**
 * Resolve {driver, model} para um papel a partir de app_settings.ai_providers.
 * voice_extractor não configurado herda a config do generator (04 §8.9).
 */
export async function resolveProvider(role: RoleHint): Promise<ProviderConfig> {
  const settings = await loadAiProviders();
  let cfg: ProviderConfig | undefined = isValidConfig(settings[role]) ? settings[role] : undefined;
  if (!cfg && role === 'voice_extractor' && isValidConfig(settings.generator)) {
    cfg = settings.generator;
  }
  if (!cfg && role === 'assistant' && isValidConfig(settings.router)) {
    cfg = settings.router;
  }
  return comModeloVigente(provedorDaChamada(cfg ?? DEFAULT_PROVIDERS[role], role, semApi.getStore() === true));
}

// ── Keys BYO (Vault → env) ───────────────────────────────────────────────────

async function getVaultSecret(name: string): Promise<string | null> {
  try {
    const supabase = createServiceClient();
    const { data, error } = await supabase.rpc('get_vault_secret', { _name: name });
    if (error) return null;
    const value = data as string | null;
    return value && value.length > 0 ? value : null;
  } catch (_err) {
    return null;
  }
}

/**
 * Key BYO opcional (Vault → env), sem lançar quando ausente. Usada por módulos
 * que decidem disponibilidade de recurso pela presença da key (ex.: web-search).
 */
export async function getOptionalByoKey(
  name: 'OPENAI_API_KEY' | 'XAI_API_KEY' | 'TAVILY_API_KEY' | 'FIRECRAWL_API_KEY',
): Promise<string | null> {
  return (await getVaultSecret(name)) ?? Deno.env.get(name) ?? null;
}

async function getByoKey(
  name: 'OPENAI_API_KEY' | 'XAI_API_KEY' | 'ANTHROPIC_API_KEY',
): Promise<string> {
  const key = (await getVaultSecret(name)) ?? Deno.env.get(name) ?? null;
  if (!key) {
    throw new LlmError(
      'invalid_config',
      500,
      `${name} não configurada. Cadastre a key BYO em /config/ia (store-secret) ou volte o papel para o driver lovable-gateway.`,
    );
  }
  return key;
}

// ── HTTP comum (402 claro; 429 retry 1x com backoff) ─────────────────────────

interface PostOptions {
  /** Quando true, um 400 é devolvido ao chamador em vez de virar LlmError (usado p/ fallback de structured output). */
  allow400?: boolean;
  /** O modelo pedido: entra no erro quando a chave não alcança o modelo. */
  modelo?: string;
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  providerLabel: string,
  opts: PostOptions = {},
): Promise<Response> {
  const modelo = (body as { model?: unknown } | null)?.model;
  return await enviar(
    url,
    { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) },
    providerLabel,
    { ...opts, modelo: opts.modelo ?? (typeof modelo === 'string' ? modelo : undefined) },
  );
}

/**
 * Prazo de cada envio ao gateway, à OpenAI e ao Grok (IA9, revisão de 23/11/2026):
 * sem ele, um provedor que não respondia prendia a função até o fim do processo
 * (400 s), sem erro. 240 s é o mesmo prazo do driver do Claude (o SDK, abaixo):
 * folgado para uma peça longa ou uma imagem. O erro claro vale para o que roda em
 * segundo plano (saga, lote de fotos, slide inteiro), que sai antes do processo
 * cair; o pedido que a tela espera é cortado antes, perto de 150 s, pela plataforma.
 * O prazo cobre também a leitura do corpo: se ele estourar no `res.json()` de quem
 * chamou, sai o TimeoutError ("Signal timed out"), que a tela traduz como demora.
 */
export const LLM_PRAZO_MS = 240_000;

/** O envio com prazo próprio; o tempo esgotado vira o erro de provedor instável. */
async function buscarComPrazo(url: string, init: RequestInit, providerLabel: string): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(LLM_PRAZO_MS) });
  } catch (err) {
    const nome = err instanceof Error || err instanceof DOMException ? err.name : '';
    if (nome !== 'TimeoutError') throw err;
    console.error(`[llm] ${providerLabel} sem resposta em ${LLM_PRAZO_MS / 1000} s`);
    // a tela traduz pelo código HTTP (5xx: "está instável agora. Tente de novo em instantes.")
    throw new LlmError(
      'provider_error',
      504,
      `Erro do provider de IA (${providerLabel}, HTTP 504): sem resposta em ${LLM_PRAZO_MS / 1000} s`,
    );
  }
}

/** O envio em si, com o tratamento de erro comum (JSON e multipart passam por aqui). */
async function enviar(
  url: string,
  init: RequestInit,
  providerLabel: string,
  opts: PostOptions = {},
): Promise<Response> {
  // a chave do cliente (OpenAI, Grok): recusa carimba a conexão, resposta boa limpa
  const provedor = provedorDoRotulo(providerLabel);
  const inicio = new Date().toISOString();
  let res = await buscarComPrazo(url, init, providerLabel);

  // 429 → retry único com backoff (respeita Retry-After quando presente)
  if (res.status === 429) {
    const retryAfter = Number(res.headers.get('retry-after'));
    const delayMs =
      Number.isFinite(retryAfter) && retryAfter > 0
        ? Math.min(retryAfter * 1000, 15_000)
        : RETRY_BACKOFF_MS;
    await res.body?.cancel();
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    // prazo novo: o do primeiro envio já estava correndo
    res = await buscarComPrazo(url, init, providerLabel);
  }

  if (res.ok) {
    if (provedor) await descarimbarChave(provedor, inicio);
    return res;
  }
  if (opts.allow400 && res.status === 400) return res;

  const corpo = await res.text().catch(() => '');
  const detail = semChave(corpo.slice(0, 300));

  // endpoint de imagens: pedido recusado pela moderação não é falha do serviço
  if (url.includes('/images/')) {
    const recusa = recusaDaOpenai(corpo);
    if (recusa) throw imagemRecusada(providerLabel, recusa);
  }

  if (res.status === 402) {
    // Créditos do Lovable AI Gateway esgotados. Regra do produto: sem crédito, só
    // avisa e diz como retomar; não oferece outro provedor nem fala de bastidor.
    throw new LlmError(
      'credits_exhausted',
      402,
      'Faltam créditos de IA para continuar. Coloque créditos no workspace do Lovable e tente de novo.',
    );
  }
  if (res.status === 429) {
    console.warn(`[llm] ${providerLabel} HTTP 429:`, detail || 'sem detalhe');
    // só na conta da própria pessoa (chave dela); no gateway incluso é limite de momento
    if (semSaldoNoProvedor(detail, providerLabel)) {
      throw new LlmError(
        'credits_exhausted',
        402,
        `A conta do provedor de IA (${providerLabel}) ficou sem saldo. Coloque crédito na conta dele e tente de novo.`,
        detalheDoProvedor(detail),
      );
    }
    throw new LlmError(
      'rate_limited',
      429,
      `Rate limit do provider de IA (${providerLabel}). Tente novamente em instantes.`,
      detalheDoProvedor(detail),
    );
  }
  // Chave do cliente recusada (vencida, inválida, restrita) ou sem acesso ao
  // modelo: o motivo vai como código, nunca o texto do provedor, e a chave vencida
  // ou inválida fica carimbada para Ajustes mostrar o estado real.
  const motivo = provedor ? motivoDaRecusa(res.status, corpo) : null;
  if (provedor && motivo) {
    console.error(`[llm] ${providerLabel} HTTP ${res.status} (${motivo}):`, detail || 'sem detalhe');
    await carimbarChave(provedor, motivo);
    throw new ChaveRecusadaError(
      'provider_error',
      502,
      { provedor, motivo, modelo: opts.modelo },
      res.status,
      detalheDoProvedor(detail),
    );
  }
  // A tela traduz pelo código HTTP (humanizeError: chave, crédito, instável) e
  // nunca mostra o detalhe; o formato desta frase é o contrato com ela.
  console.error(`[llm] ${providerLabel} HTTP ${res.status}:`, detail || 'sem detalhe');
  throw new LlmError(
    'provider_error',
    502,
    `Erro do provider de IA (${providerLabel}, HTTP ${res.status}): ${detail || 'sem detalhe'}`,
  );
}

// ── Parse de JSON tolerante (fallback "responda apenas JSON válido") ─────────

function parseJsonLoose(text: string): unknown {
  const stripped = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    return JSON.parse(stripped);
  } catch (_err) {
    // Última tentativa: extrai o primeiro bloco {...} ou [...] do texto.
    const match = stripped.match(/[{[][\s\S]*[}\]]/);
    if (match) {
      try {
        return JSON.parse(match[0]);
      } catch (_err2) {
        // cai no throw abaixo
      }
    }
    throw new LlmError(
      'provider_error',
      502,
      'O modelo não retornou JSON válido para o schema solicitado.',
    );
  }
}

function instrucaoDeJson(schema: Record<string, unknown>): string {
  return (
    'Responda APENAS com um JSON válido, sem markdown, sem comentários e sem texto fora do JSON, ' +
    `estritamente no formato deste JSON Schema:\n${JSON.stringify(schema)}`
  );
}

function withJsonInstruction(
  messages: ChatMessage[],
  schema: Record<string, unknown>,
): ChatMessage[] {
  return [...messages, { role: 'system', content: instrucaoDeJson(schema) }];
}

/**
 * O provedor recusou o pedido (400) e havia schema: vale repetir uma vez pedindo
 * o JSON por instrução. Falta de crédito também chega como 400 e não se repete.
 */
/**
 * Palavras de JSON Schema que o formato estruturado da Anthropic recusa com 400
 * (limites numéricos, de texto e de tamanho de lista). Visto em 12/11/2026: o
 * `minItems: 8` do texto do Criar fazia TODA chamada cair no modo "JSON por
 * instrução", sem garantia de formato, e a peça voltava quebrada. A contagem
 * continua conferida no código (coerceCoreContent, judge).
 */
const SCHEMA_NAO_ACEITO_ANTHROPIC = new Set([
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'pattern',
  'maxItems',
  'uniqueItems',
  'minProperties',
  'maxProperties',
]);

/**
 * Cópia do schema que o formato estruturado da Anthropic aceita: tira as regras
 * acima, mantém `minItems` só em 0 ou 1 (o que a API aceita) e troca
 * `type: [a, b]` por `anyOf`. Pura e exportada para teste.
 */
export function schemaParaAnthropic(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(schemaParaAnthropic);
  if (!schema || typeof schema !== 'object') return schema;
  const fonte = schema as Record<string, unknown>;
  const saida: Record<string, unknown> = {};
  for (const [chave, valor] of Object.entries(fonte)) {
    if (SCHEMA_NAO_ACEITO_ANTHROPIC.has(chave)) continue;
    if (chave === 'minItems') {
      if (typeof valor === 'number' && valor <= 1) saida[chave] = valor;
      continue;
    }
    if (chave === 'properties' && valor && typeof valor === 'object') {
      saida[chave] = Object.fromEntries(
        Object.entries(valor as Record<string, unknown>).map(([k, v]) => [k, schemaParaAnthropic(v)]),
      );
      continue;
    }
    saida[chave] = schemaParaAnthropic(valor);
  }
  if (Array.isArray(saida.type)) {
    const tipos = saida.type as unknown[];
    delete saida.type;
    const { description, ...resto } = saida;
    return {
      ...(description !== undefined ? { description } : {}),
      anyOf: tipos.map((t) => (t === 'null' ? { type: 'null' } : { ...resto, type: t })),
    };
  }
  return saida;
}

/**
 * Motivo de parada que não entrega uma resposta inteira. `max_tokens` (Claude) e
 * `length` (OpenAI e gateway) significam que o texto foi cortado: com schema, o
 * JSON chega pela metade e virava "JSON inválido", sem dizer o porquê.
 */
export function respostaCortada(motivo: string | null | undefined): boolean {
  return motivo === 'max_tokens' || motivo === 'length';
}

const MSG_RESPOSTA_CORTADA =
  'A IA parou antes de terminar a resposta (limite de tamanho). Tente de novo.';

export function schemaRecusado(
  schema: Record<string, unknown> | undefined,
  pedidoInvalido: boolean,
  mensagem: string,
): boolean {
  return !!schema && pedidoInvalido && !/credit balance/i.test(mensagem);
}

// ── Imagens no chat ──────────────────────────────────────────────────────────

/** Tipos de imagem que cada API de chat aceita (Grok: docs.x.ai, só JPEG e PNG). */
const TIPOS_DE_IMAGEM: Record<DriverName, readonly string[]> = {
  'lovable-gateway': ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  openai: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  anthropic: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
  xai: ['image/jpeg', 'image/png'],
};

export const MSG_SEM_VISAO =
  'A IA de texto escolhida não leu as imagens deste pedido. Escolha um modelo que lê imagem em Ajustes › IA (Gemini, Claude ou GPT) e tente de novo.';

/**
 * As partes de imagem do pedido, conferidas para o provedor. Sem nenhuma imagem
 * devolve lista vazia (o pedido sai como sempre). Tipo que o provedor não lê é
 * erro claro: a resposta nunca sai "só pelo texto" sem a pessoa saber.
 */
export function partesDeImagem(images: VisionPart[] | undefined, driver: DriverName): VisionPart[] {
  const partes = (images ?? []).filter((p) => p && (p.type === 'text' ? p.text.length > 0 : p.data.length > 0));
  const imagens = partes.filter((p) => p.type === 'image');
  if (!imagens.length) return [];
  if (imagens.some((p) => p.type === 'image' && !TIPOS_DE_IMAGEM[driver].includes(p.media_type))) {
    throw new LlmError(
      'invalid_config',
      400,
      driver === 'xai'
        ? 'O Grok só lê imagem JPEG ou PNG. Envie a imagem em um desses formatos ou escolha outra IA de texto em Ajustes › IA.'
        : 'Esse formato de imagem não é lido pela IA de texto. Envie em PNG, JPEG ou WebP.',
    );
  }
  return partes;
}

const ultimoDoUsuario = (messages: readonly { role: string }[]) => {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user') return i;
  return -1;
};

/**
 * Mensagens no formato da OpenAI (gateway, OpenAI, Grok) com as imagens na última
 * mensagem do usuário: rótulos e imagens (data URI, como visionJson) e, no fim,
 * o texto. Sem imagens devolve a MESMA lista: o pedido não muda em nada.
 */
export function mensagensOpenAi(messages: ChatMessage[], images: VisionPart[]): unknown[] {
  const alvo = ultimoDoUsuario(messages);
  if (!images.length || alvo < 0) return messages;
  return messages.map((m, i) =>
    i !== alvo
      ? m
      : {
        role: m.role,
        content: [
          ...images.map((p) =>
            p.type === 'text'
              ? { type: 'text', text: p.text }
              : { type: 'image_url', image_url: { url: `data:${p.media_type};base64,${p.data}` } }
          ),
          { type: 'text', text: m.content },
        ],
      }
  );
}

/**
 * Mensagens da Messages API (sem as de sistema) com as imagens na última do
 * usuário, em blocos `image` base64 antes do texto. Sem imagens, cada mensagem
 * sai como { role, content: texto }, igual a antes.
 */
export function mensagensAnthropic(messages: ChatMessage[], images: VisionPart[]) {
  const conversa = messages.filter((m) => m.role !== 'system');
  const alvo = images.length ? ultimoDoUsuario(conversa) : -1;
  return conversa.map((m, i) =>
    i !== alvo
      ? { role: m.role as 'user' | 'assistant', content: m.content }
      : {
        role: 'user' as const,
        content: [
          ...images.map((p) =>
            p.type === 'text'
              ? { type: 'text' as const, text: p.text }
              : {
                type: 'image' as const,
                source: {
                  type: 'base64' as const,
                  media_type: p.media_type as 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif',
                  data: p.data,
                },
              }
          ),
          { type: 'text' as const, text: m.content },
        ],
      }
  );
}

/** O provedor recusou o pedido falando de imagem (modelo que não lê imagem, formato de imagem). */
const DETALHE_DE_IMAGEM = /imag|vision|visual input|multimodal|modalit|image_url|media[_ ]type/i;

/**
 * Pedido com imagens recusado como inválido (400, 404, 415, 422) E com o detalhe
 * do provedor falando de imagem: o modelo não lê imagem. Vira erro claro. Outro
 * 400 (modelo inexistente, schema, limite) segue como o erro que é. Exportada para teste.
 */
export function erroDeVisao(err: unknown): unknown {
  if (!(err instanceof LlmError) || err.code !== 'provider_error') return err;
  // chave ou modelo recusados já dizem o motivo certo (o id do modelo pode ter "vision")
  if (err instanceof ChaveRecusadaError) return err;
  const lido = /HTTP (400|404|415|422)\): ([\s\S]*)$/.exec(err.message);
  if (!lido || !DETALHE_DE_IMAGEM.test(lido[2])) return err;
  return new LlmError('invalid_config', 400, MSG_SEM_VISAO);
}

// ── Driver: lovable-gateway (OpenAI-compatible) ──────────────────────────────

function gatewayHeaders(): Record<string, string> {
  const apiKey = Deno.env.get('LOVABLE_API_KEY');
  if (!apiKey) {
    throw new LlmError(
      'invalid_config',
      500,
      'LOVABLE_API_KEY ausente no ambiente da edge function (injetada automaticamente pelo Lovable Cloud com AI Gateway ativo).',
    );
  }
  return { Authorization: `Bearer ${apiKey}` };
}

interface OpenAiCompatChatResponse {
  choices?: Array<{ message?: { content?: string }; finish_reason?: string | null }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/**
 * O `reasoning_effort` do raciocínio mínimo no gateway (17/11/2026). O gateway lê o parâmetro no
 * formato Chat Completions (adaptador do TanStack AI para o gateway do Lovable: "Chat Completions
 * sends `reasoning_effort`", tanstack.com/ai/latest/docs/adapters/lovable) e o Gemini o traduz para
 * o `thinking_level` (aistudio.google.com/docs/openai: low → low). 'low', não 'minimal': o
 * gemini-3.8-flash (o texto incluso, INCLUSO_TEXTO) aceita só low, medium e high, com medium de
 * padrão (aistudio.google.com/docs/thinking); low é o menor que ele aceita. A página do Lovable
 * (docs.lovable.dev/features/ai-chat) não nomeia o parâmetro: por isso o 400 repete sem ele.
 */
const ESFORCO_MINIMO_NO_GATEWAY = 'low';

/**
 * O corpo pede `reasoning_effort` e o gateway recusou (400): descarta a resposta, avisa no
 * registro (com o detalhe, para medir) e a chamada repete sem o parâmetro.
 */
async function esforcoRecusado(res: Response, model: string): Promise<void> {
  const detalhe = (await res.text().catch(() => '')).slice(0, 300);
  console.warn(`[llm] lovable-gateway recusou reasoning_effort (${model}, HTTP 400); repete sem ele:`, detalhe || 'sem detalhe');
}

async function chatLovableGateway(model: string, params: ChatParams): Promise<ChatResult> {
  const headers = gatewayHeaders();
  const maxTokens = params.max_tokens ?? DEFAULT_MAX_TOKENS;
  const images = partesDeImagem(params.images, 'lovable-gateway');
  // o raciocínio pedido: sem o campo, nada entra no corpo (o pedido sai como sempre saiu)
  let esforco: { reasoning_effort?: string } = params.raciocinio === 'minimo'
    ? { reasoning_effort: ESFORCO_MINIMO_NO_GATEWAY }
    : {};
  const comEsforco = () => esforco.reasoning_effort !== undefined;

  let res: Response;
  let usedJsonFallback = false;

  if (params.schema) {
    // 1ª tentativa: structured output nativo via response_format json_schema.
    const estruturado = () => ({
      model,
      messages: mensagensOpenAi(params.messages, images),
      max_tokens: maxTokens,
      stream: false,
      ...esforco,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'response', strict: true, schema: params.schema },
      },
    });
    res = await postJson(GATEWAY_CHAT_URL, headers, estruturado(), 'lovable-gateway', { allow400: true });

    if (res.status === 400 && comEsforco()) {
      // o gateway recusou o raciocínio: repete uma vez sem ele, com o formato estruturado
      await esforcoRecusado(res, model);
      esforco = {};
      res = await postJson(GATEWAY_CHAT_URL, headers, estruturado(), 'lovable-gateway', { allow400: true });
    }

    if (res.status === 400) {
      // Modelo/gateway sem suporte a response_format → fallback:
      // instrução "responda apenas JSON válido" + parse tolerante.
      await res.body?.cancel();
      usedJsonFallback = true;
      res = await postJson(
        GATEWAY_CHAT_URL,
        headers,
        {
          model,
          messages: mensagensOpenAi(withJsonInstruction(params.messages, params.schema), images),
          max_tokens: maxTokens,
          stream: false,
        },
        'lovable-gateway',
      );
    }
  } else {
    const livre = () => ({ model, messages: mensagensOpenAi(params.messages, images), max_tokens: maxTokens, stream: false, ...esforco });
    // só com o raciocínio pedido o 400 volta para cá (para repetir sem ele)
    res = await postJson(GATEWAY_CHAT_URL, headers, livre(), 'lovable-gateway', { allow400: comEsforco() });
    if (res.status === 400 && comEsforco()) {
      await esforcoRecusado(res, model);
      esforco = {};
      res = await postJson(GATEWAY_CHAT_URL, headers, livre(), 'lovable-gateway');
    }
  }

  const data = (await res.json()) as OpenAiCompatChatResponse;
  const content = data.choices?.[0]?.message?.content ?? '';
  if (params.schema && respostaCortada(data.choices?.[0]?.finish_reason)) {
    console.error('[llm] lovable-gateway resposta cortada', model, data.usage?.completion_tokens);
    throw new LlmError('provider_error', 502, MSG_RESPOSTA_CORTADA);
  }
  const parsed = params.schema ? parseJsonLoose(content) : undefined;
  void usedJsonFallback; // reservado para telemetria (attempts) na F2

  return {
    content,
    parsed,
    usage: {
      input_tokens: data.usage?.prompt_tokens ?? 0,
      output_tokens: data.usage?.completion_tokens ?? 0,
    },
    provider: 'lovable-gateway',
    model,
    // só quando foi pedido: o pedido que respondeu levou o parâmetro?
    ...(params.raciocinio ? { raciocinio: comEsforco() ? 'minimo' as const : 'padrao' as const } : {}),
  };
}

export type VisionPart =
  | { type: 'text'; text: string }
  | { type: 'image'; media_type: string; data: string };

export interface VisionJsonParams {
  model: string;
  system: string;
  parts: VisionPart[];
  schema: Record<string, unknown>;
  max_tokens?: number;
}

/**
 * Pergunta com texto E imagens (quadros de vídeo), resposta em JSON pelo
 * schema, sempre pelo gateway incluso. É o caminho do motor de edição de
 * vídeo; nunca há chave de API de LLM aqui.
 */
export async function visionJson(
  params: VisionJsonParams,
): Promise<{ text: string; usage: ChatUsage }> {
  const content = params.parts.map((p) =>
    p.type === 'text'
      ? { type: 'text', text: p.text }
      : { type: 'image_url', image_url: { url: `data:${p.media_type};base64,${p.data}` } },
  );
  const body = {
    // sempre pelo gateway incluso: nome aposentado vai pelo vigente
    model: modeloVigente(params.model),
    messages: [
      { role: 'system', content: params.system },
      { role: 'user', content },
    ],
    max_tokens: params.max_tokens ?? DEFAULT_MAX_TOKENS,
    stream: false,
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'response', strict: true, schema: params.schema },
    },
  };
  const res = await postJson(GATEWAY_CHAT_URL, gatewayHeaders(), body, 'lovable-gateway');
  const data = (await res.json()) as OpenAiCompatChatResponse;
  return {
    text: data.choices?.[0]?.message?.content ?? '',
    usage: {
      input_tokens: data.usage?.prompt_tokens ?? 0,
      output_tokens: data.usage?.completion_tokens ?? 0,
    },
  };
}

interface EmbeddingsResponse {
  data?: Array<{ index: number; embedding: number[] }>;
}

async function embedLovableGateway(model: string, texts: string[]): Promise<number[][]> {
  const headers = gatewayHeaders();

  // Passa dimensions=768 (param OpenAI-compatible p/ output_dimensionality);
  // se o modelo não aceitar (400), tenta sem — e valida a dimensão na volta.
  let res = await postJson(
    GATEWAY_EMBEDDINGS_URL,
    headers,
    { model, input: texts, dimensions: EMBEDDING_DIM },
    'lovable-gateway',
    { allow400: true },
  );
  if (res.status === 400) {
    await res.body?.cancel();
    res = await postJson(
      GATEWAY_EMBEDDINGS_URL,
      headers,
      { model, input: texts },
      'lovable-gateway',
    );
  }

  return extractEmbeddings((await res.json()) as EmbeddingsResponse, texts.length, model);
}

function extractEmbeddings(
  data: EmbeddingsResponse,
  expectedCount: number,
  model: string,
): number[][] {
  const rows = [...(data.data ?? [])].sort((a, b) => a.index - b.index);
  if (rows.length !== expectedCount) {
    throw new LlmError(
      'provider_error',
      502,
      `Endpoint de embeddings retornou ${rows.length} vetores para ${expectedCount} textos (model ${model}).`,
    );
  }
  const vectors = rows.map((r) => r.embedding);
  for (const v of vectors) {
    if (!Array.isArray(v) || v.length !== EMBEDDING_DIM) {
      throw new LlmError(
        'provider_error',
        502,
        `Embedding com dimensão ${v?.length ?? 'desconhecida'} — o schema exige vector(${EMBEDDING_DIM}). ` +
          `Configure um modelo de embeddings com saída de ${EMBEDDING_DIM} dimensões (model atual: ${model}).`,
      );
    }
  }
  return vectors;
}

// ── Driver: openai (chat completions) · xai usa o mesmo caminho ──────────────

async function chatOpenai(model: string, params: ChatParams): Promise<ChatResult> {
  const apiKey = await getByoKey('OPENAI_API_KEY');
  return chatOpenAiCompatible(OPENAI_CHAT_URL, apiKey, 'openai', model, params);
}

/** Grok (xAI): mesma forma de request/response da OpenAI, só muda host e chave. */
async function chatXai(model: string, params: ChatParams): Promise<ChatResult> {
  const apiKey = await getByoKey('XAI_API_KEY');
  // Com imagens, vai no formato da OpenAI (image_url); o guia do Grok mostra a
  // Responses API, então recusa vira erro claro (erroDeVisao), nunca texto sem imagem.
  return chatOpenAiCompatible(XAI_CHAT_URL, apiKey, 'xai', model, params);
}

async function chatOpenAiCompatible(
  url: string,
  apiKey: string,
  provider: 'openai' | 'xai',
  model: string,
  params: ChatParams,
): Promise<ChatResult> {
  const images = partesDeImagem(params.images, provider);
  const body: Record<string, unknown> = {
    model,
    messages: mensagensOpenAi(params.messages, images),
    // max_completion_tokens é o nome aceito pelos modelos atuais da OpenAI
    // (max_tokens é rejeitado nas famílias mais novas).
    max_completion_tokens: params.max_tokens ?? DEFAULT_MAX_TOKENS,
    stream: false,
  };
  if (params.schema) {
    body.response_format = {
      type: 'json_schema',
      json_schema: { name: 'response', strict: true, schema: params.schema },
    };
  }

  let res = await postJson(url, { Authorization: `Bearer ${apiKey}` }, body, provider, {
    allow400: !!params.schema,
  });
  if (res.status === 400 && params.schema) {
    // Schema que o modo estrito não aceita: repete uma vez com o JSON por instrução.
    // Se o 400 era outra coisa (modelo errado), a repetição devolve o erro certo.
    await res.body?.cancel();
    const { response_format: _fora, ...semFormato } = body;
    res = await postJson(
      url,
      { Authorization: `Bearer ${apiKey}` },
      { ...semFormato, messages: mensagensOpenAi(withJsonInstruction(params.messages, params.schema), images) },
      provider,
    );
  }
  const data = (await res.json()) as OpenAiCompatChatResponse;
  const content = data.choices?.[0]?.message?.content ?? '';
  if (params.schema && respostaCortada(data.choices?.[0]?.finish_reason)) {
    console.error(`[llm] ${provider} resposta cortada`, model, data.usage?.completion_tokens);
    throw new LlmError('provider_error', 502, MSG_RESPOSTA_CORTADA);
  }
  const parsed = params.schema ? parseJsonLoose(content) : undefined;

  return {
    content,
    parsed,
    usage: {
      input_tokens: data.usage?.prompt_tokens ?? 0,
      output_tokens: data.usage?.completion_tokens ?? 0,
    },
    provider,
    model,
  };
}

// ── Driver: anthropic (Messages API pelo SDK oficial) ────────────────────────

let anthropicSdk: Promise<typeof import('npm:@anthropic-ai/sdk@1.8.0')> | null = null;

/**
 * Conferência de uma chave da Anthropic ANTES de gravar (store-secret): lista um
 * modelo, o que não gera nada nem gasta crédito. Devolve o status HTTP e o texto
 * do erro só para quem chama classificar o motivo (o texto nunca vai para a
 * tela); null quando não houve resposta (rede, tempo esgotado). Mora aqui porque
 * só este módulo fala com a API da Anthropic (claude-rotina_test.ts).
 */
export async function conferirChaveAnthropic(
  apiKey: string,
): Promise<{ status: number; corpo: string } | null> {
  try {
    anthropicSdk ??= import('npm:@anthropic-ai/sdk@1.8.0');
    const { default: Anthropic } = await anthropicSdk;
    const client = new Anthropic({ apiKey, maxRetries: 0, timeout: 6_000 });
    try {
      await client.models.list({ limit: 1 });
      return { status: 200, corpo: '' };
    } catch (err) {
      if (err instanceof Anthropic.APIError && typeof err.status === 'number') {
        return { status: err.status, corpo: String(err.message ?? '').slice(0, 2_000) };
      }
      return null;
    }
  } catch {
    return null;
  }
}

/**
 * Chat pelo Claude com a chave do cliente. O SDK carrega só quando este driver
 * é usado. Thinking fica no padrão do modelo (adaptativo); `system` vai no
 * campo próprio; com `schema`, a resposta vem em JSON pelo formato estruturado.
 */
async function chatAnthropic(model: string, params: ChatParams): Promise<ChatResult> {
  const apiKey = await getByoKey('ANTHROPIC_API_KEY');
  anthropicSdk ??= import('npm:@anthropic-ai/sdk@1.8.0');
  const { default: Anthropic } = await anthropicSdk;
  // Streaming (finalMessage): o Claude pensa antes de responder e uma peça longa
  // passa de 2 min; sem streaming o pedido estourava o tempo e era repetido.
  const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 240_000 });

  const system = params.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n\n');
  const images = partesDeImagem(params.images, 'anthropic');
  const messages = mensagensAnthropic(params.messages, images);
  const fallback = ANTHROPIC_FALLBACK_MODELS.has(model);
  const inicio = new Date().toISOString();
  const schema = params.schema;
  const schemaAceito = schema ? (schemaParaAnthropic(schema) as Record<string, unknown>) : undefined;
  const pedir = (estruturado: boolean) => {
    // sem formato estruturado, o schema vai como instrução no system
    const sys = schema && !estruturado ? [system, instrucaoDeJson(schema)].filter(Boolean).join('\n\n') : system;
    return client.beta.messages
      .stream({
        model,
        // o raciocínio do Claude gasta do mesmo limite: 16 mil cortava a peça. Limite
        // pequeno pensado para a resposta do Gemini (Radar: 2400/3200) vira piso de
        // 16 mil aqui, senão o pensamento come a resposta (12/11/2026)
        max_tokens: Math.max(params.max_tokens ?? ANTHROPIC_MAX_TOKENS, ANTHROPIC_MIN_TOKENS),
        // o system se repete a cada reescrita: cache corta o custo da entrada
        ...(sys ? { system: [{ type: 'text' as const, text: sys, cache_control: { type: 'ephemeral' as const } }] } : {}),
        messages,
        ...(schemaAceito && estruturado
          ? { output_config: { format: { type: 'json_schema' as const, schema: schemaAceito } } }
          : {}),
        // recusa por segurança: o servidor tenta de novo no modelo de reserva
        ...(fallback
          ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
          : {}),
      })
      .finalMessage();
  };

  try {
    let response;
    try {
      response = await pedir(true);
    } catch (err) {
      // Schema com regra que o formato estruturado não aceita (ex.: minItems 3 do
      // plano de cenas) volta 400 sem gerar nada: repete uma vez pedindo JSON por
      // instrução, como o gateway já faz. Conta sem crédito não entra aqui.
      if (!schemaRecusado(schema, err instanceof Anthropic.BadRequestError, err instanceof Error ? err.message : '')) {
        throw err;
      }
      response = await pedir(false);
    }
    // a chave respondeu: o carimbo de recusa (se houver) sai
    await descarimbarChave('anthropic', inicio);
    // registro antes de ler a resposta: quando o JSON falha, o motivo fica no log
    console.log(
      '[llm] anthropic',
      JSON.stringify({
        model: response.model,
        stop_reason: response.stop_reason,
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        cache_read: response.usage.cache_read_input_tokens ?? 0,
      }),
    );
    if (response.stop_reason === 'refusal') {
      throw new LlmError(
        'provider_error',
        422,
        'O Claude recusou este pedido. Reescreva o tema ou escolha outro modelo em Ajustes › IA.',
      );
    }
    if (respostaCortada(response.stop_reason)) {
      throw new LlmError('provider_error', 502, MSG_RESPOSTA_CORTADA);
    }
    const content = response.content
      .map((block) => (block.type === 'text' ? block.text : ''))
      .join('');
    let parsed: unknown;
    if (params.schema) {
      try {
        parsed = parseJsonLoose(content);
      } catch (err) {
        console.error('[llm] anthropic JSON inválido', content.length, content.slice(0, 200), '…', content.slice(-200));
        throw err;
      }
    }
    return {
      content,
      parsed,
      usage: {
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        cache_read_input_tokens: response.usage.cache_read_input_tokens ?? undefined,
        cache_creation_input_tokens: response.usage.cache_creation_input_tokens ?? undefined,
      },
      provider: 'anthropic',
      model: response.model,
    };
  } catch (err) {
    if (err instanceof LlmError) throw err;
    // Chave recusada (401), sem permissão (403) ou modelo fora do alcance da chave
    // (404): o motivo vai como código (mesmo formato da OpenAI), com o mesmo
    // código e status de antes (invalid_config, 400). Vencida ou inválida carimba.
    const recusa = err instanceof Anthropic.APIError && typeof err.status === 'number'
      ? motivoDaRecusa(err.status, String(err.message ?? ''))
      : null;
    if (recusa && err instanceof Anthropic.APIError) {
      console.error('[llm] anthropic', err.status, recusa, semChave(String(err.message ?? '')).slice(0, 300));
      await carimbarChave('anthropic', recusa);
      throw new ChaveRecusadaError('invalid_config', 400, { provedor: 'anthropic', motivo: recusa, modelo: model }, err.status as number);
    }
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new LlmError(
        'invalid_config',
        400,
        'A chave de API do Claude foi recusada. Confira a chave em Ajustes › IA.',
      );
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new LlmError('rate_limited', 429, 'O Claude pediu para esperar um pouco. Tente de novo em um minuto.');
    }
    if (err instanceof Anthropic.NotFoundError) {
      throw new LlmError('invalid_config', 400, `O modelo ${model} não existe na sua conta do Claude. Escolha outro em Ajustes › IA.`);
    }
    // Conta sem crédito: a Anthropic responde 400 invalid_request_error e não há
    // classe própria para isso no SDK; o texto do provedor é o único sinal.
    // Visto em 11/11/2026 no primeiro teste real (a tela mostrava o JSON cru).
    if (err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.message)) {
      throw new LlmError(
        'credits_exhausted',
        402,
        'Faltam créditos na sua conta da Anthropic. Coloque créditos em console.anthropic.com (Plans & Billing) e tente de novo.',
      );
    }
    if (err instanceof Anthropic.APIError) {
      // nunca o JSON do provedor na tela: só o status, e o detalhe vai para o log
      console.error('[llm] anthropic', err.status, err.message.slice(0, 500));
      throw new LlmError(
        'provider_error',
        502,
        `O Claude não aceitou o pedido (erro ${err.status ?? 'desconhecido'}). Tente de novo ou troque a IA do texto em Ajustes › IA.`,
      );
    }
    throw new LlmError('provider_error', 502, 'Não foi possível falar com o Claude agora. Tente de novo.');
  }
}

/** O Claude não gera imagem nem embeddings: o erro nomeia a etapa e o que fazer. */
function anthropicUnsupported(role: 'embeddings' | 'image'): LlmError {
  const etapa = role === 'image' ? 'imagens' : 'a busca por similaridade';
  return new LlmError(
    'invalid_config',
    400,
    `O Claude não faz ${etapa}; escolha outro provedor para esta etapa em Ajustes › IA.`,
  );
}

/** Grok não oferece embeddings nem imagem: o erro nomeia a etapa e o que fazer. */
function xaiUnsupported(role: 'embeddings' | 'image'): LlmError {
  const etapa = role === 'embeddings' ? 'embeddings' : 'imagens';
  return new LlmError(
    'invalid_config',
    500,
    `Grok não gera ${etapa}; escolha outro provedor para esta etapa em Config → IA.`,
  );
}

async function embedOpenai(model: string, texts: string[]): Promise<number[][]> {
  const apiKey = await getByoKey('OPENAI_API_KEY');
  // text-embedding-3-* aceita dimensions; validamos a dimensão na volta de todo jeito.
  let res = await postJson(
    OPENAI_EMBEDDINGS_URL,
    { Authorization: `Bearer ${apiKey}` },
    { model, input: texts, dimensions: EMBEDDING_DIM },
    'openai',
    { allow400: true },
  );
  if (res.status === 400) {
    await res.body?.cancel();
    res = await postJson(
      OPENAI_EMBEDDINGS_URL,
      { Authorization: `Bearer ${apiKey}` },
      { model, input: texts },
      'openai',
    );
  }
  return extractEmbeddings((await res.json()) as EmbeddingsResponse, texts.length, model);
}

// ── Papel 'image' (consumido por generate-image — 07-contratos-backend.md §3.5) ──
// Duas famílias, roteadas pelo ID do modelo resolvido para o papel 'image':
//   - gpt-image*  → endpoint de imagens (OpenAI-compatible), resposta b64_json
//   - gemini*     → chat completions com modalities:['image','text'], base64 inline
// Erros passam pelo mesmo postJson do resto do módulo: 402 vira credits_exhausted,
// 429 tem retry único, o resto vira provider_error 502.

export interface ImageParams {
  prompt: string;
  /** ex.: '1024x1024' | '1024x1536' | '1536x1024'. Omitido = default do provider. */
  size?: string;
  /**
   * O pedido foi escrito para ESTE tamanho (a foto na forma da caixa do slide).
   * Se o provedor recusar o tamanho (400), a geração não repete sem ele: lança
   * `TamanhoRecusadoError` e quem chama refaz com o pedido e o tamanho de antes.
   * Sem o campo, tamanho recusado repete sem tamanho, como sempre.
   */
  tamanho_exato?: boolean;
  /**
   * Recorte sem fundo (peça de modelo): o GPT Image pela chave da OpenAI recebe
   * `background: "transparent"` com `output_format: "png"` (guia de imagens da
   * OpenAI, lido em 14/11/2026) e devolve PNG com canal alfa. Se a OpenAI recusar
   * esses campos (400), a geração lança `FundoRecusadoError` e quem chama refaz
   * com o pedido de fundo branco. Os outros provedores ignoram o campo; o pedido
   * diz "fundo branco liso" e quem chama tira o branco.
   */
  background?: 'transparent';
  /**
   * Imagens de referência (até 4; até 3 no Gemini 2.5 Flash Image; base64 sem o prefixo data:): a imagem nova é
   * criada A PARTIR delas ("use esta foto e faça uma nova"). GPT Image pela chave
   * da OpenAI usa o endpoint de edição; Gemini Image recebe as imagens junto do
   * pedido. Os outros modelos ignoram e o resultado diz `referencias_usadas: false`.
   * Sem o campo, o pedido ao provedor sai exatamente como sempre saiu.
   */
  referencias?: ImageReference[];
}

export interface ImageReference {
  media_type: string;
  data: string;
}

/** Quantas imagens de referência seguem para o provedor. */
export const MAX_REFERENCIAS = 4;
/**
 * O Gemini 2.5 Flash Image "works best with up to 3 images as input" (guia de
 * geração de imagem do Gemini, lido em 14/11/2026).
 */
export const MAX_REFERENCIAS_GEMINI_25 = 3;

/** Quantas imagens de referência seguem para ESTE modelo. */
export function maxReferencias(model: string): number {
  return model.toLowerCase().includes('gemini-2.5-flash-image') ? MAX_REFERENCIAS_GEMINI_25 : MAX_REFERENCIAS;
}

export interface ImageResult {
  /** Bytes da imagem em base64, SEM o prefixo data:. */
  b64: string;
  mime: string;
  provider: DriverName;
  model: string;
  /** Só quando o pedido trouxe `referencias`: o modelo criou a imagem a partir delas? */
  referencias_usadas?: boolean;
}

// ── Recusa do pedido de imagem (14/11/2026) ──────────────────────────────────
// Recusa não é falha do serviço. Documentação lida em 14/11/2026:
// - Gemini: finishReason de segurança (IMAGE_SAFETY, IMAGE_PROHIBITED_CONTENT,
//   IMAGE_RECITATION, SAFETY, PROHIBITED_CONTENT) ou o pedido barrado em
//   promptFeedback.blockReason. NO_IMAGE ("The model was expected to generate an
//   image, but none was generated.") e a resposta só com texto e fim normal NÃO
//   são recusa: o mesmo pedido é repetido uma vez e, se repetir, é falha do serviço.
// - OpenAI: error.code "moderation_blocked", com moderation_details.moderation_stage;
//   "Don't automatically retry these errors without modifying the prompt or
//   input images" e "keep the primary end-user message generic".
// A recusa vira `image_refused`: só com sinal EXPLÍCITO do provedor, sem nova
// chamada automática, com uma frase genérica na tela e o motivo do provedor só
// no log (`detail`).

/** A frase da tela quando a IA de Imagem recusa o pedido. */
export const MSG_IMAGEM_RECUSADA =
  'A IA de Imagem não aceitou este pedido. Próximo: tente de novo; se repetir, descreva a foto de outro jeito.';

function imagemRecusada(label: string, motivo: string): LlmError {
  console.warn(`[llm] ${label} recusou o pedido de imagem:`, motivo);
  return new LlmError('image_refused', 422, MSG_IMAGEM_RECUSADA, motivo.slice(0, 300));
}

/**
 * O erro da OpenAI é uma recusa da moderação? Devolve o motivo para o log
 * ("moderation_blocked (input)") ou null. Lê o JSON `{ error: { code,
 * moderation_details: { moderation_stage } } }` e, se o corpo veio cortado, o texto.
 */
export function recusaDaOpenai(detail: string): string | null {
  let codigo = '';
  let etapa = '';
  try {
    const erro = asRecord((JSON.parse(detail) as { error?: unknown })?.error);
    codigo = typeof erro?.code === 'string' ? erro.code : '';
    const detalhes = asRecord(erro?.moderation_details);
    etapa = typeof detalhes?.moderation_stage === 'string' ? detalhes.moderation_stage : '';
  } catch {
    if (/"code"\s*:\s*"moderation_blocked"/.test(detail)) codigo = 'moderation_blocked';
    etapa = /"moderation_stage"\s*:\s*"([\w-]+)"/.exec(detail)?.[1] ?? '';
  }
  if (codigo !== 'moderation_blocked') return null;
  return etapa ? `moderation_blocked (${etapa})` : 'moderation_blocked';
}

/** finishReason com que o Gemini encerra sem imagem por recusa (em maiúsculas). */
const FIM_POR_RECUSA = new Set([
  'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT', 'IMAGE_RECITATION', 'SAFETY', 'PROHIBITED_CONTENT',
  // o mesmo motivo no formato de chat completions, que é o que o gateway fala
  'CONTENT_FILTER',
]);

const CAMPOS_DO_FIM = ['native_finish_reason', 'finish_reason', 'finishReason'];

function primeiraEscolha(data: unknown): Record<string, unknown> | null {
  const corpo = asRecord(data);
  return asRecord(corpo && Array.isArray(corpo.choices) ? corpo.choices[0] : null);
}

/**
 * A resposta SEM imagem do Gemini pelo gateway é uma recusa EXPLÍCITA? Devolve o
 * motivo para o log, ou null. Só vale sinal do provedor, no que o gateway
 * repassar: `promptFeedback.blockReason`, `finish_reason` /
 * `native_finish_reason` de segurança, ou `message.refusal` preenchido. Texto
 * solto na resposta não é recusa (ver `semImagemPorAcaso`).
 */
export function recusaDoGemini(data: unknown): string | null {
  const corpo = asRecord(data);
  if (!corpo) return null;
  const feedback = asRecord(corpo.promptFeedback) ?? asRecord(corpo.prompt_feedback);
  const bloqueio = feedback?.blockReason ?? feedback?.block_reason;
  if (typeof bloqueio === 'string' && bloqueio.trim()) return `blockReason ${bloqueio.trim()}`;
  const escolha = primeiraEscolha(data);
  if (!escolha) return null;
  for (const campo of CAMPOS_DO_FIM) {
    const fim = escolha[campo];
    if (typeof fim === 'string' && FIM_POR_RECUSA.has(fim.trim().toUpperCase())) return `finish_reason ${fim.trim()}`;
  }
  const recusa = asRecord(escolha.message)?.refusal;
  return typeof recusa === 'string' && recusa.trim() ? `refusal: ${recusa.replace(/\s+/g, ' ').trim().slice(0, 200)}` : null;
}

/**
 * A resposta sem imagem e sem recusa explícita em que vale repetir o MESMO pedido
 * uma vez: o Gemini respondeu só com texto (fim normal) ou encerrou com NO_IMAGE.
 * Devolve o que houve, para o log; null = resposta vazia (falha do serviço, como sempre).
 */
export function semImagemPorAcaso(data: unknown): string | null {
  const escolha = primeiraEscolha(data);
  if (!escolha) return null;
  for (const campo of CAMPOS_DO_FIM) {
    const fim = escolha[campo];
    if (typeof fim === 'string' && fim.trim().toUpperCase() === 'NO_IMAGE') return 'finish_reason NO_IMAGE';
  }
  const mensagem = asRecord(escolha.message);
  if (!mensagem) return null;
  const partes = Array.isArray(mensagem.content)
    ? mensagem.content.map((p) => (typeof asRecord(p)?.text === 'string' ? (asRecord(p)!.text as string) : ''))
    : [typeof mensagem.content === 'string' ? mensagem.content : ''];
  const texto = partes.join(' ').replace(/\s+/g, ' ').trim();
  return texto ? `só texto: ${texto.slice(0, 200)}` : null;
}

/** O provedor recusou (400) um pedido de imagem que só vale no tamanho pedido (`tamanho_exato`). */
export class TamanhoRecusadoError extends LlmError {
  constructor(size: string, providerLabel: string, detail: string) {
    super('provider_error', 502, `O modelo de imagem (${providerLabel}) recusou o tamanho ${size}.`, detail);
    this.name = 'TamanhoRecusadoError';
  }
}

/** A OpenAI recusou (400) o fundo transparente (`background` / `output_format`) de um pedido de imagem. */
export class FundoRecusadoError extends LlmError {
  constructor(providerLabel: string, detail: string) {
    super('provider_error', 502, `O modelo de imagem (${providerLabel}) recusou o fundo transparente.`, detail);
    this.name = 'FundoRecusadoError';
  }
}

/** `param` e texto (mensagem + código) do erro de um provedor no formato `{ error: { message, param, code } }`. */
function erroDoProvedor(detail: string): { param: string; texto: string } {
  let param = '';
  let texto = detail;
  try {
    const corpo = JSON.parse(detail) as { error?: unknown };
    const erro = corpo?.error;
    if (erro && typeof erro === 'object') {
      const e = erro as { param?: unknown; message?: unknown; code?: unknown };
      param = typeof e.param === 'string' ? e.param : '';
      texto = `${typeof e.message === 'string' ? e.message : ''} ${typeof e.code === 'string' ? e.code : ''}`;
    } else if (typeof erro === 'string') texto = erro;
  } catch {
    // corpo que não é JSON (ou veio cortado): vale o texto como chegou
  }
  return { param, texto };
}

/**
 * O 400 do endpoint de imagens é sobre o FUNDO TRANSPARENTE pedido? Vale
 * `param: "background"` ou `"output_format"`, ou a mensagem citar um dos dois.
 */
export function erroDeFundo(detail: string): boolean {
  const { param, texto } = erroDoProvedor(detail);
  if (param) return param === 'background' || param === 'output_format';
  return /background|transparen|output_format/i.test(texto);
}

/**
 * O 400 do endpoint de imagens é sobre o TAMANHO pedido? O erro da OpenAI vem
 * como `{ error: { message, type, param, code } }`: vale `param: "size"` ou a
 * mensagem citar o tamanho (size, dimensões, largura, altura, proporção,
 * pixels). Moderação e pedido recusado por conteúdo não citam nada disso.
 */
export function erroDeTamanho(detail: string): boolean {
  const { param, texto } = erroDoProvedor(detail);
  if (param) return param === 'size';
  return /\bsize\b|dimension|\bwidth\b|\bheight\b|aspect ratio|pixel/i.test(texto);
}

/**
 * 400 num pedido de imagem com tamanho. Sem `tamanho_exato`: avisa no log e a
 * geração repete sem tamanho, como sempre. Com `tamanho_exato`: se o erro é do
 * tamanho, `TamanhoRecusadoError` (quem chama refaz com o pedido de antes);
 * qualquer outro 400 (moderação, pedido inválido) sai como o erro do provedor,
 * sem chamada a mais.
 */
function tamanhoRecusado(detail: string, params: ImageParams, label: string): void {
  if (!params.tamanho_exato) {
    console.warn(`[llm] ${label} recusou o pedido de imagem com o tamanho ${params.size} (HTTP 400); repete sem tamanho:`, detail || 'sem detalhe');
    return;
  }
  if (erroDeTamanho(detail)) throw new TamanhoRecusadoError(params.size ?? '', label, detail);
  // o mesmo formato de `enviar` (a tela traduz pelo código HTTP)
  console.error(`[llm] ${label} HTTP 400:`, detail || 'sem detalhe');
  throw new LlmError('provider_error', 502, `Erro do provider de IA (${label}, HTTP 400): ${detail || 'sem detalhe'}`);
}

interface ImagesEndpointResponse {
  data?: Array<{ b64_json?: string; url?: string }>;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

/** Separa um data URI `data:image/png;base64,AAA…` em {mime, b64}. */
function splitDataUri(uri: string): { b64: string; mime: string } | null {
  const match = /^data:([^;,]+);base64,(.+)$/s.exec(uri.trim());
  if (!match) return null;
  return { mime: match[1], b64: match[2] };
}

/** ArrayBuffer → base64 (chunked: evita estourar o stack em imagens grandes). */
function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

/** Endpoint de imagens (gateway ou OpenAI): {model, prompt, size} → b64_json. */
async function imagesEndpoint(
  url: string,
  headers: Record<string, string>,
  model: string,
  params: ImageParams,
  label: string,
  extra?: Record<string, unknown>,
): Promise<{ b64: string; mime: string }> {
  const base: Record<string, unknown> = { model, prompt: params.prompt, ...(extra ?? {}) };
  const fundoTransparente = extra?.background === 'transparent';
  // size é o único param opcional: se o modelo não aceitar o valor (400),
  // repete sem ele (mesmo padrão de `dimensions` nos embeddings).
  let res = await postJson(
    url,
    headers,
    params.size ? { ...base, size: params.size } : base,
    label,
    { allow400: Boolean(params.size) || fundoTransparente },
  );
  if (res.status === 400) {
    const corpo = await res.text().catch(() => '');
    const detail = corpo.slice(0, 300);
    // moderação: nem repete sem tamanho nem refaz sobre branco, o pedido é que foi recusado
    const recusa = recusaDaOpenai(corpo);
    if (recusa) throw imagemRecusada(label, recusa);
    // fundo transparente recusado: o pedido foi escrito para ele, então não se
    // repete aqui; quem chama refaz com o pedido de fundo branco
    if (fundoTransparente && erroDeFundo(detail)) throw new FundoRecusadoError(label, detail);
    if (!params.size) {
      console.error(`[llm] ${label} HTTP 400:`, detail || 'sem detalhe');
      throw new LlmError('provider_error', 502, `Erro do provider de IA (${label}, HTTP 400): ${detail || 'sem detalhe'}`);
    }
    tamanhoRecusado(detail, params, label);
    res = await postJson(url, headers, base, label);
  }

  return await lerImagemDoEndpoint(res, label);
}

/** A imagem na resposta do endpoint de imagens (geração ou edição): b64_json ou URL. */
async function lerImagemDoEndpoint(res: Response, label: string): Promise<{ b64: string; mime: string }> {
  const data = (await res.json()) as ImagesEndpointResponse;
  const first = data.data?.[0];
  if (first?.b64_json && first.b64_json.length > 0) {
    return { b64: first.b64_json, mime: 'image/png' };
  }
  // Alguns providers devolvem URL temporária em vez de base64.
  if (first?.url) {
    const inline = splitDataUri(first.url);
    if (inline) return inline;
    const download = await fetch(first.url);
    if (!download.ok) {
      throw new LlmError(
        'provider_error',
        502,
        `Falha ao baixar a imagem gerada (${label}, HTTP ${download.status}).`,
      );
    }
    const mime = download.headers.get('content-type') ?? 'image/png';
    return { b64: arrayBufferToBase64(await download.arrayBuffer()), mime };
  }
  throw new LlmError('provider_error', 502, `O modelo de imagem (${label}) não retornou imagem.`);
}

const EXTENSAO_DA_IMAGEM: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

function base64ParaBytes(b64: string): Uint8Array<ArrayBuffer> {
  const texto = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(new ArrayBuffer(texto.length));
  for (let i = 0; i < texto.length; i++) bytes[i] = texto.charCodeAt(i);
  return bytes;
}

/**
 * O formulário do endpoint de edição da OpenAI: model, prompt, uma parte
 * `image[]` por referência e, quando houver, size e background. Exportado para
 * teste (o formato é o contrato com a API).
 */
export function formularioDeEdicao(
  model: string,
  params: ImageParams,
  referencias: ImageReference[],
  comTamanho: boolean,
): FormData {
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', params.prompt);
  referencias.forEach((ref, i) => {
    const ext = EXTENSAO_DA_IMAGEM[ref.media_type] ?? 'png';
    form.append('image[]', new Blob([base64ParaBytes(ref.data)], { type: ref.media_type }), `referencia-${i + 1}.${ext}`);
  });
  if (comTamanho && params.size) form.append('size', params.size);
  if (params.background) form.append('background', params.background);
  return form;
}

/**
 * GPT Image a partir de imagens de referência: POST multipart em /v1/images/edits.
 * Mesmo tratamento do endpoint de geração: tamanho recusado (400) repete sem ele.
 */
async function imagesEdit(
  apiKey: string,
  model: string,
  params: ImageParams,
  referencias: ImageReference[],
): Promise<{ b64: string; mime: string }> {
  // sem Content-Type: o fetch escreve o multipart com o separador certo
  const pedir = (comTamanho: boolean, allow400: boolean) =>
    enviar(
      OPENAI_IMAGES_EDITS_URL,
      { method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, body: formularioDeEdicao(model, params, referencias, comTamanho) },
      'openai',
      { allow400, modelo: model },
    );
  let res = await pedir(true, Boolean(params.size));
  if (res.status === 400 && params.size) {
    const corpo = await res.text().catch(() => '');
    const detail = corpo.slice(0, 300);
    const recusa = recusaDaOpenai(corpo);
    if (recusa) throw imagemRecusada('openai', recusa);
    tamanhoRecusado(detail, params, 'openai');
    res = await pedir(false, false);
  }
  return await lerImagemDoEndpoint(res, 'openai');
}

/**
 * Procura uma imagem base64 na message de um chat completion multimodal.
 * Ordem: message.images[].image_url.url → partes de content → varredura do JSON.
 */
function extractInlineImage(message: unknown): { b64: string; mime: string } | null {
  const msg = asRecord(message);
  if (!msg) return null;

  const fromUrlHolder = (holder: unknown): { b64: string; mime: string } | null => {
    const rec = asRecord(holder);
    if (!rec) return null;
    const nested = asRecord(rec.image_url);
    const candidate =
      (nested && typeof nested.url === 'string' ? nested.url : undefined) ??
      (typeof rec.url === 'string' ? rec.url : undefined) ??
      (typeof rec.b64_json === 'string' ? `data:image/png;base64,${rec.b64_json}` : undefined);
    return candidate ? splitDataUri(candidate) : null;
  };

  for (const image of Array.isArray(msg.images) ? msg.images : []) {
    const found = fromUrlHolder(image);
    if (found) return found;
  }
  for (const part of Array.isArray(msg.content) ? msg.content : []) {
    const found = fromUrlHolder(part);
    if (found) return found;
  }

  const match = /data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/.exec(
    JSON.stringify(msg) ?? '',
  );
  return match ? { mime: match[1], b64: match[2] } : null;
}

/** Gemini image no gateway: chat completions com modalities image+text. */
async function imageGeminiGateway(
  model: string,
  params: ImageParams,
  referencias: ImageReference[] = [],
): Promise<{ b64: string; mime: string }> {
  // com referências, o pedido vira partes: o texto e cada imagem (data URI)
  const content = referencias.length
    ? [
      { type: 'text', text: params.prompt },
      ...referencias.map((ref) => ({ type: 'image_url', image_url: { url: `data:${ref.media_type};base64,${ref.data}` } })),
    ]
    : params.prompt;
  const pedir = async () => {
    const res = await postJson(
      GATEWAY_CHAT_URL,
      gatewayHeaders(),
      {
        model,
        messages: [{ role: 'user', content }],
        modalities: ['image', 'text'],
      },
      'lovable-gateway',
    );
    return (await res.json()) as { choices?: Array<{ message?: unknown }> };
  };
  for (let tentativa = 1; ; tentativa++) {
    const data = await pedir();
    const inline = extractInlineImage(data.choices?.[0]?.message);
    if (inline) return inline;
    // recusa explícita (segurança, pedido bloqueado) não é falha do serviço nem se repete
    const recusa = recusaDoGemini(data);
    if (recusa) throw imagemRecusada('lovable-gateway', recusa);
    // só texto, ou NO_IMAGE: o modelo não gerou desta vez; o mesmo pedido vai mais uma vez
    const acaso = semImagemPorAcaso(data);
    if (acaso && tentativa === 1) {
      console.warn(`[llm] ${model} respondeu sem imagem (${acaso}); repete o pedido uma vez`);
      continue;
    }
    if (acaso) console.warn(`[llm] ${model} respondeu sem imagem de novo:`, acaso);
    throw new LlmError(
      'provider_error',
      502,
      `O modelo ${model} não retornou imagem inline (modalities image+text).`,
    );
  }
}

function unsupportedImageModel(driver: DriverName, model: string): LlmError {
  return new LlmError(
    'invalid_config',
    500,
    `Modelo de imagem não suportado no papel 'image' (driver ${driver}, model "${model}"). ` +
      'Configure gpt-image-* ou um modelo gemini de imagem em /config/ia.',
  );
}

/**
 * Gera UMA imagem a partir de um prompt textual, resolvendo driver+modelo pelo
 * papel 'image' (app_settings.ai_providers). Retorna os bytes em base64 —
 * quem grava no bucket `renders` é a edge function generate-image.
 */
export async function generateImage(params: ImageParams): Promise<ImageResult> {
  return await generateImageWith(await resolveProvider('image'), params);
}

/** Desligado pela OpenAI em 23/10/2026 (guia de imagens, lido em 13/11/2026). A lista da tela é MODELOS_DESLIGADOS. */
const MODELOS_DE_IMAGEM_DESLIGADOS = new Set(['gpt-image-1']);
export const MSG_MODELO_DESLIGADO = 'A OpenAI desligou este modelo; escolha outro em Ajustes › IA.';

const ehGptImage = (model: string) => model.startsWith('gpt-image') || model.includes('/gpt-image');

/**
 * O modelo de imagem cria a partir de uma imagem de referência? GPT Image pela
 * chave da OpenAI (endpoint de edição) e Gemini Image pelo gateway incluso.
 */
export function imagemAceitaReferencia(cfg: ProviderConfig): boolean {
  if (cfg.driver === 'openai') return ehGptImage(cfg.model);
  if (cfg.driver === 'lovable-gateway') return !ehGptImage(cfg.model) && cfg.model.toLowerCase().includes('gemini');
  return false;
}

/**
 * O modelo de imagem aceita tamanho livre e devolve o tamanho pedido? Só o GPT
 * Image pela chave da OpenAI (geração e edição): largura e altura múltiplas de
 * 16, proporção de 1:3 a 3:1 (guia de imagens da OpenAI, lido em 14/11/2026). O
 * gateway incluso ignora o tamanho; o dall-e só tem tamanhos fixos.
 */
export function imagemObedeceAoTamanho(cfg: ProviderConfig): boolean {
  return cfg.driver === 'openai' && ehGptImage(cfg.model);
}

/**
 * O modelo devolve fundo transparente de verdade (canal alfa)? Só o GPT Image
 * pela chave da OpenAI, com `background: "transparent"` e `output_format: "png"`
 * (guia de imagens da OpenAI, lido em 14/11/2026).
 */
export function imagemTemFundoTransparente(cfg: ProviderConfig): boolean {
  return cfg.driver === 'openai' && ehGptImage(cfg.model);
}

/** A geração com o provedor já resolvido (o teste entra por aqui, sem banco). */
export async function generateImageWith(cfg: ProviderConfig, params: ImageParams): Promise<ImageResult> {
  const model = cfg.model;
  const isGptImage = ehGptImage(model);
  const isGemini = model.toLowerCase().includes('gemini');
  const pedidas = (params.referencias ?? []).filter((r) => r && typeof r.data === 'string' && r.data.length > 0);
  const referencias = imagemAceitaReferencia(cfg) ? pedidas.slice(0, maxReferencias(model)) : [];
  if (pedidas.length && !referencias.length) {
    console.warn(`[llm] ${cfg.driver}/${model} não cria imagem a partir de referência; a imagem sai só do texto`);
  }

  let inline: { b64: string; mime: string };
  switch (cfg.driver) {
    case 'lovable-gateway':
      if (isGptImage) {
        inline = await imagesEndpoint(GATEWAY_IMAGES_URL, gatewayHeaders(), model, params, 'lovable-gateway');
      } else if (isGemini) {
        inline = await imageGeminiGateway(model, params, referencias);
      } else {
        throw unsupportedImageModel(cfg.driver, model);
      }
      break;
    case 'openai': {
      // modelo que a OpenAI desligou: a mesma frase de Ajustes › IA, sem trocar de modelo calado
      if (MODELOS_DE_IMAGEM_DESLIGADOS.has(model)) {
        throw new LlmError('invalid_config', 400, MSG_MODELO_DESLIGADO);
      }
      if (!isGptImage && !model.startsWith('dall-e')) throw unsupportedImageModel(cfg.driver, model);
      const apiKey = await getByoKey('OPENAI_API_KEY');
      if (referencias.length) {
        inline = await imagesEdit(apiKey, model, params, referencias);
        break;
      }
      inline = await imagesEndpoint(
        OPENAI_IMAGES_URL,
        { Authorization: `Bearer ${apiKey}` },
        model,
        params,
        'openai',
        // só o GPT Image tem fundo transparente (e pede PNG ou WebP para o canal alfa); o dall-e recusaria os campos
        isGptImage && params.background ? { background: params.background, output_format: 'png' } : undefined,
      );
      break;
    }
    case 'xai': {
      // Grok Imagine: só modelos de imagem (grok-imagine-*); os de chat recusam.
      if (!model.startsWith('grok-imagine') && !model.includes('image')) {
        throw unsupportedImageModel(cfg.driver, model);
      }
      const apiKey = await getByoKey('XAI_API_KEY');
      // size não faz parte da API do Grok Imagine: vai sem ele
      inline = await imagesEndpoint(
        XAI_IMAGES_URL,
        { Authorization: `Bearer ${apiKey}` },
        model,
        { prompt: params.prompt },
        'xai',
      );
      break;
    }
    case 'anthropic':
      throw anthropicUnsupported('image');
  }

  return {
    b64: inline.b64,
    mime: inline.mime,
    provider: cfg.driver,
    model,
    ...(pedidas.length ? { referencias_usadas: referencias.length > 0 } : {}),
  };
}

// ── API pública ──────────────────────────────────────────────────────────────

/**
 * Config efetiva de uma chamada de chat: o override da chamada (quando o
 * usuário escolheu o provedor na tela) ou a do papel em app_settings.
 */
async function chatConfig(params: ChatParams): Promise<ProviderConfig> {
  const override = params.provider;
  if (!override || !(DRIVER_NAMES as readonly string[]).includes(override.driver)) {
    return resolveProvider(params.role_hint);
  }
  if (override.model && override.model.trim()) {
    return comModeloVigente({ driver: override.driver, model: override.model.trim() });
  }
  // Sem modelo: reaproveita o modelo do papel se for do mesmo driver; senão o
  // padrão conhecido do driver (gateway e Grok têm um; OpenAI exige ID).
  const role = await resolveProvider(params.role_hint);
  if (role.driver === override.driver) return role;
  if (override.driver === 'lovable-gateway') return DEFAULT_PROVIDERS[params.role_hint];
  if (override.driver === 'xai') return { driver: 'xai', model: XAI_DEFAULT_MODEL };
  if (override.driver === 'anthropic') return { driver: 'anthropic', model: ANTHROPIC_DEFAULT_MODEL };
  throw new LlmError(
    'invalid_config',
    400,
    'Escolha o modelo deste provedor antes de gerar (ou configure-o em Config → IA).',
  );
}

/** Chat completion não-streaming, resolvendo provider+modelo pelo papel. */
export async function chat(params: ChatParams): Promise<ChatResult> {
  const cfg = await chatConfig(params);
  const comImagem = (params.images ?? []).some((p) => p?.type === 'image');
  if (!comImagem) return await chatNoDriver(cfg, params);
  try {
    return await chatNoDriver(cfg, params);
  } catch (err) {
    // modelo que não lê imagem: erro claro em vez do 400 cru do provedor
    throw erroDeVisao(err);
  }
}

function chatNoDriver(cfg: ProviderConfig, params: ChatParams): Promise<ChatResult> {
  // stream=true é ignorado na F1 (nenhum consumidor de streaming ainda).
  switch (cfg.driver) {
    case 'lovable-gateway':
      return chatLovableGateway(cfg.model, params);
    case 'openai':
      return semRaciocinio(chatOpenai(cfg.model, params), params);
    case 'xai':
      return semRaciocinio(chatXai(cfg.model, params), params);
    case 'anthropic':
      return semRaciocinio(chatAnthropic(cfg.model || ANTHROPIC_DEFAULT_MODEL, params), params);
  }
}

/** Fora do gateway, `raciocinio` não vai ao provedor: quando foi pedido, a resposta diz 'padrao'. */
async function semRaciocinio(resultado: Promise<ChatResult>, params: ChatParams): Promise<ChatResult> {
  const r = await resultado;
  return params.raciocinio ? { ...r, raciocinio: 'padrao' } : r;
}

/** Embeddings em lote (papel 'embeddings'), sempre com EMBEDDING_DIM dimensões. */
export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const cfg = await resolveProvider('embeddings');
  switch (cfg.driver) {
    case 'lovable-gateway':
      return embedLovableGateway(cfg.model, texts);
    case 'openai':
      return embedOpenai(cfg.model, texts);
    case 'xai':
      throw xaiUnsupported('embeddings');
    case 'anthropic':
      throw anthropicUnsupported('embeddings');
  }
}
