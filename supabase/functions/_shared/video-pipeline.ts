// _shared/video-pipeline.ts — o orquestrador reentrante do pipeline de vídeo.
// Spec: docs/11-video-replicate.md §3.
//
// Princípio único deste módulo: NENHUMA invocação espera vídeo renderizar. O
// motor olha o estado persistido, decide o PRÓXIMO artefato que falta e cria
// exatamente UMA predição para ele. Quem chama são três gatilhos diferentes —
// o comando do usuário, o webhook do Replicate e o reconciliador do cron — e
// todos passam pela mesma função. Por isso tudo aqui é idempotente: o claim é
// um índice único parcial no banco (23505 = outro gatilho chegou primeiro, no-op).
//
// Ordem dos artefatos por cena (docs/11 §3.2):
//   TTS → keyframe → [PORTÃO HUMANO] → vídeo → (b-roll: mux do VO) → ready
// Áudio vem primeiro porque a duração real dele é a duração-verdade da cena.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import {
  ReplicateError,
  cancelPrediction,
  createOfficialPrediction,
  createVersionedPrediction,
  estimateMp3DurationSeconds,
  firstOutputUrl,
  streamToBucket,
  type Prediction,
} from './replicate.ts';
import {
  CatalogError,
  billableDuration,
  estimateCostUsd,
  missingRequiredInputs,
  renderInputTemplate,
  resolveDuration,
  resolveFallback,
  resolveModel,
  splitModelId,
  type TemplateVars,
  type VideoCapability,
  type VideoModelEntry,
  fitResolution,
} from './video-catalog.ts';

export const BUCKET = 'renders';
/** O avatar é ativo da MARCA, não render de uma peça — vive com o brand kit e
 *  sobrevive a qualquer peça apagada. */
export const AVATAR_BUCKET = 'brand-assets';
/** Validade das signed URLs entregues ao provider: sobrevive a fila + retries. */
const INPUT_URL_TTL_S = 86_400;
const MAX_ATTEMPTS = 2;
const DEFAULT_MAX_DOWNLOAD_MB = 200;

export type PredictionKind =
  | 'tts'
  | 'keyframe'
  | 'avatar_identity'
  | 'scene_video'
  | 'normalize'
  | 'concat'
  | 'audio_merge';

export interface SceneRow {
  id: string;
  project_id: string;
  scene_index: number;
  type: 'avatar' | 'broll';
  narration: string;
  narration_hash: string | null;
  visual_prompt: string;
  duration_target_s: number;
  audio_duration_s: number | null;
  status: string;
  keyframe_path: string | null;
  audio_path: string | null;
  video_path: string | null;
  final_path: string | null;
  model_overrides: Record<string, string> | null;
  cost_usd: number;
  // Decupagem (migration 0028): o plano dentro do bloco de fala.
  beat_index: number;
  shot_index: number;
  shot_function: string | null;
  shot_size: string | null;
  shot_angle: string | null;
  shot_lens: string | null;
  shot_movement: string | null;
}

export interface ProjectRow {
  id: string;
  piece_id: string;
  status: string;
  avatar_id: string | null;
  resolution: string;
  style_bible: string | null;
  settings: Record<string, unknown> | null;
  final_video_path: string | null;
}

export interface PredictionRow {
  id: string;
  project_id: string | null;
  scene_id: string | null;
  avatar_id: string | null;
  kind: PredictionKind;
  model_id: string;
  provider_prediction_id: string | null;
  input: Record<string, unknown> | null;
  input_fingerprint: string | null;
  status: string;
  output_path: string | null;
  attempt: number;
  cost_estimated_usd: number | null;
  error_code?: string | null;
  created_at?: string;
  submitted_at?: string | null;
}

const ACTIVE_STATUSES = ['queued', 'submitted', 'processing', 'downloading'];

// ── Regras puras (testadas em video-pipeline_test.ts) ────────────────────────

/**
 * Estados de onde uma predição ainda pode ser CONCLUÍDA. `downloading` fica de
 * fora de propósito: é o estado de quem já ganhou a conclusão. `queued` entra
 * porque o webhook pode adotar uma predição órfã pelo ?pid= antes de o dispatch
 * gravar `submitted`.
 */
export const CLAIMABLE_STATUSES = ['queued', 'submitted', 'processing'] as const;

/**
 * Para onde a conclusão leva a linha, ou null quando não há o que concluir
 * (linha já concluída por outro gatilho, ou o provider ainda não terminou).
 * O UPDATE condicional com este alvo é a reserva: só um gatilho recebe a linha
 * de volta, e só ele baixa o arquivo e soma o custo.
 */
export function settleClaimStatus(
  rowStatus: string,
  providerStatus: string,
): 'downloading' | 'failed' | null {
  if (!(CLAIMABLE_STATUSES as readonly string[]).includes(rowStatus)) return null;
  if (providerStatus === 'succeeded') return 'downloading';
  if (['failed', 'canceled', 'aborted'].includes(providerStatus)) return 'failed';
  return null;
}

/** Número da próxima tentativa de uma etapa, dadas as falhas que já contam. */
export function nextAttemptNumber(priorFailures: number): number {
  const n = Number.isFinite(priorFailures) ? Math.max(0, Math.floor(priorFailures)) : 0;
  return n + 1;
}

export type FailureDecision = 'retry' | 'fallback' | 'fail';

/**
 * docs/11 §3.6: 2 tentativas no primário, depois 1 no fallback, depois a cena
 * falha. Moderação é terminal. A tentativa conta por (cena, etapa), então a 3ª
 * é sempre a do fallback e não há laço de cobrança.
 */
export function decideAfterFailure(input: {
  moderation: boolean;
  attempt: number;
  hasFallback: boolean;
  /** 'aborted' (prazo estourado antes de rodar, sem cobrança): não gasta tentativa. */
  aborted?: boolean;
  /** Quantos 'aborted' esta etapa já teve, contando este. */
  abortedCount?: number;
}): FailureDecision {
  if (input.moderation) return 'fail';
  if (input.aborted) return (input.abortedCount ?? 1) < MAX_ABORTED ? 'retry' : 'fail';
  if (input.attempt < MAX_ATTEMPTS) return 'retry';
  if (input.attempt === MAX_ATTEMPTS && input.hasFallback) return 'fallback';
  return 'fail';
}

/** Teto de 'aborted' por etapa: não cobra, mas também não pode girar para sempre. */
export const MAX_ABORTED = 3;

/** Download do arquivo pronto: até 3 tentativas enquanto a URL do Replicate vale (~1 h). */
export const MAX_DOWNLOAD_TRIES = 3;
export const DOWNLOAD_RETRY_WINDOW_MS = 50 * 60 * 1000;
/** `downloading` parado há mais que isto é worker que morreu no meio do download. */
export const STUCK_DOWNLOAD_MS = 10 * 60 * 1000;

/** Tentativas de download já falhadas, gravadas no error_code como `download_retry:N`. */
export function downloadTriesSoFar(errorCode: string | null | undefined): number {
  const m = /^download_retry:(\d+)$/.exec(errorCode ?? '');
  return m ? Number(m[1]) : 0;
}

/**
 * Depois de um download que falhou: tenta de novo no próximo ciclo do
 * reconciliador (o arquivo pago ainda está no Replicate) ou desiste e falha a cena.
 */
export function shouldRetryDownload(input: { triesSoFar: number; ageMs: number }): boolean {
  return input.triesSoFar + 1 < MAX_DOWNLOAD_TRIES && input.ageMs < DOWNLOAD_RETRY_WINDOW_MS;
}

export type ResumePhase = 'generating_audio' | 'generating_scenes' | 'assembling';

/**
 * Fase para onde um projeto pausado volta. A pausa não guarda a fase anterior,
 * então ela sai da etapa que o Replicate recusou e do que as cenas já têm:
 * vídeo de cena só existe depois de "Aprovar e gerar cenas".
 */
export function resumePhase(input: {
  pausedKind: string | null;
  scenes: Array<{ status: string; video_path: string | null }>;
}): ResumePhase {
  if (input.pausedKind === 'normalize' || input.pausedKind === 'concat') return 'assembling';
  if (input.pausedKind === 'scene_video' || input.pausedKind === 'audio_merge') {
    return 'generating_scenes';
  }
  const videoStage = input.scenes.some(
    (s) => s.status === 'generating_video' || s.status === 'ready' || Boolean(s.video_path),
  );
  return videoStage ? 'generating_scenes' : 'generating_audio';
}

/** Cenas que o "Retomar" volta a empurrar (as que pararam no meio do caminho). */
export const RESUMABLE_SCENE_STATUSES = [
  'planned',
  'generating_audio',
  'generating_keyframe',
  'keyframe_ready',
  'generating_video',
];

