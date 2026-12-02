import { assertEquals } from 'jsr:@std/assert@1';

import { inferableChannels } from '../../../functions/_shared/prompts/router.ts';

// F3 (docs/multi-marcas.md 6.3, C2 e C3): "ligado" é só onde o sistema cria sozinho.

Deno.test('inferableChannels: sem canal pedido, os ligados, e o Reel fica de fora mesmo ligado', () => {
  assertEquals(inferableChannels(['instagram_post', 'instagram_reel']), ['instagram_post']);
  assertEquals(inferableChannels(['instagram_post', 'instagram_reel'], []), ['instagram_post']);
});

Deno.test('inferableChannels: com canal pedido, só os pedidos, ligados ou não', () => {
  assertEquals(inferableChannels(['instagram_carousel'], ['linkedin_post']), ['linkedin_post']);
  assertEquals(
    inferableChannels(['instagram_carousel', 'instagram_post'], ['instagram_post', 'x_post']),
    ['instagram_post', 'x_post'],
  );
  assertEquals(inferableChannels(['instagram_post'], ['instagram_reel', 'x_post']), ['x_post']);
});

Deno.test('inferableChannels: nenhum canal ligado (ou só o Reel) e nada pedido: o carrossel', () => {
  assertEquals(inferableChannels([]), ['instagram_carousel']);
  assertEquals(inferableChannels(['instagram_reel']), ['instagram_carousel']);
});
