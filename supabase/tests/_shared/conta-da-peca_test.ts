import { assertEquals } from 'jsr:@std/assert@1';

import { contaDoJob, lerConta } from '../../functions/_shared/conta-da-peca.ts';

Deno.test('conta da peça: lê, limpa o @ e recusa o que não serve', () => {
  assertEquals(lerConta({ accountId: 'acc_1', username: '@loja', name: 'Loja' }), {
    accountId: 'acc_1', username: 'loja', name: 'Loja',
  });
  assertEquals(lerConta({ accountId: 'acc_1', username: '', name: 'Loja' }), { accountId: 'acc_1', username: null, name: 'Loja' });
  assertEquals(lerConta({ accountId: '', username: 'x' }), null);
  assertEquals(lerConta({ accountId: 'a b', username: 'x' }), null);
  assertEquals(lerConta({ accountId: 'acc', username: '', name: '' }), null);
  assertEquals(lerConta(null), null);
  assertEquals(lerConta(['x']), null);
  assertEquals(contaDoJob({ conta: { accountId: 'acc', username: 'l' } }), { accountId: 'acc', username: 'l', name: null });
  assertEquals(contaDoJob({}), null);
});
