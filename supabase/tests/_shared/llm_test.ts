import { assertEquals } from 'jsr:@std/assert@1';

import { schemaRecusado } from '../../functions/_shared/llm.ts';

const schema = { type: 'object' };

Deno.test('schema recusado pelo provedor repete uma vez por instrução', () => {
  assertEquals(schemaRecusado(schema, true, 'output_config.format.schema: minItems not supported'), true);
});

Deno.test('sem schema, erro que não é 400 ou conta sem crédito não repete', () => {
  assertEquals(schemaRecusado(undefined, true, 'bad request'), false);
  assertEquals(schemaRecusado(schema, false, 'overloaded'), false);
  assertEquals(schemaRecusado(schema, true, 'Your credit balance is too low'), false);
});

Deno.test('429 da OpenAI por falta de saldo não é limite por minuto', async () => {
  const { semSaldoNoProvedor, detalheDoProvedor } = await import('../../functions/_shared/llm.ts');
  const semSaldo = '{"error":{"message":"You exceeded your current quota, please check your plan and billing details.","type":"insufficient_quota","code":"insufficient_quota"}}';
  const limite = '{"error":{"message":"Rate limit reached for gpt-image-1 in organization org-AbC123xyz on images per minute: Limit 5, Used 5, Requested 1. Please try again in 12s.","type":"requests","code":"rate_limit_exceeded"}}';
  if (!semSaldoNoProvedor(semSaldo)) throw new Error('insufficient_quota é falta de saldo');
  if (semSaldoNoProvedor(limite)) throw new Error('rate_limit_exceeded é limite por minuto');
  if (semSaldoNoProvedor('')) throw new Error('sem detalhe não é falta de saldo');
  // o texto de limite por minuto do Gemini fala em "quota": no gateway incluso e em outros provedores não é falta de saldo
  const gemini = '{"error":{"code":429,"message":"You exceeded your current quota, please check your plan and billing details.","status":"RESOURCE_EXHAUSTED"}}';
  if (semSaldoNoProvedor(gemini, 'lovable-gateway')) throw new Error('gateway incluso nunca é conta sem saldo');
  if (semSaldoNoProvedor(gemini, 'google')) throw new Error('limite do Gemini não é falta de saldo');
  if (semSaldoNoProvedor(semSaldo, 'lovable-gateway')) throw new Error('gateway incluso nunca é conta sem saldo, nem com o código');
  if (!semSaldoNoProvedor(semSaldo, 'anthropic')) throw new Error('insufficient_quota vale para qualquer chave própria');
  const limpo = detalheDoProvedor(limite);
  if (limpo.includes('org-AbC123xyz')) throw new Error('o identificador da organização não vai para o registro');
  if (!limpo.includes('images per minute')) throw new Error('o motivo fica');
  if (limpo.length > 240) throw new Error('detalhe curto');
});

// ── Imagens no chat e referências na geração de imagem (13/11/2026) ──────────
// Regra da etapa: tudo aditivo. Sem os campos novos, o pedido HTTP a cada
// provedor sai byte a byte como saía (os corpos esperados abaixo são literais).

import { assert, assertRejects } from 'jsr:@std/assert@1';

import {
  chat, erroDeTamanho, formularioDeEdicao, generateImageWith, imagemAceitaReferencia, imagemObedeceAoTamanho, LlmError, mensagensAnthropic, mensagensOpenAi,
  MSG_SEM_VISAO, partesDeImagem, TamanhoRecusadoError, type ChatMessage, type VisionPart,
} from '../../functions/_shared/llm.ts';

interface Pedido {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** Troca o fetch por respostas prontas e devolve os pedidos feitos aos provedores. */
async function comFetch<T>(respostas: Array<() => Response>, tarefa: () => Promise<T>): Promise<{ saida: T; pedidos: Pedido[] }> {
  const original = globalThis.fetch;
  const pedidos: Pedido[] = [];
  const chaves = { LOVABLE_API_KEY: 'chave-gateway', OPENAI_API_KEY: 'chave-openai', XAI_API_KEY: 'chave-xai' };
  const antes = Object.fromEntries(Object.keys(chaves).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(chaves)) Deno.env.set(k, v);
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    // o cofre (Supabase) não existe no teste: a chave vem do ambiente
    if (!/lovable\.dev|openai\.com|x\.ai/.test(url)) return Promise.resolve(new Response('{}', { status: 404 }));
    pedidos.push({ url, headers: { ...(init?.headers as Record<string, string>) }, body: init?.body });
    const proxima = respostas.shift();
    if (!proxima) throw new Error(`pedido a mais: ${url}`);
    return Promise.resolve(proxima());
  }) as typeof fetch;
  try {
    return { saida: await tarefa(), pedidos };
  } finally {
    globalThis.fetch = original;
    for (const [k, v] of Object.entries(antes)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

const json = (corpo: unknown, status = 200, headers: Record<string, string> = {}) => () =>
  new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json', ...headers } });
const respostaDoChat = (content: string) => json({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 3, completion_tokens: 2 } });
const respostaDeImagem = json({ data: [{ b64_json: 'QUJD' }] });

const MENSAGENS: ChatMessage[] = [
  { role: 'system', content: 'Regras.' },
  { role: 'user', content: 'Pedido.' },
];
const SCHEMA = { type: 'object', additionalProperties: false, properties: { ok: { type: 'string' } }, required: ['ok'] };
const IMAGENS: VisionPart[] = [
  { type: 'text', text: 'SLIDE COMO ESTÁ NA TELA' },
  { type: 'image', media_type: 'image/png', data: 'AAAA' },
];
const PARTES_ESPERADAS = [
  { type: 'text', text: 'SLIDE COMO ESTÁ NA TELA' },
  { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
  { type: 'text', text: 'Pedido.' },
];

Deno.test('chat sem imagens: o corpo do pedido ao gateway, à OpenAI e ao Grok é o de sempre', async () => {
  const casos = [
    {
      provider: { driver: 'lovable-gateway' as const, model: 'google/gemini-2.5-pro' },
      url: 'https://ai.gateway.lovable.dev/v1/chat/completions',
      auth: 'Bearer chave-gateway',
      semSchema: '{"model":"google/gemini-3.8-flash","messages":[{"role":"system","content":"Regras."},{"role":"user","content":"Pedido."}],"max_tokens":16000,"stream":false}',
      comSchema: '{"model":"google/gemini-3.8-flash","messages":[{"role":"system","content":"Regras."},{"role":"user","content":"Pedido."}],"max_tokens":16000,"stream":false,"response_format":{"type":"json_schema","json_schema":{"name":"response","strict":true,"schema":{"type":"object","additionalProperties":false,"properties":{"ok":{"type":"string"}},"required":["ok"]}}}}',
    },
    {
      provider: { driver: 'openai' as const, model: 'gpt-x' },
      url: 'https://api.openai.com/v1/chat/completions',
      auth: 'Bearer chave-openai',
      semSchema: '{"model":"gpt-x","messages":[{"role":"system","content":"Regras."},{"role":"user","content":"Pedido."}],"max_completion_tokens":16000,"stream":false}',
      comSchema: '{"model":"gpt-x","messages":[{"role":"system","content":"Regras."},{"role":"user","content":"Pedido."}],"max_completion_tokens":16000,"stream":false,"response_format":{"type":"json_schema","json_schema":{"name":"response","strict":true,"schema":{"type":"object","additionalProperties":false,"properties":{"ok":{"type":"string"}},"required":["ok"]}}}}',
    },
    {
      provider: { driver: 'xai' as const, model: 'grok-4.7' },
      url: 'https://api.x.ai/v1/chat/completions',
      auth: 'Bearer chave-xai',
      semSchema: '{"model":"grok-4.7","messages":[{"role":"system","content":"Regras."},{"role":"user","content":"Pedido."}],"max_completion_tokens":16000,"stream":false}',
      comSchema: '{"model":"grok-4.7","messages":[{"role":"system","content":"Regras."},{"role":"user","content":"Pedido."}],"max_completion_tokens":16000,"stream":false,"response_format":{"type":"json_schema","json_schema":{"name":"response","strict":true,"schema":{"type":"object","additionalProperties":false,"properties":{"ok":{"type":"string"}},"required":["ok"]}}}}',
    },
  ];
  for (const caso of casos) {
    // sem o campo e com a lista vazia: o mesmo corpo
    for (const images of [undefined, [] as VisionPart[]]) {
      const livre = await comFetch([respostaDoChat('oi')], () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: caso.provider, images }));
      assertEquals(livre.pedidos.length, 1);
      assertEquals(livre.pedidos[0].url, caso.url);
      assertEquals(livre.pedidos[0].headers, { 'Content-Type': 'application/json', Authorization: caso.auth });
      assertEquals(livre.pedidos[0].body, caso.semSchema);
      assertEquals(livre.saida.content, 'oi');
      assertEquals(Object.keys(livre.saida).sort(), ['content', 'model', 'parsed', 'provider', 'usage']);
    }
    const estruturado = await comFetch([respostaDoChat('{"ok":"sim"}')], () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: caso.provider, schema: SCHEMA }));
    assertEquals(estruturado.pedidos[0].body, caso.comSchema);
    assertEquals(estruturado.saida.parsed, { ok: 'sim' });
  }
});

