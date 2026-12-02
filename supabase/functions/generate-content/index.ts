// generate-content — ponto de entrada da geração por comando livre (rota /criar).
// Contrato: docs/07-contratos-backend.md §3.1; saga em docs/06-arquitetura-ia.md §3.
//
// Deploy config: verify_jwt = true
//   (supabase/config.toml → [functions.generate-content] verify_jwt = true;
//    deploy via Lovable MCP — 07-contratos-backend.md §9)
//
// POST { prompt, channel_types?, web_search?, seguir_marca? } → 200 { job_id, status: 'classifying' }
// web_search=true liga a etapa `researching` da saga (pesquisa web reativa sobre a
// pauta — docs/06-arquitetura-ia.md §5.4). Indisponível/falhou → o job segue sem
// pesquisa, com o motivo em generation_jobs.web_research.
// Auth: autenticado (verify_jwt = true no gateway + getUser aqui).
// Fluxo: valida prompt → INSERT generation_jobs (status 'created', created_by =
// user.id, via service role — RLS não permite insert do client) → responde
// IMEDIATAMENTE e roda a saga em background (EdgeRuntime.waitUntil):
//   classifying (Roteador, structured output) → needs_angle_choice=true →
//   awaiting_angle e PARA (frontend escolhe via resume-job); senão
//   selected_angle = angles[0] → retrieving → … → awaiting_review.
// Falha do background NUNCA vira HTTP error — vira status 'failed' + error no
// job, visível em /criar via Realtime.
// App neutro (F1, 22/11/2026): a saga não lê a marca, então a leitura da marca
// em andamento não trava mais o Criar.

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { runSaga } from '../_shared/saga.ts';
import { ehAdmin, MSG_SEM_PAPEL, temPapel } from '../_shared/papel.ts';
import { CHANNEL_TYPES, type ChannelType } from '../_shared/types.ts';
import { lerConta } from '../_shared/conta-da-peca.ts';
import { AVISO_REEL, CANAIS_DE_PECA, pediuSoReel, semReel } from '../_shared/canais.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const MAX_PROMPT_CHARS = 4000;

interface GenerateContentRequest {
  prompt?: unknown;
  channel_types?: unknown;
  web_search?: unknown;
  /** A peça fica na fila para o Claude da pessoa, pela assinatura. Nada gera aqui. */
  pedir_ao_claude?: unknown;
  /** Modelo de referência (Biblioteca › Modelos): a peça sai na planta dele. */
  reference_model_id?: unknown;
  /** Com modelo: usar as cores e fontes da marca no lugar das da referência. */
  reference_brand_colors?: unknown;
  /**
   * Legado: o interruptor "Seguir a voz da marca" saiu do Criar (F1). A saga não lê
   * a marca; o valor só fica gravado no job quando vem.
   */
  seguir_marca?: unknown;
  /** "Para qual conta?" (opcional, F2): { accountId, username, name } da conta do Zernio. */
  conta?: unknown;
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
    const limited = await enforceRateLimit(user.id, 'generate-content');
    if (limited) return limited;

