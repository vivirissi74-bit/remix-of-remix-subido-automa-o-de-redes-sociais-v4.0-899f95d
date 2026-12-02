import { assertEquals } from 'jsr:@std/assert@1';

import { conferirConta } from '../../functions/_shared/conta-pedida.ts';

const contas = [
  { accountId: 'ig_a', platform: 'instagram', status: 'ok' },
  { accountId: 'ig_b', platform: 'instagram', status: 'ok' },
  { accountId: 'tt_1', platform: 'tiktok', status: 'ok' },
  { accountId: 'li_1', platform: 'linkedin', status: 'ok' },
  { accountId: 'ig_parada', platform: 'instagram', status: 'reconnect' },
  { accountId: 'ig_fora', platform: 'instagram', status: 'over_limit' },
];

Deno.test('F10: vídeo no Instagram com conta conferida (sem Reel marcado também vale)', () => {
  assertEquals(conferirConta(contas, 'instagram', 'ig_b'), 'ok');
  assertEquals(conferirConta(contas, 'tiktok', 'tt_1'), 'ok');
  assertEquals(conferirConta(contas, 'linkedin', 'li_1'), 'ok');
});

Deno.test('F10: conta de outra rede é recusada', () => {
  assertEquals(conferirConta(contas, 'instagram', 'tt_1'), 'outra_rede');
  assertEquals(conferirConta(contas, 'tiktok', 'ig_a'), 'outra_rede');
  assertEquals(conferirConta(contas, 'linkedin', 'ig_a'), 'outra_rede');
});

Deno.test('F10: conta parada ou fora da lista', () => {
  assertEquals(conferirConta(contas, 'instagram', 'ig_parada'), 'reconectar');
  assertEquals(conferirConta(contas, 'instagram', 'ig_fora'), 'fora_do_plano');
  // fora da lista: quem chama confirma na leitura estrita antes de recusar
  assertEquals(conferirConta(contas, 'instagram', 'sumiu'), 'nao_listada');
  // a rede vem antes da parada: conta de outra rede nunca passa
  assertEquals(conferirConta(contas, 'tiktok', 'ig_parada'), 'outra_rede');
});

Deno.test('F7: peça sem rede conhecida não confere a rede, só o estado', () => {
  assertEquals(conferirConta(contas, undefined, 'tt_1'), 'ok');
  assertEquals(conferirConta(contas, undefined, 'ig_fora'), 'fora_do_plano');
});