Deno.test('chat com imagens: rótulo e imagem entram na última mensagem do usuário, antes do texto', async () => {
  for (const provider of [
    { driver: 'lovable-gateway' as const, model: 'google/gemini-2.5-pro' },
    { driver: 'openai' as const, model: 'gpt-x' },
    { driver: 'xai' as const, model: 'grok-4.7' },
  ]) {
    const r = await comFetch([respostaDoChat('{"ok":"sim"}')], () => chat({ role_hint: 'generator', messages: MENSAGENS, provider, schema: SCHEMA, images: IMAGENS }));
    const corpo = JSON.parse(r.pedidos[0].body as string);
    assertEquals(corpo.messages, [{ role: 'system', content: 'Regras.' }, { role: 'user', content: PARTES_ESPERADAS }]);
    // a saída estruturada segue no pedido
    assertEquals(corpo.response_format.json_schema.schema, SCHEMA);
    assertEquals(r.saida.parsed, { ok: 'sim' });
  }
});

Deno.test('chat com imagens: a volta para JSON por instrução reenvia as imagens', async () => {
  for (const provider of [
    { driver: 'lovable-gateway' as const, model: 'google/gemini-2.5-pro' },
    { driver: 'openai' as const, model: 'gpt-x' },
  ]) {
    const r = await comFetch(
      [json({ error: 'schema' }, 400), respostaDoChat('{"ok":"sim"}')],
      () => chat({ role_hint: 'generator', messages: MENSAGENS, provider, schema: SCHEMA, images: IMAGENS }),
    );
    assertEquals(r.pedidos.length, 2);
    const segundo = JSON.parse(r.pedidos[1].body as string);
    assertEquals(segundo.response_format, undefined);
    assertEquals(segundo.messages[1], { role: 'user', content: PARTES_ESPERADAS });
    assertEquals(segundo.messages[2].role, 'system');
    assertEquals(r.saida.parsed, { ok: 'sim' });
  }
});

Deno.test('chat com imagens: modelo que não lê imagem é erro claro, nunca resposta só pelo texto', async () => {
  // Grok recusa o pedido: nada de repetir sem as imagens
  const recusado = comFetch(
    [json({ error: 'image input not supported' }, 400)],
    () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: { driver: 'xai', model: 'grok-4.3' }, images: IMAGENS }),
  );
  const erro = await assertRejects(() => recusado, LlmError, MSG_SEM_VISAO);
  assertEquals([erro.code, erro.status], ['invalid_config', 400]);
  // WebP no Grok (só JPEG e PNG): recusa antes de qualquer pedido
  const webp = comFetch([], () => chat({
    role_hint: 'generator', messages: MENSAGENS, provider: { driver: 'xai', model: 'grok-4.7' },
    images: [{ type: 'image', media_type: 'image/webp', data: 'AAAA' }],
  }));
  await assertRejects(() => webp, LlmError, 'JPEG ou PNG');
  // sem imagens, um 400 continua sendo o erro do provedor de sempre
  const semImagem = comFetch([json({ error: 'x' }, 400)], () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: { driver: 'xai', model: 'grok-4.3' } }));
  const comum = await assertRejects(() => semImagem, LlmError);
  assertEquals(comum.code, 'provider_error');
});

// ── Raciocínio mínimo (17/11/2026): só o gateway traduz; recusado (400), repete sem ──────────

const GATEWAY = { driver: 'lovable-gateway' as const, model: 'google/gemini-3.8-flash' };
const CORPO_DO_GATEWAY_COM_RACIOCINIO =
  '{"model":"google/gemini-3.8-flash","messages":[{"role":"system","content":"Regras."},{"role":"user","content":"Pedido."}],"max_tokens":16000,"stream":false,"reasoning_effort":"low","response_format":{"type":"json_schema","json_schema":{"name":"response","strict":true,"schema":{"type":"object","additionalProperties":false,"properties":{"ok":{"type":"string"}},"required":["ok"]}}}}';

Deno.test('raciocínio mínimo: o gateway manda reasoning_effort "low"; sem o campo, o pedido de sempre', async () => {
  const com = await comFetch([respostaDoChat('{"ok":"sim"}')], () =>
    chat({ role_hint: 'generator', messages: MENSAGENS, provider: GATEWAY, schema: SCHEMA, raciocinio: 'minimo' }));
  assertEquals(com.pedidos.length, 1);
  assertEquals(com.pedidos[0].body, CORPO_DO_GATEWAY_COM_RACIOCINIO);
  assertEquals(com.saida.parsed, { ok: 'sim' });
  assertEquals(com.saida.raciocinio, 'minimo');
  // sem schema também
  const livre = await comFetch([respostaDoChat('oi')], () =>
    chat({ role_hint: 'generator', messages: MENSAGENS, provider: GATEWAY, raciocinio: 'minimo' }));
  assertEquals(JSON.parse(livre.pedidos[0].body as string).reasoning_effort, 'low');
  assertEquals(livre.saida.raciocinio, 'minimo');
  // sem o campo: nem o parâmetro no corpo, nem o campo na resposta
  const sem = await comFetch([respostaDoChat('{"ok":"sim"}')], () =>
    chat({ role_hint: 'generator', messages: MENSAGENS, provider: GATEWAY, schema: SCHEMA }));
  assertEquals(sem.pedidos[0].body, CORPO_DO_GATEWAY_COM_RACIOCINIO.replace(',"reasoning_effort":"low"', ''));
  assert(!('raciocinio' in sem.saida));
});

