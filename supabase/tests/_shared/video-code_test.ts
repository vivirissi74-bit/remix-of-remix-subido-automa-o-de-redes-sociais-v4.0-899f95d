import { assertEquals } from 'jsr:@std/assert@1';

import { isFullVideoId, parseVideoCode, videoCode, videoIdRange } from '../../functions/_shared/video-code.ts';

Deno.test('videoCode: 4 primeiros hex do id, em maiúsculas', () => {
  assertEquals(videoCode('3f9a1c2e-0000-4000-8000-000000000000'), 'V-3F9A');
  assertEquals(videoCode('ab-cd0000'), 'V-ABCD');
});

Deno.test('parseVideoCode: acha o código no meio da frase, sem diferenciar maiúsculas', () => {
  assertEquals(parseVideoCode('V-3F9A'), '3f9a');
  assertEquals(parseVideoCode('edite o vídeo v-3f9a, por favor'), '3f9a');
  assertEquals(parseVideoCode('(V-00ff)'), '00ff');
});

Deno.test('parseVideoCode: o que não é código devolve null', () => {
  assertEquals(parseVideoCode(''), null);
  assertEquals(parseVideoCode('V-3F9'), null);
  assertEquals(parseVideoCode('V-3F9AB'), null);
  assertEquals(parseVideoCode('V-XYZW'), null);
  assertEquals(parseVideoCode('tv-3f9a'), null);
  // id completo não vira código por acidente
  assertEquals(parseVideoCode('3f9a1c2e-0000-4000-8000-000000000000'), null);
});

Deno.test('ida e volta', () => {
  const id = 'c0ffee12-aaaa-4bbb-8ccc-000000000000';
  assertEquals(parseVideoCode(videoCode(id)), 'c0ff');
});

Deno.test('isFullVideoId: só o uuid inteiro', () => {
  assertEquals(isFullVideoId(' 3f9a1c2e-0000-4000-8000-000000000000 '), true);
  assertEquals(isFullVideoId('V-3F9A'), false);
  assertEquals(isFullVideoId('3f9a1c2e'), false);
});

Deno.test('videoIdRange: do menor ao maior id com esse começo', () => {
  const { from, to } = videoIdRange('3F9A');
  assertEquals(from, '3f9a0000-0000-0000-0000-000000000000');
  assertEquals(to, '3f9affff-ffff-ffff-ffff-ffffffffffff');
  const id = '3f9a1c2e-0000-4000-8000-000000000000';
  assertEquals(from <= id && id <= to, true);
  assertEquals(isFullVideoId(from) && isFullVideoId(to), true);
});
