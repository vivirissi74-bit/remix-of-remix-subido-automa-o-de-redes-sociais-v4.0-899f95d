// _shared/saga.ts — runner da máquina de estados da geração (F2, saga).
// Fontes: docs/06-arquitetura-ia.md §3-§4 e §9 (telemetria); docs/07-contratos-backend.md
// §4 (regras do runner); docs/04-modelo-de-dados.md §6.9-§6.10 e §8.7.
//
// runSaga(jobId, {from}) processa o job do estado de entrada até awaiting_review /
// awaiting_angle / failed, atualizando generation_jobs.status a CADA transição
// (checkpoint ANTES de executar a etapa — é o que o Realtime da UI de /criar
// acompanha e o que permite ao watchdog retomar do ponto certo) e acumulando a
// telemetria por etapa em timings (shape canônico StageTiming + totals, 06 §9).
//
// Retomada/idempotência:
// - timings.last_stage guarda a última etapa checkpointada; jobs failed retomam
//   a partir dela (resume-job), jobs travados retomam do status atual.
// - Artefatos intermediários (core_content, audit) vivem só na memória do runner;
//   retomar de linting/grounding/judging/rewriting/adapting re-executa desde
//   generating (função pura: mesmo envelope ⇒ nova peça válida). retrieving
//   é passagem (o Contexto saiu); adapting deleta as pieces do job antes de inserir —
//   nenhuma re-execução duplica peças.
// - Antes de cada checkpoint o runner confere o status no banco: job cancelado
//   pelo usuário aborta silenciosamente a saga.
//
// Loop de reescrita: reprovação em qualquer classe (linter → grounding → juiz,
// ordem fail-fast por custo) → rewriting (attempt += 1) → generating com o
// diagnóstico estruturado consolidado (RewriteDiagnosis). attempt > max_rewrites
// (app_settings.engine_defaults, default 2) → job failed com o diagnóstico
// resumido em error.

import { pedirCamadas, pedirFotos, unidadesSemFoto } from './fotos-automaticas.ts';
import { pecasParaOInteiro, pedirSlidesInteiros, type PartidaDoInteiro } from './slides-inteiros-pedido.ts';
import type { ModeloDeImagem } from './slide-inteiro-capaz.ts';
import type { CodigoDaPartida, NaoComecou } from './slide-inteiro-partida.ts';
import { backgroundTargets } from './reference-photo-check.ts';
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { createServiceClient } from './supabase.ts';
import { chat, embed, LlmError, resolveProvider, visionJson } from './llm.ts';
import { INCLUSO_TEXTO } from './modelos-inclusos.ts';
import { aplicarComposicoes, COMPOSICAO_SCHEMA, COMPOSICAO_SYSTEM, comComposicao, composicaoLimpa, fotosSemComposicao } from './reference-composicao.ts';
import { cleanText, chunkText } from './chunking.ts';
import {
  loadWebSearchSettings,
  webSearchChain,
} from './web-search.ts';
import { DEFAULT_MATCH_COUNT } from './retrieval.ts';
import { renderCoreContentText } from './funnel.ts';
import { lintText } from './linter.ts';
import { marcarVerificar, verifyGrounding, type GroundingSource } from './grounding.ts';
import { judgePiece } from './judge.ts';
import { regrasDoProduto } from './seguir-marca.ts';
import { contaDoJob } from './conta-da-peca.ts';
import { lerFormatosDasContas } from './formatos-das-contas.ts';
import { CLASSIFICATION_SCHEMA, inferableChannels, routerPrompt } from './prompts/router.ts';
import { AVISO_REEL, pediuSoReel, semReel } from './canais.ts';
import { CORE_CONTENT_SCHEMA, generatorPrompt, type ContextBlock } from './prompts/generator.ts';
import { getAdapter } from './adapters/base.ts';
import { editorialPiece } from './editorial-carousel.ts';
import { escreverNoModelo, MOTIVO_DA_FALHA } from './reference-carousel.ts';
import { tidyPlan, type VisualModel } from './reference-plan.ts';
import { closePost, type MeasuredSlide } from './reference-type.ts';
import { keepSlots } from './reference-slot.ts';
import {
  CHANNEL_TYPES,
  ENGINE_VERSION,
  type AngleOption,
  type Audit,
  type ChannelConfig,
  type ChannelType,
  type Classification,
  type ContextKind,
  type CoreContent,
  type GuardrailsContent,
  type JobStatus,
  type RewriteDiagnosis,
  type StageTiming,
  type Timings,
  type WebResearch,
} from './types.ts';

/** Id da fonte sintética do grounding: o pedido da pessoa (sem acervo, é dele que vem o dado). */
export const PEDIDO_COMO_FONTE = 'pedido';

// ── Tipos ────────────────────────────────────────────────────────────────────

/** Etapas executáveis pelo runner (chaves de Timings). */
type StageKey =
  | 'classifying' | 'retrieving' | 'researching' | 'generating' | 'linting'
  | 'grounding' | 'judging' | 'rewriting' | 'adapting';

const STAGE_KEYS: readonly StageKey[] = [
  'classifying', 'retrieving', 'researching', 'generating', 'linting',
  'grounding', 'judging', 'rewriting', 'adapting',
] as const;

/** Timings persistido + checkpoint de retomada (last_stage). */
type SagaTimings = Timings & {
  last_stage?: StageKey;
  /** Formatos escolhidos no Criar (generate-content grava na criação do job). */
  requested_channel_types?: unknown;
  /** Proveniência da regeneração (regenerate-piece grava na criação do job). */
  regenerated_from?: { instruction?: unknown };
  /** "Seguir a voz da marca" do Criar (false = tom do pedido). Ausente = segue a marca. */
  seguir_marca?: boolean;
  /** O que a etapa seguinte precisa para continuar em outro processo (ver EstadoSaga). */
  estado?: EstadoSaga;
};

/**
 * Estado da geração entre etapas, gravado a cada checkpoint em timings.estado.
 * Sem ele a peça escrita e a avaliação viviam só na memória do processo: um
 * processo reciclado perdia a geração e a retomada pagava a escrita de novo.
 * `execucao` é o dono: só o processo com esse código grava; uma retomada troca
 * o código e o processo antigo, se ainda vivo, para no próximo checkpoint.
 */
export interface EstadoSaga {
  execucao: string;
  core?: CoreContent | null;
  linter?: Audit['linter'] | null;
  grounding?: Audit['grounding'] | null;
  judge?: Audit['judge'] | null;
  diagnosis?: RewriteDiagnosis | null;
  roundFailures?: RewriteDiagnosis['failures'];
  /** Versão com a maior nota do juiz até aqui (entregue se as reescritas acabarem). */
  melhor?: MelhorVersao | null;
}

/** Uma versão que passou nas regras duras e no grounding e foi avaliada pelo juiz. */
export interface MelhorVersao {
  core: CoreContent;
  linter: Audit['linter'];
  grounding: Audit['grounding'];
  judge: Audit['judge'];
}

/**
 * Fica com a versão de maior nota. Empate: a mais nova, que já tentou corrigir
 * o diagnóstico da anterior. Pura, para teste.
 */
export function escolherMelhor(atual: MelhorVersao | null, candidata: MelhorVersao): MelhorVersao {
  if (!atual) return candidata;
  return candidata.judge.score >= atual.judge.score ? candidata : atual;
}

/** Etapas que continuam do estado gravado em vez de reescrever a peça. */
const CONTINUAM_DO_ESTADO: readonly StageKey[] = ['linting', 'grounding', 'judging', 'adapting'];

/** Retrato do contexto para o checkpoint (pronto: só a marca de dono). */
export function estadoDoCtx(
  ctx: Pick<SagaCtx, 'core' | 'linter' | 'grounding' | 'judge' | 'diagnosis' | 'roundFailures'> & {
    execucao: string;
    melhor?: MelhorVersao | null;
  },
  pronto = false,
): EstadoSaga {
  if (pronto) return { execucao: ctx.execucao };
  return {
    execucao: ctx.execucao,
    core: ctx.core,
    linter: ctx.linter,
    grounding: ctx.grounding,
    judge: ctx.judge,
    diagnosis: ctx.diagnosis,
    roundFailures: ctx.roundFailures,
    melhor: ctx.melhor ?? null,
  };
}

/**
 * Formatos pedidos para esta execução: os da chamada ou, numa retomada
 * (resume-job, vigia), os que o generate-content gravou em timings. Sem isto a
 * retomada de um job parado em classifying entregava canais que a pessoa não pediu.
 */
export function requestedChannelsFor(
  fromCall: ChannelType[] | undefined,
  timings: { requested_channel_types?: unknown } | null | undefined,
): ChannelType[] | undefined {
  if (fromCall && fromCall.length > 0) return fromCall;
  const saved = timings?.requested_channel_types;
  if (!Array.isArray(saved)) return fromCall;
  const valid = saved.filter((c): c is ChannelType => CHANNEL_TYPES.includes(c as ChannelType));
  return valid.length > 0 ? valid : fromCall;
}

export interface RunSagaOptions {
  /** Estado a partir do qual processar; default: derivado do status atual do job. */
  from?: JobStatus;
  /** Canais pedidos na chamada de generate-content (só usados no classifying). */
  requested_channel_types?: ChannelType[];
  /**
   * Diretiva livre do usuário para a regeneração de uma peça (regenerate-piece).
   * Vai para o prompt do Gerador em TODAS as tentativas desta execução, junto do
   * briefing original — é o que diferencia a peça nova da que está sendo trocada.
   */
  instruction?: string;
  /**
   * Passa a geração a um processo novo (resume-job) entre as etapas pesadas,
   * depois de REVEZAR_APOS_MS neste processo. Cada processo de edge function
   * vive no máximo 400 s e o mesmo processo atende várias gerações: com o Claude
   * em todas as etapas, uma geração inteira não cabia (12/11/2026, job 45ba2e83
   * morreu no adapting quando o processo foi reciclado).
   */
  revezar?: boolean;
  /** Código desta execução, herdado no revezamento; ausente = execução nova. */
  execucao?: string;
  /** "Tentar de novo" de uma geração que falhou (resume-job): a reescrita parte da última versão. */
  retentativa?: boolean;
}

/** app_settings.engine_defaults (04-modelo-de-dados.md §8.9/§12.3). */
export interface EngineDefaults {
  max_rewrites: number;
  angle_options: number;
  watchdog_stale_minutes: number;
  /** Limite da retrieval da saga (opcional na setting; default DEFAULT_MATCH_COUNT). */
  retrieval_limit: number;
}

interface JobRow {
  id: string;
  prompt: string;
  status: JobStatus;
  classification: Classification | null;
  selected_angle: AngleOption | null;
  context_ids: string[];
  attempt: number;
  error: string | null;
  timings: SagaTimings | null;
  web_research: WebResearch | null;
  created_by: string | null;
  /** Modelo de referência escolhido no Criar; null = layout editorial da casa. */
  reference_model_id: string | null;
  reference_brand_colors: boolean;
}

interface ChannelRow {
  type: ChannelType;
  enabled: boolean;
  config: ChannelConfig | null;
}

