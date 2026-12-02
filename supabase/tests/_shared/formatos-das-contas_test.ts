import { assertEquals } from 'jsr:@std/assert@1';

import { formatosDaRede, formatosDoPadrao, semContaRepetida } from '../../functions/_shared/formatos-das-contas.ts';

Deno.test('padrão: união dos formatos das contas que publicam', () => {
  const contas = [
    { accountId: 'ig', platform: 'instagram', status: 'ok' as const },
    { accountId: 'li', platform: 'linkedin', status: 'ok' as const },
  ];
  assertEquals(
    formatosDoPadrao(contas, { ig: { formats: ['instagram_post'] }, li: { formats: ['linkedin_post'] } }),
    ['instagram_post', 'linkedin_post'],
  );
});

Deno.test('padrão: conta acima do plano, pedindo reconexão ou removida não entra', () => {
  const contas = [
    { accountId: 'a', platform: 'instagram', status: 'over_limit' as const },
    { accountId: 'b', platform: 'linkedin', status: 'reconnect' as const },
  ];
  // 'velha' está no mapa mas não é listada: não entra
  assertEquals(formatosDoPadrao(contas, { a: { formats: ['instagram_post'] }, b: { formats: ['linkedin_post'] }, velha: { formats: ['x_post'] } }), []);
});

Deno.test('padrão: conta nova sem chave usa os formatos da rede; desmarcada não entra', () => {
  // LinkedIn (23/11/2026): post e carrossel (que sai lá como documento PDF)
  assertEquals(formatosDoPadrao([{ accountId: 'n', platform: 'linkedin', status: 'ok' }], {}), ['instagram_carousel', 'linkedin_post']);
  assertEquals(formatosDoPadrao([{ accountId: 'n', platform: 'linkedin', status: 'ok' }], { n: { formats: ['instagram_carousel', 'instagram_post'] } }), ['instagram_carousel']);
  assertEquals([...formatosDaRede('linkedin')].sort(), ['instagram_carousel', 'linkedin_post']);
  assertEquals(formatosDaRede('tiktok'), []);
  assertEquals(formatosDoPadrao([{ accountId: 'v', platform: 'instagram', status: 'ok' }], { v: { formats: [] } }), []);
  assertEquals([...formatosDaRede('instagram')].sort(), ['instagram_carousel', 'instagram_post', 'instagram_stories']);
});

Deno.test('padrão: mapa velho com formato de outra rede ou Reel é ignorado', () => {
  assertEquals(
    formatosDoPadrao([{ accountId: 'ig', platform: 'instagram', status: 'ok' }], { ig: { formats: ['linkedin_post', 'instagram_reel', 'instagram_carousel'] } }),
    ['instagram_carousel'],
  );
});

Deno.test('padrão: conta repetida pelo Zernio (mesmo @, outro id) não entra como conta nova', () => {
  const contas = semContaRepetida([
    { accountId: 'a1', platform: 'instagram', status: 'ok' as const, username: 'Loja' },
    { accountId: 'a2', platform: 'instagram', status: 'ok' as const, username: 'loja' },
  ]);
  assertEquals(contas.map((c) => c.accountId), ['a1']);
  // a1 desmarcou Stories; a2 (escondida na tela) não traz os formatos da rede de volta
  assertEquals(formatosDoPadrao(contas, { a1: { formats: ['instagram_carousel'] } }), ['instagram_carousel']);
});

Deno.test('padrão: rede que saiu do app (X, Threads, Facebook) não dá formato de peça nova', () => {
  assertEquals(formatosDaRede('threads'), []);
  assertEquals(formatosDaRede('twitter'), []);
  assertEquals(formatosDoPadrao([{ accountId: 'x', platform: 'twitter', status: 'ok' }], { x: { formats: ['x_post'] } }), []);
  assertEquals(formatosDoPadrao([{ accountId: 'f', platform: 'facebook', status: 'ok' }], {}), []);
});