/** Mensagem de cena para a pessoa: nunca o texto cru do provedor. */
export function sceneFailureMessage(
  kind: 'moderation' | 'exhausted' | 'no_output' | 'download' | 'timeout',
): string {
  switch (kind) {
    case 'timeout':
      return 'A geração desta cena passou do tempo no Replicate. Clique em Tentar de novo.';
    case 'moderation':
      return 'O modelo recusou esta cena pela moderação de conteúdo. Ajuste a narração ou a descrição da cena e clique em Tentar de novo.';
    case 'no_output':
      return 'O modelo terminou sem devolver o arquivo desta cena. Clique em Tentar de novo.';
    case 'download':
      return 'A cena ficou pronta no Replicate, mas não deu para trazer o arquivo. Clique em Tentar de novo.';
    case 'exhausted':
    default:
      return 'A geração desta cena falhou mais de uma vez no Replicate. Clique em Tentar de novo; se repetir, ajuste a cena ou troque o modelo.';
  }
}

/** Erro com frase pronta para a pessoa (vai direto para a cena). */
export class SceneBlockedError extends Error {}

// ── Utilidades ───────────────────────────────────────────────────────────────

export async function getReplicateToken(service: SupabaseClient): Promise<string | null> {
  const { data, error } = await service.rpc('get_vault_secret', { _name: 'REPLICATE_API_TOKEN' });
  if (error) return null;
  const value = data as string | null;
  return value && value.length > 0 ? value : null;
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Congela narração + prompt no momento do submit: é o que detecta edição concorrente. */
export function sceneFingerprint(scene: SceneRow): Promise<string> {
  return sha256(`${scene.narration}\u0000${scene.visual_prompt}\u0000${scene.type}`);
}

function webhookUrl(predictionId: string): string {
  const base = Deno.env.get('SUPABASE_URL') ?? '';
  // O ?pid= é o que permite ADOTAR uma predição órfã: se o worker morrer entre o
  // POST no Replicate e o UPDATE do provider_prediction_id, o webhook ainda
  // encontra a linha — sem isso, pagaríamos duas vezes pelo mesmo vídeo.
  return `${base}/functions/v1/replicate-webhook?pid=${predictionId}`;
}

async function signedUrl(
  service: SupabaseClient,
  path: string,
  bucket: string = BUCKET,
): Promise<string> {
  const { data, error } = await service.storage.from(bucket).createSignedUrl(path, INPUT_URL_TTL_S);
  if (error || !data?.signedUrl) {
    throw new Error(`Falha ao assinar ${path}: ${error?.message ?? 'sem URL'}`);
  }
  return data.signedUrl;
}

async function settingJson<T>(service: SupabaseClient, key: string, fallback: T): Promise<T> {
  const { data } = await service.from('app_settings').select('value').eq('key', key).maybeSingle();
  const value = (data as { value?: unknown } | null)?.value;
  return value && typeof value === 'object' ? ({ ...fallback, ...value } as T) : fallback;
}

async function maxDownloadBytes(service: SupabaseClient): Promise<number> {
  const budget = await settingJson(service, 'video_budget', {
    max_download_mb: DEFAULT_MAX_DOWNLOAD_MB,
  });
  return (budget.max_download_mb ?? DEFAULT_MAX_DOWNLOAD_MB) * 1_048_576;
}

// ── Criação de predição (claim → submit → grava id) ──────────────────────────

interface DispatchArgs {
  service: SupabaseClient;
  token: string;
  capability: VideoCapability;
  kind: PredictionKind;
  projectId?: string | null;
  sceneId?: string | null;
  avatarId?: string | null;
  vars: TemplateVars;
  /** Paths do bucket (não URLs) — o que fica gravado em `input` para auditoria. */
  inputPaths: Record<string, unknown>;
  fingerprint?: string | null;
  costBasis: { duration_s?: number; images?: number; chars?: number; resolution?: string };
  override?: string | null;
  fallbackOf?: string | null;
  attempt?: number;
  entry?: VideoModelEntry;
}

/**
 * Cria UMA predição para o alvo. O INSERT é o claim: o índice único parcial
 * garante um job ativo por (alvo, kind) — dois cliques não pagam duas vezes.
 */
export async function dispatchPrediction(args: DispatchArgs): Promise<string | null> {
  const { service, token } = args;
  const entry = args.entry ?? (await resolveModel(service, args.capability, args.override));

  const cost = estimateCostUsd(entry, args.costBasis);
  // Sem isso toda predição nascia attempt=1 e a falha determinística do modelo
  // era repaga a cada webhook, sem nunca chegar ao fallback.
  const attempt = args.attempt ?? nextAttemptNumber(await priorFailures(service, args));

  const { data: claimed, error: claimError } = await service
    .from('video_predictions')
    .insert({
      project_id: args.projectId ?? null,
      scene_id: args.sceneId ?? null,
      avatar_id: args.avatarId ?? null,
      kind: args.kind,
      model_id: entry.model_id,
      input: args.inputPaths,
      input_fingerprint: args.fingerprint ?? null,
      status: 'queued',
      cost_estimated_usd: Number(cost.toFixed(4)),
      fallback_of: args.fallbackOf ?? null,
      attempt,
    })
    .select('id')
    .single();

  if (claimError) {
    // 23505 = já existe job ativo para este alvo+etapa. Não é erro: é o
    // single-flight funcionando (outro gatilho chegou primeiro).
    if ((claimError as { code?: string }).code === '23505') return null;
    throw new Error(`Falha ao registrar a predição: ${claimError.message}`);
  }

  const predictionId = (claimed as { id: string }).id;
  const input = renderInputTemplate(entry.input_template, args.vars);
  const missing = missingRequiredInputs(entry, input);
  if (missing.length > 0) {
    await failLocally(
      service,
      predictionId,
      args,
      'input',
      `Faltou preencher ${missing.join(', ')} para o modelo ${entry.model_id}.`,
    );
    return predictionId;
  }

  try {
    const opts = {
      input,
      webhookUrl: webhookUrl(predictionId),
      webhookEvents: ['completed'] as const,
    };
    const prediction =
      entry.kind === 'official'
        ? await createOfficialPrediction(
            token,
            splitModelId(entry.model_id).owner,
            splitModelId(entry.model_id).name,
            { ...opts, webhookEvents: ['completed'] },
          )
        : await createVersionedPrediction(token, entry.version_hash as string, {
            ...opts,
            webhookEvents: ['completed'],
          });

    await service
      .from('video_predictions')
      .update({
        provider_prediction_id: prediction.id,
        provider_version: prediction.version,
        status: prediction.status === 'succeeded' ? 'processing' : 'submitted',
        submitted_at: new Date().toISOString(),
      })
      .eq('id', predictionId)
      // Um webhook rápido pode ter adotado e concluído a linha antes daqui:
      // sem esta guarda o 'submitted' sobrescreveria o 'succeeded'.
      .eq('status', 'queued');

    // Prefer:wait pode ter resolvido na hora (utilitários CPU / TTS curto).
    if (prediction.status === 'succeeded' || prediction.status === 'failed') {
      await settlePrediction(service, token, prediction);
    }
    return predictionId;
  } catch (err) {
    const code = err instanceof ReplicateError ? err.code : 'unknown';
    const message = err instanceof Error ? err.message : String(err);
    if (code === 'auth' && args.projectId) {
      // Classe auth pausa o projeto e NÃO marca a cena: nada de errado com ela.
      await service
        .from('video_predictions')
        .update({ status: 'failed', error_code: code, error: message })
        .eq('id', predictionId);
      await pauseProject(service, args.projectId, message);
      return predictionId;
    }
    await failLocally(service, predictionId, args, code, message);
    return predictionId;
  }
}

/**
 * Falha que acontece ANTES de o provider aceitar a predição (input inválido,
 * erro de rede na criação). Precisa marcar a CENA também: sem isso ela fica
 * presa num estado transitório ('generating_keyframe') que nenhum gatilho
 * reabre — o usuário vê um spinner eterno e nem o "tentar de novo" aparece.
 */
async function failLocally(
  service: SupabaseClient,
  predictionId: string,
  args: DispatchArgs,
  code: string,
  message: string,
): Promise<void> {
  await service
    .from('video_predictions')
    .update({ status: 'failed', error_code: code, error: message })
    .eq('id', predictionId);

  if (args.sceneId) {
    await service
      .from('video_scenes')
      .update({ status: 'failed', error: message })
      .eq('id', args.sceneId)
      .neq('status', 'cancelled');
  }
  if (args.projectId) await recomputeProjectStatus(service, args.projectId);
}

/**
 * Falhas que já contam para esta etapa: mesma cena (ou mesmo projeto, nas
 * etapas sem cena) e mesmo kind, sem as recusas de acesso/crédito (`auth` pausa
 * sem queimar tentativa) e sem as que uma ação humana já zerou (`superseded_at`).
 */
async function priorFailures(service: SupabaseClient, args: DispatchArgs): Promise<number> {
  if (!args.sceneId && !args.projectId) return 0;
  let query = service
    .from('video_predictions')
    .select('id', { count: 'exact', head: true })
    .eq('kind', args.kind)
    .eq('status', 'failed')
    .is('superseded_at', null)
    // 'auth' pausa e 'aborted' não cobra: nenhum dos dois gasta tentativa.
    .or('error_code.is.null,error_code.not.in.(auth,aborted)');
  query = args.sceneId
    ? query.eq('scene_id', args.sceneId)
    : query.eq('project_id', args.projectId as string).is('scene_id', null);
  const { count, error } = await query;
  if (error) throw new Error(`Falha ao contar as tentativas anteriores: ${error.message}`);
  return count ?? 0;
}

/**
 * A pessoa pediu de novo ("Tentar de novo", gerar, aprovar, montar): as falhas
 * antigas deixam de contar como tentativa. Marca, nunca apaga — a linha é o
 * registro do que já foi pago.
 */
export async function forgetFailedAttempts(
  service: SupabaseClient,
  target: { sceneId: string } | { projectId: string },
): Promise<void> {
  const query = service
    .from('video_predictions')
    .update({ superseded_at: new Date().toISOString() })
    .eq('status', 'failed')
    .is('superseded_at', null);
  const { error } =
    'sceneId' in target
      ? await query.eq('scene_id', target.sceneId)
      : await query.eq('project_id', target.projectId);
  if (error) console.error('[video-pipeline] forgetFailedAttempts:', error.message);
}

async function pauseProject(service: SupabaseClient, projectId: string, message: string) {
  // Key revogada/sem crédito não é "cena com prompt ruim": pausa o projeto
  // inteiro, sem queimar tentativa nem fallback de nenhuma cena.
  await service
    .from('video_projects')
    .update({ status: 'paused', error_code: 'replicate_auth', error: message })
    .eq('id', projectId)
    .not('status', 'in', '(ready,cancelled,failed)');
}

// ── Avanço da cena ───────────────────────────────────────────────────────────

async function loadScene(service: SupabaseClient, sceneId: string): Promise<SceneRow | null> {
  const { data } = await service
    .from('video_scenes')
    .select('*')
    .eq('id', sceneId)
    .maybeSingle<SceneRow>();
  return data ?? null;
}

async function loadProject(service: SupabaseClient, projectId: string): Promise<ProjectRow | null> {
  const { data } = await service
    .from('video_projects')
    .select('*')
    .eq('id', projectId)
    .maybeSingle<ProjectRow>();
  return data ?? null;
}

async function hasActivePrediction(
  service: SupabaseClient,
  column: 'scene_id' | 'project_id',
  id: string,
): Promise<boolean> {
  const { count } = await service
    .from('video_predictions')
    .select('id', { count: 'exact', head: true })
    .eq(column, id)
    .in('status', ACTIVE_STATUSES);
  return (count ?? 0) > 0;
}

/**
 * Decide e dispara o próximo artefato que falta na cena. Chamado pelo comando
 * do usuário, pelo webhook e pelo reconciliador — sempre com o mesmo efeito.
 */
export async function advanceScene(
  service: SupabaseClient,
  token: string,
  sceneId: string,
): Promise<void> {
  // Erro dentro de uma cena para SÓ essa cena, com a frase na tela. Antes ele
  // subia até o background() do generate-video, que só registrava no log: o
  // projeto ficava parado sem aviso e as outras cenas do laço nem saíam.
  try {
    await advanceSceneStep(service, token, sceneId);
  } catch (err) {
    console.error(
      `[video-pipeline] cena ${sceneId} parou:`,
      err instanceof Error ? err.message : err,
    );
    await failSceneOnError(service, sceneId, err);
  }
}

/** Frase da cena para um erro inesperado: a nossa, quando já é para a pessoa. */
export function sceneErrorMessage(err: unknown): string {
  if (err instanceof SceneBlockedError) return err.message;
  if (err instanceof CatalogError) {
    return 'O modelo desta etapa não está disponível agora. Escolha outro modelo ou peça ao administrador para conferir os modelos em Ajustes › Integrações.';
  }
  return 'Não deu para preparar esta cena. Clique em Tentar de novo; o que já ficou pronto não é pago outra vez.';
}

async function failSceneOnError(
  service: SupabaseClient,
  sceneId: string,
  err: unknown,
): Promise<void> {
  try {
    const { data } = await service
      .from('video_scenes')
      .update({ status: 'failed', error: sceneErrorMessage(err) })
      .eq('id', sceneId)
      .not('status', 'in', '(ready,cancelled,stale)')
      .select('project_id')
      .maybeSingle<{ project_id: string }>();
    if (data?.project_id) await recomputeProjectStatus(service, data.project_id);
  } catch (inner) {
    console.error(
      `[video-pipeline] não deu para marcar a cena ${sceneId} como falha:`,
      inner instanceof Error ? inner.message : inner,
    );
  }
}

async function advanceSceneStep(
  service: SupabaseClient,
  token: string,
  sceneId: string,
): Promise<void> {
  const scene = await loadScene(service, sceneId);
  if (!scene) return;
  if (['ready', 'failed', 'cancelled', 'stale'].includes(scene.status)) return;
  if (await hasActivePrediction(service, 'scene_id', scene.id)) return;

  const project = await loadProject(service, scene.project_id);
  if (!project) return;
  if (['paused', 'cancelled', 'failed'].includes(project.status)) return;

  const defaults = await settingJson(service, 'video_defaults', {
    voice_id: 'Portuguese_CalmLeader',
    language_boost: 'Portuguese',
    tts_bitrate: 128000,
  });
  const voice = await resolveVoice(service, project, defaults);

  // 1. Áudio — sempre primeiro: a duração real dele comanda a cena.
  if (!scene.audio_path) {
    await service
      .from('video_scenes')
      .update({ status: 'generating_audio' })
      .eq('id', scene.id)
      .neq('status', 'cancelled');
    await dispatchPrediction({
      service,
      token,
      capability: 'tts',
      kind: 'tts',
      projectId: project.id,
      sceneId: scene.id,
      vars: {
        text: scene.narration,
        voice_id: voice.voice_id,
        language_boost: voice.language_boost,
        bitrate: voice.bitrate,
      },
      // O bitrate fica gravado porque é ele que converte bytes em segundos
      // quando o mp3 volta (§3.3) — não pode depender de um default implícito.
      inputPaths: {
        narration_chars: scene.narration.length,
        voice_id: voice.voice_id,
        bitrate: voice.bitrate,
      },
      fingerprint: await sceneFingerprint(scene),
      costBasis: { chars: scene.narration.length },
      override: scene.model_overrides?.tts,
    });
    return;
  }

  // 2. Keyframe — a imagem que carrega a identidade visual (e o avatar).
  if (!scene.keyframe_path) {
    const references = await avatarReferenceUrls(service, project.avatar_id);
    // Continuidade entre planos: o keyframe do plano anterior entra como
    // referência adicional. Sem a instrução explícita de herdar SÓ luz/paleta, o
    // modelo reproduz o enquadramento anterior — e mata a decupagem que
    // acabamos de criar.
    const previous = await previousKeyframeUrl(service, scene);
    const chained = previous ? [...(references ?? []), previous] : references;

    await service
      .from('video_scenes')
      .update({ status: 'generating_keyframe' })
      .eq('id', scene.id)
      .neq('status', 'cancelled');
    await dispatchPrediction({
      service,
      token,
      capability: 'keyframe',
      kind: 'keyframe',
      projectId: project.id,
      sceneId: scene.id,
      vars: {
        prompt: buildKeyframePrompt(scene, project, Boolean(previous)),
        ...(chained && chained.length > 0 ? { reference_urls: chained } : {}),
      },
      inputPaths: { visual_prompt: scene.visual_prompt, avatar_id: project.avatar_id },
      fingerprint: await sceneFingerprint(scene),
      costBasis: { images: 1 },
      override: scene.model_overrides?.keyframe,
    });
    return;
  }

  // ── PORTÃO HUMANO: keyframe pronto e vídeo ainda não liberado ──────────────
  // Keyframes custam centavos, vídeo custa dólares. Só `approve_keyframes`
  // move o projeto para 'generating_scenes'.
  if (project.status !== 'generating_scenes' && project.status !== 'assembling') {
    await service
      .from('video_scenes')
      .update({ status: 'keyframe_ready' })
      .eq('id', scene.id)
      .in('status', ['generating_keyframe', 'planned', 'generating_audio']);
    await recomputeProjectStatus(service, project.id);
    return;
  }

  // 3. Vídeo da cena.
  const audioSeconds = scene.audio_duration_s ?? scene.duration_target_s;

  if (!scene.video_path) {
    const capability: VideoCapability = scene.type === 'avatar' ? 'talking_avatar' : 'scene_i2v';
    const entry = await resolveModel(service, capability, scene.model_overrides?.scene_video);
    const duration = resolveDuration(entry.limits, audioSeconds);
    // Modelo que tira a duração do áudio tem teto (Fabric 60 s; OmniHuman 15 s,
    // depois disso a qualidade cai): passou, para com a explicação em vez de
    // pagar um vídeo ruim ou tomar erro do provedor.
    const maxS = entry.limits.max_duration_s;
    if (entry.limits.duration_from === 'audio' && maxS && audioSeconds && audioSeconds > maxS + 0.5) {
      throw new SceneBlockedError(
        `A fala desta cena tem ${Math.round(audioSeconds)} s e o modelo ${entry.model_id} aceita até ${maxS} s. Encurte a narração da cena ou divida em duas.`,
      );
    }

    await service
      .from('video_scenes')
      .update({ status: 'generating_video' })
      .eq('id', scene.id)
      .neq('status', 'cancelled');

    await dispatchPrediction({
      service,
      token,
      capability,
      kind: 'scene_video',
      projectId: project.id,
      sceneId: scene.id,
      entry,
      vars: {
        prompt: buildMotionPrompt(scene),
        negative_prompt: 'texto na tela, legenda, marca d’água, logotipo, distorção',
        keyframe_url: await signedUrl(service, scene.keyframe_path),
        audio_url: scene.type === 'avatar' ? await signedUrl(service, scene.audio_path) : undefined,
        duration_int: duration ?? undefined,
        // Fabric só faz 480p/720p; p-video-avatar 720p/1080p: manda a que o modelo aceita
        resolution: fitResolution(entry.limits, project.resolution),
      },
      inputPaths: {
        keyframe_path: scene.keyframe_path,
        audio_path: scene.type === 'avatar' ? scene.audio_path : null,
        duration: duration,
      },
      fingerprint: await sceneFingerprint(scene),
      // a mesma resolução da estimativa: sem ela o custo gravado saía pelo preço de 1080p
      costBasis: {
        duration_s: billableDuration(entry.limits, audioSeconds),
        resolution: fitResolution(entry.limits, project.resolution),
      },
    });
    return;
  }

  // 4. B-roll: deitar a narração sobre o clipe mudo. Cena de avatar já sai falada.
  if (scene.type === 'broll' && !scene.final_path) {
    await dispatchPrediction({
      service,
      token,
      capability: 'util_audio_merge',
      kind: 'audio_merge',
      projectId: project.id,
      sceneId: scene.id,
      vars: {
        video_url: await signedUrl(service, scene.video_path),
        audio_url: await signedUrl(service, scene.audio_path),
      },
      inputPaths: { video_path: scene.video_path, audio_path: scene.audio_path },
      fingerprint: await sceneFingerprint(scene),
      costBasis: {},
      override: scene.model_overrides?.audio_merge,
    });
    return;
  }

  // 5. Nada falta: a cena está pronta.
  const finalPath = scene.final_path ?? scene.video_path;
  await service
    .from('video_scenes')
    .update({ status: 'ready', final_path: finalPath, error: null })
    .eq('id', scene.id)
    .neq('status', 'cancelled');
  await recomputeProjectStatus(service, project.id);
}

async function resolveVoice(
  service: SupabaseClient,
  project: ProjectRow,
  defaults: { voice_id: string; language_boost: string; tts_bitrate: number },
): Promise<{ voice_id: string; language_boost: string; bitrate: number }> {
  let voice: Record<string, unknown> = {};
  if (project.avatar_id) {
    const { data } = await service
      .from('brand_avatars')
      .select('voice')
      .eq('id', project.avatar_id)
      .maybeSingle();
    voice = ((data as { voice?: Record<string, unknown> } | null)?.voice ?? {}) as Record<
      string,
      unknown
    >;
  }
  return {
    voice_id: (voice.voice_id as string) ?? defaults.voice_id,
    language_boost: (voice.language_boost as string) ?? defaults.language_boost,
    bitrate: defaults.tts_bitrate ?? 128000,
  };
}

async function avatarReferenceUrls(
  service: SupabaseClient,
  avatarId: string | null,
): Promise<string[] | undefined> {
  if (!avatarId) return undefined;
  const { data } = await service
    .from('brand_avatars')
    .select('reference_image_path, identity_pack_paths')
    .eq('id', avatarId)
    .maybeSingle();
  const row = data as {
    reference_image_path?: string | null;
    identity_pack_paths?: string[] | null;
  } | null;
  if (!row) return undefined;
  // Apresentador cadastrado só com fotos (sem retrato gerado) não tem
  // reference_image_path: a primeira foto do pack faz o papel de retrato.
  const pack = (row.identity_pack_paths ?? []).filter(
    (p): p is string => typeof p === 'string' && p.length > 0,
  );
  const reference = row.reference_image_path || pack[0];
  const paths = [...new Set([reference, ...pack].filter((p): p is string => Boolean(p)))];
  if (paths.length === 0) return undefined;
  // O identity pack é o que faz o MESMO avatar aparecer em N cenas.
  return await Promise.all(paths.slice(0, 6).map((path) => signedUrl(service, path, AVATAR_BUCKET)));
}

/**
 * Prompt do keyframe: UMA fotografia, o primeiro instante da cena.
 *
 * A direção de cena descreve movimento no tempo ("a câmera se afasta e revela…").
 * Sem instrução em contrário, o modelo de imagem entrega isso como storyboard de
 * painéis empilhados — foi o que aconteceu no smoke, e é o mesmo gotcha já
 * registrado na geração de imagens do carrossel. O movimento pertence ao prompt
 * do vídeo (buildMotionPrompt), não a este.
 */
// Tradução do vocabulário de decupagem para a linguagem que o modelo de imagem
// realmente obedece. Número de lente sozinho ("85mm") o modelo trata como
// estilo, não como campo de visão — por isso cada termo vem SEMPRE colado à sua
// consequência visual, que é o que ele de fato executa.
const SIZE_PT: Record<string, string> = {
  DETALHE: 'plano de detalhe, o objeto preenchendo o quadro',
  CLOSE: 'close, do queixo ao topo da testa',
  MEIO_CLOSE: 'plano meio-close, do peito ao topo da cabeça',
  MEDIO: 'plano médio, da cintura para cima',
  AMPLO_VERTICAL: 'plano aberto vertical, com teto e chão visíveis',
};

const ANGLE_PT: Record<string, string> = {
  FRONTAL_OLHOS: 'câmera na linha dos olhos, sujeito de frente para a lente',
  TRES_QUARTOS_ESQ: 'câmera na linha dos olhos, sujeito virado três quartos para a câmera-esquerda',
  TRES_QUARTOS_DIR: 'câmera na linha dos olhos, sujeito virado três quartos para a câmera-direita',
  PERFIL: 'câmera na linha dos olhos, sujeito de perfil',
  CONTRA_PLONGEE_SUAVE: 'câmera pouco abaixo da linha dos olhos, apontada levemente para cima',
  PLONGEE_SUAVE: 'câmera pouco acima da linha dos olhos, apontada levemente para baixo',
  ZENITAL: 'câmera diretamente acima, apontada para baixo',
};

const LENS_PT: Record<string, string> = {
  AMPLA_28: 'lente 28mm — ambiente amplo, linhas convergentes, leve distorção nas bordas',
  NORMAL_40: 'lente 40mm — perspectiva documental, natural',
  RETRATO_50: 'lente 50mm — retrato natural, fundo levemente separado',
  TELE_85: 'lente 85mm — compressão do fundo, sem distorção facial, fundo cremoso desfocado',
  MACRO: 'lente macro — textura próxima, profundidade muito rasa',
};

const MOVEMENT_PT: Record<string, string> = {
  ESTATICO: 'câmera imóvel, sem qualquer movimento',
  PUSH_IN_LENTO: 'aproximação lenta e constante da câmera, cerca de cinco por cento',
  PARALAXE_LATERAL: 'deriva lateral lenta da câmera, revelando camadas de profundidade',
  ACOMPANHA_MAOS: 'a câmera acompanha discretamente o movimento das mãos já visíveis',
  HANDHELD_SUTIL: 'leve instabilidade de câmera na mão, discreta',
  RACK_FOCUS: 'o foco migra lentamente do fundo para o primeiro plano',
};

/**
 * Prompt do keyframe — UM instante congelado.
 *
 * Ordem das cláusulas testada com o modelo: escala e sujeito primeiro (ele pesa
 * o começo), depois estado congelado, posição de câmera, lente com consequência,
 * luz, ambiente, look block e por fim as negativas. Descrição de tempo aqui
 * produz colagem de painéis — já aconteceu duas vezes neste projeto.
 */
function buildKeyframePrompt(
  scene: SceneRow,
  project: ProjectRow,
  hasPreviousRef = false,
): string {
  const size = SIZE_PT[scene.shot_size ?? ''] ?? 'plano médio';
  const angle = ANGLE_PT[scene.shot_angle ?? ''] ?? 'câmera na linha dos olhos';
  const lens = LENS_PT[scene.shot_lens ?? ''] ?? LENS_PT.NORMAL_40;

  const parts = [
    `${size}. ${scene.visual_prompt.trim()}`,
    `${angle}. ${lens}.`,
  ];

  if (scene.type === 'avatar') {
    // O modelo de fala recebe só a imagem: tudo que faz o talking head render
    // bem precisa estar aqui. Rosto grande demais ou pequeno demais, boca aberta
    // ou sombra dura sobre os lábios desestabilizam a sincronia.
    parts.push(
      'Rosto ocupando entre 25% e 45% da altura do quadro, olhos na linha do terço ' +
        'superior, boca FECHADA e relaxada, olhar para a lente. Luz suave com direção ' +
        'clara no rosto, sem sombra dura sobre a boca. Fundo separado por profundidade, ' +
        'dois pontos mais escuro. Uma única pessoa no quadro, sem mãos perto do rosto, ' +
        'sem óculos, sem microfone.',
    );
  }

  const concept = (project.settings ?? {}).concept;
  if (typeof concept === 'string' && concept.trim()) {
    parts.push(`Conceito visual do vídeo (este plano o executa): ${concept.trim()}`);
  }
  if (project.style_bible) parts.push(`LOOK (idêntico em todos os planos): ${project.style_bible.trim()}`);

  if (hasPreviousRef) {
    parts.push(
      'A ÚLTIMA imagem de referência é o plano anterior deste mesmo vídeo: herde dela ' +
        'APENAS paleta, luz, figurino e locação. NÃO copie o enquadramento dela — o ' +
        'enquadramento é o descrito acima, e precisa ser visivelmente diferente.',
    );
  }

  parts.push(
    'Fotografia realista, vertical 9:16, ocupando a tela inteira. Um único fotograma, ' +
      'imagem única. PROIBIDO: colagem, grade, storyboard, múltiplos painéis, tela ' +
      'dividida, sequência de quadros, bordas internas, movimento, texto, legenda, ' +
      'logotipo, marca d’água.',
  );
  return parts.join('\n\n');
}

/**
 * Prompt do movimento (image-to-video).
 *
 * Uma frase: um movimento de câmera, uma ação mínima do sujeito, a velocidade e
 * o que permanece fixo. Pedir corte ou troca de cena aqui não funciona — nenhum
 * i2v obedece; o que sai é deformação do mesmo quadro. Troca de plano só existe
 * concatenando clipes, que é justamente o que a decupagem faz.
 */
function buildMotionPrompt(scene: SceneRow): string {
  const movement = MOVEMENT_PT[scene.shot_movement ?? ''] ?? MOVEMENT_PT.PUSH_IN_LENTO;
  return [
    `${movement}, em velocidade lenta e constante.`,
    'O sujeito apenas respira e pisca; nada mais se move além do que já está no quadro.',
    'Enquadramento, luz, figurino e fundo permanecem inalterados.',
    'Plano único contínuo: sem corte, sem transição, sem zoom brusco, sem novos objetos ' +
      'ou pessoas entrando, sem texto.',
  ].join(' ');
}

// ── Montagem do projeto ──────────────────────────────────────────────────────

export async function advanceProject(
  service: SupabaseClient,
  token: string,
  projectId: string,
): Promise<void> {
  const project = await loadProject(service, projectId);
  if (!project) return;
  if (project.status !== 'assembling') return;
  try {
    await advanceAssembly(service, token, projectId);
  } catch (err) {
    // Quem chama (webhook, reconciliador, generate-video) só registra no log e ninguém
    // revê `assembling`: sem isto o projeto ficava em "Montando o vídeo final" para
    // sempre. As cenas seguem prontas e pagas; a montagem recomeça de onde parou.
    console.error('[video-pipeline] montagem parou:', projectId, err instanceof Error ? err.message : err);
    await failAssembly(
      service,
      projectId,
      'A montagem do vídeo final parou antes de terminar. As cenas continuam prontas: clique em Montar vídeo final para tentar de novo.',
    );
  }
}

async function advanceAssembly(
  service: SupabaseClient,
  token: string,
  projectId: string,
): Promise<void> {
  if (await hasActivePrediction(service, 'project_id', projectId)) return;

  const { data: scenes } = await service
    .from('video_scenes')
    .select('id, scene_index, status, final_path, video_path')
    .eq('project_id', projectId)
    .order('scene_index')
    .returns<
      Array<{
        id: string;
        scene_index: number;
        status: string;
        final_path: string | null;
        video_path: string | null;
      }>
    >();

  const ordered = (scenes ?? []).filter((s) => s.status === 'ready');
  if (ordered.length === 0) {
    await service
      .from('video_projects')
      .update({ status: 'attention', error: 'Nenhuma cena pronta para montar.' })
      .eq('id', projectId);
    return;
  }

  // Normalize é INCONDICIONAL: codec/tamanho divergente entre modelos é a causa
  // nº 1 de concat quebrado. Só vale normalização feita pelo MODELO ATUAL do
  // catálogo: quando o normalizador é trocado (UPDATE em video_models), as
  // antigas deixam de contar e o pipeline refaz sozinho — sem isso o concat
  // misturava clipes de tamanhos diferentes até alguém intervir à mão no banco.
  const normalizeEntry = await resolveModel(service, 'util_normalize');
  const { data: normalized } = await service
    .from('video_predictions')
    .select('id, scene_id, output_path, created_at')
    .eq('project_id', projectId)
    .eq('kind', 'normalize')
    .eq('model_id', normalizeEntry.model_id)
    .eq('status', 'succeeded')
    .is('superseded_at', null)
    .order('created_at', { ascending: true })
    .returns<
      Array<{ id: string; scene_id: string | null; output_path: string | null; created_at: string }>
    >();

  // Ordem ascendente + Map: a ÚLTIMA normalização viva de cada cena vence
  // (regenerar uma cena supera a anterior, mas pode haver mais de uma viva
  // se duas passagens concluírem perto uma da outra).
  const normalizedByScene = new Map<string, string>();
  for (const row of normalized ?? []) {
    if (row.scene_id && row.output_path) normalizedByScene.set(row.scene_id, row.output_path);
  }

  const pending = ordered.find((s) => !normalizedByScene.has(s.id));
  if (pending) {
    const source = pending.final_path ?? pending.video_path;
    if (!source) return;
    // O upscaler cobra por SEGUNDO do clipe. costBasis vazio gravava US$ 0,00
    // no ledger e escondia ~US$ 1,50 por passada de montagem do teto mensal.
    const clipSeconds = await sceneClipSeconds(service, pending.id);
    await dispatchPrediction({
      service,
      token,
      capability: 'util_normalize',
      kind: 'normalize',
      projectId,
      sceneId: pending.id,
      entry: normalizeEntry,
      vars: { video_url: await signedUrl(service, source) },
      inputPaths: { source_path: source, clip_seconds: clipSeconds },
      costBasis: { duration_s: clipSeconds },
    });
    return;
  }

  // Todas normalizadas → concat.
  const { data: concatDone } = await service
    .from('video_predictions')
    .select('id, output_path, status')
    .eq('project_id', projectId)
    .eq('kind', 'concat')
    .eq('status', 'succeeded')
    .is('superseded_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!concatDone) {
    const urls = await Promise.all(
      ordered.map((s) => signedUrl(service, normalizedByScene.get(s.id) as string)),
    );
    await dispatchPrediction({
      service,
      token,
      capability: 'util_concat',
      kind: 'concat',
      projectId,
      vars: { reference_urls: urls },
      inputPaths: { scene_ids: ordered.map((s) => s.id) },
      costBasis: {},
    });
    return;
  }

  await finalizeProject(service, projectId, (concatDone as { output_path: string }).output_path);
}

async function finalizeProject(
  service: SupabaseClient,
  projectId: string,
  finalPath: string,
): Promise<void> {
  const project = await loadProject(service, projectId);
  if (!project) return;

  const duration = await realDurationSeconds(service, projectId);

  const spend = await projectSpendUsd(service, projectId);

  await service
    .from('video_projects')
    .update({
      status: 'ready',
      final_video_path: finalPath,
      final_meta: { duration_s: Number(duration.toFixed(2)), resolution: project.resolution },
      actual_cost_usd: spend,
      error: null,
      error_code: null,
    })
    .eq('id', projectId);

  // Ponteiro na peça (merge raso — nunca snapshot, regra da casa).
  await service.rpc('merge_piece_adapted_content', {
    _piece_id: project.piece_id,
    _patch: {
      video: {
        path: finalPath,
        duration_s: Number(duration.toFixed(2)),
        project_id: projectId,
        resolution: project.resolution,
        generated_at: new Date().toISOString(),
      },
    },
  });
}

export async function projectSpendUsd(
  service: SupabaseClient,
  projectId: string,
): Promise<number> {
  const { data } = await service
    .from('video_predictions')
    .select('cost_actual_usd, cost_estimated_usd')
    .eq('project_id', projectId)
    .returns<Array<{ cost_actual_usd: number | null; cost_estimated_usd: number | null }>>();
  const total = (data ?? []).reduce(
    (sum, row) => sum + Number(row.cost_actual_usd ?? row.cost_estimated_usd ?? 0),
    0,
  );
  return Number(total.toFixed(4));
}

// ── Status do projeto ────────────────────────────────────────────────────────

/**
 * Deriva o status do projeto do estado das cenas. Tolerante a corrida (dois
 * webhooks podem chegar juntos) e — a regra que fecha o buraco do limbo —
 * quando não há nada em voo e ≥1 cena falhou, o projeto vai para `attention`
 * com as cenas prontas preservadas, em vez de girar spinner para sempre.
 */
export async function recomputeProjectStatus(
  service: SupabaseClient,
  projectId: string,
): Promise<void> {
  const project = await loadProject(service, projectId);
  if (!project) return;
  if (['ready', 'cancelled', 'paused', 'assembling'].includes(project.status)) return;

  const { data: scenes } = await service
    .from('video_scenes')
    .select('status')
    .eq('project_id', projectId)
    .returns<Array<{ status: string }>>();
  const list = scenes ?? [];
  if (list.length === 0) return;

  const inFlight = await hasActivePrediction(service, 'project_id', projectId);

  const failed = list.filter((s) => s.status === 'failed').length;
  const ready = list.filter((s) => s.status === 'ready').length;
  const keyframeReady = list.filter((s) =>
    ['keyframe_ready', 'ready', 'generating_video'].includes(s.status),
  ).length;

  let next: string | null = null;
  if (!inFlight && failed > 0) next = 'attention';
  else if (ready === list.length) next = 'scenes_ready';
  else if (project.status !== 'generating_scenes' && keyframeReady === list.length) {
    next = 'keyframes_review';
  }

  if (next && next !== project.status) {
    await service
      .from('video_projects')
      .update({ status: next })
      .eq('id', projectId)
      .eq('status', project.status);
  }
}

// ── Conclusão de uma predição (webhook e reconciliador usam ESTA função) ─────

export async function settlePrediction(
  service: SupabaseClient,
  token: string,
  prediction: Prediction,
): Promise<void> {
  const { data: found } = await service
    .from('video_predictions')
    .select('*')
    .eq('provider_prediction_id', prediction.id)
    .maybeSingle<PredictionRow>();
  if (!found) return;
  const target = settleClaimStatus(found.status, prediction.status);
  if (!target) return; // redelivery, ainda rodando ou já concluída por outro gatilho

  // Reserva condicional: webhook e reconciliador podem chegar juntos. Só quem
  // recebe a linha de volta conclui — os dois baixando significava custo
  // somado duas vezes na cena e status sobrescrito.
  const { data: row } = await service
    .from('video_predictions')
    // updated_at é o carimbo da reserva: o reconciliador usa para achar o
    // download que morreu no meio (STUCK_DOWNLOAD_MS).
    .update({ status: target, updated_at: new Date().toISOString() })
    .eq('id', found.id)
    .in('status', [...CLAIMABLE_STATUSES])
    .select('*')
    .maybeSingle<PredictionRow>();
  if (!row) return;

  if (prediction.status === 'succeeded') {
    await settleSuccess(service, token, row, prediction);
    return;
  }
  if (['failed', 'canceled', 'aborted'].includes(prediction.status)) {
    await settleFailure(service, token, row, prediction);
  }
}

const EXTENSION: Record<PredictionKind, { ext: string; contentType: string }> = {
  tts: { ext: 'mp3', contentType: 'audio/mpeg' },
  keyframe: { ext: 'png', contentType: 'image/png' },
  avatar_identity: { ext: 'png', contentType: 'image/png' },
  scene_video: { ext: 'mp4', contentType: 'video/mp4' },
  normalize: { ext: 'mp4', contentType: 'video/mp4' },
  concat: { ext: 'mp4', contentType: 'video/mp4' },
  audio_merge: { ext: 'mp4', contentType: 'video/mp4' },
};

/** Onde o artefato mora: avatar é ativo de marca, o resto é render da peça. */
function artifactTarget(row: PredictionRow, ext: string): { bucket: string; path: string } {
  if (row.avatar_id) {
    return {
      bucket: AVATAR_BUCKET,
      path: `avatars/${row.avatar_id}/${row.kind}-${row.id.slice(0, 8)}.${ext}`,
    };
  }
  const scope = row.project_id ?? 'orphan';
  const suffix = row.scene_id ? `scene-${row.scene_id.slice(0, 8)}` : 'project';
  return { bucket: BUCKET, path: `video/${scope}/${suffix}-${row.kind}-${row.id.slice(0, 8)}.${ext}` };
}

async function settleSuccess(
  service: SupabaseClient,
  token: string,
  row: PredictionRow,
  prediction: Prediction,
): Promise<void> {
  const url = firstOutputUrl(prediction.output);
  if (!url) {
    await failPrediction(service, row, 'unknown', 'O modelo terminou sem devolver arquivo.');
    await failArtifact(service, row, 'no_output');
    return;
  }

  // A linha já está em 'downloading': foi a reserva do settlePrediction.
  const { ext, contentType } = EXTENSION[row.kind];
  const { bucket, path } = artifactTarget(row, ext);
  let bytes = 0;
  try {
    const result = await streamToBucket(
      service,
      url,
      bucket,
      path,
      contentType,
      await maxDownloadBytes(service),
    );
    bytes = result.bytes;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // O resultado já foi pago: enquanto a URL do Replicate vale, a linha volta
    // para 'processing' e o reconciliador baixa de novo no próximo ciclo.
    const tries = downloadTriesSoFar(row.error_code);
    const startedAt = Date.parse(row.submitted_at ?? row.created_at ?? '');
    const ageMs = Number.isFinite(startedAt) ? Date.now() - startedAt : Number.POSITIVE_INFINITY;
    if (shouldRetryDownload({ triesSoFar: tries, ageMs })) {
      const { data: released } = await service
        .from('video_predictions')
        .update({
          status: 'processing',
          error_code: `download_retry:${tries + 1}`,
          error: message,
          last_checked_at: null,
        })
        .eq('id', row.id)
        .eq('status', 'downloading')
        .select('id')
        .maybeSingle();
      if (released) return;
    }
    const code = err instanceof ReplicateError ? err.code : 'unknown';
    await failPrediction(service, row, code, message);
    await failArtifact(service, row, 'download');
    return;
  }
  await service
    .from('video_predictions')
    .update({
      status: 'succeeded',
      output_path: path,
      provider_version: prediction.version,
      // A estimativa no dispatch é a própria fórmula de billing (unidade ×
      // quantidade real conhecida), então na conclusão ela vira o custo
      // consolidado. Antes, cost_actual_usd não era escrito em lugar nenhum e
      // o teto mensal somava um campo que se chamava "actual" e nunca existia.
      cost_actual_usd: row.cost_estimated_usd,
      error: null,
      error_code: null,
    })
    .eq('id', row.id);

  await applyArtifact(service, row, path, bytes);

  // Roteia pelo TIPO da etapa, não pela presença de scene_id: `normalize` é um
  // passo de MONTAGEM que carrega scene_id só para rastreio. Roteá-lo por
  // scene_id mandava para advanceScene, que via a cena já 'ready' e devolvia sem
  // fazer nada — a cadeia de montagem parava na primeira cena normalizada.
  if (ASSEMBLY_KINDS.includes(row.kind)) {
    if (row.project_id) await advanceProject(service, token, row.project_id);
  } else if (row.scene_id) {
    await advanceScene(service, token, row.scene_id);
  } else if (row.project_id) {
    await advanceProject(service, token, row.project_id);
  }
}

/** Etapas que pertencem ao projeto, não à cena (mesmo quando anotam scene_id). */
const ASSEMBLY_KINDS: PredictionKind[] = ['normalize', 'concat'];

/** Escreve o artefato no lugar certo da cena e recalcula a duração-verdade. */
async function applyArtifact(
  service: SupabaseClient,
  row: PredictionRow,
  path: string,
  bytes: number,
): Promise<void> {
  if (row.avatar_id && row.kind === 'avatar_identity') {
    await applyAvatarIdentity(service, row.avatar_id, path);
    return;
  }
  if (!row.scene_id) return;

  const scene = await loadScene(service, row.scene_id);
  if (!scene) return;

  // Edição concorrente: a narração mudou enquanto o modelo rodava. Marcar
  // 'ready' aqui aprovaria um Reel que não diz o que o roteiro diz.
  if (row.input_fingerprint) {
    const current = await sceneFingerprint(scene);
    if (current !== row.input_fingerprint) {
      await service
        .from('video_scenes')
        .update({ status: 'stale' })
        .eq('id', scene.id)
        .neq('status', 'cancelled');
      return;
    }
  }

  const patch: Record<string, unknown> = {};
  switch (row.kind) {
    case 'tts': {
      patch.audio_path = path;
      // O TTS devolve só a URL: a duração sai do tamanho do mp3 CBR, cujo
      // bitrate somos NÓS que fixamos no template (docs/11 §3.3).
      const bitrate = Number((row.input as { bitrate?: number } | null)?.bitrate ?? 128000);
      const seconds = estimateMp3DurationSeconds(bytes, bitrate);
      if (seconds > 0) patch.audio_duration_s = Number(seconds.toFixed(2));
      break;
    }
    case 'keyframe':
      patch.keyframe_path = path;
      break;
    case 'scene_video':
      patch.video_path = path;
      if (scene.type === 'avatar') patch.final_path = path;
      break;
    case 'audio_merge':
      patch.final_path = path;
      break;
    default:
      return;
  }

  patch.cost_usd = Number((Number(scene.cost_usd) + Number(row.cost_estimated_usd ?? 0)).toFixed(4));
  await service.from('video_scenes').update(patch).eq('id', scene.id);
}

/**
 * Fotos que formam o rosto do apresentador nos motores (o element do
 * Higgsfield é criado delas): o principal (ou a 1ª do pack) e o resto, até 3.
 * Mudou esta lista → o element antigo não representa mais o rosto atual.
 */
export function presenterFaceKey(reference: string | null, pack: string[] | null): string {
  const list = (pack ?? []).filter((p) => typeof p === 'string' && p.length > 0);
  const first = reference || list[0];
  return [...new Set([first, ...list].filter((p): p is string => Boolean(p)))].slice(0, 3).join('|');
}

/** Foto enviada no cadastro (avatars/<id>/ref-N.ext ou upload que não foi movido). */
const isRegistrationPhoto = (path: string) =>
  /\/ref-\d+\.[a-z0-9]+$/i.test(path) || path.startsWith('avatars/uploads/');

/** Teto de 6 no pack: fotos do cadastro ficam; saem primeiro os retratos gerados mais antigos. */
function capPack(pack: string[], max = 6): string[] {
  const out = [...pack];
  while (out.length > max) {
    const oldestGenerated = out.findIndex((p) => !isRegistrationPhoto(p));
    out.splice(oldestGenerated >= 0 ? oldestGenerated : 0, 1);
  }
  return out;
}

/**
 * Grava `patch` no apresentador e, se o rosto mudou, solta o element do
 * Higgsfield (provider_refs.higgsfield) para o Diretor preparar de novo. Guard
 * otimista no provider_refs lido: corrida perdida → relê e tenta outra vez.
 */
export async function updatePresenterFace(
  service: SupabaseClient,
  avatarId: string,
  build: (row: {
    reference_image_path: string | null;
    identity_pack_paths: string[] | null;
    versions: Array<Record<string, unknown>> | null;
    provider_refs: Record<string, unknown> | null;
  }) => Record<string, unknown> | null,
): Promise<{ error: string | null }> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error: readError } = await service
      .from('brand_avatars')
      .select('reference_image_path, identity_pack_paths, versions, provider_refs')
      .eq('id', avatarId)
      .maybeSingle<{
        reference_image_path: string | null;
        identity_pack_paths: string[] | null;
        versions: Array<Record<string, unknown>> | null;
        provider_refs: Record<string, unknown> | null;
      }>();
    if (readError) return { error: readError.message };
    if (!data) return { error: null };
    const patch = build(data);
    if (!patch) return { error: null };

    const before = presenterFaceKey(data.reference_image_path, data.identity_pack_paths);
    const after = presenterFaceKey(
      (patch.reference_image_path as string | null | undefined) ?? data.reference_image_path,
      (patch.identity_pack_paths as string[] | undefined) ?? data.identity_pack_paths,
    );
    const refs = data.provider_refs ?? {};
    const hf = refs.higgsfield as { status?: string } | undefined;
    let q = service.from('brand_avatars').update(
      before !== after && hf ? { ...patch, provider_refs: { ...refs, higgsfield: undefined } } : patch,
    ).eq('id', avatarId);
    if (before !== after && hf) {
      q = hf.status
        ? q.eq('provider_refs->higgsfield->>status', hf.status)
        : q.not('provider_refs->higgsfield', 'is', null);
    }
    const { data: rows, error } = await q.select('id');
    if (error) return { error: error.message };
    if (rows?.length) return { error: null };
  }
  return { error: 'o apresentador mudou durante a gravação; tente de novo' };
}

