// resume-job — continua a saga de um job a partir do estado atual.
// Contrato: docs/07-contratos-backend.md §3.2; saga em docs/06-arquitetura-ia.md §3.
//
// Deploy config: verify_jwt = true
//   (supabase/config.toml → [functions.resume-job] verify_jwt = true;
//    deploy via Lovable MCP — 07-contratos-backend.md §9. O watchdog pg_cron
//    invoca com Bearer do service role, que passa no verify_jwt.)
//
// POST { job_id, selected_angle? } → 200 { job_id, status }
// Três chamadores: (a) frontend após a escolha de ângulo; (b) watchdog pg_cron
// para jobs travados; (c) retry humano de jobs failed. Regras:
// - awaiting_angle + selected_angle no body → grava o ângulo e retoma em retrieving.
// - failed → retoma do checkpoint (timings.last_stage), reescritas zeradas.
// - estado intermediário TRAVADO (updated_at mais velho que
//   engine_defaults.watchdog_stale_minutes) → retoma do estado atual; job ainda
//   fresco → 409 (evita corrida com um runner em andamento).
// - done / awaiting_review / cancelled → 409 (terminais / revisão humana).
// Responde rápido e processa em background (EdgeRuntime.waitUntil).

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { MSG_SEM_PAPEL, temPapel } from '../_shared/papel.ts';
import { deriveResumeStage, loadEngineDefaults, runSaga } from '../_shared/saga.ts';
import { segredoIgual } from '../_shared/segredo-igual.ts';
import type { AngleOption, Classification, JobStatus } from '../_shared/types.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

interface ResumeJobRequest {
  job_id?: unknown;
  selected_angle?: unknown;
}

interface ResumeJobRow {
  id: string;
  status: JobStatus;
  classification: Classification | null;
  timings: { last_stage?: string } | null;
  updated_at: string;
}

/** Estados de processamento cobertos pelo watchdog (07 §4 — espera humana fica fora). */
const PROCESSING_STATUSES: readonly JobStatus[] = [
  'created', 'classifying', 'retrieving', 'researching', 'generating',
  'linting', 'grounding', 'judging', 'rewriting', 'adapting',
] as const;

function runInBackground(task: Promise<unknown>, jobId: string): void {
  const guarded = task.catch((err) =>
    console.error(`[resume-job] saga do job ${jobId} falhou:`, err),
  );
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime) {
    EdgeRuntime.waitUntil(guarded);
  } else {
    void guarded;
  }
}

/**
 * Valida o selected_angle do body. Quando o job tem classification.angles, o
 * ângulo DEVE ser um deles (match por id — retorna o objeto canônico gravado).
 */
// Tetos do ângulo vindo do corpo (só usados quando classification.angles está vazio).
const MAX_ANGLE_ID_CHARS = 120;
const MAX_ANGLE_TITLE_CHARS = 200;
const MAX_ANGLE_HOOK_CHARS = 500;
const MAX_ANGLE_RATIONALE_CHARS = 500;

function canonicalAngle(raw: unknown, classification: Classification | null): AngleOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' ? o.id : '';

  const angles = classification?.angles ?? [];
  if (angles.length > 0) {
    return angles.find((a) => a.id === id) ?? null;
  }
  // Fallback: o Roteador pode devolver needs_angle_choice com angles vazio, e nesse
  // caso o ângulo vem do corpo. Como esse texto entra DIRETO no prompt do Gerador em
  // todas as tentativas, ele é tratado como entrada não confiável: tetos de tamanho
  // (custo de token e superfície de injeção) e nada além dos campos conhecidos.
  if (id && typeof o.title === 'string' && typeof o.hook === 'string') {
    if (
      id.length > MAX_ANGLE_ID_CHARS ||
      o.title.length > MAX_ANGLE_TITLE_CHARS ||
      o.hook.length > MAX_ANGLE_HOOK_CHARS ||
      (typeof o.rationale === 'string' && o.rationale.length > MAX_ANGLE_RATIONALE_CHARS)
    ) {
      return null;
    }
    return {
      id,
      title: o.title,
      hook: o.hook,
      ...(typeof o.rationale === 'string' ? { rationale: o.rationale } : {}),
    };
  }
  return null;
}

/** Etapas em que a saga passa a geração adiante (ETAPAS_PESADAS em saga.ts). */
const ETAPAS_DO_REVEZAMENTO: readonly string[] = ['researching', 'generating', 'judging', 'adapting'];

