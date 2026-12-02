import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { analiseReaproveitavel, origemDaAbertura } from '../../functions/video-edit/origem.ts';

Deno.test('origem: o conector se declara; sem campo, usuário é tela e servidor é conector', () => {
  assertEquals(origemDaAbertura('conector', null), 'conector');
  assertEquals(origemDaAbertura('conector', 'u1'), 'conector');
  assertEquals(origemDaAbertura('tela', null), 'tela');
  assertEquals(origemDaAbertura(undefined, 'u1'), 'tela');
  assertEquals(origemDaAbertura(undefined, null), 'conector');
  assertEquals(origemDaAbertura('outra', null), 'conector');
});

Deno.test('análise anterior: fica o vídeo, sai tudo o que é do pedido', () => {
  const known = analiseReaproveitavel({
    words: [{ text: 'oi', start: 0, end: 1 }], duration_s: 12, external: true,
    request: 'cortar', claim: { at: 1, attempts: 1 }, draft: {}, suggestions: [], sources: [], plano: {},
    conversa: [{ de: 'claude', texto: 'Qual cor?', em: '2026-11-06T00:00:00Z' }],
    aguardando_pessoa: true, retomado_em: '2026-11-06T00:00:00Z', acordou: false, origem: 'conector',
    ultima_recusa: { em: '2026-11-17T19:00:00Z', codigo: 'no_video', motivo: 'x' },
  });
  assertEquals(known, { words: [{ text: 'oi', start: 0, end: 1 }], duration_s: 12, external: true });
  assertEquals(analiseReaproveitavel(undefined), {});
});
