// O mesmo arquivo da tela (src/lib/verificar-na-peca.test.ts tem os casos da tela):
// aqui, o que a ação confirmar_dados do edit-slide usa, no runtime do servidor.
import { assertEquals } from 'jsr:@std/assert@1';

import { confirmarDados, lugaresComVerificar, recusaDoVerificar } from '../../functions/_shared/verificar-na-peca.ts';

Deno.test('confirmarDados: o dado fica, o marcador sai; o sem dado e o brief da foto ficam', () => {
  const r = confirmarDados(
    { caption: 'A [VERIFICAR: 30%] e [VERIFICAR]', slides: [{ index: 0, text: '[VERIFICAR: Ana]', image_brief: '[VERIFICAR: x]' }] },
    { idea: '[VERIFICAR: 2025]', verify_flags: ['[VERIFICAR: 30%]', 'Legenda: confira 30%'] },
  );
  assertEquals(r.adapted.caption, 'A 30% e [VERIFICAR]');
  assertEquals(r.adapted.slides, [{ index: 0, text: 'Ana', image_brief: '[VERIFICAR: x]' }]);
  assertEquals(r.core, { idea: '2025', verify_flags: ['Legenda: confira 30%'] });
  assertEquals(r.trocados, 3);
});

Deno.test('lugares e recusa: o mesmo recorte do que vai ao ar', () => {
  assertEquals(lugaresComVerificar('instagram_stories', { frames: [{ index: 1, text: '[VERIFICAR]' }] }), [
    { onde: 'quadro 1', quantos: 1, semDado: 1, numero: 1 },
  ]);
  assertEquals(recusaDoVerificar('instagram_reel', { caption: 'ok [VERIFICAR: x]' }, 'now'),
    'Esta peça ainda tem um dado a confirmar na legenda. Confirme ou tire o trecho marcado com [VERIFICAR] antes de publicar.');
});