/**
 * Guarda o retrato gerado no avatar.
 *
 * Sem rosto ainda (apresentador só de descrição), o PRIMEIRO retrato vira o
 * canônico (`reference_image_path`). Com fotos do cadastro, a foto real
 * continua a principal e o retrato entra no `identity_pack_paths`, que é o que
 * o modelo de keyframe recebe como referência para o MESMO rosto em N vídeos.
 * `versions` guarda o histórico — retrato antigo nunca é apagado do bucket.
 */
async function applyAvatarIdentity(
  service: SupabaseClient,
  avatarId: string,
  path: string,
): Promise<void> {
  const { error } = await updatePresenterFace(service, avatarId, (data) => {
    const pack = data.identity_pack_paths ?? [];
    const versions = data.versions ?? [];
    const patch: Record<string, unknown> = {
      versions: [...versions, { path, created_at: new Date().toISOString() }],
    };
    if (!data.reference_image_path) {
      // a 1ª foto do cadastro, quando houver, segue como principal
      patch.reference_image_path = pack[0] ?? path;
    }
    if (!pack.includes(path)) {
      // Teto de 6: é o que cabe como referência sem encarecer nem confundir o modelo.
      patch.identity_pack_paths = capPack([...pack, path]);
    }
    return patch;
  });
  if (error) console.error('[video-pipeline] applyAvatarIdentity:', error);
}