    let body: GenerateContentRequest;
    try {
      body = (await req.json()) as GenerateContentRequest;
    } catch (_err) {
      return errorResponse(400, 'invalid_input', 'Body JSON inválido.');
    }

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) {
      return errorResponse(400, 'invalid_input', 'Campo prompt é obrigatório e não pode ser vazio.');
    }
    if (prompt.length > MAX_PROMPT_CHARS) {
      return errorResponse(
        400,
        'invalid_input',
        `Prompt acima do limite de ${MAX_PROMPT_CHARS} caracteres.`,
      );
    }

    let requestedChannels: ChannelType[] | undefined;
    if (body.channel_types !== undefined) {
      if (
        !Array.isArray(body.channel_types) ||
        body.channel_types.some((c) => !CHANNEL_TYPES.includes(c as ChannelType))
      ) {
        return errorResponse(
          400,
          'invalid_input',
          `channel_types inválido — valores aceitos: ${CANAIS_DE_PECA.join(', ')}.`,
        );
      }
      // o Reel saiu do Criar (13/11/2026): só Reel recusa antes de criar o job; pedido
      // misto (geração antiga refeita) segue sem ele, como na saga
      if (pediuSoReel(body.channel_types as ChannelType[])) {
        return errorResponse(400, 'invalid_input', `${AVISO_REEL} Aqui, escolha outro formato.`);
      }
      requestedChannels = semReel(body.channel_types as ChannelType[]);
    }

    // Modelo de referência: por enquanto a planta é do carrossel do Instagram.
    // O formato vem do modelo, então o pedido vale só para esse canal (a
    // conferência de canal ligado, abaixo, cobre o resto).
    let referenceModelId: string | null = null;
    if (body.reference_model_id !== undefined && body.reference_model_id !== null) {
      if (
        typeof body.reference_model_id !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.reference_model_id)
      ) {
        return errorResponse(400, 'invalid_input', 'Modelo inválido.');
      }
      if (body.pedir_ao_claude === true) {
        return errorResponse(400, 'invalid_input', 'Por enquanto a peça com modelo é escrita pela IA inclusa. Troque o Texto ou tire o modelo.');
      }
      referenceModelId = body.reference_model_id;
      requestedChannels = ['instagram_carousel'];
    }
    // app neutro (F2, 22/11/2026): "usar as cores e fontes da marca" saiu; o modelo manda no visual
    const referenceBrandColors = false;

    // Criação do job SEMPRE via service role (RLS: insert só pela edge function).
    const supabase = createServiceClient();

    // F3 (docs/multi-marcas.md 6.3, C2): formato pedido sai mesmo desligado. "Ligado" é só
    // onde o sistema cria sozinho; a saga usa só os formatos pedidos. Sai o 409 e a
    // ligação automática do carrossel com modelo.
    if (body.pedir_ao_claude === true) {
      // o Claude que atende a fila é o do administrador, com as ferramentas de serviço:
      // só administrador enfileira trabalho para ele
      if (!(await ehAdmin(supabase, user.id))) {
        return errorResponse(403, 'forbidden', 'Só administradores pedem ao Claude da assinatura.');
      }
      const { data: pedido, error: erroPedido } = await supabase.from('generation_jobs').insert({
        prompt,
        status: 'created',
        created_by: user.id,
        // origem 'criar': pedido ao Claude da assinatura (conector personalizado); nunca cai para outro modelo
        // a conta escolhida segue no pedido: o carrossel que o Claude entrega sai com o @ dela (F2)
        timings: {
          pedido_claude: { formato: 'instagram_carousel', origem: 'criar' },
          ...(lerConta(body.conta) ? { conta: lerConta(body.conta) } : {}),
        },
      }).select('id').single();
      if (erroPedido || !pedido) return errorResponse(500, 'internal_error', 'Falha ao criar o pedido.');
      return jsonResponse({ job_id: (pedido as { id: string }).id, status: 'created' });
    }

    if (referenceModelId) {
      const { data: model } = await supabase
        .from('reference_models')
        .select('id, status')
        .eq('id', referenceModelId)
        .maybeSingle();
      if (!model) return errorResponse(404, 'not_found', 'Esse modelo não existe mais. Escolha outro em Modelo.');
      if ((model as { status: string }).status !== 'ready') {
        return errorResponse(409, 'invalid_state', 'Esse modelo ainda está em análise. Espere ficar pronto ou escolha outro.');
      }
    }

    const webSearchRequested = body.web_search === true;
    // Os formatos escolhidos ficam no job: quem retoma (tentar de novo, vigia)
    // roda a saga de novo e precisa deles, senão a retomada entrega outros canais.
    const timings: Record<string, unknown> = {
      ...(requestedChannels && requestedChannels.length > 0
        ? { requested_channel_types: requestedChannels }
        : {}),
      ...(typeof body.seguir_marca === 'boolean' ? { seguir_marca: body.seguir_marca } : {}),
    };
    // a conta escolhida dá o @ do slide (F2); inválida ou ausente = sem @
    const conta = lerConta(body.conta);
    if (conta) timings.conta = conta;
    const { data, error } = await supabase
      .from('generation_jobs')
      .insert({
        prompt,
        status: 'created',
        created_by: user.id,
        ...(webSearchRequested ? { web_research: { requested: true } } : {}),
        ...(referenceModelId
          ? { reference_model_id: referenceModelId, reference_brand_colors: referenceBrandColors }
          : {}),
        ...(Object.keys(timings).length > 0 ? { timings } : {}),
      })
      .select('id')
      .single();
    if (error || !data) {
      console.error('[generate-content] falha ao criar job:', error?.message);
      return errorResponse(500, 'internal_error', 'Falha ao criar o job de geração.');
    }
    const jobId = (data as { id: string }).id;

    // Endereço da instância: os agendamentos (invoke_*) precisam dele e, num remix
    // novo, ele só era gravado quando Radar, métricas ou vídeo rodavam uma vez.
    // A primeira geração também grava; se já existe, não toca.
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    if (supabaseUrl) {
      const { error: urlError } = await supabase
        .from('app_settings')
        .upsert({ key: 'instance_url', value: { url: supabaseUrl } }, { onConflict: 'key', ignoreDuplicates: true });
      if (urlError) console.warn('[generate-content] instance_url não gravada:', urlError.message);
    }

    // Saga em background — a resposta sai antes; o frontend acompanha via Realtime.
    const task = runSaga(jobId, {
      from: 'classifying',
      // passa a geração a um processo novo entre etapas pesadas (limite de 400 s por processo)
      revezar: true,
      ...(requestedChannels ? { requested_channel_types: requestedChannels } : {}),
    }).catch((err) => console.error(`[generate-content] saga do job ${jobId} falhou:`, err));
    if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime) {
      EdgeRuntime.waitUntil(task);
    } else {
      void task;
    }

    return jsonResponse({ job_id: jobId, status: 'classifying' });
  } catch (err) {
    console.error('[generate-content] erro inesperado:', err);
    return errorResponse(500, 'internal_error', 'Falha inesperada ao iniciar a geração.');
  }
});