interface SagaCtx {
  supabase: SupabaseClient;
  job: JobRow;
  /** Dono desta execução (timings.estado.execucao). */
  execucao: string;
  timings: SagaTimings;
  defaults: EngineDefaults;
  channels: ChannelRow[];
  /**
   * App neutro (F1, 22/11/2026): a saga não lê a marca (Persona, bandeira, regras,
   * identidade visual, exemplos aprovados, anti-repetição). Valem só as regras do
   * produto, fixas no código (regrasDoProduto); o tom vem do pedido da pessoa.
   */
  regras: GuardrailsContent;
  requested?: ChannelType[];
  /** Diretiva de regeneração (regenerate-piece); undefined numa geração normal. */
  instruction?: string;
  /** Modelo de referência do job: undefined = ainda não buscado; null = não tem ou não serve. */
  reference?: ReferenceForJob | null;
  /**
   * O modelo foi pedido e a peça não saiu nele: vai em
   * `adapted_content.reference_model_falhou` do carrossel e a tela avisa.
   */
  referenceFalha?: { id: string; name: string; caso: string; motivo: string };
  /** Campos a persistir junto com o PRÓXIMO checkpoint (classification, context_ids…). */
  pendingExtras: Record<string, unknown>;
  // Artefatos em memória da tentativa corrente:
  blocks: ContextBlock[];
  core: CoreContent | null;
  linter: Audit['linter'] | null;
  grounding: Audit['grounding'] | null;
  judge: Audit['judge'] | null;
  diagnosis: RewriteDiagnosis | null;
  roundFailures: RewriteDiagnosis['failures'];
  /** Melhor versão avaliada nesta geração (ver escolherMelhor). */
  melhor: MelhorVersao | null;
}

/** O que a saga usa de um modelo de referência (reference_models). */
interface ReferenceForJob {
  id: string;
  name: string;
  visual: VisualModel;
  instrucoes: string;
}

/** Erro de saga com mensagem amigável (vai direto para generation_jobs.error). */
class SagaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SagaError';
  }
}

/**
 * O Gerador devolveu a peça fora do formato (camadas faltando ou repetidas). Não
 * gasta reescrita: o runGenerating repete a chamada uma vez e, se insistir, falha
 * com mensagem humana. O detalhe técnico vai só para o log.
 */
export class ForaDoFormatoError extends SagaError {
  constructor(readonly detalhe: string) {
    super('A IA devolveu a peça fora do formato combinado. Tente de novo.');
    this.name = 'ForaDoFormatoError';
  }
}

/** Job cancelado pelo usuário no meio do processamento — aborta sem marcar failed. */
class SagaAborted extends Error {
  /** 'cancelado' = a pessoa cancelou; 'outro_dono' = outro processo assumiu ou a geração já terminou. */
  constructor(readonly motivo: 'cancelado' | 'outro_dono' = 'cancelado') {
    super(motivo === 'cancelado' ? 'Job cancelado pelo usuário.' : 'A geração continua em outro processo.');
    this.name = 'SagaAborted';
  }
}

/**
 * Status em que uma execução pode gravar na geração. Fora deles (pronta,
 * falhou, cancelada) um processo atrasado não mexe mais: não tira a peça de
 * "em revisão" nem grava por cima de quem retomou.
 */
const STATUS_EM_ANDAMENTO: readonly JobStatus[] = [
  'created', 'awaiting_angle', 'classifying', 'retrieving', 'researching', 'generating',
  'linting', 'grounding', 'judging', 'rewriting', 'adapting',
];

/** O que runSaga devolve além do status: a geração seguiu em outro processo. */
export const REVEZADO = 'revezado' as const;
export type ResultadoDaSaga = JobStatus | typeof REVEZADO;

const CONTEXT_KINDS: readonly ContextKind[] = [
  'transcript', 'post', 'document', 'reference', 'case', 'offer',
] as const;

// ── Retomada: status persistido → etapa de entrada ───────────────────────────

const ENTRY_BY_STATUS: Partial<Record<JobStatus, StageKey>> = {
  created: 'classifying',
  classifying: 'classifying',
  awaiting_angle: 'retrieving',   // pressupõe selected_angle já gravado (resume-job)
  retrieving: 'retrieving',
  // Idempotente: se o digest já foi materializado, a etapa reusa e segue.
  researching: 'researching',
  // Artefatos de generating em diante só existem em memória → re-gera.
  generating: 'generating',
  linting: 'generating',
  grounding: 'generating',
  judging: 'generating',
  rewriting: 'generating',
  adapting: 'generating',
};

/**
 * Estado em que a saga (re)entra para um job com este status/timings —
 * null para estados sem retomada (awaiting_review, done, cancelled).
 * Compartilhado com resume-job (resposta rápida {job_id, status}).
 */
export function deriveResumeStage(
  status: JobStatus,
  timings?: { last_stage?: string; estado?: { core?: unknown } | null } | null,
): JobStatus | null {
  const alvo = status === 'failed' ? ((timings?.last_stage ?? 'classifying') as JobStatus) : status;
  // Com a peça escrita salva, a geração continua da etapa onde estava: não
  // reescreve (nem paga de novo) o que já foi feito.
  if (timings?.estado?.core && CONTINUAM_DO_ESTADO.includes(alvo as StageKey)) return alvo;
  if (status === 'failed') return ENTRY_BY_STATUS[alvo] ?? 'classifying';
  return ENTRY_BY_STATUS[status] ?? null;
}

// ── Telemetria (06-arquitetura-ia.md §9; shape em types.ts StageTiming) ──────

interface StageTimer {
  started_at: string;
  t0: number;
}

function startStage(): StageTimer {
  return { started_at: new Date().toISOString(), t0: Date.now() };
}

function recordStage(
  timings: SagaTimings,
  stage: StageKey,
  timer: StageTimer,
  extra: { provider?: string; model?: string; input_tokens?: number; output_tokens?: number } = {},
): void {
  const prev = timings[stage];
  const entry: StageTiming = {
    started_at: prev?.started_at ?? timer.started_at,
    ended_at: new Date().toISOString(),
    ms: (prev?.ms ?? 0) + (Date.now() - timer.t0),
    attempts: (prev?.attempts ?? 0) + 1,
  };
  const provider = extra.provider ?? prev?.provider;
  if (provider !== undefined) entry.provider = provider;
  const model = extra.model ?? prev?.model;
  if (model !== undefined) entry.model = model;
  if (extra.input_tokens !== undefined || prev?.input_tokens !== undefined) {
    entry.input_tokens = (prev?.input_tokens ?? 0) + (extra.input_tokens ?? 0);
    entry.output_tokens = (prev?.output_tokens ?? 0) + (extra.output_tokens ?? 0);
  }
  timings[stage] = entry;
  computeTotals(timings);
}

function computeTotals(timings: SagaTimings): void {
  let inputTokens = 0;
  let outputTokens = 0;
  let earliest = Number.POSITIVE_INFINITY;
  let latest = Number.NEGATIVE_INFINITY;
  for (const key of STAGE_KEYS) {
    const t = timings[key];
    if (!t) continue;
    inputTokens += t.input_tokens ?? 0;
    outputTokens += t.output_tokens ?? 0;
    const s = Date.parse(t.started_at);
    const e = Date.parse(t.ended_at);
    if (Number.isFinite(s)) earliest = Math.min(earliest, s);
    if (Number.isFinite(e)) latest = Math.max(latest, e);
  }
  timings.totals = {
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    // Gateway não expõe preço por token — registra tokens e deixa custo em 0 (06 §9).
    cost_usd_est: 0,
    attempts: timings.generating?.attempts ?? 0,
    wall_ms: earliest < latest ? latest - earliest : 0,
  };
}

// ── Loaders (service role) ───────────────────────────────────────────────────

async function loadJob(supabase: SupabaseClient, jobId: string): Promise<JobRow | null> {
  const { data, error } = await supabase
    .from('generation_jobs')
    .select(
      'id, prompt, status, classification, selected_angle, context_ids, attempt, error, timings, web_research, created_by, reference_model_id, reference_brand_colors',
    )
    .eq('id', jobId)
    .maybeSingle();
  if (error) throw new Error(`Falha ao carregar generation_jobs: ${error.message}`);
  return (data as JobRow | null) ?? null;
}

async function loadChannels(supabase: SupabaseClient): Promise<ChannelRow[]> {
  const { data, error } = await supabase.from('channels').select('type, enabled, config');
  if (error) throw new Error(`Falha ao carregar channels: ${error.message}`);
  return (data as ChannelRow[] | null) ?? [];
}

/** Lê app_settings.engine_defaults com defaults do seed (04 §12.3). */
export async function loadEngineDefaults(supabase: SupabaseClient): Promise<EngineDefaults> {
  const { data, error } = await supabase
    .from('app_settings')
    .select('value')
    .eq('key', 'engine_defaults')
    .maybeSingle();
  const value =
    !error && data && typeof (data as { value?: unknown }).value === 'object'
      ? ((data as { value: Record<string, unknown> }).value ?? {})
      : {};
  const num = (key: string, fallback: number): number => {
    const v = value[key];
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
  };
  return {
    max_rewrites: num('max_rewrites', 2),
    angle_options: num('angle_options', 4),
    watchdog_stale_minutes: num('watchdog_stale_minutes', 10),
    retrieval_limit: num('retrieval_limit', DEFAULT_MATCH_COUNT),
  };
}

/**
 * Reconstrói blocos de contexto a partir de context_ids (retomada pós-falha). O
 * Contexto saiu (23/11/2026): só volta o resumo da pesquisa web do próprio job (tag
 * 'pesquisa-web'); item do acervo de um job antigo não é lido.
 */
export async function loadContextBlocks(
  supabase: SupabaseClient,
  contextIds: string[],
): Promise<ContextBlock[]> {
  if (contextIds.length === 0) return [];
  const { data, error } = await supabase
    .from('context_items')
    .select('id, title, kind, metadata, body')
    .in('id', contextIds)
    .contains('tags', ['pesquisa-web']);
  if (error) throw new Error(`Falha ao carregar context_items: ${error.message}`);
  const rows = (data ?? []) as Array<{
    id: string;
    title: string;
    kind: ContextKind;
    metadata: Record<string, unknown> | null;
    body: string | null;
  }>;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const blocks: ContextBlock[] = [];
  for (const id of contextIds) {
    const item = byId.get(id);
    if (!item) continue;
    blocks.push({
      item_id: item.id,
      title: item.title,
      kind: item.kind,
      content: item.body ? item.body.slice(0, 1200) : item.title,
      metadata: item.metadata ?? {},
    });
  }
  return blocks;
}

