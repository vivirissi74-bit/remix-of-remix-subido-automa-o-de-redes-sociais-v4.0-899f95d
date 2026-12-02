import { assertEquals } from 'jsr:@std/assert@1';

import { ehRecusa, lerImagem, lerImagensDoPedido, type ImagensDoPedido, type Recusa } from '../../functions/edit-slide/imagens.ts';

/** PNG mínimo: assinatura + IHDR com a largura e a altura pedidas. */
function png(largura: number, altura: number, sobra = 0): string {
  const bytes = new Uint8Array(33 + sobra);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, largura);
  view.setUint32(20, altura);
  let texto = '';
  for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(texto);
}
/** WebP sem perda de 1×1. */
const WEBP = 'UklGRhoAAABXRUJQVlA4TA4AAAAvAAAAAAcQEf0PRET/Aw==';

const ok = (valor: ImagensDoPedido | Recusa): ImagensDoPedido => {
  if (ehRecusa(valor)) throw new Error(valor.message);
  return valor;
};
const recusa = (valor: unknown): Recusa => {
  if (!ehRecusa(valor)) throw new Error('era para recusar');
  return valor;
};

Deno.test('pedido sem os campos novos: nada para a IA ver, e o anexo fica com o caminho de antes', () => {
  assertEquals(ok(lerImagensDoPedido({})), { slide: null, imagens: [], visao: false });
  // anexo sozinho não é lido aqui (nem recusado): quem confere é o lerAnexo da função
  assertEquals(ok(lerImagensDoPedido({ anexo: { base64: png(4000, 3000) } })), { slide: null, imagens: [], visao: false });
  assertEquals(ok(lerImagensDoPedido({ anexo: { base64: 'não é base64 !!' } })).visao, false);
  assertEquals(recusa(lerImagem(btoa('texto qualquer, não é imagem'), { nome: 'A foto', maxBytes: 1000, tipos: ['image/png'], conferirLado: false })).code, 'invalid_input');
});

Deno.test('slide_png: PNG ou JPEG de até 1,5 MB e 1568 px no lado maior', () => {
  const lido = ok(lerImagensDoPedido({ slide_png: `data:image/png;base64,${png(1080, 1350)}` }));
  assertEquals([lido.visao, lido.slide?.tipo, lido.slide?.b64], [true, 'image/png', png(1080, 1350)]);
  // aceita também { base64 }
  assertEquals(ok(lerImagensDoPedido({ slide_png: { base64: png(1080, 1350) } })).slide?.tipo, 'image/png');
  const largo = recusa(lerImagensDoPedido({ slide_png: png(2160, 2700) }));
  assertEquals([largo.status, largo.code, largo.message.includes('1568 px')], [413, 'too_large', true]);
  const pesado = recusa(lerImagensDoPedido({ slide_png: png(1080, 1350, 1_600_000) }));
  assertEquals([pesado.status, pesado.message.includes('1,5 MB')], [413, true]);
  assertEquals(recusa(lerImagensDoPedido({ slide_png: WEBP })).message.includes('PNG, JPEG'), true);
  assertEquals(recusa(lerImagensDoPedido({ slide_png: 42 })).status, 400);
});

Deno.test('imagens do pedido: até 3, na ordem, substituindo o anexo', () => {
  const lido = ok(lerImagensDoPedido({ imagens: [{ base64: png(800, 600) }, WEBP], anexo: { base64: png(10, 10) } }));
  assertEquals([lido.visao, lido.slide, lido.imagens.map((i) => i.tipo)], [true, null, ['image/png', 'image/webp']]);
  assertEquals(recusa(lerImagensDoPedido({ imagens: [WEBP, WEBP, WEBP, WEBP] })).message.includes('até 3'), true);
  assertEquals(recusa(lerImagensDoPedido({ imagens: 'x' })).status, 400);
  const segunda = recusa(lerImagensDoPedido({ imagens: [WEBP, png(3000, 100)] }));
  assertEquals([segunda.status, segunda.message.startsWith('A imagem 2')], [413, true]);
  // lista vazia + anexo: pedido de antes
  assertEquals(ok(lerImagensDoPedido({ imagens: [], anexo: { base64: png(10, 10) } })), { slide: null, imagens: [], visao: false });
  // anexo junto do slide_png segue para a IA: o lado maior passa a contar
  const junto = ok(lerImagensDoPedido({ slide_png: png(1080, 1350), anexo: { base64: png(900, 900) } }));
  assertEquals([junto.visao, junto.imagens.length], [true, 1]);
  assertEquals(recusa(lerImagensDoPedido({ slide_png: png(1080, 1350), anexo: { base64: png(4000, 3000) } })).status, 413);
});

Deno.test('lerImagem: arquivo acima do limite é recusado antes de abrir', () => {
  const r = recusa(lerImagem('A'.repeat(3_000_000), { nome: 'A imagem do slide', maxBytes: 1_500_000, tipos: ['image/png'], conferirLado: true }));
  assertEquals(r.code, 'too_large');
});

Deno.test('conferência: antes e depois são obrigatórias, com os limites do slide_png', async () => {
  const { lerImagensDaConferencia } = await import('../../functions/edit-slide/imagens.ts');
  const duas = lerImagensDaConferencia({ antes_png: png(1080, 1350), depois_png: { base64: png(1080, 1350) } });
  if (ehRecusa(duas)) throw new Error(duas.message);
  assertEquals([duas.antes.tipo, duas.depois.tipo], ['image/png', 'image/png']);
  assertEquals(recusa(lerImagensDaConferencia({ antes_png: png(1080, 1350) })).message.startsWith('A imagem de depois'), true);
  assertEquals(recusa(lerImagensDaConferencia({ antes_png: png(3000, 3000), depois_png: png(10, 10) })).status, 413);
});

Deno.test('toda imagem que segue à IA tem teto de 1,5 MB', () => {
  const pesada = recusa(lerImagensDoPedido({ imagens: [png(800, 600, 1_600_000)] }));
  assertEquals([pesada.status, pesada.code, pesada.message], [413, 'too_large', 'A imagem 1 ficou grande demais. Envie com até 1,5 MB.']);
  assertEquals(recusa(lerImagensDoPedido({ slide_png: png(1080, 1350), anexo: { base64: png(800, 600, 1_600_000) } })).status, 413);
  assertEquals(ok(lerImagensDoPedido({ imagens: [png(800, 600, 1_000_000)] })).imagens.length, 1);
});
