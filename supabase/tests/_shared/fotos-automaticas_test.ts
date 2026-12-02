import { assertEquals } from 'jsr:@std/assert@1';

import { aspectoDaFoto, loteParado, retomadaDoLote, unidadesSemFoto } from '../../functions/_shared/fotos-automaticas.ts';

Deno.test('carrossel: capa e os cards que pediram foto', () => {
  const slides = [{ index: 0 }, { index: 1, visual: 'none' }, { index: 2, visual: 'photo' }, { index: 3, visual: 'chart' }];
  assertEquals(unidadesSemFoto('instagram_carousel', { slides }), [0, 2]);
});

Deno.test('stories: toda tela leva foto, menos gráfico', () => {
  const frames = [{ index: 0 }, { index: 1, visual: 'photo' }, { index: 2, visual: 'none' }, { index: 3, visual: 'chart' }, { index: 4 }];
  assertEquals(unidadesSemFoto('instagram_stories', { frames }), [0, 1, 2, 4]);
});

Deno.test('post sempre leva foto, menos gráfico', () => {
  assertEquals(unidadesSemFoto('instagram_post', { card: { index: 0, visual: 'photo' } }), [0]);
  assertEquals(unidadesSemFoto('instagram_post', { card: { index: 0, visual: 'none' } }), [0]);
  assertEquals(unidadesSemFoto('instagram_post', { card: { index: 0, visual: 'chart' } }), []);
});

Deno.test('foto nasce no formato da caixa onde aparece', () => {
  assertEquals(aspectoDaFoto('slides', 0), '4:3');
  assertEquals(aspectoDaFoto('frames', 0), '1:1');
  assertEquals(aspectoDaFoto('slides', 3), '16:9');
  assertEquals(aspectoDaFoto('frames', 2), '16:9');
  assertEquals(aspectoDaFoto('card', 0), '16:9');
});

Deno.test('não refaz o que já tem foto e ignora outros canais', () => {
  assertEquals(unidadesSemFoto('instagram_carousel', { slides: [{ index: 0, image_path: 'a.png' }, { index: 1, visual: 'photo' }] }), [1]);
  assertEquals(unidadesSemFoto('x_post', { text: 'oi' }), []);
  assertEquals(unidadesSemFoto('instagram_carousel', {}), []);
});

Deno.test('lote parado: running depois de 10 minutos do começo; pronto, com falha ou recente não', () => {
  const agora = Date.parse('2026-11-15T20:10:00Z');
  assertEquals(loteParado({ status: 'running', started_at: '2026-11-15T19:52:25Z' }, agora), true);
  assertEquals(loteParado({ status: 'running', started_at: '2026-11-15T20:05:00Z' }, agora), false);
  assertEquals(loteParado({ status: 'done', started_at: '2026-11-15T19:00:00Z' }, agora), false);
  assertEquals(loteParado({ status: 'error', started_at: '2026-11-15T19:00:00Z' }, agora), false);
  assertEquals(loteParado({ status: 'running' }, agora), false);
  assertEquals(loteParado(undefined, agora), false);
});

Deno.test('retomada do lote parado: pronto, refazer ou falhou pelo que o lote fez', () => {
  // primeira leva parada em 4 de 6: refaz os dois alvos sem foto
  assertEquals(retomadaDoLote({ alvos: [0, 1, 3, 4, 5, 6], feitos: [0, 1, 3, 4], done: 4, total: 6 }, [5, 6]), { fim: 'refazer', refazer: [5, 6], falharam: [] });
  // caiu depois da última foto (arte de fundo junto): pronto, nada é refeito nem marcado como falha
  assertEquals(retomadaDoLote({ alvos: [0, 1, 3], feitos: [0, 1, 3], done: 3, total: 3 }, []), { fim: 'pronto', refazer: [], falharam: [] });
  // troca de foto do slide 2 parada, com outro slide sem foto: falha no 2, não cria a foto do 7
  assertEquals(retomadaDoLote({ alvos: [2], feitos: [], done: 0, total: 1 }, [7]), { fim: 'falhou', refazer: [], falharam: [2] });
  // "regerar todas" parado no meio: os que não saíram falham (o slide segue com a foto antiga)
  assertEquals(retomadaDoLote({ alvos: [0, 1, 2], feitos: [0], done: 1, total: 3 }, []), { fim: 'falhou', refazer: [], falharam: [1, 2] });
  // lote misto (0 sem foto, troca do 3): avisa as duas, sem refazer sozinho
  assertEquals(retomadaDoLote({ alvos: [0, 3], feitos: [], done: 0, total: 2 }, [0]), { fim: 'falhou', refazer: [], falharam: [0, 3] });
  // lote antigo, sem alvos: pela contagem
  assertEquals(retomadaDoLote({ done: 4, total: 6 }, [5, 6]), { fim: 'refazer', refazer: [5, 6], falharam: [] });
  assertEquals(retomadaDoLote({ done: 6, total: 6 }, []), { fim: 'pronto', refazer: [], falharam: [] });
  assertEquals(retomadaDoLote({ done: 0, total: 1 }, [7, 8]), { fim: 'falhou', refazer: [], falharam: [] });
});
