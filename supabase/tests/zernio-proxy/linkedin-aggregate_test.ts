import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { ZernioError } from '../../functions/_shared/zernio.ts';
import {
  atenderPerfilDoLinkedin,
  formaDaResposta,
  pedidoDoPerfil,
  recusaDoPerfil,
  semDadoPessoal,
  type RecusaDoPerfil,
} from '../../functions/zernio-proxy/linkedin-aggregate.ts';

Deno.test('monta o caminho com a conta e repassa agregação e período', () => {
  assertEquals(
    pedidoDoPerfil({
      accountId: '64f0c2a9e1b2c3d4e5f60718',
      aggregation: 'daily',
      fromDate: '2026-10-25',
      toDate: '2026-11-24',
      metrics: 'impressions',
      page: 2,
    }),
    {
      path: '/v1/accounts/64f0c2a9e1b2c3d4e5f60718/linkedin-aggregate-analytics',
      query: { aggregation: 'DAILY', fromDate: '2026-10-25', toDate: '2026-11-24' },
    },
  );
  // sem agregação nem período, o Zernio usa o padrão dele
  assertEquals(pedidoDoPerfil({ accountId: 'conta_123' }), {
    path: '/v1/accounts/conta_123/linkedin-aggregate-analytics',
    query: {},
  });
});

Deno.test('conta fora do formato não vira caminho (nada de ../ nem barra)', () => {
  for (const accountId of ['../analytics', 'abc/def', 'curta', '', 42, null]) {
    assertEquals(pedidoDoPerfil({ accountId }), { erro: 'Conta inválida.' });
  }
  assertEquals(pedidoDoPerfil(null), { erro: 'Conta inválida.' });
  assertEquals(pedidoDoPerfil('conta_123'), { erro: 'Conta inválida.' });
});

Deno.test('período ou agregação fora do formato é recusado, não trocado em silêncio', () => {
  assertEquals(pedidoDoPerfil({ accountId: 'conta_123', fromDate: '25/10/2026' }), {
    erro: 'Período inválido. Use AAAA-MM-DD.',
  });
  assertEquals(pedidoDoPerfil({ accountId: 'conta_123', toDate: 20261124 }), {
    erro: 'Período inválido. Use AAAA-MM-DD.',
  });
  assertEquals(pedidoDoPerfil({ accountId: 'conta_123', aggregation: 'WEEKLY' }), {
    erro: 'Agregação inválida. Use TOTAL ou DAILY.',
  });
});

// ── Recusas: estado da tela, com o motivo ──────────────────────────────────────

Deno.test('403 sem a permissão do perfil: reconectar (code no corpo, com error em texto)', () => {
  // corpo da documentação: o zernioFetch fica com http_403 e guarda o corpo em details
  const corpo = {
    error: 'Missing required scope',
    code: 'missing_scope',
    requiredScope: 'r_member_postAnalytics',
    action: 'reconnect',
  };
  const reconectar: RecusaDoPerfil = { blocked: 'reconnect', motivo: 'missing_scope' };
  assertEquals(recusaDoPerfil(403, 'http_403', 'Missing required scope', corpo), reconectar);
  assertEquals(recusaDoPerfil(403, 'missing_scope', 'Zernio respondeu 403.', undefined), reconectar);
  assertEquals(recusaDoPerfil(403, 'http_403', 'x', { error: { code: 'missing_scope' } }), reconectar);
  assertEquals(recusaDoPerfil(403, 'http_403', 'x', { action: 'reconnect' }), reconectar);
});

Deno.test('403 com details próprio: o corpo não chega, mas a mensagem basta', () => {
  // { error: "...", code: "missing_scope", details: {...} }: o zernioFetch guarda só o details
  for (const mensagem of [
    'Missing required scope',
    'Please reconnect the account',
    'Token lacks r_member_postAnalytics',
    'Insufficient permissions for member analytics',
  ]) {
    assertEquals(recusaDoPerfil(403, 'http_403', mensagem, { hint: 'x' }), {
      blocked: 'reconnect',
      motivo: 'missing_scope',
    });
  }
});

