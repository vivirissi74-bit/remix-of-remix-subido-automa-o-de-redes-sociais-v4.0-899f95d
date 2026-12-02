import { assert, assertEquals } from 'jsr:@std/assert@1';

import { origemPermitida, restringirOrigem } from '../../functions/_shared/cors-restrito.ts';

Deno.test('CORS restrito: só o app lê a resposta', () => {
  assert(origemPermitida('https://chatter-orbit-collective.lovable.app'));
  assert(origemPermitida('https://id-preview--103e71ae.lovable.app'));
  assert(origemPermitida('http://127.0.0.1:8082'));
  assert(origemPermitida('http://localhost:3000'));
  assert(origemPermitida('https://social.cliente.com.br', 'https://social.cliente.com.br'));
  assert(!origemPermitida('https://social.cliente.com.br'));
  assert(!origemPermitida('https://evil.com'));
  assert(!origemPermitida('https://lovable.app.evil.com'));
  assert(!origemPermitida('http://chatter.lovable.app'));
  assert(!origemPermitida(null));
});

Deno.test('CORS restrito: troca o * pela origem do app e tira para as outras', () => {
  const base = new Response('{}', { headers: { 'Access-Control-Allow-Origin': '*' } });
  const app = restringirOrigem(new Request('https://x', { headers: { origin: 'http://127.0.0.1:8082' } }), base.clone());
  assertEquals(app.headers.get('Access-Control-Allow-Origin'), 'http://127.0.0.1:8082');
  assertEquals(app.headers.get('Vary'), 'Origin');
  const outro = restringirOrigem(new Request('https://x', { headers: { origin: 'https://evil.com' } }), base.clone());
  assertEquals(outro.headers.get('Access-Control-Allow-Origin'), null);
});
