import { assertEquals } from 'jsr:@std/assert@1';
import { COTA_DO_DESEMPENHO, TETO_DO_DESEMPENHO, cotaDaLeitura } from '../../functions/zernio-proxy/cotas.ts';

Deno.test('os relatórios do Desempenho contam na cota própria', () => {
  assertEquals(cotaDaLeitura('analytics'), 'zernio-analytics');
  assertEquals(COTA_DO_DESEMPENHO, 'zernio-analytics');
  // bem acima dos 120 por hora divididos com contas e status
  assertEquals(TETO_DO_DESEMPENHO, { max: 600, window_minutes: 60 });
});

Deno.test('as outras leituras seguem em zernio-read', () => {
  for (const action of ['list-accounts', 'avatar-para-logo', 'get-status', 'retry', 'director-status', 'director-retry']) {
    assertEquals(cotaDaLeitura(action), 'zernio-read', action);
  }
});

Deno.test('publicar e as ações de admin sem leitura não passam por aqui', () => {
  // publish e publish-director cobram 'zernio-publish' no próprio case (não muda)
  for (const action of ['publish', 'publish-director', 'connect-url', 'disconnect-account', 'setup-webhook', 'update-schedule', 'cancel', undefined, 42]) {
    assertEquals(cotaDaLeitura(action), null, String(action));
  }
});
