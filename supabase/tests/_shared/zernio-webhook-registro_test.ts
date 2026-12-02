import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { ZernioError } from '../../functions/_shared/zernio.ts';
import {
  configSemContaAntiga,
  contasVisiveisEstrito,
  formatosSemContaAntiga,
  guardadoFoiRecusado,
  registrarWebhook,
  registroNaoEDestaConta,
  type ZernioCall,
} from '../../functions/_shared/zernio-webhook-registro.ts';

const payload = { name: 'Automação de Redes Sociais', url: 'https://x.supabase.co/functions/v1/zernio-webhook', secret: 's', events: ['post.published'] };

type Chamada = { method: string; id?: string };
function zernio(respostas: (c: Chamada) => unknown): { call: ZernioCall; feitas: Chamada[] } {
  const feitas: Chamada[] = [];
  const call: ZernioCall = (_path, options) => {
    const c = { method: options?.method ?? 'GET', id: (options?.body as { id?: string } | undefined)?.id };
    feitas.push(c);
    try {
      return Promise.resolve(respostas(c) as Record<string, unknown>);
    } catch (err) {
      return Promise.reject(err);
    }
  };
  return { call, feitas };
}

Deno.test('registro guardado aceito: só o PUT, mesmo id', async () => {
  const { call, feitas } = zernio(() => ({}));
  const r = await registrarWebhook(call, 'wh_antigo', payload);
  assertEquals(r, { webhookId: 'wh_antigo', trocouDeRegistro: false });
  assertEquals(feitas, [{ method: 'PUT', id: 'wh_antigo' }, { method: 'GET', id: undefined }]);
});

for (const status of [400, 403, 404]) {
  Deno.test(`chave de outra conta (PUT ${status}): cria um registro novo`, async () => {
    const { call, feitas } = zernio((c) => {
      if (c.method === 'PUT') throw new ZernioError(status, `http_${status}`, 'Webhook not found');
      if (c.method === 'GET') return { webhooks: [] };
      return { webhook: { _id: 'wh_novo' } };
    });
    const r = await registrarWebhook(call, 'wh_antigo', payload);
    assertEquals(r, { webhookId: 'wh_novo', trocouDeRegistro: true });
    assertEquals(feitas.map((c) => c.method), ['PUT', 'GET', 'POST']);
  });
}

Deno.test('a conta nova já tem registro para o nosso endereço: reaproveita, sem POST', async () => {
  const { call, feitas } = zernio((c) => {
    if (c.method === 'PUT' && c.id === 'wh_antigo') throw new ZernioError(400, 'http_400', 'Invalid webhook');
    if (c.method === 'GET') return { webhooks: [{ _id: 'wh_outro', url: 'https://outro' }, { _id: 'wh_da_conta', url: payload.url }] };
    return {};
  });
  const r = await registrarWebhook(call, 'wh_antigo', payload);
  assertEquals(r, { webhookId: 'wh_da_conta', trocouDeRegistro: true });
  assertEquals(feitas.map((c) => c.method), ['PUT', 'GET', 'PUT']);
});

Deno.test('a lista falha: segue para o POST', async () => {
  const { call } = zernio((c) => {
    if (c.method === 'PUT') throw new ZernioError(400, 'http_400', 'x');
    if (c.method === 'GET') throw new ZernioError(500, 'http_500', 'x');
    return { id: 'wh_novo' };
  });
  assertEquals((await registrarWebhook(call, 'wh_antigo', payload)).webhookId, 'wh_novo');
});

Deno.test('sem registro guardado: cria', async () => {
  const { call, feitas } = zernio((c) => (c.method === 'GET' ? [] : { webhook: { id: 'wh_1' } }));
  const r = await registrarWebhook(call, null, payload);
  assertEquals(r, { webhookId: 'wh_1', trocouDeRegistro: false });
  assertEquals(feitas.map((c) => c.method), ['GET', 'POST']);
});

for (const status of [401, 402, 429, 500]) {
  Deno.test(`erro da chave, do plano ou do Zernio (${status}): não cria outro, o erro sobe`, async () => {
    const { call, feitas } = zernio(() => { throw new ZernioError(status, `http_${status}`, 'x'); });
    await assertRejects(() => registrarWebhook(call, 'wh_antigo', payload), ZernioError);
    assertEquals(feitas.length, 1);
  });
}

Deno.test('registros repetidos com o nosso endereço: todos recebem o segredo novo', async () => {
  const { call, feitas } = zernio((c) => {
    if (c.method === 'GET') return { webhooks: [{ _id: 'wh_antigo', url: payload.url }, { _id: 'wh_b', url: payload.url }, { _id: 'wh_c', url: payload.url }, null] };
    return {};
  });
  const r = await registrarWebhook(call, 'wh_antigo', payload);
  assertEquals(r.webhookId, 'wh_antigo');
  assertEquals(feitas.filter((c) => c.method === 'PUT').map((c) => c.id), ['wh_antigo', 'wh_b', 'wh_c']);
});