Deno.test('outro 403 e erros do servidor seguem como erro, com o motivo do log', () => {
  assertEquals(recusaDoPerfil(403, 'forbidden', 'Forbidden', { error: 'Forbidden' }), {
    blocked: null,
    motivo: 'forbidden',
  });
  assertEquals(recusaDoPerfil(500, 'http_500', 'Zernio respondeu 500.', {}).blocked, null);
  assertEquals(recusaDoPerfil(502, 'http_502', 'Bad gateway', {}).motivo, 'upstream');
  assertEquals(recusaDoPerfil(429, 'rate_limited', 'Too many requests', {}), {
    blocked: null,
    motivo: 'rate_limited',
  });
  assertEquals(recusaDoPerfil(401, 'http_401', 'Unauthorized', {}), { blocked: null, motivo: 'other' });
});

Deno.test('402: plano, ou pagamento quando a frase fala de pagamento', () => {
  assertEquals(recusaDoPerfil(402, 'http_402', 'Analytics add-on required', {}), {
    blocked: 'plan',
    motivo: 'plan',
  });
  assertEquals(recusaDoPerfil(402, 'http_402', 'Add a payment method to continue', {}), {
    blocked: 'plan',
    motivo: 'payment',
  });
  assertEquals(recusaDoPerfil(402, 'http_402', 'x', { error: 'Billing issue: card declined' }).motivo, 'payment');
});

Deno.test('unsupported só quando a conta não é perfil pessoal, ou 404', () => {
  assertEquals(recusaDoPerfil(400, 'http_400', 'Org accounts should use /v1/analytics instead', {}), {
    blocked: 'unsupported',
    motivo: 'not_personal',
  });
  assertEquals(recusaDoPerfil(400, 'http_400', 'Company pages are not supported', {}).motivo, 'not_personal');
  assertEquals(recusaDoPerfil(400, 'http_400', 'Only personal profiles', {}).blocked, 'unsupported');
  assertEquals(recusaDoPerfil(404, 'http_404', 'Account not found', {}), {
    blocked: 'unsupported',
    motivo: 'not_found',
  });
});

Deno.test('400 de validação (data, intervalo, parâmetro) é erro de verdade, não unsupported', () => {
  for (const mensagem of [
    'fromDate must be in YYYY-MM-DD format',
    'Date range cannot exceed 90 days',
    'Invalid aggregation parameter',
  ]) {
    assertEquals(recusaDoPerfil(400, 'http_400', mensagem, {}), {
      blocked: null,
      motivo: 'invalid_request',
    });
  }
});

Deno.test('a mensagem do log sai sem e-mail, @, id e data', () => {
  const limpo = semDadoPessoal(
    'Account 64f0c2a9e1b2c3d4e5f60718 (fulano@exemplo.com, @fulano) failed on 2026-11-21T10:00:00Z',
  );
  assert(!limpo.includes('64f0c2a9e1b2c3d4e5f60718'));
  assert(!limpo.includes('fulano'));
  assert(!limpo.includes('2026-11-21'));
  // o nome da permissão (sem dígito) fica: é o que diagnostica
  assertEquals(semDadoPessoal('missing r_member_postAnalytics'), 'missing r_member_postAnalytics');
  assertEquals(semDadoPessoal('x'.repeat(500)).length, 200);
});

// ── A forma da resposta (log da resposta 200) ─────────────────────────────────

Deno.test('a forma traz só chaves e tipos: nada de valor, @, id ou data', () => {
  const forma = formaDaResposta({
    accountId: '64f0c2a9e1b2c3d4e5f60718',
    username: 'fulano',
    aggregation: 'DAILY',
    analytics: {
      impressions: [{ date: '2026-11-21', count: 120 }],
      reactions: { '2026-11-21': 9, '2026-11-22': 3 },
      comments: [],
      shares: [['2026-11-21', 1]],
      saves: { total: 4, daily: [{ dateRange: { start: '2026-11-21' }, metricValue: 2 }] },
    },
    skippedMetrics: ['sends'],
  });
  assertEquals(forma, {
    topo: {
      accountId: 'string',
      username: 'string',
      aggregation: 'string',
      analytics: 'object',
      skippedMetrics: 'array',
    },
    analytics: {
      impressions: { tipo: 'array', primeiro: { date: 'string', count: 'number' } },
      reactions: { tipo: 'object', chaves: { '<data>': 'number' } },
      comments: { tipo: 'array', primeiro: null },
      shares: { tipo: 'array', primeiro: ['string', 'number'] },
      saves: { tipo: 'object', chaves: { total: 'number', daily: 'array' } },
    },
  });
  const texto = JSON.stringify(forma);
  for (const segredo of ['64f0c2a9', 'fulano', '2026-11', '120', 'DAILY', 'sends']) {
    assert(!texto.includes(segredo), `vazou ${segredo}`);
  }
});