/**
 * Parada há mais que isto, a tela retoma a geração sozinha (caminho c). Acima
 * da vida máxima de um processo (400 s): quando a retomada chega, o processo
 * antigo já morreu, e o código de dono cobre o resto. Com o estado salvo por
 * etapa, retomar não refaz o que já foi feito.
 */
const RETOMADA_APOS_MIN = 8;
/** Retomadas automáticas da mesma geração; passou disso, ela falha com motivo. */
const MAX_RETOMADAS = 2;

/**
 * Revezamento: a própria saga (outro processo) pede para continuar esta geração
 * a partir de `etapa` num processo novo. Só com o segredo interno e só se a
 * geração ainda está em andamento com o mesmo dono (timings.estado.execucao).
 */
async function continuarRevezamento(req: Request): Promise<Response> {
  const service = createServiceClient();
  const { data: segredo } = await service.rpc('get_vault_secret', { _name: 'VIDEO_CRON_SECRET' });
  if (!segredoIgual(req.headers.get('x-cron-secret'), segredo)) {
    return errorResponse(401, 'unauthorized', 'Chamada interna sem o segredo certo.');
  }
  let body: { job_id?: unknown; revezamento?: { execucao?: unknown; etapa?: unknown } };
  try {
    body = await req.json();
  } catch (_err) {
    return errorResponse(400, 'invalid_input', 'Body JSON inválido.');
  }
  const jobId = typeof body.job_id === 'string' ? body.job_id.trim() : '';
  const execucao = typeof body.revezamento?.execucao === 'string' ? body.revezamento.execucao : '';
  const etapa = typeof body.revezamento?.etapa === 'string' ? body.revezamento.etapa : '';
  if (!jobId || !execucao || !ETAPAS_DO_REVEZAMENTO.includes(etapa)) {
    return errorResponse(400, 'invalid_input', 'Revezamento sem job, dono ou etapa válidos.');
  }
  const { data, error } = await service
    .from('generation_jobs')
    .select('status, timings')
    .eq('id', jobId)
    .maybeSingle();
  if (error) return errorResponse(500, 'internal_error', 'Falha ao carregar o job.');
  const job = data as { status: JobStatus; timings: Record<string, unknown> | null } | null;
  if (!job) return errorResponse(404, 'not_found', 'Job não encontrado.');
  const estado = (job.timings?.estado ?? null) as Record<string, unknown> | null;
  if (!PROCESSING_STATUSES.includes(job.status) || estado?.execucao !== execucao) {
    return errorResponse(409, 'invalid_state', 'Esta geração terminou ou já está com outro processo.');
  }
  // Este processo assume com dono novo, trocado só se o antigo ainda é o dono.
  // Se a resposta não chegar a tempo ao processo antigo, ele relê o dono, vê
  // que mudou e para: nunca dois processos na mesma geração.
  const novo = crypto.randomUUID();
  const { data: assumiu } = await service
    .from('generation_jobs')
    .update({ timings: { ...job.timings, estado: { ...estado, execucao: novo } } })
    .eq('id', jobId)
    .in('status', [...PROCESSING_STATUSES])
    .eq('timings->estado->>execucao', execucao)
    .select('id');
  if (!assumiu?.length) {
    return errorResponse(409, 'invalid_state', 'Esta geração terminou ou já está com outro processo.');
  }
  runInBackground(runSaga(jobId, { from: etapa as JobStatus, execucao: novo, revezar: true }), jobId);
  return jsonResponse({ job_id: jobId, status: etapa });
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return errorResponse(405, 'invalid_input', 'Use POST.');
  }

  try {
    // chamada da própria saga (revezamento entre processos), não da tela
    if (req.headers.get('x-cron-secret')) return await continuarRevezamento(req);

    const user = await getUser(req);
    if (!user) {
      return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    }
    // conta sem papel na instância não retoma geração (gasta IA), como no generate-content
    if (!(await temPapel(createServiceClient(), user.id))) {
      return errorResponse(403, 'forbidden', MSG_SEM_PAPEL);
    }

    let body: ResumeJobRequest;
    try {
      body = (await req.json()) as ResumeJobRequest;
    } catch (_err) {
      return errorResponse(400, 'invalid_input', 'Body JSON inválido.');
    }

    const jobId = typeof body.job_id === 'string' ? body.job_id.trim() : '';
    if (!jobId) {
      return errorResponse(400, 'invalid_input', 'Campo job_id é obrigatório.');
    }

    const supabase = createServiceClient();
    const { data, error } = await supabase
      .from('generation_jobs')
      .select('id, status, classification, timings, updated_at, created_by')
      .eq('id', jobId)
      .maybeSingle();
    if (error) {
      console.error('[resume-job] falha ao carregar job:', error.message);
      return errorResponse(500, 'internal_error', 'Falha ao carregar o job.');
    }
    if (!data) {
      return errorResponse(404, 'not_found', 'Job não encontrado.');
    }
    const job = data as ResumeJobRow & { created_by?: string | null };
    // só quem criou o job, ou um administrador, retoma (o cliente de serviço ignora RLS)
    if (job.created_by && job.created_by !== user.id) {
      const { data: ehAdmin } = await supabase.rpc('has_role', { _user_id: user.id, _role: 'admin' });
      if (ehAdmin !== true) return errorResponse(403, 'forbidden', 'Esta geração não é sua.');
    }

    // Terminais / espera de revisão humana: nada a retomar.
    if (job.status === 'done' || job.status === 'cancelled') {
      return errorResponse(409, 'invalid_state', `Job em estado terminal (${job.status}).`);
    }
    if (job.status === 'awaiting_review') {
      return errorResponse(
        409,
        'invalid_state',
        'Job aguardando revisão humana na Biblioteca — nada a retomar.',
      );
    }

    // (a) Escolha de ângulo pelo humano.
    if (job.status === 'awaiting_angle') {
      if (body.selected_angle === undefined) {
        return errorResponse(
          400,
          'invalid_input',
          'selected_angle é obrigatório para retomar um job em awaiting_angle.',
        );
      }
      const angle = canonicalAngle(body.selected_angle, job.classification);
      if (!angle) {
        return errorResponse(
          400,
          'invalid_input',
          'selected_angle inválido — envie um dos ângulos propostos em classification.angles.',
        );
      }
      // Reserva junto com o ângulo: só segue quem tirou o job de awaiting_angle.
      // Clique duplo ou duas abas rodavam duas sagas (custo em dobro, peças duplicadas).
      const { data: reservado, error: updateError } = await supabase
        .from('generation_jobs')
        .update({ selected_angle: angle, status: 'retrieving' })
        .eq('id', jobId)
        .eq('status', 'awaiting_angle')
        .select('id');
      if (updateError) {
        console.error('[resume-job] falha ao gravar selected_angle:', updateError.message);
        return errorResponse(500, 'internal_error', 'Falha ao gravar o ângulo escolhido.');
      }
      if (!reservado?.length) {
        return errorResponse(409, 'invalid_state', 'Este ângulo já foi escolhido. Acompanhe o andamento.');
      }
      runInBackground(runSaga(jobId, { from: 'retrieving', revezar: true }), jobId);
      return jsonResponse({ job_id: jobId, status: 'retrieving' });
    }

    // Pedido feito ao Claude da assinatura pela tela Criar: só o Claude escreve.
    // O watchdog não o entrega a outro modelo; "tentar de novo" o devolve à fila.
    const pedidoClaude = (job.timings as { pedido_claude?: { origem?: string } } | null)?.pedido_claude;
    if (pedidoClaude?.origem === 'criar') {
      if (job.status !== 'failed') {
        return errorResponse(409, 'invalid_state', 'Pedido com o seu Claude: ele escreve pela assinatura.');
      }
      const { claim: _claim, ...semReserva } = pedidoClaude as Record<string, unknown>;
      const { error: filaError } = await supabase
        .from('generation_jobs')
        .update({
          status: 'created',
          error: null,
          timings: {
            ...(job.timings as Record<string, unknown>),
            pedido_claude: { ...semReserva, retomado_em: new Date().toISOString() },
          },
        })
        .eq('id', jobId);
      if (filaError) return errorResponse(500, 'internal_error', 'Falha ao devolver o pedido ao seu Claude.');
      return jsonResponse({ job_id: jobId, status: 'created' });
    }

    // (b) Retry de job failed — retoma do checkpoint (timings.last_stage).
    if (job.status === 'failed') {
      const next = deriveResumeStage(job.status, job.timings) ?? 'classifying';
      // Reserva antes de rodar: só segue quem tirou o job de `failed`. Dois
      // cliques (ou duas abas) rodavam duas sagas no mesmo job, com custo em
      // dobro e peças duplicadas.
      // "Tentar de novo" é um pedido novo da pessoa: as reescritas voltam a valer.
      // Sem zerar, uma peça reprovada (attempt 3) ganhava uma tentativa só, sem
      // diagnóstico, e falhava de novo com a mesma frase.
      const { data: reserved, error: reserveError } = await supabase
        .from('generation_jobs')
        .update({
          status: next,
          error: null,
          attempt: 0,
          // pedido novo da pessoa: o limite de retomadas automáticas recomeça
          timings: { ...((job.timings ?? {}) as Record<string, unknown>), retomadas: 0 },
        })
        .eq('id', jobId)
        .eq('status', 'failed')
        .select('id');
      if (reserveError) {
        console.error('[resume-job] falha ao reservar o job:', reserveError.message);
        return errorResponse(500, 'internal_error', 'Falha ao retomar o job.');
      }
      if (!reserved?.length) {
        return errorResponse(409, 'invalid_state', 'Esta geração já foi retomada. Acompanhe o andamento.');
      }
      // os formatos escolhidos no Criar estão no job (timings.requested_channel_types): a saga lê de lá
      runInBackground(runSaga(jobId, { from: next, revezar: true, retentativa: true }), jobId);
      return jsonResponse({ job_id: jobId, status: next });
    }

    // (c) Job travado em estado de processamento (watchdog / diagnóstico):
    // só retoma se estiver de fato parado — updated_at mais velho que o
    // threshold do watchdog; job fresco provavelmente tem um runner ativo.
    if (PROCESSING_STATUSES.includes(job.status)) {
      const defaults = await loadEngineDefaults(supabase);
      const parada = Math.min(defaults.watchdog_stale_minutes, RETOMADA_APOS_MIN);
      const staleMs = parada * 60_000;
      const updatedAt = Date.parse(job.updated_at);
      if (Number.isFinite(updatedAt) && Date.now() - updatedAt < staleMs) {
        return errorResponse(
          409,
          'invalid_state',
          `Job ainda em processamento (${job.status}, atualizado há menos de ` +
            `${parada} min) — nada a retomar.`,
        );
      }
      const next = deriveResumeStage(job.status, job.timings) ?? 'classifying';
      const timings = (job.timings ?? {}) as Record<string, unknown>;
      const retomadas = typeof timings.retomadas === 'number' ? timings.retomadas : 0;
      // Parou de novo depois de retomada: uma etapa que nunca cabe no processo
      // seria paga e repetida sem fim. Passou do limite, falha com o motivo e o
      // "Tentar de novo" (pedido da pessoa) recomeça a contagem.
      if (retomadas >= MAX_RETOMADAS) {
        await supabase
          .from('generation_jobs')
          .update({
            status: 'failed',
            error:
              'A geração parou mais de uma vez na mesma etapa. Clique em "Tentar de novo" para continuar de onde parou.',
          })
          .eq('id', jobId)
          .eq('updated_at', job.updated_at);
        return errorResponse(409, 'invalid_state', 'A geração parou mais de uma vez e foi marcada como falha.');
      }
      // Reserva: só segue quem ainda encontra o job como leu (updated_at igual).
      // A gravação renova o updated_at, então o segundo pedido cai no 409 acima.
      const { data: reserved, error: reserveError } = await supabase
        .from('generation_jobs')
        .update({ status: job.status, timings: { ...timings, retomadas: retomadas + 1 } })
        .eq('id', jobId)
        .eq('status', job.status)
        .eq('updated_at', job.updated_at)
        .select('id');
      if (reserveError) {
        console.error('[resume-job] falha ao reservar o job:', reserveError.message);
        return errorResponse(500, 'internal_error', 'Falha ao retomar o job.');
      }
      if (!reserved?.length) {
        return errorResponse(409, 'invalid_state', 'Esta geração já foi retomada. Acompanhe o andamento.');
      }
      runInBackground(runSaga(jobId, { revezar: true }), jobId);
      return jsonResponse({ job_id: jobId, status: next });
    }

    return errorResponse(409, 'invalid_state', `Job em estado não retomável (${job.status}).`);
  } catch (err) {
    console.error('[resume-job] erro inesperado:', err);
    return errorResponse(500, 'internal_error', 'Falha inesperada ao retomar o job.');
  }
});
