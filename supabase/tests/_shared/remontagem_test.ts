import { assertEquals, assertThrows } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { clipesReaproveitaveis, listaDeCenas, registrarClipe } from '../../functions/_shared/remontagem.ts';

const cenas = [
  { shot: 3, path: 'v/3.mp4', dur_s: 5 },
  { shot: 1, path: 'v/1.mp4', dur_s: 5 },
  { shot: 2, path: 'v/2.mp4', dur_s: 5 },
];

Deno.test('lista null: todas as cenas na ordem do roteiro', () => {
  assertEquals(listaDeCenas(cenas, null).map((c) => c.shot), [1, 2, 3]);
});

Deno.test('lista decide ordem e presença (reordenar e apagar)', () => {
  assertEquals(listaDeCenas(cenas, [3, 1]).map((c) => c.shot), [3, 1]);
  assertEquals(listaDeCenas(cenas, [2]).map((c) => c.path), ['v/2.mp4']);
});

Deno.test('lista inválida: vazia, cena desconhecida ou repetida', () => {
  assertThrows(() => listaDeCenas(cenas, []), Error, 'vazia');
  assertThrows(() => listaDeCenas(cenas, [1, 9]), Error, 'cena 9');
  assertThrows(() => listaDeCenas(cenas, [1, 1]), Error, 'duas vezes');
});

Deno.test('reaproveita só o clipe montado sobre a mesma origem', () => {
  const montados = [
    { shot: 1, path: 'm/1.mp4', src: 'v/1.mp4' },
    { shot: 2, path: 'm/2-velho.mp4', src: 'v/2-velho.mp4' },
  ];
  assertEquals(clipesReaproveitaveis(montados, cenas, {}, cenas), [{ shot: 1, path: 'm/1.mp4', src: 'v/1.mp4' }]);
});

Deno.test('clipe sem origem (antes de 16/11): só em cena nunca trocada', () => {
  const montados = [{ shot: 1, path: 'm/1.mp4' }, { shot: 2, path: 'm/2.mp4' }];
  const r = clipesReaproveitaveis(montados, cenas, { '2': [{ shot: 2, path: 'v/2-antes.mp4' }] }, cenas);
  assertEquals(r, [{ shot: 1, path: 'm/1.mp4', src: 'v/1.mp4' }]);
});

Deno.test('primeira troca de um vídeo de antes de 16/11: a cena trocada é montada de novo', () => {
  // o clipe velho da cena 2 não tem origem e ela ainda não tem versões (a troca é no fim)
  const montados = [{ shot: 1, path: 'm/1.mp4' }, { shot: 2, path: 'm/2.mp4' }, { shot: 3, path: 'm/3.mp4' }];
  const pedidas = cenas.map((c) => (c.shot === 2 ? { ...c, path: 'v/2-novo.mp4' } : c));
  const r = clipesReaproveitaveis(montados, pedidas, {}, cenas);
  assertEquals(r.map((x) => x.shot).sort(), [1, 3]);
});

Deno.test('com e sem origem: vale o que tem a origem certa', () => {
  const montados = [{ shot: 1, path: 'm/1-antigo.mp4' }, { shot: 1, path: 'm/1-novo.mp4', src: 'v/1.mp4' }];
  assertEquals(clipesReaproveitaveis(montados, cenas, undefined, cenas)[0].path, 'm/1-novo.mp4');
});

Deno.test('registrarClipe: troca o da mesma cena e origem; sem origem não entra', () => {
  let m = registrarClipe([], { shot: 1, path: 'a', src: 'v/1.mp4' });
  m = registrarClipe(m, { shot: 1, path: 'b', src: 'v/1.mp4' });
  m = registrarClipe(m, { shot: 1, path: 'c', src: 'v/1-outro.mp4' });
  assertEquals(m.map((x) => x.path), ['b', 'c']);
  assertEquals(registrarClipe(m, { shot: 2, path: 'd' }), m);
});
