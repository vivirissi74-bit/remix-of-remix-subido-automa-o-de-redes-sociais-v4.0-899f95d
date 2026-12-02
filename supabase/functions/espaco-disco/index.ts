// espaco-disco — o disco do banco desta instância, para o card Espaço (só admin, só leitura).
//
// O banco não sabe o tamanho do próprio disco (pg_database_size dá só os dados, ~1/6 do que o
// painel do Lovable mostra). O endereço de métricas do Supabase sabe: o volume `/data` é o disco
// do banco. Medido em 09/11/2026: tamanho 1,93 GiB (o plano de 2 GB), tamanho − disponível =
// 0,33 GB, o mesmo número do painel (Database › Manage › Settings › Database storage). Aumentar o
// banco no Lovable aumenta o volume, então o card acompanha sozinho.
//
// Devolve só três números; nada das métricas sai daqui.

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { lerDisco } from './disco.ts';

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;
  try {
    const user = await getUser(req);
    if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    const service = createServiceClient();
    const { data: isAdmin } = await service.rpc('has_role', { _user_id: user.id, _role: 'admin' });
    if (isAdmin !== true) return errorResponse(403, 'forbidden', 'Só administradores veem o espaço.');

    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const res = await fetch(`${url}/customer/v1/privileged/metrics`, {
      headers: { Authorization: `Basic ${btoa(`service_role:${key}`)}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return errorResponse(502, 'metrics_unavailable', 'Não deu para ler o disco agora.');
    const disco = lerDisco(await res.text());
    if (!disco) return errorResponse(502, 'disk_not_found', 'Não deu para ler o disco agora.');
    return jsonResponse({ ...disco, lido_em: new Date().toISOString() });
  } catch (err) {
    console.error('espaco-disco', err);
    return errorResponse(500, 'internal_error', 'Não deu para ler o disco agora.');
  }
});