async function failPrediction(
  service: SupabaseClient,
  row: PredictionRow,
  code: string,
  message: string,
): Promise<void> {
  await service
    .from('video_predictions')
    .update({ status: 'failed', error_code: code, error: message })
    .eq('id', row.id);
}

async function settleFailure(
  service: SupabaseClient,
  token: string,
  row: PredictionRow,
  prediction: Prediction,
): Promise<void> {
  const providerError = prediction.error ?? 'O modelo falhou sem detalhar o motivo.';
  const moderation = /nsfw|safety|flagged/i.test(providerError);
  // 'aborted' = prazo estourado antes de rodar: sem cobrança, não gasta tentativa.
  const aborted = prediction.status === 'aborted';

  // O texto cru do provedor fica na predição (auditoria); a cena recebe frase nossa.
  await failPrediction(
    service,
    row,
    moderation ? 'moderation' : aborted ? 'aborted' : 'provider',
    providerError,
  );
  const abortedCount = aborted ? await countAborted(service, row) : 0;

  // Montagem (normalize/concat) é do projeto, mesmo quando anota scene_id.
  if (ASSEMBLY_KINDS.includes(row.kind) || !row.scene_id) {
    if (!row.project_id) return;
    const decision = decideAfterFailure({
      moderation,
      attempt: row.attempt,
      hasFallback: false,
      aborted,
      abortedCount,
    });
    if (decision === 'retry') await advanceProject(service, token, row.project_id);
    else await failAssembly(service, row.project_id);
    return;
  }

  const scene = await loadScene(service, row.scene_id);
  if (!scene) return;

  // O fallback só é procurado quando ele é a próxima jogada (2ª falha).
  let fallback: VideoModelEntry | null = null;
  if (!moderation && !aborted && row.attempt === MAX_ATTEMPTS) {
    const primary = await resolveModel(
      service,
      capabilityFor(row.kind, scene.type),
      row.model_id,
    ).catch(() => null);
    fallback = primary ? await resolveFallback(service, primary).catch(() => null) : null;
  }

  const decision = decideAfterFailure({
    moderation,
    attempt: row.attempt,
    hasFallback: Boolean(fallback),
    aborted,
    abortedCount,
  });

  if (decision === 'fail') {
    await markSceneFailed(
      service,
      row,
      sceneFailureMessage(moderation ? 'moderation' : 'exhausted'),
    );
    return;
  }

  if (decision === 'fallback' && fallback) {
    // Reentrada limpa: o advanceScene recria a etapa faltante já com o fallback
    // (o override por cena é gravado para a próxima passada).
    const overrides = { ...(scene.model_overrides ?? {}), [row.kind]: fallback.model_id };
    await service.from('video_scenes').update({ model_overrides: overrides }).eq('id', scene.id);
  }

  await advanceScene(service, token, row.scene_id);
}

