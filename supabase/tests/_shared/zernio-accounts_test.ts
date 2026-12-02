import { assertEquals } from 'jsr:@std/assert@1';

import { accountRows, mergeAccounts, needsReconnect, reconnectMap, statusOf } from '../../functions/_shared/zernio-accounts.ts';

Deno.test('mergeAccounts: o que só vem com includeOverLimit está acima do limite', () => {
  const within = [{ _id: 'a' }, { _id: 'b' }];
  const all = [{ _id: 'a' }, { _id: 'b' }, { _id: 'c' }];
  assertEquals(
    mergeAccounts(within, all).map((x) => [x.row._id, x.overLimit]),
    [['a', false], ['b', false], ['c', true]],
  );
});

Deno.test('mergeAccounts: respeita a marca explícita e não repete', () => {
  const out = mergeAccounts([{ _id: 'a', isOverLimit: true }], [{ _id: 'a' }]);
  assertEquals(out.length, 1);
  assertEquals(out[0].overLimit, true);
});

Deno.test('needsReconnect: variações conhecidas', () => {
  assertEquals(needsReconnect({ needsReconnect: true }), true);
  assertEquals(needsReconnect({ tokenStatus: 'expired' }), true);
  assertEquals(needsReconnect({ tokenStatus: { valid: false } }), true);
  assertEquals(needsReconnect({ token: { status: 'revoked' } }), true);
  assertEquals(needsReconnect({ status: 'healthy', tokenStatus: { valid: true } }), false);
  assertEquals(needsReconnect({}), false);
});

Deno.test('reconnectMap: resposta ilegível não marca nada', () => {
  assertEquals(reconnectMap({ weird: 1 }).size, 0);
  const m = reconnectMap({ accounts: [{ accountId: 'x', tokenStatus: 'expired' }, { _id: 'y' }] });
  assertEquals([m.get('x'), m.get('y')], [true, false]);
  assertEquals(accountRows([{ _id: 'z' }]).length, 1);
});

Deno.test('statusOf: acima do limite vence reconectar', () => {
  assertEquals(statusOf(true, true), 'over_limit');
  assertEquals(statusOf(false, true), 'reconnect');
  assertEquals(statusOf(false, undefined), 'ok');
});
