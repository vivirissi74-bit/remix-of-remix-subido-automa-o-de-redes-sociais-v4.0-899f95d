import { assert, assertEquals, assertMatch } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { recusaDoCancelar, statusDoCancelar } from '../../functions/video-edit/cancelar.ts';

Deno.test('cancelar perdeu para a entrega: 409 diz que a versão nova já está no vídeo, não "cancelada"', () => {
  const r = recusaDoCancelar('ready');
  assertEquals(r.code, 'already_delivered');
  assertMatch(r.message, /entregou a versão nova antes do cancelamento/);
  assert(!/cancelad/i.test(r.message));
});

Deno.test('cancelar com a edição mudada por outro caminho: frase genérica', () => {
  assertEquals(recusaDoCancelar('failed').code, 'edit_changed');
  assertEquals(recusaDoCancelar(null).code, 'edit_changed');
});

Deno.test('revert grava "reverted" só se o status ainda é o lido, e o artefato muda só depois', async () => {
  const src = await Deno.readTextFile(new URL('../../functions/video-edit/index.ts', import.meta.url));
  const fn = src.slice(src.indexOf('async function revert('), src.indexOf('async function status('));
  assertMatch(
    fn,
    /\.update\(\{ status: 'reverted' \}\)\.eq\('id', edit\.id\)\.eq\('status', statusDoCancelar\(body\.status_lido, edit\.status\)\)\.select\('id'\)/,
  );
  assertMatch(fn, /errorResponse\(409, recusa\.code, recusa\.message\)/);
  assert(fn.indexOf("status: 'reverted'") < fn.indexOf("from('director_jobs').update"));
});

Deno.test('revert condiciona ao status que a tela leu: entrega antes do Realtime dá 409 already_delivered', () => {
  // a tela ainda mostra "suggested"; o servidor já lê "ready" (o Claude entregou)
  const contra = statusDoCancelar('suggested', 'ready');
  assertEquals(contra, 'suggested');
  // o update com .eq('status', 'suggested') não acha a linha "ready" → 409 com a frase da entrega
  assert(contra !== 'ready');
  assertEquals(recusaDoCancelar('ready').code, 'already_delivered');
  // sem status lido (Desfazer), vale o do servidor
  assertEquals(statusDoCancelar(undefined, 'ready'), 'ready');
  assertEquals(statusDoCancelar('', 'ready'), 'ready');
  assertEquals(statusDoCancelar(42, 'ready'), 'ready');
});
