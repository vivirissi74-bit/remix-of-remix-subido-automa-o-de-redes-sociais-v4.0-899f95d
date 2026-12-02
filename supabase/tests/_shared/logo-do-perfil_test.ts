import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { FotoGrandeError, lerAteOTeto, tipoPelosBytes } from '../../functions/_shared/logo-do-perfil.ts';

const corpo = (partes: number[][]) =>
  new Response(new ReadableStream({
    start(c) {
      for (const p of partes) c.enqueue(new Uint8Array(p));
      c.close();
    },
  }));

Deno.test('lerAteOTeto: junta os pedaços até o fim', async () => {
  const bytes = await lerAteOTeto(corpo([[1, 2], [3]]), 10);
  assertEquals([...bytes], [1, 2, 3]);
});

Deno.test('lerAteOTeto: passou do teto, recusa sem ler o resto', async () => {
  await assertRejects(() => lerAteOTeto(corpo([[1, 2, 3], [4, 5, 6]]), 4), FotoGrandeError);
});

Deno.test('tipoPelosBytes: JPEG, PNG e WebP pelos primeiros bytes', () => {
  assertEquals(tipoPelosBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.extensao, 'jpg');
  assertEquals(tipoPelosBytes(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.extensao, 'png');
  const webp = new TextEncoder().encode('RIFF____WEBPVP8 ');
  assertEquals(tipoPelosBytes(webp)?.tipo, 'image/webp');
});

Deno.test('tipoPelosBytes: HTML, SVG ou vazio não são aceitos', () => {
  assertEquals(tipoPelosBytes(new TextEncoder().encode('<html><body>')), null);
  assertEquals(tipoPelosBytes(new TextEncoder().encode('<svg xmlns=')), null);
  assertEquals(tipoPelosBytes(new Uint8Array()), null);
});
