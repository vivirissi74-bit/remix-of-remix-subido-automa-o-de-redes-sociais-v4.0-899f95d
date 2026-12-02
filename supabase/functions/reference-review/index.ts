// reference-review — revê a planta de UM slide de um modelo de referência e
// devolve o slide corrigido (não grava nada). Só a `reference-model` chama, com
// o segredo do servidor (x-cron-secret): nunca o navegador.
//
// Existe como função separada por causa do teto de processamento por processo:
// dentro da análise, a revisão derrubava a função ("CPU Time exceeded",
// 11/11/2026). Aqui cada chamada abre um slide só.
//
// Entrada: { id, index, total, raw } — o modelo, a posição do slide e a leitura
// dele. Saída: { raw, problemas, corrigido, pulada, plan?, check?, tokens }.
//
// { id, medir: true, index } — mede a tipografia de UM slide de um modelo já
// pronto na imagem guardada (sem IA) e devolve o slide medido; não grava. É o que
// leva a medição aos modelos analisados antes de 13/11/2026: a saga chama um
// slide por vez quando o modelo ainda não tem `tipografia`, fecha a escala do
// post e grava. Saída: { slide, fatores, proporcao }.
//
// { id, vigiar: true, execucao } — acompanha em segundo plano UMA execução da
// leitura de um modelo e pede a retomada à reference-model quando ela para de
// bater o ponto (_shared/reference-resume.ts). Responde 202 na hora.

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient } from '../_shared/supabase.ts';
import { baixarArquivo } from '../_shared/arquivos.ts';
import { prepareStoredSlide, storedFine } from '../_shared/reference-images.ts';
import { MAX_SLIDES, tidyPlan, type VisualModel } from '../_shared/reference-plan.ts';
import { applyMeasuredType, type MeasuredSlide } from '../_shared/reference-type.ts';
import { reviewSlide } from '../_shared/reference-review.ts';
import { segredoIgual } from '../_shared/segredo-igual.ts';
import { afterAsk, WATCH_MAX_MS, watchDecision } from '../_shared/reference-resume.ts';

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

/** De quanto em quanto tempo o vigia olha a linha do modelo. */
const WATCH_EVERY_MS = 15_000;

/**
 * Vigia UMA execução da leitura de um modelo (reference-model). Roda aqui, em
 * outro processo, porque a leitura que estoura o teto de processamento leva o
 * processo inteiro junto, sem gravar erro: quem está dentro dele não tem como
 * perceber. O vigia só espera e consulta a linha; quando a batida da leitura
 * para, pede a retomada à reference-model e termina (a retomada chama outro
 * vigia). Termina também quando o modelo fica pronto, falha ou muda de execução.
 * Retomada recusada (a leitura voltou a dar sinal) ou pedido que não chegou:
 * segue vigiando, até WATCH_ASK_MAX pedidos. Vive WATCH_MAX_MS; o teto real de
 * relógio da plataforma não foi medido (ver _shared/reference-resume.ts).
 */
