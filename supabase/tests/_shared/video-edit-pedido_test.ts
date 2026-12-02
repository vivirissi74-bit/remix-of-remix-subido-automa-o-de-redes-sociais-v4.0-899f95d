import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { jaAplicado, pedidoComAnterior, versaoDeAntes } from '../../functions/_shared/video-edit-pedido.ts';

Deno.test('pedido: sem versão editada, vai só o pedido novo', () => {
  assertEquals(pedidoComAnterior('', 'música mais baixa', 2000), 'música mais baixa');
});

Deno.test('pedido: com versão editada, leva o já aplicado e o novo', () => {
  const p = pedidoComAnterior('cortar as pausas', 'música mais baixa', 2000);
  assert(p.includes('cortar as pausas'));
  assert(p.includes('mantenha'));
  assert(p.endsWith('música mais baixa'));
});

Deno.test('pedido: passa do limite cortando o já aplicado, nunca o novo', () => {
  const p = pedidoComAnterior('a'.repeat(3000), 'legenda maior', 300);
  assert(p.length <= 300);
  assert(p.endsWith('legenda maior'));
});

Deno.test('pedido: o já aplicado é o texto completo da edição (que já soma as de antes)', () => {
  assertEquals(jaAplicado({ pedido: 'novo', request: 'antes + novo' }), 'antes + novo');
  assertEquals(jaAplicado({ pedido: 'só isto' }), 'só isto');
  assertEquals(jaAplicado(null), '');
});

Deno.test('desfazer: volta a edição pronta de antes; sem ela, o original', () => {
  const linhas = [
    { id: 'c', status: 'ready', output_path: 'edits/c/out.mp4', created_at: '2026-11-12T12:00:00Z' },
    { id: 'b', status: 'reverted', output_path: 'edits/b/out.mp4', created_at: '2026-11-12T11:00:00Z' },
    { id: 'a', status: 'ready', output_path: 'edits/a/out.mp4', created_at: '2026-11-12T10:00:00Z' },
  ];
  assertEquals(versaoDeAntes(linhas, 'c')?.id, 'a');
  assertEquals(versaoDeAntes(linhas.slice(2), 'a'), null);
});
