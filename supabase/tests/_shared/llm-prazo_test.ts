// IA9 (revisão de 23/11/2026): as chamadas ao gateway do Lovable e à OpenAI
// (e ao Grok) não tinham prazo; um provedor que não respondia prendia a função
// até o fim do processo, sem erro. Agora cada envio tem prazo, e o tempo
// esgotado vira o erro de provedor instável (HTTP 504), que a tela traduz.

import { assert, assertEquals, assertRejects } from 'jsr:@std/assert@1';

import { chat, LLM_PRAZO_MS, LlmError } from '../../functions/_shared/llm.ts';

/** Troca o fetch; `responder` recebe o init de cada pedido aos provedores. */
async function comFetch<T>(responder: (init: RequestInit | undefined) => Promise<Response>, tarefa: () => Promise<T>) {
  const original = globalThis.fetch;
  const chaves = { LOVABLE_API_KEY: 'chave-gateway', OPENAI_API_KEY: 'chave-openai' };
  const antes = Object.fromEntries(Object.keys(chaves).map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(chaves)) Deno.env.set(k, v);
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    // o cofre (Supabase) não existe no teste: a chave vem do ambiente
    if (!/lovable\.dev|openai\.com/.test(url)) return Promise.resolve(new Response('{}', { status: 404 }));
    return responder(init);
  }) as typeof fetch;
  try {
    return await tarefa();
  } finally {
    globalThis.fetch = original;
    for (const [k, v] of Object.entries(antes)) v === undefined ? Deno.env.delete(k) : Deno.env.set(k, v);
  }
}

const respostaDoChat = () =>
  new Response(JSON.stringify({ choices: [{ message: { content: 'oi' }, finish_reason: 'stop' }], usage: {} }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });

const MENSAGENS = [{ role: 'user' as const, content: 'Pedido.' }];
const PROVEDORES = [
  { driver: 'lovable-gateway' as const, model: 'google/gemini-3.8-flash', rotulo: 'lovable-gateway' },
  { driver: 'openai' as const, model: 'gpt-x', rotulo: 'openai' },
];

Deno.test('o prazo é folgado e cabe no processo (400 s)', () => {
  assert(LLM_PRAZO_MS >= 120_000, 'prazo curto demais para uma peça longa');
  assert(LLM_PRAZO_MS <= 300_000, 'prazo não deixa tempo para o erro sair antes do fim do processo');
});

Deno.test('todo envio ao gateway e à OpenAI leva prazo; o repetido do 429 ganha um prazo novo', async () => {
  for (const p of PROVEDORES) {
    const sinais: Array<AbortSignal | null | undefined> = [];
    let vez = 0;
    const saida = await comFetch(
      (init) => {
        sinais.push(init?.signal);
        vez++;
        return Promise.resolve(vez === 1 ? new Response('{}', { status: 429, headers: { 'retry-after': '0.001' } }) : respostaDoChat());
      },
      () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: { driver: p.driver, model: p.model } }),
    );
    assertEquals(saida.content, 'oi');
    assertEquals(sinais.length, 2);
    assert(sinais.every((s) => s instanceof AbortSignal), `${p.driver}: pedido sem prazo`);
    assert(sinais[0] !== sinais[1], `${p.driver}: o repetido reaproveitou o prazo já correndo`);
  }
});

Deno.test('tempo esgotado vira o erro de provedor instável (HTTP 504), não um erro cru', async () => {
  for (const p of PROVEDORES) {
    const erro = await assertRejects(
      () =>
        comFetch(
          () => Promise.reject(new DOMException('Signal timed out.', 'TimeoutError')),
          () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: { driver: p.driver, model: p.model } }),
        ),
      LlmError,
    );
    assertEquals(erro.code, 'provider_error');
    assertEquals(erro.status, 504);
    // a tela traduz "Erro do provider de IA (…, HTTP 5xx)" para "está instável agora. Tente de novo em instantes."
    assert(erro.message.startsWith(`Erro do provider de IA (${p.rotulo}, HTTP 504)`), erro.message);
  }
});

Deno.test('erro de rede que não é de prazo segue como era', async () => {
  await assertRejects(
    () =>
      comFetch(
        () => Promise.reject(new TypeError('error sending request')),
        () => chat({ role_hint: 'generator', messages: MENSAGENS, provider: { driver: 'openai', model: 'gpt-x' } }),
      ),
    TypeError,
    'error sending request',
  );
});
