// As fotos que guiam a cena no corpo do pedido (video-remake/linha.ts: lerReferencias,
// lerPedidoDeCena). Sem banco e sem rede.
//   bunx deno test --allow-read --allow-env supabase/tests/video-remake/fotos_test.ts
import { assertEquals } from 'jsr:@std/assert@1';
import { lerPedidoDeCena, lerReferencias, MAX_FOTOS_DA_CENA } from '../../functions/video-remake/linha.ts';

const AVATAR = '3f0c2a52-7d8e-4b8b-9a51-1d2e3f4a5b6c';
const BASE = {
  modelo_id: 'xai/grok-imagine-r2v', pedido: 'A apresentadora mostra a garrafa.', seg: 8, resolucao: '720p',
  inicio: 'texto', fala: '', legenda: false, pessoas: true,
};

Deno.test('lerReferencias: pessoa só por apresentador, o resto por envio no bucket', () => {
  assertEquals(lerReferencias(undefined), []);
  assertEquals(
    lerReferencias([{ papel: 'pessoa', avatar_id: AVATAR }, { papel: 'objeto', path: 'director/uploads/garrafa.jpg' }]),
    [{ papel: 'pessoa', avatar_id: AVATAR }, { papel: 'objeto', path: 'director/uploads/garrafa.jpg' }],
  );
  // pessoa com arquivo solto, sem apresentador: recusa (foto de outra pessoa só com autorização)
  assertEquals(typeof lerReferencias([{ papel: 'pessoa', path: 'director/uploads/rosto.jpg' }]), 'string');
  assertEquals(typeof lerReferencias([{ papel: 'objeto', path: '../segredo.jpg' }]), 'string');
  assertEquals(typeof lerReferencias([{ papel: 'artista', path: 'director/uploads/a.jpg' }]), 'string');
  assertEquals(typeof lerReferencias('x'), 'string');
  const demais = Array.from({ length: MAX_FOTOS_DA_CENA + 1 }, () => ({ papel: 'lugar', path: 'director/uploads/a.jpg' }));
  assertEquals(typeof lerReferencias(demais), 'string');
});

Deno.test('lerPedidoDeCena leva as fotos; sem fotos, o campo não aparece', () => {
  const com = lerPedidoDeCena({ ...BASE, referencias: [{ papel: 'roupa', path: 'director/uploads/blazer.png' }] });
  assertEquals(typeof com === 'object' && com.referencias, [{ papel: 'roupa', path: 'director/uploads/blazer.png' }]);
  const sem = lerPedidoDeCena(BASE);
  assertEquals(typeof sem === 'object' && 'referencias' in sem, false);
});
