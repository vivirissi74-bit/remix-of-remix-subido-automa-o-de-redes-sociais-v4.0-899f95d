import { assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { avisoDoTeste, chaveRecusada, CHAVES_COM_TESTE, classificarResposta, testarChave } from '../../functions/store-secret/teste-chave.ts';

type Chamada = { url: string; method: string; headers: Record<string, string> };

function falso(status: number, corpo = '{}', chamadas: Chamada[] = []): typeof fetch {
  return ((url: string | URL | Request, init?: RequestInit) => {
    chamadas.push({
      url: String(url),
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
    });
    return Promise.resolve(new Response(corpo, { status }));
  }) as typeof fetch;
}

Deno.test('chave aceita pelo provedor', async () => {
  assertEquals(await testarChave('OPENAI_API_KEY', 'sk-teste', falso(200)), 'ok');
});

Deno.test('401 sem mais nada é chave inválida ou digitada errada', async () => {
  for (const name of CHAVES_COM_TESTE) {
    assertEquals(await testarChave(name, 'chave', falso(401, '{"error":"Invalid API key"}')), 'invalida', name);
  }
});

Deno.test('diferencia revogada, sem permissão e sem saldo', () => {
  assertEquals(classificarResposta(401, '{"error":{"message":"This API key has been revoked"}}'), 'revogada');
  assertEquals(classificarResposta(401, '{"error":"API key expired"}'), 'revogada');
  assertEquals(classificarResposta(401, '{"detail":{"status":"invalid_api_key"}}'), 'invalida');
  assertEquals(classificarResposta(401, '{"detail":{"status":"missing_permissions","message":"missing the permission user_read"}}'), 'sem_permissao');
  assertEquals(classificarResposta(403, '{"error":{"message":"You have insufficient permissions for this operation"}}'), 'sem_permissao');
  assertEquals(classificarResposta(403, ''), 'sem_permissao');
  assertEquals(classificarResposta(402, '{"error":"Add a payment method"}'), 'sem_saldo');
  assertEquals(classificarResposta(429, '{"error":{"code":"insufficient_quota"}}'), 'sem_saldo');
  assertEquals(classificarResposta(403, '{"error":"Your credit balance is too low"}'), 'sem_saldo');
});

Deno.test('só inválida, revogada e sem permissão deixam de gravar', () => {
  assertEquals(['ok', 'invalida', 'revogada', 'sem_permissao', 'sem_saldo', 'sem_resposta', 'sem_teste'].filter((t) => chaveRecusada(t as never)), ['invalida', 'revogada', 'sem_permissao']);
});

Deno.test('provedor fora do ar ou no limite não recusa a chave', async () => {
  for (const status of [429, 500, 503]) {
    assertEquals(await testarChave('OPENAI_API_KEY', 'sk-teste', falso(status)), 'sem_resposta', String(status));
  }
  const semRede = (() => Promise.reject(new TypeError('network'))) as typeof fetch;
  assertEquals(await testarChave('OPENAI_API_KEY', 'sk-teste', semRede), 'sem_resposta');
});

Deno.test('provedor sem chamada gratuita conhecida não é chamado', async () => {
  const chamadas: Chamada[] = [];
  for (const name of ['ANTHROPIC_API_KEY', 'HIGGSFIELD_API_KEY', 'TREG_API_TOKEN', 'TAVILY_API_KEY', 'FIRECRAWL_API_KEY', 'XAI_API_KEY', 'APIFY_TOKEN', 'RENDER_WORKER_TOKEN', 'ELEVEN_VOICE_ID']) {
    assertEquals(await testarChave(name, 'valor', falso(200, '{}', chamadas)), 'sem_teste', name);
  }
  assertEquals(chamadas.length, 0);
});

Deno.test('toda chamada de teste é leitura (GET) num endereço de conta ou listagem', async () => {
  const chamadas: Chamada[] = [];
  for (const name of CHAVES_COM_TESTE) await testarChave(name, 'segredo', falso(200, '{}', chamadas));
  assertEquals(chamadas.length, CHAVES_COM_TESTE.length);
  assertEquals(chamadas.map((c) => c.method), chamadas.map(() => 'GET'));
  assertEquals(chamadas.map((c) => c.url).sort(), [
    'https://api.elevenlabs.io/v1/user/subscription',
    'https://api.heygen.com/v3/users/me',
    'https://api.openai.com/v1/models',
    'https://api.replicate.com/v1/account',
    'https://zernio.com/api/v1/profiles',
  ]);
});

Deno.test('a chave vai só no cabeçalho, nunca no endereço', async () => {
  const chamadas: Chamada[] = [];
  for (const name of CHAVES_COM_TESTE) await testarChave(name, 'SEGREDO123', falso(200, '{}', chamadas));
  for (const c of chamadas) assertEquals(c.url.includes('SEGREDO123'), false, c.url);
});

Deno.test('cada motivo tem a sua frase, com o próximo passo e sem texto do provedor', () => {
  const frases = (['invalida', 'revogada', 'sem_permissao', 'sem_saldo', 'sem_resposta'] as const).map((t) => avisoDoTeste('OPENAI_API_KEY', t)!);
  assertEquals(new Set(frases).size, 5);
  assertStringIncludes(frases[0], 'não existe ou foi digitada errada');
  assertStringIncludes(frases[0], 'Nada foi salvo');
  assertStringIncludes(frases[1], 'revogada ou expirou');
  assertStringIncludes(frases[2], 'não tem permissão');
  assertStringIncludes(frases[3], 'Chave salva');
  assertStringIncludes(frases[3], 'sem saldo');
  assertStringIncludes(frases[4], 'não deu para conferir agora');
  assertStringIncludes(frases[4], 'a OpenAI não respondeu');
  assertEquals(avisoDoTeste('OPENAI_API_KEY', 'ok'), null);
  assertEquals(avisoDoTeste('TREG_API_TOKEN', 'sem_teste'), null);
});

Deno.test('Anthropic: conferida pela sonda de fora (cliente de IA), nunca por fetch daqui', async () => {
  const chamadas: Chamada[] = [];
  const com = (r: { status: number; corpo: string } | null) =>
    testarChave('ANTHROPIC_API_KEY', 'sk-ant-x', falso(200, '{}', chamadas), { ANTHROPIC_API_KEY: () => Promise.resolve(r) });
  assertEquals(await com({ status: 200, corpo: '' }), 'ok');
  assertEquals(await com({ status: 401, corpo: 'invalid x-api-key' }), 'invalida');
  assertEquals(await com({ status: 403, corpo: 'permission_error' }), 'sem_permissao');
  assertEquals(await com({ status: 400, corpo: 'Your credit balance is too low' }), 'sem_saldo');
  assertEquals(await com(null), 'sem_resposta');
  assertEquals(chamadas.length, 0);
  // sem a sonda (como nos outros testes), a chave não é chamada
  assertEquals(await testarChave('ANTHROPIC_API_KEY', 'sk-ant-x', falso(200, '{}', chamadas)), 'sem_teste');
  assertStringIncludes(avisoDoTeste('ANTHROPIC_API_KEY', 'invalida')!, 'A Anthropic recusou esta chave');
});

Deno.test('chave da OpenAI vencida (expired_secret_key, relato de 24/11/2026): não grava e diz que expirou', async () => {
  const corpo = '{"error":{"message":"Your API key has expired. Create a new API key to continue.","type":"invalid_request_error","code":"expired_secret_key"}}';
  const teste = await testarChave('OPENAI_API_KEY', 'sk-vencida', falso(401, corpo));
  assertEquals(teste, 'revogada');
  assertEquals(chaveRecusada(teste), true);
  const frase = avisoDoTeste('OPENAI_API_KEY', teste)!;
  assertStringIncludes(frase, 'expirou');
  assertStringIncludes(frase, 'Nada foi salvo');
  assertEquals(frase.includes('sk-vencida'), false);
  // a OpenAI fora do ar na hora de salvar: grava e avisa que não deu para conferir
  const semRede = (() => Promise.reject(new TypeError('network'))) as typeof fetch;
  const fora = await testarChave('OPENAI_API_KEY', 'sk-nova', semRede);
  assertEquals([fora, chaveRecusada(fora)], ['sem_resposta', false]);
  assertStringIncludes(avisoDoTeste('OPENAI_API_KEY', fora)!, 'Chave salva');
});