Deno.test('raciocínio mínimo: o gateway recusa (400), a chamada repete uma vez sem o parâmetro e não cai', async () => {
  // com schema: a repetição mantém o formato estruturado
  const recusou = await comFetch([json({ error: 'reasoning_effort not supported' }, 400), respostaDoChat('{"ok":"sim"}')], () =>
    chat({ role_hint: 'generator', messages: MENSAGENS, provider: GATEWAY, schema: SCHEMA, raciocinio: 'minimo' }));
  assertEquals(recusou.pedidos.length, 2);
  assertEquals(recusou.pedidos[0].body, CORPO_DO_GATEWAY_COM_RACIOCINIO);
  assertEquals(recusou.pedidos[1].body, CORPO_DO_GATEWAY_COM_RACIOCINIO.replace(',"reasoning_effort":"low"', ''));
  assertEquals(recusou.saida.parsed, { ok: 'sim' });
  assertEquals(recusou.saida.raciocinio, 'padrao');
  // o 400 era do formato estruturado: a repetição sem o raciocínio recusa de novo e vale a volta para o JSON por instrução
  const formato = await comFetch(
    [json({ error: 'x' }, 400), json({ error: 'schema' }, 400), respostaDoChat('{"ok":"sim"}')],
    () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: GATEWAY, schema: SCHEMA, raciocinio: 'minimo' }),
  );
  assertEquals(formato.pedidos.length, 3);
  const terceiro = JSON.parse(formato.pedidos[2].body as string);
  assertEquals([terceiro.response_format, terceiro.reasoning_effort], [undefined, undefined]);
  assertEquals(formato.saida.parsed, { ok: 'sim' });
  assertEquals(formato.saida.raciocinio, 'padrao');
  // sem schema: repete sem o parâmetro; um segundo 400 é o erro do provedor de sempre
  const livre = await comFetch([json({ error: 'x' }, 400), respostaDoChat('oi')], () =>
    chat({ role_hint: 'generator', messages: MENSAGENS, provider: GATEWAY, raciocinio: 'minimo' }));
  assertEquals(livre.pedidos.length, 2);
  assertEquals(JSON.parse(livre.pedidos[1].body as string).reasoning_effort, undefined);
  assertEquals(livre.saida.content, 'oi');
  assertEquals(livre.saida.raciocinio, 'padrao');
  const duasVezes = comFetch([json({ error: 'x' }, 400), json({ error: 'y' }, 400)], () =>
    chat({ role_hint: 'generator', messages: MENSAGENS, provider: GATEWAY, raciocinio: 'minimo' }));
  const erro = await assertRejects(() => duasVezes, LlmError);
  assertEquals(erro.code, 'provider_error');
  // sem o campo, um 400 sem schema continua sendo erro na hora, sem repetir
  const semCampo = comFetch([json({ error: 'x' }, 400)], () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: GATEWAY }));
  await assertRejects(() => semCampo, LlmError);
});

Deno.test('raciocínio mínimo: OpenAI e Grok ignoram o campo (o pedido de sempre) e a resposta diz padrao', async () => {
  for (const provider of [{ driver: 'openai' as const, model: 'gpt-x' }, { driver: 'xai' as const, model: 'grok-4.7' }]) {
    const sem = await comFetch([respostaDoChat('{"ok":"sim"}')], () => chat({ role_hint: 'generator', messages: MENSAGENS, provider, schema: SCHEMA }));
    const com = await comFetch([respostaDoChat('{"ok":"sim"}')], () =>
      chat({ role_hint: 'generator', messages: MENSAGENS, provider, schema: SCHEMA, raciocinio: 'minimo' }));
    assertEquals(com.pedidos[0].body, sem.pedidos[0].body, provider.driver);
    assert(!String(com.pedidos[0].body).includes('reasoning'), provider.driver);
    assertEquals(com.saida.raciocinio, 'padrao', provider.driver);
    assert(!('raciocinio' in sem.saida), provider.driver);
  }
});

Deno.test('mensagens do Claude: sem imagens igual a antes; com imagens, blocos image base64', () => {
  const conversa: ChatMessage[] = [...MENSAGENS, { role: 'assistant', content: 'Resposta.' }, { role: 'user', content: 'De novo.' }];
  // o mapa de antes: system fora, cada mensagem { role, content: texto }
  const antes = conversa.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content }));
  assertEquals(JSON.stringify(mensagensAnthropic(conversa, [])), JSON.stringify(antes));
  assertEquals(mensagensAnthropic(conversa, partesDeImagem(IMAGENS, 'anthropic')), [
    { role: 'user', content: 'Pedido.' },
    { role: 'assistant', content: 'Resposta.' },
    {
      role: 'user',
      content: [
        { type: 'text', text: 'SLIDE COMO ESTÁ NA TELA' },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
        { type: 'text', text: 'De novo.' },
      ],
    },
  ]);
  // sem imagens, a lista da OpenAI é a própria lista recebida
  assertEquals(mensagensOpenAi(conversa, []), conversa);
  // só rótulo, sem imagem: nada entra
  assertEquals(partesDeImagem([{ type: 'text', text: 'rótulo solto' }], 'openai'), []);
});

