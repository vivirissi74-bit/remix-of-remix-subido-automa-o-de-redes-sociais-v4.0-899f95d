import { assertEquals } from 'jsr:@std/assert@1';

import { estaBanida, recusaRemover } from '../../functions/invite-user/acesso.ts';

const ADMIN = '11111111-2222-3333-4444-555555555555';
const ALVO = '99999999-2222-3333-4444-555555555555';

Deno.test('remove um membro comum', () => {
  assertEquals(recusaRemover(ADMIN, ALVO, ['user'], 1, true), null);
});

Deno.test('remove outro admin quando sobra um', () => {
  assertEquals(recusaRemover(ADMIN, ALVO, ['admin'], 2, true), null);
});

Deno.test('nunca a si mesmo, nem o último admin, nem id inválido ou inexistente', () => {
  assertEquals(recusaRemover(ADMIN, ADMIN, ['admin'], 2, true), 'a_si_mesmo');
  assertEquals(recusaRemover(ADMIN, ALVO, ['admin'], 1, true), 'ultimo_admin');
  assertEquals(recusaRemover(ADMIN, 'abc', [], 1, false), 'id_invalido');
  assertEquals(recusaRemover(ADMIN, undefined, [], 1, false), 'id_invalido');
  assertEquals(recusaRemover(ADMIN, ALVO, [], 1, false), 'nao_encontrado');
});

Deno.test('ban só vale enquanto o prazo não venceu', () => {
  const agora = Date.parse('2026-11-21T12:00:00Z');
  assertEquals(estaBanida(null, agora), false);
  assertEquals(estaBanida('2126-11-21T12:00:00Z', agora), true);
  assertEquals(estaBanida('2026-11-20T12:00:00Z', agora), false);
  assertEquals(estaBanida('lixo', agora), false);
});