function capabilityFor(kind: PredictionKind, sceneType: 'avatar' | 'broll'): VideoCapability {
  switch (kind) {
    case 'tts':
      return 'tts';
    case 'keyframe':
    case 'avatar_identity':
      return 'keyframe';
    case 'scene_video':
      return sceneType === 'avatar' ? 'talking_avatar' : 'scene_i2v';
    case 'normalize':
      return 'util_normalize';
    case 'concat':
      return 'util_concat';
    case 'audio_merge':
    default:
      return 'util_audio_merge';
  }
}

/** 'aborted' que esta etapa já teve (contando a linha atual). */
async function countAborted(service: SupabaseClient, row: PredictionRow): Promise<number> {
  let query = service
    .from('video_predictions')
    .select('id', { count: 'exact', head: true })
    .eq('kind', row.kind)
    .eq('status', 'failed')
    .eq('error_code', 'aborted')
    .is('superseded_at', null);
  if (row.scene_id) query = query.eq('scene_id', row.scene_id);
  else if (row.project_id) query = query.eq('project_id', row.project_id).is('scene_id', null);
  else query = query.eq('id', row.id);
  const { count } = await query;
  return Math.max(1, count ?? 1);
}

/**
 * O watchdog do banco (mark_stale_video_predictions_failed) marca a predição
 * velha como failed/'watchdog', mas não toca a cena: ela ficava em "gerando"
 * para sempre. O reconciliador chama isto para cada uma dessas linhas.
 */