async function vigiar(service: ReturnType<typeof createServiceClient>, id: string, execucao: string, segredo: string): Promise<void> {
  const ate = Date.now() + WATCH_MAX_MS;
  let asked = 0;
  while (Date.now() < ate) {
    await new Promise((resolve) => setTimeout(resolve, WATCH_EVERY_MS));
    const { data, error } = await service
      .from('reference_models')
      .select('status, updated_at, analysis')
      .eq('id', id)
      .maybeSingle();
    if (error) continue; // consulta que falhou não é leitura parada
    const decision = watchDecision(data as { status: string; updated_at: string; analysis: unknown } | null, execucao, Date.now());
    if (decision === 'stop') return;
    if (decision === 'wait') continue;
    const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    let status: number | null = null;
    try {
      const res = await fetch(`${Deno.env.get('SUPABASE_URL') ?? ''}/functions/v1/reference-model`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}`, apikey: chave, 'x-cron-secret': segredo },
        body: JSON.stringify({ action: 'retomar', id }),
        signal: AbortSignal.timeout(30_000),
      });
      await res.body?.cancel();
      status = res.status;
    } catch (err) {
      console.warn(`[reference-review] ${id}: pedido de retomada não chegou:`, err instanceof Error ? err.message : err);
    }
    asked += 1;
    const next = afterAsk(status, asked);
    console.info(`[reference-review] ${id}: leitura parada, retomada pedida (resposta ${status ?? 'nenhuma'}, pedido ${asked})`);
    if (next !== 'keep') return;
  }
}

const BUCKET = 'renders';

/**
 * Mede a tipografia de UM slide de um modelo pronto na imagem guardada. Não
 * chama IA e não grava: quem chamou junta os slides e grava (saga.ts).
 */
async function medir(service: ReturnType<typeof createServiceClient>, id: string, rawIndex: unknown): Promise<Response> {
  const index = Number.isInteger(rawIndex) ? (rawIndex as number) : -1;
  const { data } = await service
    .from('reference_models')
    .select('status, slide_paths, visual_model')
    .eq('id', id)
    .maybeSingle();
  const row = data as { status: string; slide_paths: string[]; visual_model: VisualModel | null } | null;
  const plan = row?.visual_model?.slides?.[index];
  const path = row?.slide_paths?.[index];
  if (!row || row.status !== 'ready' || !plan || !path) return errorResponse(404, 'not_found', 'Slide não encontrado.');
  const blob = await baixarArquivo(service, BUCKET, path);
  const fine = await storedFine(new Uint8Array(await blob.arrayBuffer()));
  const measured: MeasuredSlide = applyMeasuredType(tidyPlan(plan), fine);
  return jsonResponse({ ...measured, proporcao: fine.height / fine.width });
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return errorResponse(405, 'method_not_allowed', 'Use POST.');
  try {
    const service = createServiceClient();
    const { data: segredo } = await service.rpc('get_vault_secret', { _name: 'VIDEO_CRON_SECRET' });
    if (!segredoIgual(req.headers.get('x-cron-secret'), segredo)) {
      return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    }
    let body: Record<string, unknown>;
    try {
      body = (await req.json()) as Record<string, unknown>;
    } catch {
      return errorResponse(400, 'invalid_input', 'Pedido inválido.');
    }
    const id = typeof body.id === 'string' && UUID.test(body.id) ? body.id : null;
    if (id && body.medir === true) return await medir(service, id, body.index);
    if (id && body.vigiar === true) {
      const execucao = typeof body.execucao === 'string' ? body.execucao : '';
      if (!execucao) return errorResponse(400, 'invalid_input', 'Pedido inválido.');
      const task = vigiar(service, id, execucao, segredo as string).catch((err) =>
        console.warn(`[reference-review] ${id}: vigia parou:`, err instanceof Error ? err.message : err),
      );
      if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime) EdgeRuntime.waitUntil(task);
      return jsonResponse({ ok: true }, 202);
    }
    const index = Number.isInteger(body.index) ? (body.index as number) : -1;
    const total = Number.isInteger(body.total) ? (body.total as number) : 0;
    const raw = body.raw && typeof body.raw === 'object' ? (body.raw as Record<string, unknown>) : null;
    if (!id || index < 0 || total < 1 || index >= total || total > MAX_SLIDES || !raw) {
      return errorResponse(400, 'invalid_input', 'Pedido inválido.');
    }
    const { data } = await service.from('reference_models').select('slide_paths').eq('id', id).maybeSingle();
    const path = (data as { slide_paths?: string[] } | null)?.slide_paths?.[index];
    if (!path) return errorResponse(404, 'not_found', 'Slide não encontrado.');
    const blob = await baixarArquivo(service, BUCKET, path);
    const slide = await prepareStoredSlide(new Uint8Array(await blob.arrayBuffer()));
    const tokens = { input_tokens: 0, output_tokens: 0 };
    const reviewed = await reviewSlide(raw, slide, index, total, tokens);
    console.info(`[reference-review] ${id}: slide ${index + 1} revisto, ${reviewed.problemas.length} problema(s), corrigido=${reviewed.corrigido}`);
    return jsonResponse({ ...reviewed, tokens });
  } catch (err) {
    console.error('[reference-review] falhou:', err instanceof Error ? (err.stack ?? err.message) : String(err));
    return errorResponse(500, 'internal', 'Não deu para concluir.');
  }
});
