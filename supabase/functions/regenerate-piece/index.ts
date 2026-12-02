// regenerate-piece — regeneração guiada de uma peça já gerada.
// Contrato: docs/07-contratos-backend.md §3.9; saga em docs/06-arquitetura-ia.md §3.
//
// Deploy config: verify_jwt = true
//   (supabase/config.toml → [functions.regenerate-piece] verify_jwt = true;
//    deploy via Lovable MCP — 07-contratos-backend.md §9)
//
// POST { piece_id, instruction } → 200 { job_id, piece_id, status: 'processing' }
//   job_id  = novo job que produzirá a nova versão da peça
//   piece_id = a peça original (arquivada quando a nova chegar a awaiting_review)
//
// Estratégia: em vez de reimplementar o pipeline, cria um NOVO generation_jobs
// herdando o briefing do job de origem (classification + selected_angle), restrito
// ao channel_type da peça, e roda a saga normal a partir de `retrieving` com a
// diretiva do usuário injetada no prompt do Gerador (RunSagaOptions.instruction).
// Assim a regeneração passa exatamente pelos mesmos gates (linter → grounding →
// juiz, reescrita ≤ max_rewrites) e carimba as versões ativas do mesmo jeito.
//
// A peça original só é arquivada se a regeneração chegar a awaiting_review — falha
// ou cancelamento deixam o estado anterior intacto (o usuário não perde a peça que
// tinha). Nenhum piece_feedback é gravado: regenerar não é um veredito editorial.

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { runSaga } from '../_shared/saga.ts';
import { AVISO_REEL, CANAL_REEL } from '../_shared/canais.ts';
import { modeloParaRegenerar } from '../_shared/reference-carousel.ts';
import { MSG_SEM_PAPEL, recusaPecaAprovada, temPapel } from '../_shared/papel.ts';
import type { AngleOption, ChannelType, Classification, WebResearch } from '../_shared/types.ts';
import { seguirMarcaDoJob } from '../_shared/seguir-marca.ts';
import { contaDoJob, lerConta } from '../_shared/conta-da-peca.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const MAX_INSTRUCTION_CHARS = 2000;

interface PieceRow {
  id: string;
  job_id: string;
  channel_type: ChannelType;
  status: string;
  reference_model_id: string | null;
  reference_brand_colors: boolean | null;
  adapted_content: Record<string, unknown> | null;
}