Deno.test('imagem sem referências: o pedido a cada provedor é o de sempre', async () => {
  const pedido = { prompt: 'Um cão.', size: '1024x1024' };
  const gpt = await comFetch([respostaDeImagem], () => generateImageWith({ driver: 'openai', model: 'gpt-image-2.6-flare' }, { ...pedido, background: 'transparent' }));
  assertEquals(gpt.pedidos[0].url, 'https://api.openai.com/v1/images/generations');
  assertEquals(gpt.pedidos[0].headers, { 'Content-Type': 'application/json', Authorization: 'Bearer chave-openai' });
  assertEquals(gpt.pedidos[0].body, '{"model":"gpt-image-2.6-flare","prompt":"Um cão.","background":"transparent","output_format":"png","size":"1024x1024"}');
  assertEquals(gpt.saida, { b64: 'QUJD', mime: 'image/png', provider: 'openai', model: 'gpt-image-2.6-flare' });

  const dalle = await comFetch([respostaDeImagem], () => generateImageWith({ driver: 'openai', model: 'dall-e-3' }, { ...pedido, background: 'transparent' }));
  assertEquals(dalle.pedidos[0].body, '{"model":"dall-e-3","prompt":"Um cão.","size":"1024x1024"}');

  const gemini = await comFetch(
    [json({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,QUJD' } }] } }] })],
    () => generateImageWith({ driver: 'lovable-gateway', model: 'google/gemini-2.5-flash-image' }, pedido),
  );
  assertEquals(gemini.pedidos[0].url, 'https://ai.gateway.lovable.dev/v1/chat/completions');
  assertEquals(gemini.pedidos[0].body, '{"model":"google/gemini-2.5-flash-image","messages":[{"role":"user","content":"Um cão."}],"modalities":["image","text"]}');
  assertEquals(gemini.saida, { b64: 'QUJD', mime: 'image/png', provider: 'lovable-gateway', model: 'google/gemini-2.5-flash-image' });

  const grok = await comFetch([respostaDeImagem], () => generateImageWith({ driver: 'xai', model: 'grok-imagine-image-2.0' }, pedido));
  assertEquals(grok.pedidos[0].url, 'https://api.x.ai/v1/images/generations');
  assertEquals(grok.pedidos[0].body, '{"model":"grok-imagine-image-2.0","prompt":"Um cão."}');
});

const REFERENCIAS = [
  { media_type: 'image/jpeg', data: btoa('foto-1') },
  { media_type: 'image/png', data: btoa('foto-2') },
];

Deno.test('GPT Image com referências: multipart em /v1/images/edits, com image[] por foto', async () => {
  const r = await comFetch(
    [respostaDeImagem],
    () => generateImageWith({ driver: 'openai', model: 'gpt-image-2.6-flare' }, { prompt: 'Mesmo cão, na praia.', size: '1024x1536', background: 'transparent', referencias: REFERENCIAS }),
  );
  assertEquals(r.pedidos[0].url, 'https://api.openai.com/v1/images/edits');
  // sem Content-Type: o fetch escreve o multipart com o separador
  assertEquals(r.pedidos[0].headers, { Authorization: 'Bearer chave-openai' });
  const form = r.pedidos[0].body as FormData;
  assertEquals(form instanceof FormData, true);
  assertEquals([...form.keys()], ['model', 'prompt', 'image[]', 'image[]', 'size', 'background']);
  assertEquals([form.get('model'), form.get('prompt'), form.get('size'), form.get('background')], ['gpt-image-2.6-flare', 'Mesmo cão, na praia.', '1024x1536', 'transparent']);
  const fotos = form.getAll('image[]') as File[];
  assertEquals(fotos.map((f) => [f.name, f.type]), [['referencia-1.jpg', 'image/jpeg'], ['referencia-2.png', 'image/png']]);
  assertEquals(await fotos[0].text(), 'foto-1');
  assertEquals(r.saida, { b64: 'QUJD', mime: 'image/png', provider: 'openai', model: 'gpt-image-2.6-flare', referencias_usadas: true });
  // no máximo 4 referências seguem
  const muitas = formularioDeEdicao('gpt-image-1', { prompt: 'x' }, Array.from({ length: 4 }, () => REFERENCIAS[0]), true);
  assertEquals(muitas.getAll('image[]').length, 4);
  assertEquals(muitas.has('size'), false);
});

Deno.test('edição de imagem: mesmo mapa de erros do resto (429 repete uma vez, 402, 400 de tamanho, 502)', async () => {
  const cfg = { driver: 'openai' as const, model: 'gpt-image-2.6-flare' };
  const pedido = { prompt: 'x', size: '1024x1024', referencias: REFERENCIAS };
  const repetiu = await comFetch([json({}, 429, { 'retry-after': '0.01' }), respostaDeImagem], () => generateImageWith(cfg, pedido));
  assertEquals(repetiu.pedidos.map((p) => p.url), ['https://api.openai.com/v1/images/edits', 'https://api.openai.com/v1/images/edits']);
  assertEquals(repetiu.saida.b64, 'QUJD');

  const semSaldo = await assertRejects(
    () => comFetch([json({}, 429, { 'retry-after': '0.01' }), json({ error: { code: 'insufficient_quota' } }, 429)], () => generateImageWith(cfg, pedido)),
    LlmError,
  );
  assertEquals([semSaldo.code, semSaldo.status], ['credits_exhausted', 402]);
  const creditos = await assertRejects(() => comFetch([json({}, 402)], () => generateImageWith(cfg, pedido)), LlmError);
  assertEquals(creditos.code, 'credits_exhausted');
  const instavel = await assertRejects(() => comFetch([json({}, 500)], () => generateImageWith(cfg, pedido)), LlmError);
  assertEquals([instavel.code, instavel.status], ['provider_error', 502]);

  // tamanho recusado (400): repete sem ele, ainda na edição e com as fotos
  const semTamanho = await comFetch([json({ error: 'size' }, 400), respostaDeImagem], () => generateImageWith(cfg, pedido));
  assertEquals(semTamanho.pedidos.length, 2);
  const segundo = semTamanho.pedidos[1].body as FormData;
  assertEquals([segundo.has('size'), segundo.getAll('image[]').length], [false, 2]);
});

Deno.test('GPT Image no tamanho da caixa: o tamanho vai no pedido; recusado com tamanho_exato, não repete sem ele', async () => {
  const cfg = { driver: 'openai' as const, model: 'gpt-image-2.6-flare' };
  assertEquals(imagemObedeceAoTamanho(cfg), true);
  assertEquals(imagemObedeceAoTamanho({ driver: 'openai', model: 'dall-e-3' }), false);
  assertEquals(imagemObedeceAoTamanho({ driver: 'lovable-gateway', model: 'openai/gpt-image-2.6-flare' }), false);
  assertEquals(imagemObedeceAoTamanho({ driver: 'lovable-gateway', model: 'google/gemini-2.5-flash-image' }), false);

  // geração: tamanho livre no corpo, e nada além do que já ia (model, prompt, size)
  const gerou = await comFetch([respostaDeImagem], () => generateImageWith(cfg, { prompt: 'Um cão.', size: '1024x1280', tamanho_exato: true }));
  assertEquals(gerou.pedidos[0].url, 'https://api.openai.com/v1/images/generations');
  assertEquals(JSON.parse(gerou.pedidos[0].body as string), { model: 'gpt-image-2.6-flare', prompt: 'Um cão.', size: '1024x1280' });

  // edição com base: o mesmo tamanho no formulário, sem campo novo
  const editou = await comFetch([respostaDeImagem], () => generateImageWith(cfg, { prompt: 'Mesmo cão.', size: '864x1536', tamanho_exato: true, referencias: REFERENCIAS }));
  const form = editou.pedidos[0].body as FormData;
  assertEquals(editou.pedidos[0].url, 'https://api.openai.com/v1/images/edits');
  assertEquals([form.get('size'), form.has('tamanho_exato'), form.has('input_fidelity'), form.has('quality')], ['864x1536', false, false, false]);

  // tamanho recusado (400) com tamanho_exato: um pedido só, e o erro diz o tamanho (quem chama refaz como antes)
  let pedidos = 0;
  const recusa = await assertRejects(
    () => comFetch([() => { pedidos++; return json({ error: { message: 'Invalid size' } }, 400)(); }], () => generateImageWith(cfg, { prompt: 'Um cão.', size: '1024x1280', tamanho_exato: true })),
    TamanhoRecusadoError,
  );
  assertEquals(pedidos, 1);
  assertEquals(recusa.message.includes('1024x1280'), true);
  assertEquals((recusa.detail ?? '').includes('Invalid size'), true);
  await assertRejects(
    () => comFetch([json({ error: 'size' }, 400)], () => generateImageWith(cfg, { prompt: 'Mesmo cão.', size: '864x1536', tamanho_exato: true, referencias: REFERENCIAS })),
    TamanhoRecusadoError,
  );

  // 400 que NÃO é do tamanho (pedido inválido): sai como erro do provedor, sem chamada a mais.
  // Moderação (lote B): erro próprio, `image_refused`, também sem chamada a mais.
  for (const [corpo, codigo, status] of [
    [{ error: { message: 'Your request was rejected by the safety system.', type: 'image_generation_user_error', param: null, code: 'moderation_blocked' } }, 'image_refused', 422],
    [{ error: { message: 'Invalid value for prompt.', param: 'prompt', code: 'invalid_value' } }, 'provider_error', 502],
  ] as const) {
    const outro = await assertRejects(
      () => comFetch([json(corpo, 400)], () => generateImageWith(cfg, { prompt: 'Um cão.', size: '1024x1280', tamanho_exato: true })),
      LlmError,
    );
    assertEquals(outro instanceof TamanhoRecusadoError, false);
    assertEquals([outro.code, outro.status], [codigo, status]);
    assertEquals(outro.message.includes('HTTP 400'), codigo === 'provider_error');
    const naEdicao = await assertRejects(
      () => comFetch([json(corpo, 400)], () => generateImageWith(cfg, { prompt: 'Mesmo cão.', size: '864x1536', tamanho_exato: true, referencias: REFERENCIAS })),
      LlmError,
    );
    assertEquals(naEdicao instanceof TamanhoRecusadoError, false);
    assertEquals(naEdicao.code, codigo);
  }
  // o que conta como erro de tamanho: `param: "size"` ou a mensagem citar o tamanho
  assertEquals(erroDeTamanho(JSON.stringify({ error: { message: 'Invalid value.', param: 'size' } })), true);
  assertEquals(erroDeTamanho(JSON.stringify({ error: { message: "Invalid size '1024x1280'. Width and height must be multiples of 16.", param: null } })), true);
  assertEquals(erroDeTamanho(JSON.stringify({ error: { message: 'The aspect ratio must be between 1:3 and 3:1.' } })), true);
  assertEquals(erroDeTamanho(JSON.stringify({ error: 'size' })), true);
  assertEquals(erroDeTamanho('Invalid size'), true);
  // `param` de outro campo vence a mensagem; moderação e corpo vazio não são tamanho
  assertEquals(erroDeTamanho(JSON.stringify({ error: { message: 'Prompt size too large.', param: 'prompt' } })), false);
  assertEquals(erroDeTamanho(JSON.stringify({ error: { message: 'Rejected by the safety system.', code: 'moderation_blocked' } })), false);
  assertEquals(erroDeTamanho(''), false);
  assertEquals(erroDeTamanho('{}'), false);

  // sem tamanho_exato, a volta de sempre: repete sem o tamanho
  const volta = await comFetch([json({ error: 'size' }, 400), respostaDeImagem], () => generateImageWith(cfg, { prompt: 'Um cão.', size: '1024x1536' }));
  assertEquals(volta.pedidos.length, 2);
  assertEquals(JSON.parse(volta.pedidos[1].body as string), { model: 'gpt-image-2.6-flare', prompt: 'Um cão.' });
});

Deno.test('Gemini Image com referências: as fotos entram como partes do pedido', async () => {
  const r = await comFetch(
    [json({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,QUJD' } }] } }] })],
    () => generateImageWith({ driver: 'lovable-gateway', model: 'google/gemini-3-pro-image-preview' }, { prompt: 'Mesmo cão.', referencias: [{ media_type: 'image/jpeg', data: 'AAAA' }] }),
  );
  assertEquals(JSON.parse(r.pedidos[0].body as string), {
    model: 'google/gemini-3-pro-image-preview',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Mesmo cão.' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } }] }],
    modalities: ['image', 'text'],
  });
  assertEquals(r.saida.referencias_usadas, true);
});

Deno.test('modelo que não parte de foto ignora as referências e diz isso no resultado', async () => {
  const grok = await comFetch([respostaDeImagem], () => generateImageWith({ driver: 'xai', model: 'grok-imagine-image-2.0' }, { prompt: 'Um cão.', referencias: REFERENCIAS }));
  assertEquals(grok.pedidos[0].body, '{"model":"grok-imagine-image-2.0","prompt":"Um cão."}');
  assertEquals(grok.saida.referencias_usadas, false);
  const dalle = await comFetch([respostaDeImagem], () => generateImageWith({ driver: 'openai', model: 'dall-e-3' }, { prompt: 'Um cão.', referencias: REFERENCIAS }));
  assertEquals(dalle.pedidos[0].url, 'https://api.openai.com/v1/images/generations');
  assertEquals(dalle.saida.referencias_usadas, false);

  assertEquals(imagemAceitaReferencia({ driver: 'openai', model: 'gpt-image-2.6-flare' }), true);
  assertEquals(imagemAceitaReferencia({ driver: 'openai', model: 'gpt-image-1' }), true);
  assertEquals(imagemAceitaReferencia({ driver: 'lovable-gateway', model: 'google/gemini-2.5-flash-image' }), true);
  assertEquals(imagemAceitaReferencia({ driver: 'lovable-gateway', model: 'openai/gpt-image-1' }), false);
  assertEquals(imagemAceitaReferencia({ driver: 'openai', model: 'dall-e-3' }), false);
  assertEquals(imagemAceitaReferencia({ driver: 'xai', model: 'grok-imagine-image-2.0' }), false);
  assertEquals(imagemAceitaReferencia({ driver: 'anthropic', model: 'claude-opus-5-5' }), false);
});

Deno.test('erro de visão: só quando o provedor fala de imagem; outro 400 segue como é', async () => {
  const { erroDeVisao } = await import('../../functions/_shared/llm.ts');
  const erro = (status: number, detalhe: string) => new LlmError('provider_error', 502, `Erro do provider de IA (openai, HTTP ${status}): ${detalhe}`);
  const visao = erroDeVisao(erro(400, '{"error":{"message":"This model does not support image inputs."}}')) as LlmError;
  assertEquals([visao.code, visao.message], ['invalid_config', MSG_SEM_VISAO]);
  assertEquals((erroDeVisao(erro(422, 'Invalid content type: image_url')) as LlmError).code, 'invalid_config');
  // modelo que não existe, schema recusado, limite de contexto: o erro original
  for (const detalhe of ['{"error":{"message":"The model `gpt-x` does not exist"}}', 'Invalid schema for response_format', 'maximum context length exceeded', 'sem detalhe']) {
    const original = erro(400, detalhe);
    assertEquals(erroDeVisao(original), original);
  }
  const instavel = erro(500, 'image backend down');
  assertEquals(erroDeVisao(instavel), instavel);
  // pelo chat: 400 sem falar de imagem, mesmo com imagens no pedido, não vira "não leu as imagens"
  const outro = await assertRejects(
    () => comFetch([json({ error: { message: 'The model `gpt-x` does not exist' } }, 400)], () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: { driver: 'openai', model: 'gpt-x' }, images: IMAGENS })),
    LlmError,
  );
  assertEquals(outro.code, 'provider_error');
});

Deno.test('GPT Image 1, desligado pela OpenAI: erro com a frase da tela, sem pedido e sem trocar de modelo', async () => {
  const { MSG_MODELO_DESLIGADO } = await import('../../functions/_shared/llm.ts');
  const erro = await assertRejects(
    () => comFetch([], () => generateImageWith({ driver: 'openai', model: 'gpt-image-1' }, { prompt: 'Um cão.' })),
    LlmError,
    MSG_MODELO_DESLIGADO,
  );
  assertEquals([erro.code, erro.status], ['invalid_config', 400]);
});

// ── Lote B (14/11/2026): recorte com fundo transparente nativo no GPT Image ───

Deno.test('recorte no GPT Image pela chave: background transparent + output_format png; recusado (400), FundoRecusadoError sem repetir', async () => {
  const { erroDeFundo, FundoRecusadoError, imagemTemFundoTransparente } = await import('../../functions/_shared/llm.ts');
  const cfg = { driver: 'openai' as const, model: 'gpt-image-2.6-flare' };
  assertEquals(imagemTemFundoTransparente(cfg), true);
  assertEquals(imagemTemFundoTransparente({ driver: 'openai', model: 'dall-e-3' }), false);
  assertEquals(imagemTemFundoTransparente({ driver: 'lovable-gateway', model: 'openai/gpt-image-2.6-flare' }), false);
  assertEquals(imagemTemFundoTransparente({ driver: 'lovable-gateway', model: 'google/gemini-2.5-flash-image' }), false);

  // o corpo: os dois campos juntos, sem output_compression; sem background, nenhum dos dois
  const pediu = await comFetch([respostaDeImagem], () => generateImageWith(cfg, { prompt: 'Um cão.', size: '1024x1024', background: 'transparent' }));
  assertEquals(JSON.parse(pediu.pedidos[0].body as string), { model: 'gpt-image-2.6-flare', prompt: 'Um cão.', background: 'transparent', output_format: 'png', size: '1024x1024' });
  const semFundo = await comFetch([respostaDeImagem], () => generateImageWith(cfg, { prompt: 'Um cão.', size: '1024x1024' }));
  assertEquals(JSON.parse(semFundo.pedidos[0].body as string), { model: 'gpt-image-2.6-flare', prompt: 'Um cão.', size: '1024x1024' });
  // Gemini pelo gateway e GPT Image incluso: o campo não segue
  const gateway = await comFetch([respostaDeImagem], () => generateImageWith({ driver: 'lovable-gateway', model: 'openai/gpt-image-2.6-flare' }, { prompt: 'Um cão.', size: '1024x1024', background: 'transparent' }));
  assertEquals(JSON.parse(gateway.pedidos[0].body as string), { model: 'openai/gpt-image-2.6-flare', prompt: 'Um cão.', size: '1024x1024' });

  // 400 sobre o fundo: um pedido só, e o erro próprio (quem chama refaz sobre branco)
  for (const corpo of [
    { error: { message: 'Invalid value for background.', param: 'background', code: 'invalid_value' } },
    { error: { message: 'Unknown parameter: output_format.', param: 'output_format' } },
    { error: { message: 'Transparent background is not supported for this model.' } },
  ]) {
    let pedidos = 0;
    const erro = await assertRejects(
      () => comFetch([() => { pedidos++; return json(corpo, 400)(); }], () => generateImageWith(cfg, { prompt: 'x', size: '1024x1024', background: 'transparent' })),
      FundoRecusadoError,
    );
    assertEquals(pedidos, 1);
    assertEquals(erro.detail?.length ? true : false, true);
  }
  // 400 de tamanho num pedido com fundo transparente: repete sem tamanho, ainda com o fundo
  const semTamanho = await comFetch([json({ error: { message: 'Invalid size.', param: 'size' } }, 400), respostaDeImagem], () => generateImageWith(cfg, { prompt: 'x', size: '1024x1024', background: 'transparent' }));
  assertEquals(JSON.parse(semTamanho.pedidos[1].body as string), { model: 'gpt-image-2.6-flare', prompt: 'x', background: 'transparent', output_format: 'png' });

  assertEquals(erroDeFundo('{"error":{"message":"x","param":"background"}}'), true);
  assertEquals(erroDeFundo('{"error":{"message":"background too big","param":"size"}}'), false);
  assertEquals(erroDeFundo('{"error":{"message":"Your request was rejected by the safety system.","code":"moderation_blocked"}}'), false);
  assertEquals(erroDeFundo(''), false);
});

// ── Lote B (14/11/2026): recusa do pedido de imagem não é falha do serviço ────

Deno.test('recusa do Gemini: só com sinal explícito (finish_reason de segurança, bloqueio do pedido, refusal); só texto e NO_IMAGE repetem uma vez', async () => {
  const { MSG_IMAGEM_RECUSADA, recusaDoGemini, semImagemPorAcaso } = await import('../../functions/_shared/llm.ts');
  const escolha = (message: unknown, extra: Record<string, unknown> = {}) => ({ choices: [{ message, ...extra }] });
  const imagem = json({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,QUJD' } }] } }] });
  // os motivos de segurança da documentação, no campo que o gateway repassar
  for (const fim of ['IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT', 'IMAGE_RECITATION', 'SAFETY', 'PROHIBITED_CONTENT', 'content_filter']) {
    assertEquals(recusaDoGemini(escolha({ content: '' }, { finish_reason: fim })), `finish_reason ${fim}`);
  }
  assertEquals(recusaDoGemini(escolha({ content: '' }, { finish_reason: 'stop', native_finish_reason: 'IMAGE_SAFETY' })), 'finish_reason IMAGE_SAFETY');
  assertEquals(recusaDoGemini({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' } }), 'blockReason PROHIBITED_CONTENT');
  assertEquals(recusaDoGemini({ choices: [], prompt_feedback: { block_reason: 'SAFETY' } }), 'blockReason SAFETY');
  assertEquals(recusaDoGemini(escolha({ content: null, refusal: 'I can\'t help\n with that.' })), 'refusal: I can\'t help with that.');
  // NÃO é recusa: texto solto com fim normal, NO_IMAGE, resposta vazia
  for (const outro of [
    escolha({ content: 'Não posso criar essa imagem.' }, { finish_reason: 'stop' }),
    escolha({ content: [{ type: 'text', text: 'Aqui está a imagem.' }] }),
    escolha({ content: '' }, { finish_reason: 'NO_IMAGE' }),
    escolha({ content: '', refusal: '  ' }),
    {}, { choices: [] }, escolha({}), escolha({ content: '' }, { finish_reason: 'stop' }), null, 'x',
  ]) assertEquals(recusaDoGemini(outro), null);
  // o que vale repetir uma vez: só texto ou NO_IMAGE; vazia não
  assertEquals(semImagemPorAcaso(escolha({ content: 'Aqui está\n a imagem.' }, { finish_reason: 'stop' })), 'só texto: Aqui está a imagem.');
  assertEquals(semImagemPorAcaso(escolha({ content: [{ type: 'text', text: 'Pronto.' }] })), 'só texto: Pronto.');
  assertEquals(semImagemPorAcaso(escolha({ content: '' }, { finish_reason: 'NO_IMAGE' })), 'finish_reason NO_IMAGE');
  assertEquals(semImagemPorAcaso(escolha({ content: '' }, { native_finish_reason: 'no_image' })), 'finish_reason no_image'.replace('no_image', 'NO_IMAGE'));
  for (const vazio of [{}, { choices: [] }, escolha({}), escolha({ content: '   ' }), escolha({ content: [] }), escolha({ content: '' }, { finish_reason: 'stop' }), null]) {
    assertEquals(semImagemPorAcaso(vazio), null);
  }

  const cfg = { driver: 'lovable-gateway' as const, model: 'google/gemini-2.5-flash-image' };
  const gerar = (respostas: Array<() => Response>) => comFetch(respostas, () => generateImageWith(cfg, { prompt: 'x' }));
  // recusa explícita: um pedido só, erro próprio com a frase da tela; o motivo fica no detalhe (log)
  const segura = await assertRejects(() => gerar([json(escolha({ content: 'Blocked.' }, { finish_reason: 'IMAGE_SAFETY' }))]), LlmError);
  assertEquals([segura.code, segura.status, segura.message, segura.detail], ['image_refused', 422, MSG_IMAGEM_RECUSADA, 'finish_reason IMAGE_SAFETY']);
  assertEquals(MSG_IMAGEM_RECUSADA, 'A IA de Imagem não aceitou este pedido. Próximo: tente de novo; se repetir, descreva a foto de outro jeito.');
  // só texto: o mesmo pedido vai mais uma vez; saiu a imagem, segue a vida
  const soTexto = json(escolha({ content: 'I cannot generate that image.' }, { finish_reason: 'stop' }));
  const naSegunda = await gerar([soTexto, imagem]);
  assertEquals(naSegunda.pedidos.length, 2);
  assertEquals(naSegunda.pedidos[0].body, naSegunda.pedidos[1].body);
  assertEquals(naSegunda.saida.b64, 'QUJD');
  // repetiu só texto (ou NO_IMAGE): falha do serviço, com a frase de sempre e sem o texto do provedor
  for (const resposta of [soTexto, json(escolha({ content: '' }, { finish_reason: 'NO_IMAGE' }))]) {
    let pedidos = 0;
    const contada = () => { pedidos++; return resposta(); };
    const erro = await assertRejects(() => gerar([contada, contada]), LlmError);
    assertEquals([pedidos, erro.code, erro.status], [2, 'provider_error', 502]);
    assertEquals(erro.message.includes('cannot'), false);
  }
  // só texto e, na repetição, recusa explícita: recusa
  const depois = await assertRejects(() => gerar([soTexto, json(escolha({ content: '' }, { finish_reason: 'SAFETY' }))]), LlmError);
  assertEquals(depois.code, 'image_refused');
  // resposta vazia e 5xx: falha do serviço, sem repetir, como sempre
  let vazias = 0;
  const vazia = await assertRejects(() => gerar([() => { vazias++; return json(escolha({ content: '' }))(); }]), LlmError);
  assertEquals([vazias, vazia.code, vazia.status], [1, 'provider_error', 502]);
  const instavel = await assertRejects(() => gerar([json({}, 503)]), LlmError);
  assertEquals([instavel.code, instavel.status], ['provider_error', 502]);
  // 402 (créditos do workspace) e 429 (limite por minuto) seguem com o código e a frase próprios
  const creditos = await assertRejects(() => gerar([json({}, 402)]), LlmError);
  assertEquals([creditos.code, creditos.status, creditos.message], ['credits_exhausted', 402, 'Faltam créditos de IA para continuar. Coloque créditos no workspace do Lovable e tente de novo.']);
  const limite = await assertRejects(() => gerar([json({}, 429, { 'retry-after': '0.01' }), json({}, 429)]), LlmError);
  assertEquals([limite.code, limite.status], ['rate_limited', 429]);
});

Deno.test('recusa da OpenAI: moderation_blocked não repete (nem sem tamanho, nem sobre branco) e a frase da tela é genérica', async () => {
  const { MSG_IMAGEM_RECUSADA, recusaDaOpenai } = await import('../../functions/_shared/llm.ts');
  const corpo = { error: { message: 'Your request was rejected by the safety system.', type: 'image_generation_user_error', param: null, code: 'moderation_blocked', moderation_details: { moderation_stage: 'input' } } };
  assertEquals(recusaDaOpenai(JSON.stringify(corpo)), 'moderation_blocked (input)');
  assertEquals(recusaDaOpenai('{"error":{"code":"moderation_blocked"}}'), 'moderation_blocked');
  // corpo cortado no meio: vale o texto
  assertEquals(recusaDaOpenai('{"error":{"message":"x","code":"moderation_blocked","moderation_details":{"moderation_stage":"output","x":"'), 'moderation_blocked (output)');
  assertEquals(recusaDaOpenai('{"error":{"message":"Invalid size.","param":"size","code":"invalid_value"}}'), null);
  assertEquals(recusaDaOpenai('{"error":{"message":"the word moderation_blocked in a message","code":"invalid_value"}}'), null);
  assertEquals(recusaDaOpenai(''), null);

  const cfg = { driver: 'openai' as const, model: 'gpt-image-2.6-flare' };
  const casos: Array<[string, Parameters<typeof generateImageWith>[1]]> = [
    ['geração com tamanho', { prompt: 'x', size: '1024x1024' }],
    ['geração no tamanho exato', { prompt: 'x', size: '1024x1280', tamanho_exato: true }],
    ['geração sem tamanho', { prompt: 'x' }],
    ['recorte com fundo transparente', { prompt: 'x', size: '1024x1024', background: 'transparent' }],
    ['edição com referências', { prompt: 'x', size: '1024x1024', referencias: REFERENCIAS }],
  ];
  for (const [nome, params] of casos) {
    let pedidos = 0;
    const erro = await assertRejects(
      () => comFetch([() => { pedidos++; return json(corpo, 400)(); }], () => generateImageWith(cfg, params)),
      LlmError,
      undefined,
      nome,
    );
    assertEquals([nome, pedidos, erro.code, erro.status, erro.message], [nome, 1, 'image_refused', 422, MSG_IMAGEM_RECUSADA]);
    assertEquals(erro.detail, 'moderation_blocked (input)');
    assertEquals(erro.name, 'LlmError');
  }
  // o chat não entra nessa regra: 400 de chat segue o mapa de sempre
  const chatErro = await assertRejects(() => comFetch([json(corpo, 400)], () => chat({ role_hint: 'generator', provider: { driver: 'openai', model: 'gpt-x' }, messages: MENSAGENS })), LlmError);
  assertEquals(chatErro.code, 'provider_error');
});

// ── Lote B (14/11/2026): o Gemini 2.5 Flash Image recebe até 3 referências ────

Deno.test('referências por modelo: 3 no Gemini 2.5 Flash Image, 4 nos outros', async () => {
  const { maxReferencias } = await import('../../functions/_shared/llm.ts');
  assertEquals(maxReferencias('google/gemini-2.5-flash-image'), 3);
  assertEquals(maxReferencias('google/gemini-2.5-flash-image-preview'), 3);
  assertEquals(maxReferencias('google/gemini-3-pro-image-preview'), 4);
  assertEquals(maxReferencias('gpt-image-2.6-flare'), 4);

  const cinco = Array.from({ length: 5 }, (_, i) => ({ media_type: 'image/png', data: btoa(`foto-${i + 1}`) }));
  const imagem = json({ choices: [{ message: { images: [{ image_url: { url: 'data:image/png;base64,QUJD' } }] } }] });
  const partes = (pedido: Pedido) => (JSON.parse(pedido.body as string).messages[0].content as Array<{ type: string; image_url?: { url: string } }>).filter((p) => p.type === 'image_url');
  // Gemini 2.5: as três primeiras, na ordem
  const g25 = await comFetch([imagem], () => generateImageWith({ driver: 'lovable-gateway', model: 'google/gemini-2.5-flash-image' }, { prompt: 'x', referencias: cinco }));
  assertEquals(partes(g25.pedidos[0]).map((p) => atob(p.image_url!.url.split(',')[1])), ['foto-1', 'foto-2', 'foto-3']);
  assertEquals(g25.saida.referencias_usadas, true);
  // outro Gemini de imagem e o GPT Image pela chave: quatro, como antes
  const g3 = await comFetch([imagem], () => generateImageWith({ driver: 'lovable-gateway', model: 'google/gemini-3-pro-image-preview' }, { prompt: 'x', referencias: cinco }));
  assertEquals(partes(g3.pedidos[0]).length, 4);
  const gpt = await comFetch([respostaDeImagem], () => generateImageWith({ driver: 'openai', model: 'gpt-image-2.6-flare' }, { prompt: 'x', referencias: cinco }));
  assertEquals((gpt.pedidos[0].body as FormData).getAll('image[]').length, 4);
});

// ── Chave recusada (24/11/2026): código estável no erro e carimbo da conexão ──

Deno.test('chave da OpenAI vencida: erro com o código (sem o texto do provedor), carimbo gravado; resposta boa apaga o carimbo', async () => {
  const { ChaveRecusadaError } = await import('../../functions/_shared/llm.ts');
  const original = globalThis.fetch;
  const env = { SUPABASE_URL: 'https://banco.exemplo', SUPABASE_SERVICE_ROLE_KEY: 'servico', OPENAI_API_KEY: 'sk-proj-SEGREDO1234' };
  const antes = Object.fromEntries(Object.keys(env).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
  const banco: Array<{ metodo: string; url: string; corpo: string }> = [];
  const respostas: Array<() => Response> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.startsWith('https://banco.exemplo')) {
      const metodo = input instanceof Request ? input.method : (init?.method ?? 'GET');
      const corpo = input instanceof Request ? await input.text() : String(init?.body ?? '');
      banco.push({ metodo, url: decodeURIComponent(url), corpo });
      // o cofre não responde: a chave vem do ambiente
      return new Response(url.includes('/rpc/') ? '{}' : '[]', { status: url.includes('/rpc/') ? 404 : 200 });
    }
    const proxima = respostas.shift();
    if (!proxima) throw new Error(`pedido a mais: ${url}`);
    return proxima();
  }) as typeof fetch;
  try {
    const pedir = () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: { driver: 'openai', model: 'gpt-6.1-sol' } });

    respostas.push(json({ error: { message: 'Your API key has expired. Create a new API key to continue.', type: 'invalid_request_error', code: 'expired_secret_key' } }, 401));
    const vencida = await assertRejects(pedir, ChaveRecusadaError);
    assertEquals([vencida.code, vencida.status, vencida.motivo, vencida.provedor], ['provider_error', 502, 'chave_expirada', 'openai']);
    assertEquals(vencida.message, 'Erro do provider de IA (openai, HTTP 401): chave_expirada');
    const gravou = banco.find((b) => b.metodo === 'POST' && b.url.includes('/rest/v1/app_settings'));
    assert(gravou, JSON.stringify(banco));
    assert(gravou.url.includes('on_conflict=key'), gravou.url);
    const linha = JSON.parse(gravou.corpo);
    assertEquals([linha.key, linha.value.motivo], ['chave_recusada:openai', 'chave_expirada']);

    // a chave respondeu: o carimbo gravado antes desta chamada sai
    banco.length = 0;
    respostas.push(respostaDoChat('ok'));
    await pedir();
    const apagou = banco.find((b) => b.metodo === 'DELETE');
    assert(apagou, JSON.stringify(banco));
    assert(apagou.url.includes('key=eq.chave_recusada:openai'), apagou.url);
    assert(apagou.url.includes('value->>em=lt.'), apagou.url);

    // já sem carimbo neste processo: a próxima resposta boa não vai ao banco
    banco.length = 0;
    respostas.push(respostaDoChat('ok'));
    await pedir();
    assertEquals(banco.filter((b) => b.metodo === 'DELETE').length, 0);

    // modelo fora do alcance da chave: o código diz o modelo, sem carimbo (a chave vale)
    banco.length = 0;
    respostas.push(json({ error: { message: 'The model `gpt-6.1-sol` does not exist or you do not have access to it.', code: 'model_not_found' } }, 404));
    const modelo = await assertRejects(pedir, ChaveRecusadaError);
    assertEquals(modelo.message, 'Erro do provider de IA (openai, HTTP 404): sem_acesso_ao_modelo (modelo: gpt-6.1-sol)');
    assertEquals(banco.filter((b) => b.metodo === 'POST' && b.url.includes('app_settings')).length, 0);

    // chave errada: o fim da chave que a OpenAI devolve não vai para a mensagem nem para o detalhe
    respostas.push(json({ error: { message: 'Incorrect API key provided: sk-proj-****1234.', code: 'invalid_api_key' } }, 401));
    const errada = await assertRejects(pedir, ChaveRecusadaError);
    assertEquals(errada.motivo, 'chave_invalida');
    assert(!`${errada.message} ${errada.detail}`.includes('1234'), `${errada.message} ${errada.detail}`);
  } finally {
    globalThis.fetch = original;
    for (const [k, v] of Object.entries(antes)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
});

Deno.test('imagem pela chave da OpenAI: a mesma recusa (código e modelo) do texto', async () => {
  const { ChaveRecusadaError } = await import('../../functions/_shared/llm.ts');
  const cfg = { driver: 'openai' as const, model: 'gpt-image-2.6-flare' };
  const geracao = await assertRejects(
    () => comFetch([json({ error: { code: 'expired_secret_key', message: 'Your API key has expired.' } }, 401)], () => generateImageWith(cfg, { prompt: 'Um cão.' })),
    ChaveRecusadaError,
  );
  assertEquals(geracao.message, 'Erro do provider de IA (openai, HTTP 401): chave_expirada');
  const edicao = await assertRejects(
    () => comFetch([json({ error: { code: 'model_not_found', message: 'Project does not have access to model' } }, 403)], () => generateImageWith(cfg, { prompt: 'x', referencias: REFERENCIAS })),
    ChaveRecusadaError,
  );
  assertEquals(edicao.message, 'Erro do provider de IA (openai, HTTP 403): sem_acesso_ao_modelo (modelo: gpt-image-2.6-flare)');
  // a IA inclusa não usa a chave do cliente: 401 do gateway segue o erro de sempre
  const gateway = await assertRejects(
    () => comFetch([json({}, 401)], () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: { driver: 'lovable-gateway', model: 'google/gemini-3.8-flash' } })),
    LlmError,
  );
  assertEquals(gateway instanceof ChaveRecusadaError, false);
  assertEquals(gateway.message, 'Erro do provider de IA (lovable-gateway, HTTP 401): {}');
});

Deno.test('revisão: erro de visão não troca a frase de modelo sem acesso (o id pode ter "vision")', async () => {
  const { ChaveRecusadaError, erroDeVisao } = await import('../../functions/_shared/llm.ts');
  const modelo = new ChaveRecusadaError('provider_error', 502, { provedor: 'xai', motivo: 'sem_acesso_ao_modelo', modelo: 'grok-2-vision' }, 404);
  assertEquals(erroDeVisao(modelo), modelo);
});
