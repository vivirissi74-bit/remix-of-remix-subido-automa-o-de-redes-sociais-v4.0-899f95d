import { assertEquals } from 'jsr:@std/assert@1';

import { isFullPecaId, parsePecaCode, pecaCode, pecaIdRange } from '../../functions/_shared/peca-code.ts';

Deno.test('pecaCode: 4 primeiros hex do id, em maiúsculas', () => {
  assertEquals(pecaCode('3f9a1c2e-0000-4000-8000-000000000000'), 'P-3F9A');
});

Deno.test('parsePecaCode: acha o código na frase e ignora o do vídeo', () => {
  assertEquals(parsePecaCode('edite a peça p-3f9a, troque a foto'), '3f9a');
  assertEquals(parsePecaCode('P-00FF'), '00ff');
  assertEquals(parsePecaCode('V-3F9A'), null);
  assertEquals(parsePecaCode('P-3F9'), null);
  assertEquals(parsePecaCode('P-3F9AB'), null);
  assertEquals(parsePecaCode('xp-3f9a'), null);
});

Deno.test('isFullPecaId e pecaIdRange', () => {
  assertEquals(isFullPecaId('3f9a1c2e-0000-4000-8000-000000000000'), true);
  assertEquals(isFullPecaId('P-3F9A'), false);
  const { from, to } = pecaIdRange('3F9A');
  assertEquals(from, '3f9a0000-0000-0000-0000-000000000000');
  assertEquals(to, '3f9affff-ffff-ffff-ffff-ffffffffffff');
});