export async function settleWatchdogFailure(
  service: SupabaseClient,
  row: Pick<PredictionRow, 'id' | 'kind' | 'scene_id' | 'project_id'>,
): Promise<void> {
  if (ASSEMBLY_KINDS.includes(row.kind)) {
    if (row.project_id && !(await hasActivePrediction(service, 'project_id', row.project_id))) {
      await failAssembly(service, row.project_id);
    }
    return;
  }
  if (!row.scene_id) return;
  if (await hasActivePrediction(service, 'scene_id', row.scene_id)) return;
  const { data } = await service
    .from('video_scenes')
    .update({ status: 'failed', error: sceneFailureMessage('timeout') })
    .eq('id', row.scene_id)
    .in('status', ['generating_audio', 'generating_keyframe', 'generating_video'])
    .select('project_id')
    .maybeSingle<{ project_id: string }>();
  if (data?.project_id) await recomputeProjectStatus(service, data.project_id);
}

/** Arquivo que não chegou (sem saída ou download falhou): a etapa para com aviso. */
async function failArtifact(
  service: SupabaseClient,
  row: PredictionRow,
  reason: 'no_output' | 'download',
): Promise<void> {
  if (ASSEMBLY_KINDS.includes(row.kind)) {
    if (row.project_id) await failAssembly(service, row.project_id);
    return;
  }
  await markSceneFailed(service, row, sceneFailureMessage(reason));
}