function coerceClassification(raw: unknown, enabled: ChannelType[]): Classification {
  if (!raw || typeof raw !== 'object') {
    throw new SagaError('O Roteador retornou uma classificação inválida. Tente novamente.');
  }
  const r = raw as Record<string, unknown>;

  // só o que o Roteador podia escolher: o enum do schema aceita qualquer canal
  const channelTypes = (Array.isArray(r.channel_types) ? r.channel_types : []).filter(
    (c): c is ChannelType =>
      CHANNEL_TYPES.includes(c as ChannelType) && enabled.includes(c as ChannelType),
  );

  const angles: AngleOption[] = [];
  for (const [i, a] of (Array.isArray(r.angles) ? r.angles : []).entries()) {
    if (!a || typeof a !== 'object') continue;
    const o = a as Record<string, unknown>;
    if (typeof o.title !== 'string' || typeof o.hook !== 'string') continue;
    angles.push({
      id: typeof o.id === 'string' && o.id.length > 0 ? o.id : `a${i + 1}`,
      title: o.title,
      hook: o.hook,
      ...(typeof o.rationale === 'string' ? { rationale: o.rationale } : {}),
    });
  }
  if (angles.length === 0) {
    throw new SagaError('O Roteador não propôs nenhum ângulo válido. Tente novamente.');
  }

  let contextFilters: Classification['context_filters'];
  if (r.context_filters && typeof r.context_filters === 'object') {
    const f = r.context_filters as Record<string, unknown>;
    const kinds = (Array.isArray(f.kinds) ? f.kinds : []).filter((k): k is ContextKind =>
      CONTEXT_KINDS.includes(k as ContextKind),
    );
    const tags = (Array.isArray(f.tags) ? f.tags : []).filter(
      (t): t is string => typeof t === 'string',
    );
    if (kinds.length > 0 || tags.length > 0) {
      contextFilters = {
        ...(kinds.length > 0 ? { kinds } : {}),
        ...(tags.length > 0 ? { tags } : {}),
      };
    }
  }

  return {
    format: typeof r.format === 'string' && r.format.length > 0 ? r.format : null,
    channel_types: channelTypes.length > 0 ? channelTypes : enabled,
    thesis: typeof r.thesis === 'string' && r.thesis.length > 0 ? r.thesis : null,
    angles,
    context_query: typeof r.context_query === 'string' ? r.context_query : '',
    ...(contextFilters ? { context_filters: contextFilters } : {}),
    needs_angle_choice: r.needs_angle_choice === true,
  };
}

export function coerceCoreContent(raw: unknown): CoreContent {
  if (!raw || typeof raw !== 'object') {
    throw new SagaError('O Gerador retornou um core_content inválido. Tente novamente.');
  }
  const r = raw as Record<string, unknown>;
  const hook = (r.hook && typeof r.hook === 'object' ? r.hook : {}) as Record<string, unknown>;

  const funnelBlocks: CoreContent['funnel_blocks'] = [];
  for (const b of Array.isArray(r.funnel_blocks) ? r.funnel_blocks : []) {
    if (!b || typeof b !== 'object') continue;
    const o = b as Record<string, unknown>;
    funnelBlocks.push({
      layer: typeof o.layer === 'number' && Number.isFinite(o.layer) ? o.layer : 0,
      name: typeof o.name === 'string' ? o.name : '',
      content: typeof o.content === 'string' ? o.content : '',
    });
  }
  // As 8 camadas, uma de cada, com texto. Sem o formato estrito do provedor, uma
  // resposta com 7 ou 9 blocos passava e os adapters sumiam com camadas em silêncio.
  const camadas = new Set(funnelBlocks.map((b) => b.layer));
  const forma =
    funnelBlocks.length === 8 &&
    camadas.size === 8 &&
    [1, 2, 3, 4, 5, 6, 7, 8].every((n) => camadas.has(n)) &&
    funnelBlocks.every((b) => b.content.trim().length > 0);
  if (!forma) {
    throw new ForaDoFormatoError(
      `funil com ${funnelBlocks.length} blocos, camadas [${funnelBlocks.map((b) => b.layer).join(',')}]`,
    );
  }

  const proof = (r.proof && typeof r.proof === 'object' ? r.proof : {}) as Record<string, unknown>;

  return {
    idea: typeof r.idea === 'string' ? r.idea : '',
    hook: {
      visual: typeof hook.visual === 'string' ? hook.visual : '',
      written: typeof hook.written === 'string' ? hook.written : '',
      ...(typeof hook.spoken === 'string' ? { spoken: hook.spoken } : {}),
    },
    funnel_blocks: funnelBlocks,
    proof: {
      claim: typeof proof.claim === 'string' ? proof.claim : '',
      // dado do pedido não tem item de origem: 'pedido' (a fonte sintética) vira null
      context_item_id:
        typeof proof.context_item_id === 'string' && proof.context_item_id !== PEDIDO_COMO_FONTE
          ? proof.context_item_id
          : null,
      ...(typeof proof.source_url === 'string' ? { source_url: proof.source_url } : {}),
    },
    verify_flags: (Array.isArray(r.verify_flags) ? r.verify_flags : []).filter(
      (f): f is string => typeof f === 'string',
    ),
    cta: typeof r.cta === 'string' ? r.cta : '',
    image_brief: typeof r.image_brief === 'string' ? r.image_brief : null,
  };
}

// ── Helpers de canal ─────────────────────────────────────────────────────────

/**
 * Formatos da peça (F3, C2 e C3 de docs/multi-marcas.md 6.3): a classificação, sem
 * Reel, quando não vazia (ligado ou não: a classificação já vem cortada pelos
 * formatos possíveis do roteador); senão os ligados; senão o carrossel. Isso também
 * faz o regenerar de uma peça de canal desligado entregar uma peça só.
 */
function targetChannels(ctx: SagaCtx): ChannelType[] {
  const wanted = ctx.job.classification?.channel_types ?? [];
  // classificação só de Reel (regenerar peça de Reel antiga, retomar job antigo depois do
  // classifying): sem isto o fallback abaixo entregava uma peça em cada canal ligado
  if (pediuSoReel(wanted)) {
    throw new SagaError(`${AVISO_REEL} Aqui, escolha outro formato.`);
  }
  const pedidos = semReel(wanted);
  // F5: a classificação já carrega o padrão das contas (runClassifying); vazia só em
  // job antigo, e aí vale o carrossel
  return pedidos.length > 0 ? pedidos : ['instagram_carousel'];
}

function channelConfig(ctx: SagaCtx, type: ChannelType): ChannelConfig {
  // F5 (docs/multi-marcas.md 6.5): os limites de legenda, texto e posts por thread são
  // os da rede, constantes nos adapters; o que estiver gravado em channels.config não vale
  const {
    caption_max_chars: _legenda,
    text_max_chars: _texto,
    thread_max_posts: _thread,
    // slides e telas também: a tela que os gravava saiu (o rótulo do Criar diz o que sai)
    slides: _slides,
    frames: _frames,
    ...resto
  } = ctx.channels.find((c) => c.type === type)?.config ?? {};
  return resto;
}

/** Nota de corte: channels.config.cutoff_score > default do adapter (regras do produto não têm nota). */
function resolveCutoff(ctx: SagaCtx, type: ChannelType): number {
  const config = channelConfig(ctx, type);
  if (typeof config.cutoff_score === 'number') return config.cutoff_score;
  const threshold = ctx.regras.approval_threshold;
  const perChannel = threshold?.per_channel?.[type];
  if (typeof perChannel === 'number') return perChannel;
  if (typeof threshold?.default === 'number') return threshold.default;
  return getAdapter(type).cutoff_score;
}

// ── Grounding: persistir [VERIFICAR] no core renderizado ─────────────────────

/**
 * Aplica as substituições [VERIFICAR: …] do grounding DENTRO do core_content
 * (funnel_blocks + cta + gancho + ideia, os mesmos campos que o grounding
 * confere) e registra as pendências em verify_flags — assim o texto flagado
 * persiste nas pieces e nos derivados dos adapters.
 */
function applyVerifyFlags(core: CoreContent, flagged: Audit['grounding']['flagged']): void {
  // só a afirmação inteira ("5%" não entra em "25%") e fora das marcações que já existem
  const marcar = marcarVerificar;
  for (const f of flagged) {
    if (!f.replaced_with || !f.claim) continue;
    for (const block of core.funnel_blocks) {
      block.content = marcar(block.content, f.claim, f.replaced_with);
    }
    core.cta = marcar(core.cta, f.claim, f.replaced_with);
    // gancho e ideia vão ao ar sozinhos (1ª linha do LinkedIn, capa e legenda do carrossel)
    core.hook.visual = marcar(core.hook.visual, f.claim, f.replaced_with);
    core.hook.written = marcar(core.hook.written, f.claim, f.replaced_with);
    if (typeof core.hook.spoken === 'string') {
      core.hook.spoken = marcar(core.hook.spoken, f.claim, f.replaced_with);
    }
    core.idea = marcar(core.idea, f.claim, f.replaced_with);
    if (!core.verify_flags.includes(f.replaced_with)) {
      core.verify_flags.push(f.replaced_with);
    }
  }
}

// ── Diagnóstico resumido (error do job após esgotar reescritas) ──────────────

function summarizeFailures(failures: RewriteDiagnosis['failures']): string {
  const parts: string[] = [];
  for (const f of failures) {
    switch (f.class) {
      case 'linter':
        parts.push(
          `linter: ${f.violations.slice(0, 3).map((v) => `${v.rule} ("${v.match}")`).join('; ')}`,
        );
        break;
      case 'grounding':
        parts.push(`grounding: ${f.flagged.slice(0, 3).map((g) => `${g.reason} ("${g.claim}")`).join('; ')}`);
        break;
      case 'judge':
        parts.push(`juiz: ${f.diagnosis.slice(0, 2).join('; ')}`);
        break;
    }
  }
  const summary = parts.join(' | ') || 'auditoria reprovou a peça';
  return summary.length > 400 ? `${summary.slice(0, 397)}...` : summary;
}

// ── Checkpoint (status + timings a cada transição) ───────────────────────────

async function checkpoint(
  ctx: SagaCtx,
  status: JobStatus,
  stage?: StageKey,
  extra: Record<string, unknown> = {},
): Promise<void> {
  // Confere o status atual antes de avançar: cancelamento humano aborta a saga.
  const { data } = await ctx.supabase
    .from('generation_jobs')
    .select('status')
    .eq('id', ctx.job.id)
    .maybeSingle();
  const atual = (data as { status?: string } | null)?.status;
  if (atual === 'cancelled') throw new SagaAborted('cancelado');
  if (atual && !STATUS_EM_ANDAMENTO.includes(atual as JobStatus)) throw new SagaAborted('outro_dono');

  if (stage) ctx.timings.last_stage = stage;
  // a peça pronta não precisa mais do estado: fica só a marca de dono
  ctx.timings.estado = estadoDoCtx(ctx, status === 'awaiting_review');
  const patch: Record<string, unknown> = {
    status,
    timings: ctx.timings,
    ...ctx.pendingExtras,
    ...extra,
  };
  ctx.pendingExtras = {};
  // Condicional: um cancelamento entre a leitura acima e esta gravação não é
  // desfeito, e um processo que perdeu a geração para uma retomada (outro dono
  // em timings.estado.execucao) não grava por cima: a gravação não pega e a saga para.
  const { data: gravado, error } = await ctx.supabase
    .from('generation_jobs')
    .update(patch)
    .eq('id', ctx.job.id)
    .in('status', [...STATUS_EM_ANDAMENTO])
    .eq('timings->estado->>execucao', ctx.execucao)
    .select('id');
  if (error) throw new Error(`Falha ao atualizar generation_jobs: ${error.message}`);
  if (!gravado?.length) throw new SagaAborted('outro_dono');
  ctx.job.status = status;
}

/**
 * Esta execução passa a ser a dona da geração. Uma retomada (vigia, tela,
 * "Tentar de novo") entra com código novo; o revezamento herda o código.
 */