interface JobRow {
  id: string;
  prompt: string;
  classification: Classification | null;
  selected_angle: AngleOption | null;
  web_research: WebResearch | null;
  timings: Record<string, unknown> | null;
  reference_brand_colors: boolean | null;
}


Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return errorResponse(405, 'invalid_input', 'Use POST.');
  }

  try {
    const user = await getUser(req);
    if (!user) {
      return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    }
    // conta sem papel na instância não gera (nem consome cota)
    if (!(await temPapel(createServiceClient(), user.id))) {
      return errorResponse(403, 'forbidden', MSG_SEM_PAPEL);
    }

    // Cota por usuário: esta operação gasta crédito de IA (migration 202607300013).
    const limited = await enforceRateLimit(user.id, 'regenerate-piece');
    if (limited) return limited;

    let body: { piece_id?: unknown; instruction?: unknown };
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, 'invalid_input', 'Corpo da requisição não é JSON válido.');
    }

    const pieceId = typeof body.piece_id === 'string' ? body.piece_id.trim() : '';
    const instruction = typeof body.instruction === 'string' ? body.instruction.trim() : '';

    if (!pieceId) {
      return errorResponse(400, 'invalid_input', 'Informe piece_id.');
    }
    if (!instruction) {
      return errorResponse(
        400,
        'invalid_input',
        'Informe a instrução de regeneração (ex.: "mais provocador", "encurta a abertura").',
      );
    }
    if (instruction.length > MAX_INSTRUCTION_CHARS) {
      return errorResponse(
        400,
        'invalid_input',
        `Instrução muito longa (máx. ${MAX_INSTRUCTION_CHARS} caracteres).`,
      );
    }

    const service = createServiceClient();

    const { data: pieceData, error: pieceError } = await service
      .from('content_pieces')
      .select('id, job_id, channel_type, status, reference_model_id, reference_brand_colors, adapted_content')
      .eq('id', pieceId)
      .maybeSingle();
    if (pieceError) {
      return errorResponse(500, 'internal_error', `Falha ao carregar a peça: ${pieceError.message}`);
    }
    const piece = pieceData as PieceRow | null;
    if (!piece) {
      return errorResponse(404, 'not_found', 'Peça não encontrada.');
    }
    // "Gerar nova versão" arquiva a peça de origem no fim. Peça aprovada ou
    // publicada só muda com admin, e o arquivamento daqui usa a chave de serviço
    // (passa por fora do gatilho content_pieces_guarda_papel): recusa antes da IA.
    const recusa = await recusaPecaAprovada(service, user.id, piece.status);
    if (recusa) return errorResponse(403, 'forbidden', recusa);
    // peça de Reel do fluxo antigo: vídeo se cria em Vídeos (a saga recusaria depois de criar o job)
    if (piece.channel_type === CANAL_REEL) {
      return errorResponse(400, 'invalid_input', `${AVISO_REEL} Esta peça não ganha versão nova.`);
    }
    if (piece.status === 'archived') {
      return errorResponse(
        409,
        'invalid_state',
        'Esta peça já foi arquivada — regenere a versão mais recente.',
      );
    }

    const { data: jobData, error: jobError } = await service
      .from('generation_jobs')
      .select('id, prompt, classification, selected_angle, web_research, timings, reference_brand_colors')
      .eq('id', piece.job_id)
      .maybeSingle();
    if (jobError) {
      return errorResponse(500, 'internal_error', `Falha ao carregar o job: ${jobError.message}`);
    }
    const job = jobData as JobRow | null;
    if (!job) {
      return errorResponse(404, 'not_found', 'Job de origem da peça não encontrado.');
    }
    if (!job.classification || !job.selected_angle) {
      return errorResponse(
        409,
        'invalid_state',
        'O job de origem não tem briefing completo (classificação/ângulo) — gere uma peça nova em /criar.',
      );
    }

    // Briefing herdado, restrito ao canal desta peça: a regeneração não deve
    // reabrir a escolha de ângulo nem espalhar para outros canais.
    const classification: Classification = {
      ...job.classification,
      channel_types: [piece.channel_type],
      angles: [job.selected_angle],
      needs_angle_choice: false,
    };

    // Peça feita de um modelo de referência: a nova versão sai na mesma planta.
    // Peça em que o modelo foi pedido e não aplicado: tenta o modelo de novo, com
    // as cores do job de origem. Modelo que não existe mais não é herdado (o
    // pedido novo não pode apontar para ele): a nova versão sai no editorial.
    let modelo = modeloParaRegenerar(piece, job);
    if (modelo && !piece.reference_model_id) {
      const { data: existe } = await service
        .from('reference_models')
        .select('id')
        .eq('id', modelo.reference_model_id)
        .maybeSingle();
      if (!existe) modelo = null;
    }

    const { data: created, error: insertError } = await service
      .from('generation_jobs')
      .insert({
        prompt: job.prompt,
        status: 'created',
        classification,
        selected_angle: job.selected_angle,
        created_by: user.id,
        // Pesquisa web: herda o pedido do job original (busca NOVA — informação
        // fresca é o ponto da regeneração; não reusa o digest antigo).
        ...(job.web_research?.requested ? { web_research: { requested: true } } : {}),
        ...(modelo ?? {}),
        // Marcador de proveniência (fora do shape canônico de Classification,
        // mesma convenção do sample:true usado pelo tone-gate).
        // A nova versão escreve com a mesma escolha de voz da original ("Seguir a voz
        // da marca" desligado no Criar continua desligado aqui).
        timings: {
          regenerated_from: { piece_id: piece.id, job_id: job.id, instruction },
          ...(seguirMarcaDoJob(job) ? {} : { seguir_marca: false }),
          // a nova versão sai com o mesmo @ (F2): a conta da peça, senão a do job
          ...((): { conta?: unknown } => {
            const conta = lerConta(piece.adapted_content?.conta) ?? contaDoJob(job.timings);
            return conta ? { conta } : {};
          })(),
        },
      })
      .select('id')
      .single();
    if (insertError || !created) {
      return errorResponse(
        500,
        'internal_error',
        `Falha ao criar o job de regeneração: ${insertError?.message ?? 'sem retorno'}`,
      );
    }

    const newJobId = (created as { id: string }).id;

    // Pipeline em background: a peça nova chega na Biblioteca via Realtime.
    const work = (async () => {
      try {
        const status = await runSaga(newJobId, { from: 'retrieving', instruction });
        if (status === 'awaiting_review') {
          const { error: archiveError } = await service
            .from('content_pieces')
            .update({ status: 'archived' })
            .eq('id', piece.id)
            .eq('status', piece.status); // não sobrescreve decisão concorrente do usuário
          if (archiveError) {
            console.error(`[regenerate-piece] falha ao arquivar ${piece.id}:`, archiveError.message);
          }
        }
      } catch (err) {
        // runSaga já persiste o erro no job (status failed); a peça original
        // permanece como estava.
        console.error(`[regenerate-piece] regeneração de ${piece.id} falhou:`, err);
      }
    })();

    if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime) {
      EdgeRuntime.waitUntil(work);
    } else {
      void work;
    }

    return jsonResponse({ job_id: newJobId, piece_id: piece.id, status: 'processing' });
  } catch (err) {
    console.error('[regenerate-piece] erro inesperado:', err);
    const message = err instanceof Error ? err.message : 'Erro inesperado.';
    return errorResponse(500, 'internal_error', message);
  }
});
