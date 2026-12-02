import { assert, assertEquals } from 'jsr:@std/assert@1';

import { CANAIS_DE_PECA, CANAIS_OCULTOS, REDES_ATIVAS, canalOculto, pediuSoReel, semReel, soCanaisDePeca } from '../../functions/_shared/canais.ts';
import { CHANNEL_TYPES } from '../../functions/_shared/types.ts';

Deno.test('CANAIS_DE_PECA: todos os canais menos o Reel e os das redes que saíram', () => {
  assert(!CANAIS_DE_PECA.includes('instagram_reel'));
  for (const oculto of ['x_post', 'threads_post', 'facebook_post'] as const) assert(!CANAIS_DE_PECA.includes(oculto));
  assertEquals(CANAIS_DE_PECA.length, CHANNEL_TYPES.length - 1 - CANAIS_OCULTOS.length);
  assertEquals([...CANAIS_DE_PECA].sort(), ['instagram_carousel', 'instagram_post', 'instagram_stories', 'linkedin_post']);
});

Deno.test('redes do app: Instagram, LinkedIn e TikTok; os canais ocultos seguem no enum', () => {
  assertEquals([...REDES_ATIVAS], ['instagram', 'linkedin', 'tiktok']);
  for (const oculto of CANAIS_OCULTOS) assert(CHANNEL_TYPES.includes(oculto), `${oculto} continua no enum`);
  assert(canalOculto('x_post'));
  assert(!canalOculto('linkedin_post'));
});

Deno.test('soCanaisDePeca: tira Reel e ocultos e mantém a ordem', () => {
  assertEquals(soCanaisDePeca(['x_post', 'linkedin_post', 'instagram_reel', 'instagram_post']), ['linkedin_post', 'instagram_post']);
});

Deno.test('semReel: tira só o Reel e mantém a ordem', () => {
  assertEquals(semReel(['instagram_reel', 'instagram_post', 'x_post']), ['instagram_post', 'x_post']);
  assertEquals(semReel(['instagram_reel']), []);
});

Deno.test('pediuSoReel: só quando o pedido tinha canal e era todo Reel', () => {
  assertEquals(pediuSoReel(['instagram_reel']), true);
  assertEquals(pediuSoReel(['instagram_reel', 'instagram_reel']), true);
  assertEquals(pediuSoReel(['instagram_reel', 'instagram_post']), false);
  assertEquals(pediuSoReel([]), false);
  assertEquals(pediuSoReel(undefined), false);
});