async function reivindicar(ctx: SagaCtx): Promise<void> {
  ctx.timings.estado = estadoDoCtx(ctx);
  const { data, error } = await ctx.supabase
    .from('generation_jobs')
    .update({ timings: ctx.timings })
    .eq('id', ctx.job.id)
    .in('status', [...STATUS_EM_ANDAMENTO])
    .select('id');
  if (error) throw new Error(`Falha ao atualizar generation_jobs: ${error.message}`);
  if (!data?.length) throw new SagaAborted('outro_dono');
}

/** Confere, logo antes de gravar as peças, que esta execução ainda é a dona. */
async function confirmarDono(ctx: SagaCtx): Promise<void> {
  const { data } = await ctx.supabase
    .from('generation_jobs')
    .select('status, dono:timings->estado->>execucao')
    .eq('id', ctx.job.id)
    .maybeSingle();
  const linha = data as { status?: string; dono?: string | null } | null;
  if (linha?.status === 'cancelled') throw new SagaAborted('cancelado');
  if (!linha || linha.dono !== ctx.execucao || !STATUS_EM_ANDAMENTO.includes(linha.status as JobStatus)) {
    throw new SagaAborted('outro_dono');
  }
}

/** Depois deste tempo num processo, a próxima etapa pesada vai para um processo novo. */
const REVEZAR_APOS_MS = 60_000;
/**
 * Quando este processo (isolate) nasceu. O limite de 400 s é do processo, não
 * do pedido, e o mesmo processo atende várias gerações: o relógio que importa
 * é este, não o início da geração.
 */
const NASCIMENTO_DO_PROCESSO = Date.now();
/** Etapas que chamam a IA por mais tempo (dezenas de segundos cada). */
const ETAPAS_PESADAS: readonly StageKey[] = ['researching', 'generating', 'judging', 'adapting'];

/**
 * Decide se passa a geração adiante antes de começar esta etapa. Pura, para teste.
 * `idadeMs` é a idade do processo. Só passa depois de ter feito pelo menos uma
 * etapa aqui: se o revezamento cair de novo num processo velho, a geração ainda
 * anda uma etapa por vez, sem ficar passando a vez sem fim.
 */
export function deveRevezar(
  etapa: string,
  idadeMs: number,
  ligado: boolean,
  etapasFeitasAqui = 1,
): boolean {
  return (
    ligado &&
    etapasFeitasAqui >= 1 &&
    idadeMs > REVEZAR_APOS_MS &&
    ETAPAS_PESADAS.includes(etapa as StageKey)
  );
}

/**
 * Grava o estado e pede ao resume-job (segredo interno) que continue desta
 * etapa num processo novo. true = passou adiante (este processo para aqui);
 * false = não deu (segue neste processo, como antes).
 */