/**
 * A montagem parou: o projeto volta para "cenas prontas" (as cenas continuam
 * pagas e prontas) com o motivo, e "Montar vídeo final" recomeça de onde parou.
 */
async function failAssembly(
  service: SupabaseClient,
  projectId: string,
  message =
    'A montagem do vídeo final parou no Replicate. As cenas continuam prontas: clique em Montar vídeo final para tentar de novo.',
): Promise<void> {
  await service
    .from('video_projects')
    .update({
      status: 'scenes_ready',
      error_code: 'assembly_failed',
      error: message,
    })
    .eq('id', projectId)
    .eq('status', 'assembling');
}

async function markSceneFailed(
  service: SupabaseClient,
  row: PredictionRow,
  message: string,
): Promise<void> {
  if (row.scene_id) {
    await service
      .from('video_scenes')
      .update({ status: 'failed', error: message })
      .eq('id', row.scene_id)
      .neq('status', 'cancelled');
  }
  if (row.project_id) await recomputeProjectStatus(service, row.project_id);
}

// ── Cancelamento ─────────────────────────────────────────────────────────────

export async function cancelProject(
  service: SupabaseClient,
  token: string,
  projectId: string,
): Promise<number> {
  const { data: active } = await service
    .from('video_predictions')
    .select('id, provider_prediction_id')
    .eq('project_id', projectId)
    .in('status', ACTIVE_STATUSES)
    .returns<Array<{ id: string; provider_prediction_id: string | null }>>();

  for (const row of active ?? []) {
    if (row.provider_prediction_id) {
      await cancelPrediction(token, row.provider_prediction_id).catch(() => undefined);
    }
    await service.from('video_predictions').update({ status: 'canceled' }).eq('id', row.id);
  }

  await service
    .from('video_scenes')
    .update({ status: 'cancelled' })
    .eq('project_id', projectId)
    .in('status', ['planned', 'generating_audio', 'generating_keyframe', 'generating_video']);

  await service.from('video_projects').update({ status: 'cancelled' }).eq('id', projectId);
  return (active ?? []).length;
}

