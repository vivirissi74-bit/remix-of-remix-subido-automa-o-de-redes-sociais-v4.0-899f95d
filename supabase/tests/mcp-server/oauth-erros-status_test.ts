import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';

import {
  ehErroDaAutorizacao,
  estadoDaVolta,
  respostaDeErroDaAutorizacao,
  TEXTO_DO_ERRO_DA_AUTORIZACAO,
  VOLTA_PRAZO_MS,
  VOLTA_VALIDADE_MS,
} from '../../functions/_shared/mcp-oauth.ts';

const APP = 'https://meu-app.lovable.app';

Deno.test('erro do /authorize com o app: 302 para a página pública, só com o código', () => {
  for (const codigo of ['cliente', 'pedido'] as const) {
    const r = respostaDeErroDaAutorizacao(codigo, APP);
    assertEquals(r.status, 302);
    const destino = new URL(r.headers.get('Location')!);
    assertEquals(destino.origin, APP);
    assertEquals(destino.pathname, '/conectar-claude');
    // nada além do código: nem redirect_uri, nem error_description
    assertEquals([...destino.searchParams.keys()], ['erro']);
    assertEquals(destino.searchParams.get('erro'), codigo);
  }
});

Deno.test('erro do /authorize sem o app: HTML claro, nunca JSON', async () => {
  for (const codigo of ['cliente', 'pedido', 'app'] as const) {
    const r = respostaDeErroDaAutorizacao(codigo, null);
    assertEquals(r.headers.get('Content-Type'), 'text/html; charset=utf-8');
    assert(r.status >= 400);
    const html = await r.text();
    assertStringIncludes(html, TEXTO_DO_ERRO_DA_AUTORIZACAO[codigo].titulo);
    assertStringIncludes(html, 'Abra o app e tente de novo pelo Claude');
    assertStringIncludes(html, 'background:#fff');
    assert(!html.trimStart().startsWith('{'));
  }
});

Deno.test('app sem endereço registrado nunca redireciona', () => {
  const r = respostaDeErroDaAutorizacao('app', APP);
  assertEquals(r.headers.get('Location'), null);
  assertEquals(r.status, 503);
});

Deno.test('a tela só aceita os códigos fixos', () => {
  assert(ehErroDaAutorizacao('cliente'));
  assert(ehErroDaAutorizacao('pedido'));
  assert(!ehErroDaAutorizacao('toString'));
  assert(!ehErroDaAutorizacao('<script>'));
  assert(!ehErroDaAutorizacao(undefined));
});

Deno.test('estado da volta: conectado, esperando, não terminou, nada', () => {
  const agora = Date.parse('2026-11-24T12:00:00Z');
  const ha = (ms: number) => new Date(agora - ms).toISOString();
  const usado = { created_at: ha(30_000), used_at: ha(20_000) };
  assertEquals(estadoDaVolta(null, 'nenhum', agora), 'nenhum');
  assertEquals(estadoDaVolta(usado, 'vivo', agora), 'conectado');
  // trocado e revogado depois: desconectou, não é falha
  assertEquals(estadoDaVolta(usado, 'revogado', agora), 'nenhum');
  // usado sem acesso criado: o /token marcou e recusou (cliente, retorno ou PKCE)
  assertEquals(estadoDaVolta(usado, 'nenhum', agora), 'nao_terminou');
  assertEquals(estadoDaVolta({ created_at: ha(VOLTA_VALIDADE_MS + 1), used_at: ha(VOLTA_VALIDADE_MS) }, 'nenhum', agora), 'nenhum');
  assertEquals(estadoDaVolta({ created_at: ha(10_000), used_at: null }, 'nenhum', agora), 'esperando');
  assertEquals(estadoDaVolta({ created_at: ha(VOLTA_PRAZO_MS + 1), used_at: null }, 'nenhum', agora), 'nao_terminou');
  assertEquals(estadoDaVolta({ created_at: ha(VOLTA_VALIDADE_MS + 1), used_at: null }, 'nenhum', agora), 'nenhum');
  assertEquals(estadoDaVolta({ created_at: 'x', used_at: null }, 'nenhum', agora), 'nenhum');
});
