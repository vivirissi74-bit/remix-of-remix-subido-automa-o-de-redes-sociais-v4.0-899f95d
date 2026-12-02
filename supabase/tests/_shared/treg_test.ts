import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { isFatalTregError, tregCall, TregError } from '../../functions/_shared/treg.ts';

/** fetch de mentira: guarda o pedido e devolve a resposta combinada. */
function fake(response: () => Response) {
  const seen: { url: string; headers: Record<string, string>; method: string }[] = [];
  const impl = ((input: string | URL | Request, init?: RequestInit) => {
    seen.push({
      url: String(input),
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>)),
      method: init?.method ?? 'GET',
    });
    return Promise.resolve(response());
  }) as typeof fetch;
  return { seen, impl };
}

const input = {
  endpoint: 'scrapecreators.x.v1-instagram-post',
  query: { url: 'https://www.instagram.com/p/abc/', trim: 'true' },
  maxUsd: 0.005,
};

Deno.test('monta a chamada com token, teto de gasto e a consulta', async () => {
  const { seen, impl } = fake(
    () =>
      new Response('{"ok":true}', {
        status: 200,
        headers: { 'x-treg-cost-micro': '1880', 'x-treg-call-id': 'abc123' },
      }),
  );
  const result = await tregCall('tok_segredo', { ...input, idempotencyKey: 'modelo-1' }, { fetch: impl });
  assertEquals(result, { body: { ok: true }, cost_usd: 0.00188, call_id: 'abc123' });
  assertEquals(
    seen[0].url,
    'https://treg.to/call/scrapecreators.x.v1-instagram-post?url=https%3A%2F%2Fwww.instagram.com%2Fp%2Fabc%2F&trim=true',
  );
  assertEquals(seen[0].method, 'GET');
  assertEquals(seen[0].headers['X-Treg-Token'], 'tok_segredo');
  assertEquals(seen[0].headers['X-Treg-Route-Max-Cost'], '0.005');
  assertEquals(seen[0].headers['Idempotency-Key'], 'modelo-1');
});

Deno.test('sem cabeçalho de custo, o custo fica desconhecido', async () => {
  const { impl } = fake(() => new Response('{}', { status: 200 }));
  assertEquals((await tregCall('t', input, { fetch: impl })).cost_usd, null);
});

Deno.test('traduz cada recusa do Treg em motivo com próximo passo', async () => {
  const casos: [number, string, string][] = [
    [401, '{"detail":"not authenticated"}', 'invalid_token'],
    [402, '{"error":"insufficient_balance","balance_micro":0}', 'no_balance'],
    [402, '{"error":"route_max_cost"}', 'ceiling'],
    [403, '{"error":"funds_required"}', 'no_balance'],
    [429, '{"error":"provider_rate_limited","retry_after_s":30}', 'rate_limited'],
    [502, '{"error":"route_failed"}', 'upstream'],
    [400, '{"detail":"bad url"}', 'failed'],
  ];
  for (const [status, body, code] of casos) {
    const { impl } = fake(() => new Response(body, { status }));
    const erro = await assertRejects(() => tregCall('t', input, { fetch: impl }), TregError);
    assertEquals(erro.code, code, `${status} ${body}`);
    // a mensagem é da tela: nunca o texto cru do provedor
    assertEquals(erro.message.includes('{'), false);
  }
});

Deno.test('2xx com falha do provedor e corpo que não é JSON viram erro', async () => {
  const falhou = fake(() => new Response('{}', { status: 200, headers: { 'x-treg-upstream-failed': '1' } }));
  assertEquals((await assertRejects(() => tregCall('t', input, { fetch: falhou.impl }), TregError)).code, 'upstream');
  const html = fake(() => new Response('<html>', { status: 200 }));
  assertEquals((await assertRejects(() => tregCall('t', input, { fetch: html.impl }), TregError)).code, 'upstream');
});

Deno.test('endpoint fora do formato nem sai para a rede', async () => {
  const { seen, impl } = fake(() => new Response('{}'));
  await assertRejects(() => tregCall('t', { ...input, endpoint: '../admin' }, { fetch: impl }), TregError);
  assertEquals(seen.length, 0);
});

Deno.test('sem saldo e token inválido não adianta tentar outro provedor', () => {
  assertEquals(isFatalTregError(new TregError(402, 'no_balance')), true);
  assertEquals(isFatalTregError(new TregError(401, 'invalid_token')), true);
  assertEquals(isFatalTregError(new TregError(502, 'upstream')), false);
  assertEquals(isFatalTregError(new Error('x')), false);
});

Deno.test('ferramenta roteada: POST com o corpo JSON e o teto no cabeçalho', async () => {
  const bodies: unknown[] = [];
  const impl = ((input: string | URL | Request, init?: RequestInit) => {
    bodies.push({ url: String(input), method: init?.method, body: init?.body, headers: init?.headers });
    return Promise.resolve(new Response('{"output":{"posts":[]}}', { status: 200 }));
  }) as typeof fetch;
  await tregCall(
    't',
    { endpoint: 'treg.linkedin.user.posts', query: {}, body: { linkedin_handle: 'maria-s', limit: 50 }, maxUsd: 0.02 },
    { fetch: impl },
  );
  const seen = bodies[0] as { url: string; method: string; body: string; headers: Record<string, string> };
  assertEquals(seen.url, 'https://treg.to/call/treg.linkedin.user.posts');
  assertEquals(seen.method, 'POST');
  assertEquals(JSON.parse(seen.body), { linkedin_handle: 'maria-s', limit: 50 });
  assertEquals(seen.headers['Content-Type'], 'application/json');
  assertEquals(seen.headers['X-Treg-Route-Max-Cost'], '0.02');
});
