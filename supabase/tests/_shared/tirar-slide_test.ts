import { assertEquals } from 'jsr:@std/assert@1';

import { tirarSlide } from '../../functions/_shared/tirar-slide.ts';

Deno.test('tirarSlide: o movimento do slide tirado sai e os seguintes mudam de número', () => {
  const adapted = {
    slides: [0, 1, 2, 3].map((index) => ({ index, text: `s${index}` })),
    movimento: { slides: [{ index: 1, path: 'p/m1.mp4' }, { index: 3, path: 'p/m3.mp4' }], extra: 'fica' },
  };
  const r = tirarSlide('instagram_carousel', adapted, 1);
  assertEquals(r.ok, true);
  if (!r.ok) return;
  assertEquals(r.adapted.movimento, { slides: [{ index: 2, path: 'p/m3.mp4' }], extra: 'fica' });
  // sem movimento, nada é criado
  const sem = tirarSlide('instagram_carousel', { slides: adapted.slides }, 0);
  assertEquals(sem.ok && 'movimento' in sem.adapted, false);
});