Deno.test('a forma de um objeto por dia e de resposta sem analytics', () => {
  assertEquals(formaDaResposta({ analytics: [{ date: '2026-11-21', IMPRESSION: 3 }] }), {
    topo: { analytics: 'array' },
    analytics: { tipo: 'array', primeiro: { date: 'string', IMPRESSION: 'number' } },
  });
  assertEquals(formaDaResposta({ data: 1 }), { topo: { data: 'number' }, analytics: { tipo: 'undefined' } });
  assertEquals(formaDaResposta(null), { tipo: 'null' });
});

// ── O relatório com o fetch simulado (o zernioFetch de verdade) ───────────────

const CONTA = { accountId: '64f0c2a9e1b2c3d4e5f60718', aggregation: 'DAILY', fromDate: '2026-10-25', toDate: '2026-11-24' };

async function comFetch(
  status: number,
  corpo: unknown,
  rodar: (logs: { info: string[]; warn: string[] }) => Promise<void>,
): Promise<void> {
  const fetchOriginal = globalThis.fetch;
  const { info, warn } = console;
  const logs = { info: [] as string[], warn: [] as string[] };
  globalThis.fetch = (() =>
    Promise.resolve(new Response(JSON.stringify(corpo), { status }))) as typeof fetch;
  console.info = (...args: unknown[]) => void logs.info.push(args.map(String).join(' '));
  console.warn = (...args: unknown[]) => void logs.warn.push(args.map(String).join(' '));
  try {
    await rodar(logs);
  } finally {
    globalThis.fetch = fetchOriginal;
    console.info = info;
    console.warn = warn;
  }
}

Deno.test('200: repassa a resposta e registra só a forma', async () => {
  const corpo = { accountId: CONTA.accountId, analytics: { impressions: [{ date: '2026-11-21', count: 7 }] } };
  await comFetch(200, corpo, async (logs) => {
    const res = await atenderPerfilDoLinkedin('sk_teste', CONTA);
    assertEquals(res.status, 200);
    assertEquals(await res.json(), corpo);
    assertEquals(logs.info.length, 1);
    assert(logs.info[0].includes('"impressions"'));
    assert(!logs.info[0].includes(CONTA.accountId));
    assert(!logs.info[0].includes('2026-11-21'));
  });
});

Deno.test('403 com details próprio vira reconnect, com motivo e log', async () => {
  const corpo = { error: 'Missing required scope', code: 'missing_scope', details: { requiredScope: 'r_member_postAnalytics' } };
  await comFetch(403, corpo, async (logs) => {
    const res = await atenderPerfilDoLinkedin('sk_teste', CONTA);
    assertEquals(res.status, 200);
    assertEquals(await res.json(), { blocked: 'reconnect', motivo: 'missing_scope' });
    assertEquals(logs.warn.length, 1);
    assert(logs.warn[0].includes('"status":403'));
    assert(logs.warn[0].includes('"motivo":"missing_scope"'));
  });
});

Deno.test('402 de pagamento vira plan com motivo payment', async () => {
  await comFetch(402, { error: 'Add a payment method to use analytics' }, async () => {
    const res = await atenderPerfilDoLinkedin('sk_teste', CONTA);
    assertEquals(await res.json(), { blocked: 'plan', motivo: 'payment' });
  });
});

Deno.test('429 e 400 de validação seguem como erro (a tela cai na leitura de sempre), com log', async () => {
  await comFetch(429, { error: 'Too many requests' }, async (logs) => {
    const err = await assertRejects(() => atenderPerfilDoLinkedin('sk_teste', CONTA), ZernioError);
    assertEquals(err.status, 429);
    assert(logs.warn[0].includes('"motivo":"rate_limited"'));
  });
  await comFetch(400, { error: 'Date range cannot exceed 90 days' }, async (logs) => {
    const err = await assertRejects(() => atenderPerfilDoLinkedin('sk_teste', CONTA), ZernioError);
    assertEquals(err.status, 400);
    assert(logs.warn[0].includes('"motivo":"invalid_request"'));
  });
});

Deno.test('pedido inválido não chega ao Zernio', async () => {
  let chamou = false;
  const res = await atenderPerfilDoLinkedin('sk_teste', { accountId: '../x' }, () => {
    chamou = true;
    return Promise.resolve({});
  });
  assertEquals(res.status, 400);
  assertEquals(chamou, false);
});