Deno.test('repetido que não atualiza não derruba o registro bom', async () => {
  const { call } = zernio((c) => {
    if (c.method === 'GET') return { webhooks: [{ _id: 'wh_b', url: payload.url }] };
    if (c.id === 'wh_b') throw new ZernioError(500, 'http_500', 'x');
    return {};
  });
  assertEquals((await registrarWebhook(call, 'wh_antigo', payload)).webhookId, 'wh_antigo');
});

Deno.test('POST 2xx sem id: vale se a lista seguinte mostra o registro', async () => {
  let gets = 0;
  const { call } = zernio((c) => {
    if (c.method === 'GET') return ++gets === 1 ? { webhooks: [] } : { webhooks: [{ id: 'wh_achado', url: payload.url }] };
    return null;
  });
  assertEquals((await registrarWebhook(call, null, payload)).webhookId, 'wh_achado');
});

Deno.test('POST 2xx sem id e a lista não mostra: erro claro, sem TypeError', async () => {
  const { call } = zernio((c) => (c.method === 'GET' ? { webhooks: [] } : null));
  const err = await assertRejects(() => registrarWebhook(call, null, payload), ZernioError, 'não confirmou');
  assertEquals(guardadoFoiRecusado(err), false);
});

Deno.test('id guardado recusado e o resto falha: o erro sai marcado (quem chama zera o id)', async () => {
  const { call } = zernio((c) => {
    if (c.method === 'GET') return { webhooks: [] };
    throw new ZernioError(c.method === 'PUT' ? 400 : 500, 'x', 'x');
  });
  const err = await assertRejects(() => registrarWebhook(call, 'wh_antigo', payload), ZernioError);
  assertEquals(guardadoFoiRecusado(err), true);
});

Deno.test('erro no próprio id guardado (500): não sai marcado', async () => {
  const { call } = zernio(() => { throw new ZernioError(500, 'x', 'x'); });
  const err = await assertRejects(() => registrarWebhook(call, 'wh_antigo', payload), ZernioError);
  assertEquals(guardadoFoiRecusado(err), false);
});

function contas(respostas: (query: Record<string, string>) => unknown): ZernioCall {
  return (_path, options) => {
    try {
      return Promise.resolve(respostas(options?.query ?? {}) as Record<string, unknown>);
    } catch (err) {
      return Promise.reject(err);
    }
  };
}

Deno.test('listagem estrita: junta todas as listas', async () => {
  const call = contas((q) => ({ accounts: [{ _id: q.profileId ? 'do_profile' : q.includeOverLimit ? 'acima' : 'normal' }] }));
  assertEquals([...(await contasVisiveisEstrito(call, 'p1'))].sort(), ['acima', 'do_profile', 'normal']);
  assertEquals([...(await contasVisiveisEstrito(call, null))].sort(), ['acima', 'normal']);
});

Deno.test('listagem estrita: uma sublista que falha aborta (nada é limpo)', async () => {
  const call = contas((q) => {
    if (q.includeOverLimit) throw new ZernioError(500, 'x', 'x');
    return { accounts: [{ _id: 'a' }] };
  });
  await assertRejects(() => contasVisiveisEstrito(call, null), ZernioError);
});

Deno.test('formatos: sai só a conta que a chave não enxerga', () => {
  const mapa = { nova: { formats: ['instagram_reel'] }, antiga: { formats: ['instagram_reel'] } };
  assertEquals(formatosSemContaAntiga(mapa, new Set(['nova'])), { nova: { formats: ['instagram_reel'] } });
  assertEquals(formatosSemContaAntiga(mapa, new Set(['nova', 'antiga'])), null);
});

Deno.test('canal: tira só o zernio_account_id de conta que sumiu', () => {
  assertEquals(configSemContaAntiga({ zernio_account_id: 'antiga', outro: 1 }, new Set(['nova'])), { outro: 1 });
  assertEquals(configSemContaAntiga({ zernio_account_id: 'nova' }, new Set(['nova'])), null);
  assertEquals(configSemContaAntiga({ outro: 1 }, new Set()), null);
  assertEquals(configSemContaAntiga(null, new Set()), null);
});

Deno.test('PUT recusado e POST também: o erro do POST sobe (o Vault não muda)', async () => {
  const { call } = zernio((c) => {
    if (c.method === 'GET') return {};
    throw new ZernioError(400, 'http_400', c.method === 'POST' ? 'events inválidos' : 'x');
  });
  await assertRejects(() => registrarWebhook(call, 'wh_antigo', payload), ZernioError, 'events inválidos');
});

Deno.test('registroNaoEDestaConta só vale para erro do Zernio', () => {
  assertEquals(registroNaoEDestaConta(new Error('rede')), false);
  assertEquals(registroNaoEDestaConta(new ZernioError(400, 'c', 'm')), true);
});