async function revezar(ctx: SagaCtx, etapa: StageKey): Promise<boolean> {
  try {
    await checkpoint(ctx, ctx.job.status);
    const { data: segredo } = await ctx.supabase.rpc('get_vault_secret', { _name: 'VIDEO_CRON_SECRET' });
    const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const url = Deno.env.get('SUPABASE_URL');
    if (typeof segredo !== 'string' || !segredo || !chave || !url) return false;
    const r = await fetch(`${url}/functions/v1/resume-job`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${chave}`,
        apikey: chave,
        'x-cron-secret': segredo,
      },
      body: JSON.stringify({ job_id: ctx.job.id, revezamento: { execucao: ctx.execucao, etapa } }),
      signal: AbortSignal.timeout(20_000),
    });
    await r.body?.cancel();
    if (!r.ok) {
      console.warn(`[saga] job ${ctx.job.id}: revezamento recusado (${r.status}); segue neste processo`);
      return false;
    }
    console.log(`[saga] job ${ctx.job.id}: continua em outro processo a partir de ${etapa}`);
    return true;
  } catch (err) {
    if (err instanceof SagaAborted) throw err;
    // a resposta não veio, mas o outro processo pode ter começado: ele troca o
    // dono ao assumir. Mudou, este para; não mudou, segue aqui.
    await confirmarDono(ctx);
    console.warn(`[saga] job ${ctx.job.id}: revezamento falhou; segue neste processo:`, err);
    return false;
  }
}

/**
 * Gatilho de automação: a geração pode terminar em outro processo (revezamento,
 * retomada), longe do automation-tick que a disparou. Quem termina fecha a
 * execução (automation_runs) pelo job; a cota do dia conta "started" e "ok".
 */
async function fecharExecucaoAutomatica(
  supabase: SupabaseClient,
  jobId: string,
  ok: boolean,
): Promise<void> {
  const { error } = await supabase
    .from('automation_runs')
    .update({
      status: ok ? 'ok' : 'error',
      detail: ok ? 'Peça na fila de revisão' : 'A geração não terminou; veja o motivo em Criar',
    })
    .eq('job_id', jobId)
    .eq('status', 'started');
  if (error) console.error(`[saga] job ${jobId}: execução da automação não fechada:`, error.message);
}

async function failJob(
  supabase: SupabaseClient,
  jobId: string,
  timings: SagaTimings,
  err: unknown,
  execucao?: string,
): Promise<void> {
  let message: string;
  if (err instanceof LlmError) {
    // 402 já chega amigável do llm.ts ("Faltam créditos de IA para continuar…").
    message = err.message;
  } else if (err instanceof SagaError) {
    message = err.message;
  } else {
    // A tela traduz pelo detalhe (humanizeError: tempo esgotado, rede, crédito)
    // e cai na frase genérica no resto; o detalhe inteiro fica no log.
    const detail = err instanceof Error ? err.message : String(err);
    console.error(`[saga] job ${jobId} erro inesperado:`, detail.slice(0, 1000));
    message = `Erro inesperado na geração: ${detail}`.slice(0, 500);
  }
  // cancelado pela pessoa continua cancelado, mesmo que a chamada em curso falhe depois
  // e um processo que perdeu a geração para uma retomada não a marca como falha
  let falha = supabase
    .from('generation_jobs')
    .update({ status: 'failed', error: message, timings })
    .eq('id', jobId)
    .neq('status', 'cancelled');
  if (execucao) falha = falha.eq('timings->estado->>execucao', execucao);
  const { error } = await falha;
  if (error) console.error(`[saga] falha ao marcar job ${jobId} como failed:`, error.message);
}

// ── Runner ───────────────────────────────────────────────────────────────────

/**
 * Processa o job do estado de entrada até um estado de parada
 * (awaiting_angle / awaiting_review / failed / cancelled). Retorna o status final.
 * Nunca lança por falha de etapa — falhas viram status failed + error no job.
 */
export async function runSaga(jobId: string, opts: RunSagaOptions = {}): Promise<ResultadoDaSaga> {
  const supabase = createServiceClient();
  const job = await loadJob(supabase, jobId);
  if (!job) throw new Error(`Job ${jobId} não encontrado.`);

  const timings: SagaTimings = job.timings ?? {};
  // `from` explícito vale como status de entrada; o estado gravado decide se a
  // peça escrita é aproveitada (revezamento, retomada) ou refeita
  const entry = deriveResumeStage(
    opts.from ?? job.status,
    opts.from ? { estado: timings.estado } : timings,
  );
  if (!entry) return job.status; // awaiting_review / done / cancelled — nada a fazer
  const execucao = opts.execucao ?? crypto.randomUUID();
  // A: até reivindicar, o dono ainda não está gravado; falha antes disso marca
  // o job sem o filtro de dono (senão o update não pegava e o job ficava parado)
  let reivindicado = false;
  let etapasFeitasAqui = 0;

  try {
    // Config da instância carregada uma vez por execução. App neutro (F1): a marca
    // não é lida nem é pré-requisito; valem as regras do produto.
    const [channels, defaults] = await Promise.all([
      loadChannels(supabase),
      loadEngineDefaults(supabase),
    ]);
    // Retomada de uma regeneração: a diretiva da pessoa está na proveniência do job.
    const savedInstruction = timings.regenerated_from?.instruction;
    const instruction = opts.instruction ??
      (typeof savedInstruction === 'string' && savedInstruction.trim() ? savedInstruction : undefined);
    const ctx: SagaCtx = {
      supabase,
      job,
      execucao,
      timings,
      defaults,
      channels,
      // emoji conforme o pedido: o da criação e, na regeneração, a diretiva da pessoa
      regras: regrasDoProduto([job.prompt, instruction ?? ''].join('\n')),
      requested: requestedChannelsFor(opts.requested_channel_types, timings),
      ...(instruction ? { instruction } : {}),
      pendingExtras: {},
      blocks: [],
      core: null,
      linter: null,
      grounding: null,
      judge: null,
      diagnosis: null,
      roundFailures: [],
      melhor: null,
    };

    // Retomada de job failed: limpa o error antigo no primeiro checkpoint.
    if (job.status === 'failed') ctx.pendingExtras.error = null;

    let stage: StageKey = entry as StageKey;

    // Continuação (revezamento ou retomada): a peça escrita, a auditoria e o
    // diagnóstico voltam do estado gravado, e os blocos de contexto do banco.
    const salvo = timings.estado;
    if (salvo && (CONTINUAM_DO_ESTADO.includes(stage) || stage === 'generating')) {
      ctx.core = salvo.core ?? null;
      ctx.linter = salvo.linter ?? null;
      ctx.grounding = salvo.grounding ?? null;
      ctx.judge = salvo.judge ?? null;
      ctx.diagnosis = salvo.diagnosis ?? null;
      ctx.roundFailures = salvo.roundFailures ?? [];
      ctx.melhor = salvo.melhor ?? null;
      // "Tentar de novo" depois de reprovada: a reescrita parte da última versão
      // e do que o juiz apontou nela, em vez de começar às cegas
      if (stage === 'generating' && opts.retentativa && ctx.core && ctx.roundFailures.length) {
        ctx.diagnosis = {
          attempt: 1,
          previous_piece: renderCoreContentText(ctx.core),
          failures: ctx.roundFailures,
        };
      }
    }
    if (CONTINUAM_DO_ESTADO.includes(stage) && ctx.job.context_ids.length > 0) {
      ctx.blocks = await loadContextBlocks(supabase, ctx.job.context_ids);
    }
    await reivindicar(ctx);
    reivindicado = true;

    while (true) {
      // processo com mais de um minuto de vida: a próxima etapa pesada vai para
      // um processo novo, que não herda o relógio de 400 s deste
      if (
        deveRevezar(stage, Date.now() - NASCIMENTO_DO_PROCESSO, opts.revezar === true, etapasFeitasAqui) &&
        (await revezar(ctx, stage))
      ) {
        return REVEZADO;
      }
      etapasFeitasAqui++;
      switch (stage) {
        case 'classifying': {
          const next = await runClassifying(ctx);
          if (next === 'awaiting_angle') return 'awaiting_angle';
          stage = next;
          break;
        }
        case 'retrieving':
          stage = await runRetrieving(ctx);
          break;
        case 'researching':
          stage = await runResearching(ctx);
          break;
        case 'generating':
          stage = await runGenerating(ctx);
          break;
        case 'linting':
          stage = await runLinting(ctx);
          break;
        case 'grounding':
          stage = await runGrounding(ctx);
          break;
        case 'judging':
          stage = await runJudging(ctx);
          break;
        case 'rewriting':
          stage = await runRewriting(ctx);
          break;
        case 'adapting': {
          await runAdapting(ctx);
          return 'awaiting_review';
        }
      }
    }
  } catch (err) {
    if (err instanceof SagaAborted) return err.motivo === 'cancelado' ? 'cancelled' : REVEZADO;
    console.error(`[saga] job ${jobId} falhou:`, err);
    await failJob(supabase, jobId, timings, err, reivindicado ? execucao : undefined);
    await fecharExecucaoAutomatica(supabase, jobId, false);
    return 'failed';
  }
}

// ── Etapas ───────────────────────────────────────────────────────────────────

async function runClassifying(ctx: SagaCtx): Promise<'awaiting_angle' | 'retrieving'> {
  await checkpoint(ctx, 'classifying', 'classifying');
  const timer = startStage();

  // Pedido explícito só de Reel (job antigo do conector retomado): sem isto o Roteador
  // não acha canal válido e a peça sai em TODOS os canais ligados, sem aviso.
  if (pediuSoReel(ctx.requested)) {
    throw new SagaError(`${AVISO_REEL} Aqui, escolha outro formato.`);
  }
  const requested = ctx.requested ? semReel(ctx.requested) : undefined;

  // F3: com pedido, só os pedidos. F5: sem pedido, o padrão vem dos formatos das contas
  // que publicam (docs/multi-marcas.md 6.5); sem conta, o carrossel
  const padrao = requested?.length ? [] : await lerFormatosDasContas(ctx.supabase);
  const inferable = inferableChannels(padrao, requested);

  const { system, user } = routerPrompt({
    prompt: ctx.job.prompt,
    requested_channel_types: requested,
    enabled_channel_types: inferable,
    seguir_marca: false,
    angle_options: ctx.defaults.angle_options,
  });
  const result = await chat({
    role_hint: 'router',
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    schema: CLASSIFICATION_SCHEMA,
  });

  const classification = coerceClassification(result.parsed, inferable);
  if (!classification.context_query.trim()) classification.context_query = ctx.job.prompt;
  ctx.job.classification = classification;
  recordStage(ctx.timings, 'classifying', timer, {
    provider: result.provider,
    model: result.model,
    input_tokens: result.usage.input_tokens,
    output_tokens: result.usage.output_tokens,
  });

  if (classification.needs_angle_choice) {
    // Escolha humana: grava as opções e PARA — resume-job continua com o ângulo.
    await checkpoint(ctx, 'awaiting_angle', undefined, { classification });
    return 'awaiting_angle';
  }

  const selected = classification.angles[0];
  ctx.job.selected_angle = selected;
  ctx.pendingExtras.classification = classification;
  ctx.pendingExtras.selected_angle = selected;
  return 'retrieving';
}

export async function runRetrieving(ctx: SagaCtx): Promise<'researching' | 'generating'> {
  await checkpoint(ctx, 'retrieving', 'retrieving');
  const timer = startStage();

  const classification = ctx.job.classification;
  if (!classification) {
    throw new SagaError('Job sem classificação — reinicie a geração pelo comando.');
  }
  if (!ctx.job.selected_angle) {
    throw new SagaError('Job sem ângulo selecionado — escolha um ângulo para continuar.');
  }

  // Contexto saiu (decisão do Samuel, 23/11/2026: "o contexto tem que vir do prompt").
  // A etapa não busca mais no acervo: era um bolo só para a instância inteira, e numa
  // agência o material de um cliente apareceria na peça de outro. Ela fica como
  // passagem direta para não quebrar job parado em `retrieving` (resume-job). Job
  // antigo que já tinha escolhido itens (context_ids) segue com eles nas etapas
  // seguintes; job novo nasce sem.
  ctx.blocks = [];

  recordStage(ctx.timings, 'retrieving', timer);
  return ctx.job.web_research?.requested ? 'researching' : 'generating';
}

/**
 * Etapa `researching` — pesquisa web reativa (SÓ quando o usuário pediu no job).
 * Busca no driver configurado (web-search.ts), materializa o digest como
 * context_item (kind 'reference', tag 'pesquisa-web') com chunks/embeddings e o
 * appenda em context_ids — o conteúdo web vira "contexto selecionado" e os números
 * passam a ser prova auditável pelo grounding (regra de altitude preservada).
 *
 * NUNCA derruba o job: indisponibilidade (sem key) ou erro do provedor viram
 * web_research.skipped e a geração segue sem pesquisa.
 */
async function runResearching(ctx: SagaCtx): Promise<'generating'> {
  await checkpoint(ctx, 'researching', 'researching');
  const timer = startStage();

  // Retomada direta nesta etapa: ctx.blocks está vazio, mas o retrieving já
  // persistiu context_ids. Recarrega ANTES de anexar o bloco da pesquisa —
  // senão o generating veria blocks.length > 0 e pularia o reload, e o
  // gerador perderia todo o acervo interno (ficaria só com a pesquisa).
  if (ctx.blocks.length === 0 && ctx.job.context_ids.length > 0) {
    ctx.blocks = await loadContextBlocks(ctx.supabase, ctx.job.context_ids);
  }

  const record: WebResearch = { ...(ctx.job.web_research ?? { requested: true }) };

  // Retomada idempotente: procura o digest deste JOB pelo metadata, não pelo
  // web_research.item_id — o registro no job só persiste depois da busca, então
  // um crash entre o insert do item e essa persistência deixaria o item "órfão"
  // e a retomada pagaria OUTRA busca e duplicaria o material no acervo.
  const { data: existingData } = await ctx.supabase
    .from('context_items')
    .select('id, title, metadata, body, status')
    .eq('metadata->web_research->>job_id', ctx.job.id)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const existing = existingData as
    | { id: string; title: string; metadata: Record<string, unknown> | null; body: string | null; status: string }
    | null;
  if (existing?.body) {
    // Crash pós-insert deixou 'processing'? O corpo já basta (FTS/grounding) — promove.
    if (existing.status !== 'ready') {
      await ctx.supabase.from('context_items').update({ status: 'ready' }).eq('id', existing.id);
    }
    const meta = (existing.metadata?.web_research ?? {}) as Partial<WebResearch> & {
      provider?: WebResearch['provider'];
    };
    record.item_id = existing.id;
    if (meta.provider) record.provider = meta.provider;
    if (typeof meta.query === 'string') record.query = meta.query;
    if (Array.isArray(meta.sources)) record.sources = meta.sources;
    if (typeof meta.searched_at === 'string') record.searched_at = meta.searched_at;
    delete record.skipped;
    delete record.error;
    appendResearchBlock(ctx, existing.id, existing.title, existing.body, existing.metadata ?? {});
    await persistResearchRecord(ctx, record);
    recordStage(ctx.timings, 'researching', timer);
    console.info(`[saga] job ${ctx.job.id}: pesquisa web reusada (item ${existing.id}).`);
    return 'generating';
  }

  try {
    const settings = await loadWebSearchSettings();
    const query = ctx.job.classification?.context_query?.trim() || ctx.job.prompt.slice(0, 300);
    const chain = await webSearchChain(query, settings);

    if (chain.status === 'unavailable') {
      record.skipped = 'unavailable';
      record.error =
        'Pesquisa web indisponível: nenhum provedor configurado (cadastre a key Tavily ou uma key BYO em /config).';
      console.info(`[saga] job ${ctx.job.id}: pesquisa web pulada (sem provedor).`);
    } else if (chain.status === 'failed') {
      // TODOS os provedores com key falharam — mensagem diferente de "não tem key",
      // senão o dono procura configuração quando o problema é cota/credencial.
      record.skipped = 'error';
      record.attempts = chain.attempts;
      record.error =
        `Todos os provedores de pesquisa falharam: ` +
        chain.attempts.map((a) => `${a.provider} (${a.error.slice(0, 90)})`).join('; ');
      console.error(`[saga] job ${ctx.job.id}: pesquisa web falhou em todos:`, record.error);
    } else {
      const { outcome, attempts } = chain;
      const itemId = await materializeResearchItem(ctx, outcome);
      record.provider = outcome.provider;
      record.query = outcome.query;
      record.item_id = itemId;
      record.sources = outcome.sources;
      record.searched_at = new Date().toISOString();
      // quem falhou ANTES de dar certo fica registrado: o failover não pode ser mudo
      if (attempts.length > 0) record.attempts = attempts;
      else delete record.attempts;
      delete record.skipped;
      delete record.error;

      appendResearchBlock(ctx, itemId, researchTitle(outcome.query), outcome.digest, {
        web_research: { job_id: ctx.job.id, provider: outcome.provider },
      });
      console.info(
        `[saga] job ${ctx.job.id}: pesquisa web (${outcome.provider}) → ` +
          `${outcome.sources.length} fonte(s), item ${itemId}` +
          (attempts.length ? ` · após ${attempts.map((a) => a.provider).join(', ')} falharem` : '') +
          '.',
      );
    }
  } catch (err) {
    // Degradação graciosa — a peça sai sem pesquisa, com o motivo registrado.
    record.skipped = 'error';
    record.error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
    console.error(`[saga] job ${ctx.job.id}: pesquisa web falhou:`, record.error);
  }

  ctx.job.web_research = record;
  // Persistência IMEDIATA (não espera o próximo checkpoint): fecha a janela em
  // que um crash faria a retomada re-pagar a busca sem saber do item criado.
  await persistResearchRecord(ctx, record);
  recordStage(ctx.timings, 'researching', timer);
  return 'generating';
}

/** Grava web_research + context_ids no job AGORA (e mantém o pendingExtras coerente). */
async function persistResearchRecord(ctx: SagaCtx, record: WebResearch): Promise<void> {
  ctx.job.web_research = record;
  ctx.pendingExtras.web_research = record;
  const { error } = await ctx.supabase
    .from('generation_jobs')
    .update({ web_research: record, context_ids: ctx.job.context_ids })
    .eq('id', ctx.job.id);
  if (error) {
    // Não-fatal: o próximo checkpoint reflui via pendingExtras; o lookup por
    // metadata.job_id cobre a retomada mesmo sem o registro no job.
    console.error(`[saga] job ${ctx.job.id}: falha ao persistir web_research:`, error.message);
  }
}

function researchTitle(query: string): string {
  return `Pesquisa web — ${query}`.slice(0, 180);
}

/** Anexa o digest aos blocos do gerador e ao conjunto auditável (context_ids). */
function appendResearchBlock(
  ctx: SagaCtx,
  itemId: string,
  title: string,
  body: string,
  metadata: Record<string, unknown>,
): void {
  if (!ctx.blocks.some((b) => b.item_id === itemId)) {
    ctx.blocks.push({ item_id: itemId, title, kind: 'reference', content: body, metadata });
  }
  if (!ctx.job.context_ids.includes(itemId)) {
    ctx.job.context_ids = [...ctx.job.context_ids, itemId];
  }
  ctx.pendingExtras.context_ids = ctx.job.context_ids;
}

/**
 * Materializa o digest como context_item pronto (mesmo pipeline do ingest-context:
 * limpeza → chunking → embeddings → chunks). Embeddings com falha NÃO bloqueiam:
 * o item fica ready mesmo assim (a perna FTS da busca híbrida cobre; o corpo já
 * serve ao grounding e à retomada via loadContextBlocks).
 */
async function materializeResearchItem(
  ctx: SagaCtx,
  outcome: { provider: string; query: string; digest: string; sources: unknown[] },
): Promise<string> {
  const { data, error } = await ctx.supabase
    .from('context_items')
    .insert({
      kind: 'reference',
      title: researchTitle(outcome.query),
      body: outcome.digest,
      tags: ['pesquisa-web'],
      metadata: {
        web_research: {
          job_id: ctx.job.id,
          provider: outcome.provider,
          query: outcome.query,
          sources: outcome.sources,
          searched_at: new Date().toISOString(),
        },
      },
      status: 'processing',
      created_by: ctx.job.created_by,
    })
    .select('id')
    .single();
  if (error) throw new Error(`Falha ao materializar a pesquisa web: ${error.message}`);
  const itemId = (data as { id: string }).id;

  try {
    const chunks = chunkText(cleanText(outcome.digest), 'reference');
    if (chunks.length > 0) {
      const embeddings = await embed(chunks);
      const rows = chunks.map((content, i) => ({
        item_id: itemId,
        chunk_index: i,
        content,
        embedding: embeddings[i] ?? null,
      }));
      const { error: chunksError } = await ctx.supabase.from('context_chunks').insert(rows);
      if (chunksError) {
        console.error(
          `[saga] job ${ctx.job.id}: falha ao gravar chunks da pesquisa:`,
          chunksError.message,
        );
      }
    }
  } catch (err) {
    console.error(`[saga] job ${ctx.job.id}: embeddings da pesquisa falharam:`, err);
  }

  const { error: readyError } = await ctx.supabase
    .from('context_items')
    .update({ status: 'ready' })
    .eq('id', itemId);
  if (readyError) {
    throw new Error(`Falha ao marcar a pesquisa como pronta: ${readyError.message}`);
  }
  return itemId;
}

async function runGenerating(ctx: SagaCtx): Promise<'linting'> {
  await checkpoint(ctx, 'generating', 'generating');
  const timer = startStage();

  const classification = ctx.job.classification;
  const angle = ctx.job.selected_angle;
  if (!classification || !angle) {
    throw new SagaError('Job sem briefing completo (classificação/ângulo) — reinicie a geração.');
  }

  // Retomada pós-falha: reconstrói os blocos de contexto a partir de context_ids.
  if (ctx.blocks.length === 0 && ctx.job.context_ids.length > 0) {
    ctx.blocks = await loadContextBlocks(ctx.supabase, ctx.job.context_ids);
  }

  // Nova rodada: zera artefatos de auditoria da tentativa anterior.
  ctx.roundFailures = [];
  ctx.linter = null;
  ctx.grounding = null;
  ctx.judge = null;

  // O conteúdo segue SÓ o pedido da pessoa. A forma do modelo de referência não
  // entra aqui: no teste de 10/11/2026 ela desviou o texto e o juiz reprovou. Ela
  // entra depois, no adapting, ao encaixar o conteúdo aprovado nos blocos da planta.
  const { system, user } = generatorPrompt({
    seguir_marca: false,
    pedido: ctx.job.prompt,
    guardrails: ctx.regras,
    classification,
    selected_angle: angle,
    context_blocks: ctx.blocks,
    ...(ctx.diagnosis ? { diagnosis: ctx.diagnosis } : {}),
    ...(ctx.instruction ? { instruction: ctx.instruction } : {}),
  });
  const pedirPeca = () =>
    chat({
      role_hint: 'generator',
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      schema: CORE_CONTENT_SCHEMA,
    });
  let result = await pedirPeca();
  try {
    ctx.core = coerceCoreContent(result.parsed);
  } catch (err) {
    if (!(err instanceof ForaDoFormatoError)) throw err;
    // fora do formato não é reprovação de conteúdo: uma repetição, sem gastar reescrita
    console.warn(`[saga] job ${ctx.job.id} peça fora do formato (${err.detalhe}); repetindo uma vez`);
    await checkpoint(ctx, 'generating', 'generating');
    result = await pedirPeca();
    ctx.core = coerceCoreContent(result.parsed);
  }
  recordStage(ctx.timings, 'generating', timer, {
    provider: result.provider,
    model: result.model,
    input_tokens: result.usage.input_tokens,
    output_tokens: result.usage.output_tokens,
  });
  return 'linting';
}

async function runLinting(ctx: SagaCtx): Promise<'grounding' | 'rewriting'> {
  await checkpoint(ctx, 'linting', 'linting');
  const timer = startStage();

  const core = ctx.core;
  if (!core) throw new SagaError('Estado interno inconsistente: linting sem core_content.');

  const firstChannel = targetChannels(ctx)[0];

  // O core_content é o funil INTEIRO (8 camadas, ~1.500-2.500 chars) — ainda não
  // passou por adapter nenhum. Os limites de caracteres do canal são POR UNIDADE
  // ADAPTADA (um slide, um post, um frame) e só fazem sentido depois da adaptação;
  // aplicá-los aqui reprovaria toda peça de canal curto (x_post/instagram_post 280,
  // carrossel 280/slide, threads 500) de forma determinística — o job queimava as 2
  // reescritas e falhava sempre. Quem garante os limites é o `structure()` de cada
  // adapter, que corta e realoca o texto por construção (07-contratos-backend.md §6;
  // regra de altitude em 06-arquitetura-ia.md §4.1). Nesta etapa checamos só o que é
  // de voz e guardrails: pontuação, palavras/metáforas/CTAs banidos, emoji, hashtag,
  // antítese e dosagem do léxico.
  const {
    text_max_chars: _textMax,
    slide_max_chars: _slideMax,
    caption_max_chars: _captionMax,
    ...coreLintConfig
  } = channelConfig(ctx, firstChannel);

  const result = lintText({
    text: renderCoreContentText(core),
    guardrails: ctx.regras,
    channel_type: firstChannel,
    config: coreLintConfig,
    cta: core.cta,
  });
  ctx.linter = result;
  recordStage(ctx.timings, 'linting', timer);

  if (!result.passed) {
    // Fail-fast: reprova determinística não gasta grounding nem juiz.
    ctx.roundFailures.push({ class: 'linter', violations: result.violations });
    return 'rewriting';
  }
  return 'grounding';
}

export async function runGrounding(ctx: SagaCtx): Promise<'judging' | 'rewriting'> {
  await checkpoint(ctx, 'grounding', 'grounding');
  const timer = startStage();

  const core = ctx.core;
  if (!core) throw new SagaError('Estado interno inconsistente: grounding sem core_content.');

  const sources: GroundingSource[] = ctx.blocks.map((b) => ({
    item_id: b.item_id,
    kind: b.kind,
    title: b.title,
    content: b.content,
    ...(b.metadata ? { metadata: b.metadata } : {}),
  }));
  // Sem acervo, o contexto vem do pedido: número que a pessoa escreveu (na criação
  // ou na diretiva da regeneração) é fonte, não vira [VERIFICAR].
  const pedido = [ctx.job.prompt, ctx.instruction ?? ''].join('\n').trim();
  const contextIds = [...ctx.job.context_ids];
  if (pedido) {
    sources.push({
      item_id: PEDIDO_COMO_FONTE,
      kind: 'reference',
      title: 'Pedido da pessoa',
      content: pedido,
      literal: true,
    });
    contextIds.push(PEDIDO_COMO_FONTE);
  }
  const report = verifyGrounding({ core, context_ids: contextIds, sources });
  ctx.grounding = { passed: report.passed, checked: report.checked, flagged: report.flagged };
  recordStage(ctx.timings, 'grounding', timer);

  if (!report.passed) {
    // Falha ESTRUTURAL (número divergente, >1 case, policy violada) → reescrita.
    ctx.roundFailures.push({ class: 'grounding', flagged: report.flagged });
    return 'rewriting';
  }

  // Flags [VERIFICAR] não bloqueiam — persistem no core renderizado (e nos derivados).
  applyVerifyFlags(core, report.flagged);
  return 'judging';
}

async function runJudging(ctx: SagaCtx): Promise<'adapting' | 'rewriting'> {
  await checkpoint(ctx, 'judging', 'judging');
  const timer = startStage();

  const core = ctx.core;
  const classification = ctx.job.classification;
  const angle = ctx.job.selected_angle;
  if (!core || !classification || !angle) {
    throw new SagaError('Estado interno inconsistente: judging sem peça/briefing.');
  }

  const firstChannel = targetChannels(ctx)[0];
  const caseBlock = core.proof.context_item_id
    ? ctx.blocks.find((b) => b.item_id === core.proof.context_item_id)
    : undefined;

  const result = await judgePiece({
    seguir_marca: false,
    pedido: ctx.job.prompt,
    guardrails: ctx.regras,
    piece_text: renderCoreContentText(core),
    thesis: classification.thesis,
    selected_angle: angle,
    ...(caseBlock ? { case_block: caseBlock } : {}),
    cutoff_score: resolveCutoff(ctx, firstChannel),
  });
  ctx.judge = result.judge;
  recordStage(ctx.timings, 'judging', timer, {
    provider: result.provider,
    model: result.model,
    input_tokens: result.usage.input_tokens,
    output_tokens: result.usage.output_tokens,
  });

  if (result.judge.verdict === 'rewrite') {
    ctx.roundFailures.push({ class: 'judge', diagnosis: result.judge.diagnosis });
    if (ctx.linter && ctx.grounding) {
      ctx.melhor = escolherMelhor(ctx.melhor, {
        core,
        linter: ctx.linter,
        grounding: ctx.grounding,
        judge: result.judge,
      });
    }
    return 'rewriting';
  }
  return 'adapting';
}

async function runRewriting(ctx: SagaCtx): Promise<'generating' | 'adapting'> {
  const attempt = ctx.job.attempt + 1;
  ctx.job.attempt = attempt;
  const failures = ctx.roundFailures;
  const maxRewrites = ctx.defaults.max_rewrites;
  const esgotou = attempt > maxRewrites;
  // Diagnóstico estruturado consolidado (06 §4.4) ANTES do checkpoint: a
  // retomada desta etapa (outro processo) precisa do diagnóstico desta rodada,
  // não do da anterior.
  if (!esgotou) {
    ctx.diagnosis = {
      attempt,
      ...(ctx.core ? { previous_piece: renderCoreContentText(ctx.core) } : {}),
      failures,
    };
  }
  await checkpoint(ctx, 'rewriting', 'rewriting', { attempt });
  const timer = startStage();
  recordStage(ctx.timings, 'rewriting', timer);

  if (esgotou) {
    // Decisão do Samuel (12/11/2026): acabou a reescrita, a melhor versão vai
    // para a revisão humana com o veredito do juiz (a tela mostra o que ele
    // pediu), em vez de falhar e jogar tudo fora. Só se alguma versão passou
    // nas regras duras e no grounding; senão, falha como antes.
    const melhor = ctx.melhor;
    if (!melhor) {
      throw new SagaError(
        `reprovada após ${maxRewrites} reescritas: ${summarizeFailures(failures)}`,
      );
    }
    console.warn(
      `[saga] job ${ctx.job.id}: reescritas esgotadas; entrega a versão de nota ${melhor.judge.score} para revisão`,
    );
    ctx.core = melhor.core;
    ctx.linter = melhor.linter;
    ctx.grounding = melhor.grounding;
    ctx.judge = melhor.judge;
    return 'adapting';
  }
  return 'generating';
}

/**
 * O modelo de referência escolhido no Criar. Sem modelo, modelo excluído ou
 * ainda em análise → null, e a peça sai no layout editorial de sempre.
 */
async function loadReference(ctx: SagaCtx): Promise<ReferenceForJob | null> {
  if (ctx.reference !== undefined) return ctx.reference;
  ctx.reference = null;
  const id = ctx.job.reference_model_id;
  if (!id) return null;
  const { data, error } = await ctx.supabase
    .from('reference_models')
    .select('id, name, status, text_model, visual_model')
    .eq('id', id)
    .maybeSingle();
  if (error) console.warn(`[saga] job ${ctx.job.id}: modelo de referência não carregou:`, error.message);
  const row = data as
    | { id: string; name: string; status: string; text_model: { instrucoes?: unknown } | null; visual_model: VisualModel | null }
    | null;
  if (!row || row.status !== 'ready' || !Array.isArray(row.visual_model?.slides) || !row.visual_model.slides.length) {
    // o modelo foi pedido e não serve: a peça diz por quê (sem isso ela caía no
    // layout da casa sem avisar ninguém, 14/11/2026)
    const caso = error ? 'indisponivel' : !row ? 'excluido' : row.status === 'failed' ? 'leitura_falhou' : row.status !== 'ready' ? 'em_analise' : 'sem_slides';
    ctx.referenceFalha = { id, name: row?.name ?? '', caso, motivo: MOTIVO_DA_FALHA[caso] };
    return null;
  }
  // modelo analisado antes de 13/11/2026: a tipografia é medida agora, nas imagens
  // guardadas e sem IA. Não deu (função fora do ar, imagens apagadas): a peça sai
  // com a planta como está.
  const medido = row.visual_model.tipografia
    ? row.visual_model
    : ((await medirModelo(ctx, row.id, row.visual_model)) ?? row.visual_model);
  // a composição das fotos do original (quem aparece, pose, o que segura,
  // profundidade): lida uma vez e guardada no modelo. Falhou: segue sem ela.
  const visual = (await comporFotos(ctx, row.id, medido)) ?? medido;
  ctx.reference = {
    id: row.id,
    name: row.name,
    // modelos analisados antes de 11/11: sublinhado solto e texto invadindo a foto
    visual: { ...visual, slides: visual.slides.map((slide) => tidyPlan(slide)) },
    instrucoes: typeof row.text_model?.instrucoes === 'string' ? row.text_model.instrucoes : '',
  };
  return ctx.reference;
}

/**
 * Lê a composição das fotos do modelo que ainda não têm (reference-composicao.ts)
 * pela IA inclusa, com a imagem do slide original, e guarda no modelo. Null
 * quando não havia o que ler ou nada deu certo. A gravação relê o modelo na hora
 * e põe só a composição, bloco a bloco: nunca grava a planta que esta peça leu
 * (uma edição ou a revisão feitas enquanto isso ficam).
 */
async function comporFotos(ctx: SagaCtx, id: string, visual: VisualModel): Promise<VisualModel | null> {
  const faltam = fotosSemComposicao(visual);
  if (!faltam.length) return null;
  try {
    const { data } = await ctx.supabase.from('reference_models').select('slide_paths').eq('id', id).maybeSingle();
    const paths = (data as { slide_paths?: string[] } | null)?.slide_paths ?? [];
    const lerUma = async ({ slide, bloco }: { slide: number; bloco: string }) => {
      const path = paths[slide];
      const foto = visual.slides[slide]?.blocos.find((b) => b.id === bloco);
      if (!path || !foto) throw new Error(`slide ${slide + 1}: sem a imagem do original guardada`);
      const { data: blob } = await ctx.supabase.storage.from('renders').download(path);
      if (!blob) throw new Error(`slide ${slide + 1}: a imagem do original não baixou`);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const tipo = bytes[0] === 0x89 ? 'image/png' : 'image/jpeg';
      let b64 = '';
      for (let i = 0; i < bytes.length; i += 0x8000) b64 += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      // slide com mais de uma foto: diz qual (a área em % do slide)
      const area = `A foto a descrever ocupa a área de ${Math.round(foto.x)}% a ${Math.round(foto.x + foto.l)}% da largura e de ${Math.round(foto.y)}% a ${Math.round(foto.y + foto.a)}% da altura do slide.`;
      const resposta = await Promise.race([
        visionJson({
          model: INCLUSO_TEXTO,
          system: COMPOSICAO_SYSTEM,
          parts: [
            { type: 'text', text: `Slide do modelo. ${area} Descreva só essa foto.` },
            { type: 'image', media_type: tipo, data: btoa(b64) },
          ],
          schema: COMPOSICAO_SCHEMA,
          // o modelo incluso pensa antes de responder e o pensamento conta aqui:
          // com 800 a resposta saía cortada no meio da frase (15/11/2026)
          max_tokens: 4000,
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 60_000)),
      ]);
      const onde = `slide ${slide + 1}, foto ${bloco}`;
      if (!resposta) throw new Error(`${onde}: sem resposta no prazo`);
      let lida: unknown;
      try {
        lida = JSON.parse(resposta.text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''));
      } catch {
        // JSON que não fecha = resposta cortada: não grava texto pela metade
        throw new Error(`${onde}: resposta fora do formato (${resposta.text.length} caracteres)`);
      }
      const composicao = composicaoLimpa(lida);
      if (!composicao) throw new Error(`${onde}: composição recusada na limpeza`);
      return { slide, bloco, composicao };
    };
    // uma leitura que falha (limite, prazo, formato) não derruba as outras; o motivo fica no log
    const resultados = await Promise.allSettled(faltam.slice(0, 8).map(lerUma));
    for (const r of resultados) {
      if (r.status === 'rejected') {
        console.warn(`[saga] job ${ctx.job.id}: composição não lida:`, r.reason instanceof Error ? r.reason.message : r.reason);
      }
    }
    const lidas = resultados
      .map((r) => (r.status === 'fulfilled' ? r.value : null))
      .filter((r): r is { slide: number; bloco: string; composicao: string } => Boolean(r));
    if (!lidas.length) return null;
    let novo = visual;
    for (const l of lidas) novo = comComposicao(novo, l.slide, l.bloco, l.composicao);
    // grava só a composição, no modelo como está AGORA, com a trava nesse momento
    const { data: agora } = await ctx.supabase.from('reference_models')
      .select('visual_model, updated_at, status').eq('id', id).maybeSingle();
    const atual = agora as { visual_model?: VisualModel; updated_at?: string; status?: string } | null;
    if (atual?.visual_model && atual.updated_at && atual.status === 'ready') {
      const { visual: guardado, mudou } = aplicarComposicoes(atual.visual_model, lidas);
      if (mudou) {
        await ctx.supabase.from('reference_models').update({ visual_model: guardado })
          .eq('id', id).eq('updated_at', atual.updated_at).eq('status', 'ready');
      }
    }
    return novo;
  } catch (err) {
    console.warn(`[saga] job ${ctx.job.id}: composição das fotos do modelo não foi lida:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Mede a tipografia de um modelo antigo: pede à `reference-review` um slide por
 * chamada (o teto de processamento é por processo), fecha a escala do post aqui
 * e grava a planta medida. null = não deu; a peça sai com a planta como está.
 */
async function medirModelo(ctx: SagaCtx, id: string, visual: VisualModel): Promise<VisualModel | null> {
  try {
    const { data: segredo } = await ctx.supabase.rpc('get_vault_secret', { _name: 'VIDEO_CRON_SECRET' });
    const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const url = Deno.env.get('SUPABASE_URL');
    if (typeof segredo !== 'string' || !segredo || !chave || !url) return null;
    const { data: antes } = await ctx.supabase.from('reference_models').select('updated_at').eq('id', id).maybeSingle();
    const updatedAt = (antes as { updated_at?: string } | null)?.updated_at;
    if (!updatedAt) return null;
    const medirSlide = async (index: number): Promise<(MeasuredSlide & { proporcao: number }) | null> => {
      const r = await fetch(`${url}/functions/v1/reference-review`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${chave}`,
          apikey: chave,
          'x-cron-secret': segredo,
        },
        body: JSON.stringify({ id, medir: true, index }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!r.ok) {
        await r.body?.cancel();
        console.warn(`[saga] job ${ctx.job.id}: medir o slide ${index + 1} do modelo respondeu ${r.status}`);
        return null;
      }
      const answer = (await r.json()) as Partial<MeasuredSlide> & { proporcao?: unknown };
      return answer.slide && Array.isArray(answer.fatores) && typeof answer.proporcao === 'number' && answer.proporcao > 0
        ? { slide: answer.slide, fatores: answer.fatores, proporcao: answer.proporcao }
        : null;
    };
    // quatro por vez; um slide que falha derruba a medição inteira (escala pela metade não serve)
    const medidos: (MeasuredSlide & { proporcao: number })[] = [];
    for (let i = 0; i < visual.slides.length; i += 4) {
      const lote = await Promise.all(visual.slides.slice(i, i + 4).map((_, j) => medirSlide(i + j)));
      if (lote.some((m) => !m)) return null;
      medidos.push(...(lote as (MeasuredSlide & { proporcao: number })[]));
    }
    const fechado = closePost(medidos, medidos[0].proporcao);
    const medido: VisualModel = {
      ...visual,
      // as imagens que a pessoa pôs nos lugares de imagem ficam
      slides: fechado.slides.map((slide, index) => keepSlots(visual.slides[index], slide)),
      tipografia: fechado.tipografia,
    };
    // só grava se o modelo não mudou enquanto media; a peça usa a planta medida de qualquer jeito
    const { error } = await ctx.supabase
      .from('reference_models')
      .update({ visual_model: medido })
      .eq('id', id)
      .eq('updated_at', updatedAt);
    if (error) console.warn(`[saga] job ${ctx.job.id}: planta medida não gravada:`, error.message);
    return medido;
  } catch (err) {
    console.warn(`[saga] job ${ctx.job.id}: medir o modelo falhou:`, err instanceof Error ? err.message : err);
    return null;
  }
}

/** Uma peça recém-gravada pela saga, como as artes dela precisam. */
export interface PecaDaArte {
  id: string;
  channel_type: string;
  adapted_content: Record<string, unknown>;
  reference_model_id: string | null;
}

/** O que as artes das peças chamam fora da saga (injetado para testar). */
export interface ArtesDeps {
  /** o modelo de imagem de Ajustes › IA (null = não deu para ler: o caminho de antes) */
  modeloDeImagem: () => Promise<ModeloDeImagem | null>;
  /** começa a criação da peça inteira como imagem (edit-slide, ação slide_inteiro); nunca lança */
  pedirInteiro: (pecaId: string) => Promise<PartidaDoInteiro>;
  pedirFotos: (pecaId: string, indices: number[], soFundo: boolean) => Promise<{ ok: boolean; mensagem?: string }>;
  pedirCamadas: (pecaId: string) => Promise<{ ok: boolean; mensagem?: string }>;
  /**
   * grava na peça o código de por que os slides não começaram como imagem
   * (adapted_content.inteiro_nao_comecou): a tela mostra a frase fixa dele
   */
  registrarNaoComecou: (pecaId: string, codigo: Exclude<CodigoDaPartida, 'nada'>) => Promise<void>;
  agora?: Date;
}

const falhaDoPedido = (err: unknown) => ({ ok: false, mensagem: err instanceof Error ? err.message : String(err) });

/**
 * As artes das peças que a saga acabou de gravar. A amostra do teste de tom não
 * gasta imagem nem desenho. Falha aqui não derruba a peça.
 *
 * 1. Slides como imagem (lote 4 de docs/slide-inteiro-plano.md): peça de modelo
 *    de referência, com o modelo de imagem da lista medida, pede a criação da
 *    peça inteira como imagem e espera só a partida (a cadeia anda no edit-slide).
 *    Não começou (fora 'nada'): o código fica na peça para a tela dizer o próximo passo.
 * 2. Fotos: toda peça com lugar de foto, MENOS a que começou como imagem. Peça de
 *    modelo sem nenhum slide de foto ainda leva a arte de fundo.
 * 3. Desenho em camadas: peça de modelo, MENOS a que começou como imagem; até lá,
 *    e quando o desenho não sai, o slide fica desenhado pela planta.
 *
 * Foto e slide inteiro nunca para o mesmo slide: os slides da peça iniciada que
 * seguirem com o desenho de antes ganham foto e camadas no fim da cadeia
 * (edit-slide). Com o modelo fora da lista, nada muda em relação a antes: nenhuma
 * chamada ao edit-slide, fotos e camadas como sempre.
 */
export async function artesDasPecas(
  pecas: readonly PecaDaArte[],
  amostra: boolean,
  deps: ArtesDeps,
): Promise<{ comoImagem: string[] }> {
  if (amostra || !pecas.length) return { comoImagem: [] };

  const deModelo = pecas.filter((p) => Boolean(p.reference_model_id));
  const modelo = deModelo.length ? await deps.modeloDeImagem().catch(() => null) : null;
  const candidatas = pecasParaOInteiro(deModelo, { amostra, modelo, agora: deps.agora });
  const comoImagem = new Set<string>();
  await Promise.all(candidatas.map(async (id) => {
    const partida = await deps.pedirInteiro(id)
      .catch((err): PartidaDoInteiro => ({ status: 'reserva', codigo: 'falha', motivo: String(err) }));
    if (partida.status === 'iniciado') {
      comoImagem.add(id);
      return;
    }
    console.warn(`[saga] slides como imagem da peça ${id} não começaram (${partida.motivo}); segue com fotos e desenho em camadas`);
    // a tela diz que não começou e o próximo passo (frase fixa pelo código, nunca o texto cru)
    if (partida.codigo !== 'nada') {
      await deps.registrarNaoComecou(id, partida.codigo).catch((err) =>
        console.warn(`[saga] motivo dos slides da peça ${id} não gravado:`, err instanceof Error ? err.message : String(err)));
    }
  }));

  const restantes = pecas.filter((p) => !comoImagem.has(p.id));
  const soFundo = (p: PecaDaArte) =>
    p.channel_type === 'instagram_carousel' && Array.isArray(p.adapted_content.slides) &&
    backgroundTargets(p.adapted_content.slides as Parameters<typeof backgroundTargets>[0]) !== null;
  const comArte = restantes.filter((p) => unidadesSemFoto(p.channel_type, p.adapted_content).length > 0 || soFundo(p));
  await Promise.all(comArte.map(async (peca) => {
    const indices = unidadesSemFoto(peca.channel_type, peca.adapted_content);
    const pedido = await deps.pedirFotos(peca.id, indices, indices.length === 0).catch(falhaDoPedido);
    if (!pedido.ok) console.warn(`[saga] fotos da peça ${peca.id}:`, pedido.mensagem);
  }));

  await Promise.all(restantes.filter((p) => Boolean(p.reference_model_id)).map(async (peca) => {
    const pedido = await deps.pedirCamadas(peca.id).catch(falhaDoPedido);
    if (!pedido.ok) console.warn(`[saga] camadas da peça ${peca.id}:`, pedido.mensagem);
  }));
  return { comoImagem: [...comoImagem] };
}

/** As artes das peças deste job, pelos caminhos internos de verdade (artesDasPecas). */
async function artesDoJob(ctx: SagaCtx): Promise<void> {
  if ((ctx.timings as { sample?: unknown }).sample) return;
  const { data } = await ctx.supabase.from('content_pieces')
    .select('id, channel_type, adapted_content, reference_model_id').eq('job_id', ctx.job.id);
  const pecas = ((data ?? []) as PecaDaArte[]).map((p) => ({
    ...p,
    adapted_content: p.adapted_content && typeof p.adapted_content === 'object' ? p.adapted_content : {},
  }));
  const service = ctx.supabase as never;
  await artesDasPecas(pecas, false, {
    modeloDeImagem: () => resolveProvider('image'),
    pedirInteiro: (id) => pedirSlidesInteiros(service, id, ctx.job.created_by),
    pedirFotos: (id, indices, fundo) => pedirFotos(service, id, indices, fetch, fundo),
    pedirCamadas: (id) => pedirCamadas(service, id),
    registrarNaoComecou: async (id, codigo) => {
      const registro: NaoComecou = { motivo: codigo, em: new Date().toISOString() };
      const { error } = await ctx.supabase.rpc('merge_piece_adapted_content', {
        _piece_id: id,
        _patch: { inteiro_nao_comecou: registro },
      });
      if (error) throw new Error(error.message);
    },
  });
}

async function runAdapting(ctx: SagaCtx): Promise<void> {
  await checkpoint(ctx, 'adapting', 'adapting');
  const timer = startStage();

  const core = ctx.core;
  if (!core || !ctx.linter || !ctx.grounding || !ctx.judge) {
    throw new SagaError('Estado interno inconsistente: adapting sem peça auditada.');
  }

  const targets = targetChannels(ctx);
  const audit: Audit = { linter: ctx.linter, grounding: ctx.grounding, judge: ctx.judge };


  // Layout editorial (padrão da casa): carrossel, stories e post ganham manchete,
  // parágrafos e apoio visual — uma chamada por formato presente nos canais.
  // Falhou, reprovou no linter ou sobrou [VERIFICAR] → adapter de sempre.
  const editorialParams = {
    core,
    blocks: ctx.blocks,
    guardrails: ctx.regras,
    seguirMarca: false,
  };
  // Modelo de referência (docs/modelos-de-referencia.md): o carrossel é escrito
  // bloco a bloco na planta do modelo. Não fechou → segue o editorial abaixo.
  const reference = targets.includes('instagram_carousel') ? await loadReference(ctx) : null;
  const escrito = reference
    ? await escreverNoModelo({
        ...editorialParams,
        visual: reference.visual,
        instrucoes: reference.instrucoes,
        // app neutro (F2): o modelo manda no visual; as cores e fontes da marca não entram
        useBrand: false,
        pedido: ctx.job.prompt,
      })
    : null;
  const referenceSlides = escrito?.slides ?? null;
  // re-execução do adapting: vale o resultado de agora, não o da execução anterior
  if (reference) {
    ctx.referenceFalha = escrito?.falha
      ? { id: reference.id, name: reference.name, caso: escrito.falha, motivo: MOTIVO_DA_FALHA[escrito.falha] }
      : undefined;
  }
  const referenceFalha = targets.includes('instagram_carousel') && !referenceSlides ? ctx.referenceFalha : undefined;
  if (referenceFalha) {
    console.warn(`[saga] job ${ctx.job.id}: modelo "${referenceFalha.name}" não aplicado (${referenceFalha.motivo}); a peça sai no layout da casa`);
  }
  // App neutro: layout editorial sempre (o brand_kit não é lido).
  const wantsEditorial =
    targets.includes('instagram_carousel') ||
    targets.includes('instagram_stories') ||
    targets.includes('instagram_post');
  const [editorialSlides, editorialFrames, editorialCard] = wantsEditorial
    ? await Promise.all([
        targets.includes('instagram_carousel') && !referenceSlides
          ? editorialPiece({ ...editorialParams, format: 'carousel' })
          : null,
        targets.includes('instagram_stories') ? editorialPiece({ ...editorialParams, format: 'stories' }) : null,
        targets.includes('instagram_post') ? editorialPiece({ ...editorialParams, format: 'post' }) : null,
      ])
    : [null, null, null];

  // "Para qual conta?" (F2): o @ e o nome do slide vêm da conta escolhida; sem conta, sem @
  const conta = contaDoJob(ctx.timings);
  const adaptedFor = (type: ChannelType) => {
    const comConta = adaptedSemConta(type);
    return conta ? { ...comConta, conta } : comConta;
  };
  const adaptedSemConta = (type: ChannelType) => {
    const adapted = getAdapter(type).structure(core, channelConfig(ctx, type));
    if (adapted.channel_type === 'instagram_carousel' && referenceSlides && reference) {
      return { ...adapted, slides: referenceSlides, reference_model: { id: reference.id, name: reference.name } };
    }
    // modelo pedido e não aplicado: a peça leva o motivo, no editorial ou no adapter de sempre
    if (adapted.channel_type === 'instagram_carousel' && referenceFalha) {
      return { ...adapted, ...(editorialSlides ? { slides: editorialSlides } : {}), reference_model_falhou: referenceFalha };
    }
    if (adapted.channel_type === 'instagram_carousel' && editorialSlides) {
      return { ...adapted, slides: editorialSlides };
    }
    if (adapted.channel_type === 'instagram_stories' && editorialFrames) {
      return { ...adapted, frames: editorialFrames };
    }
    if (adapted.channel_type === 'instagram_post' && editorialCard) {
      return { ...adapted, card: editorialCard };
    }
    return adapted;
  };

  const rows = targets.map((type) => ({
    job_id: ctx.job.id,
    channel_type: type,
    core_content: core,
    adapted_content: adaptedFor(type),
    audit,
    status: 'draft',
    // App neutro: a peça não usou marca (as colunas de proveniência ficam vazias).
    persona_version: null,
    strategy_version: null,
    guardrails_version: null,
    brand_kit_version: null,
    engine_version: ENGINE_VERSION,
    context_ids: ctx.job.context_ids,
    // só a peça que de fato saiu na planta carrega o modelo
    ...(type === 'instagram_carousel' && referenceSlides && reference
      ? { reference_model_id: reference.id, reference_brand_colors: false }
      : {}),
  }));

  // Idempotência: re-execução do adapting nunca duplica peças. Apaga e grava
  // só depois de confirmar que esta execução ainda é a dona (um processo
  // atrasado não apaga nem duplica as peças de quem retomou).
  await confirmarDono(ctx);
  const { error: deleteError } = await ctx.supabase
    .from('content_pieces')
    .delete()
    .eq('job_id', ctx.job.id);
  if (deleteError) {
    throw new Error(`Falha ao limpar content_pieces do job: ${deleteError.message}`);
  }
  const { error: insertError } = await ctx.supabase.from('content_pieces').insert(rows);
  if (insertError) {
    throw new Error(`Falha ao inserir content_pieces: ${insertError.message}`);
  }

  recordStage(ctx.timings, 'adapting', timer);
  await checkpoint(ctx, 'awaiting_review');
  await fecharExecucaoAutomatica(ctx.supabase, ctx.job.id, true);
  // slides como imagem (peça de modelo com o modelo de imagem capaz), senão fotos e camadas
  await artesDoJob(ctx);
}
