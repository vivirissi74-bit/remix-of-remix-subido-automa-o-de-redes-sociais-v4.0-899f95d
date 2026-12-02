// edit-slide/retomar-fotos.ts — ação `retomar_fotos`: o lote de fotos que parou no meio
// (a função caiu sem gravar falha, 15/11/2026) é fechado e as fotos que nunca saíram são
// pedidas de novo pelo mesmo caminho da primeira leva (conector interno, IA inclusa,
// nunca chave de API). Troca de foto travada não é refeita sozinha: o lote fecha como
// falha naquele slide e o editor do slide oferece pedir de novo, na chave da pessoa.

import { jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { recusaPecaAprovada, temPapel, MSG_SEM_PAPEL } from '../_shared/papel.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { LOTE_PARADO_MINUTOS, loteParado, pedirFotos, retomadaDoLote, unidadesSemFoto } from '../_shared/fotos-automaticas.ts';

const MSG_FALHA = 'A foto parou no meio e não ficou pronta. Peça de novo.';
const MSG_SEM_RETOMAR = 'Não deu para criar as fotos agora. Tente de novo em alguns minutos.';

export async function atenderRetomarFotos(req: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await getUser(req);
  if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
  const service = createServiceClient();
  if (!(await temPapel(service, user.id))) return errorResponse(403, 'forbidden', MSG_SEM_PAPEL);
  const cheio = await enforceRateLimit(user.id, 'edit-slide');
  if (cheio) return cheio;
  const id = typeof body.piece_id === 'string' ? body.piece_id : '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return errorResponse(400, 'invalid_input', 'Peça inválida.');
  const { data } = await service.from('content_pieces').select('id, status, channel_type, adapted_content').eq('id', id).maybeSingle();
  const peca = data as { id: string; status: string; channel_type: string; adapted_content: Record<string, unknown> | null } | null;
  if (!peca) return errorResponse(404, 'not_found', 'Peça não encontrada.');
  // peça aprovada ou publicada: só administrador muda (a mesma regra do resto do edit-slide)
  const recusa = await recusaPecaAprovada(service, user.id, peca.status);
  if (recusa) return errorResponse(403, 'forbidden', recusa);
  const adapted = peca.adapted_content ?? {};
  const job = adapted.slide_images_job as { status?: string; started_at?: string; alvos?: number[]; feitos?: number[]; done?: number; total?: number } | undefined;
  // lote andando (relógio da tela adiantado, outra aba já retomou), pronto ou com falha
  // gravada: nada a fazer, a tela relê o estado de agora
  if (!job || !loteParado(job, Date.now())) return jsonResponse({ ok: true, retomadas: 0, andando: true });

  const decisao = retomadaDoLote(job, unidadesSemFoto(peca.channel_type, adapted));
  // fecha o lote parado pelo mesmo update condicional do claim (se outra aba já
  // retomou, com lote novo andando, não mexe)
  const fechar = async (fim: Record<string, unknown>) => {
    const { data: fechou } = await service.rpc('claim_slide_images_batch', {
      _piece_id: peca.id,
      _job: { ...job, ...fim, ended_at: new Date().toISOString() },
      _stale_minutes: LOTE_PARADO_MINUTOS,
    });
    return fechou === true;
  };
  if (decisao.fim === 'pronto') {
    // todas as fotos saíram e a função caiu antes de gravar o fim
    const fechou = await fechar({ status: 'done' });
    return jsonResponse({ ok: true, retomadas: 0, ...(fechou ? {} : { andando: true }) });
  }
  if (decisao.fim === 'falhou') {
    // troca de foto (ou "regerar") que parou: falha naqueles slides, com o pedir de novo do editor
    const fechou = await fechar({ status: 'error', error: MSG_FALHA, failed_indexes: decisao.falharam });
    return jsonResponse({ ok: true, retomadas: 0, ...(fechou ? {} : { andando: true }) });
  }
  // primeira leva que parou: pede as que faltam primeiro (o claim do generate-image
  // assume o lote vencido); só fecha como falha se o pedido não sair
  const composicao = (job as { composition?: string }).composition === 'background' ? 'background' : 'inline';
  const r = await pedirFotos(service as never, peca.id, decisao.refazer, fetch, false, composicao);
  if (!r.ok) {
    console.warn(`[edit-slide] retomar_fotos ${peca.id}: ${r.mensagem ?? 'sem mensagem'}`);
    await fechar({ status: 'error', error: MSG_FALHA, failed_indexes: [] });
    return errorResponse(502, 'provider_error', MSG_SEM_RETOMAR);
  }
  return jsonResponse({ ok: true, retomadas: decisao.refazer.length });
}
