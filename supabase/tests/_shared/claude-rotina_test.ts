import { assert, assertEquals } from 'jsr:@std/assert@1';

import * as rotina from '../../functions/_shared/claude-rotina.ts';

Deno.test('pedido aberto enquanto o job espera ou gera', () => {
  assertEquals(rotina.STATUS_DO_PEDIDO, ['created', 'generating']);
});

Deno.test('a rotina saiu (D2): o módulo não exporta nada que acorde o Claude pela API', () => {
  assertEquals(Object.keys(rotina), ['STATUS_DO_PEDIDO']);
});

// Desde 11/11/2026 o Claude também entra pela chave de API (provedor `anthropic`
// em _shared/llm.ts, pelo SDK oficial). O que continua valendo: nenhuma função
// monta chamada à API por conta própria; o único caminho é o cliente de IA.
Deno.test('nenhuma função chama a API da Anthropic por fora do cliente de IA', async () => {
  const achados: string[] = [];
  for await (const entry of Deno.readDir(new URL('../../functions', import.meta.url))) {
    if (!entry.isDirectory) continue;
    const dir = new URL(`../../functions/${entry.name}/`, import.meta.url);
    for await (const f of Deno.readDir(dir)) {
      if (!f.name.endsWith('.ts') || f.name.endsWith('_test.ts')) continue;
      const texto = await Deno.readTextFile(new URL(f.name, dir));
      if (texto.includes('api.anthropic.com') || (texto.includes('@anthropic-ai/sdk') && !(entry.name === '_shared' && f.name === 'llm.ts'))) achados.push(`${entry.name}/${f.name}`);
    }
  }
  assert(achados.length === 0, `chamam a API da Anthropic por fora de _shared/llm.ts: ${achados.join(', ')}`);
});