/**
 * Keyframe do plano imediatamente anterior, para servir de referência de
 * continuidade. Assinado na hora; ausente no primeiro plano do Reel.
 */
async function previousKeyframeUrl(
  service: SupabaseClient,
  scene: SceneRow,
): Promise<string | undefined> {
  if (scene.scene_index <= 0) return undefined;
  const { data } = await service
    .from('video_scenes')
    .select('keyframe_path')
    .eq('project_id', scene.project_id)
    .lt('scene_index', scene.scene_index)
    .not('keyframe_path', 'is', null)
    .order('scene_index', { ascending: false })
    .limit(1)
    .maybeSingle<{ keyframe_path: string | null }>();
  if (!data?.keyframe_path) return undefined;
  try {
    return await signedUrl(service, data.keyframe_path);
  } catch (_err) {
    return undefined;
  }
}

/**
 * Duração do CLIPE de uma cena: o maior entre a fala e a duração pedida ao
 * modelo de vídeo. É a base de cobrança do normalizador (por segundo de clipe).
 */
async function sceneClipSeconds(service: SupabaseClient, sceneId: string): Promise<number> {
  const scene = await loadScene(service, sceneId);
  if (!scene) return 0;
  const spoken = Number(scene.audio_duration_s ?? scene.duration_target_s);
  const { data } = await service
    .from('video_predictions')
    .select('input')
    .eq('scene_id', sceneId)
    .eq('kind', 'scene_video')
    .eq('status', 'succeeded')
    .is('superseded_at', null)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle<{ input: Record<string, unknown> | null }>();
  const asked = Number((data?.input ?? {}).duration);
  return Math.max(spoken, Number.isFinite(asked) ? asked : 0);
}

/**
 * Duração REAL do vídeo montado, não a soma das falas.
 *
 * O mux (`duration_mode: 'audio'`) NÃO corta o vídeo — ele só garante que o
 * áudio não seja cortado. Medido em produção: um plano com 5,66s de fala gerado
 * por um modelo de duração discreta saiu com 10,04s de imagem, e o projeto
 * reportava 25,45s para um arquivo de 30,26s. Esse número vai para
 * `adapted_content.video.duration_s` e daí para a publicação — mentir nele
 * significa agendar um Reel com a duração errada.
 *
 * Por plano, o que vale é o MAIOR entre a fala e a duração pedida ao modelo de
 * vídeo (que fica gravada no input da predição).
 */
async function realDurationSeconds(
  service: SupabaseClient,
  projectId: string,
): Promise<number> {
  const { data: scenes } = await service
    .from('video_scenes')
    .select('id, audio_duration_s, duration_target_s')
    .eq('project_id', projectId)
    .returns<Array<{ id: string; audio_duration_s: number | null; duration_target_s: number }>>();

  const { data: videos } = await service
    .from('video_predictions')
    .select('scene_id, input, created_at')
    .eq('project_id', projectId)
    .eq('kind', 'scene_video')
    .eq('status', 'succeeded')
    .is('superseded_at', null)
    .order('created_at', { ascending: true })
    .returns<Array<{ scene_id: string | null; input: Record<string, unknown> | null }>>();

  const askedBySc = new Map<string, number>();
  for (const row of videos ?? []) {
    const asked = Number((row.input ?? {}).duration);
    if (row.scene_id && Number.isFinite(asked) && asked > 0) askedBySc.set(row.scene_id, asked);
  }

  return (scenes ?? []).reduce((sum, scene) => {
    const spoken = Number(scene.audio_duration_s ?? scene.duration_target_s);
    // Sem `duration` no input (avatar: o fabric deriva do áudio) a fala manda.
    return sum + Math.max(spoken, askedBySc.get(scene.id) ?? 0);
  }, 0);
}
