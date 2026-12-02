import { assertEquals, assertRejects } from 'jsr:@std/assert@1';
import { Image } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';
import { checkBars, ImageError, imageSize, MAX_PIXELS, prepareSlide, ratioName, toBase64, webpSize } from '../../functions/_shared/reference-images.ts';

Deno.test('proporção: nome da mais próxima', () => {
  assertEquals(ratioName(1080, 1350), '4:5');
  assertEquals(ratioName(1451, 1934), '3:4');
  assertEquals(ratioName(1080, 1080), '1:1');
  assertEquals(ratioName(1080, 1920), '9:16');
  assertEquals(ratioName(4096, 2731), '3:2');
  assertEquals(ratioName(1080, 720), '3:2');
  assertEquals(ratioName(1200, 900), '4:3');
  assertEquals(ratioName(1920, 1080), '16:9');
});

Deno.test('base64 de arquivo grande não estoura a pilha', () => {
  const bytes = new Uint8Array(200_000).fill(65);
  assertEquals(atob(toBase64(bytes)).length, 200_000);
  assertEquals(toBase64(new Uint8Array([104, 105])), 'aGk=');
});

Deno.test('arquivo que não é imagem é recusado antes de decodificar', async () => {
  const html = new TextEncoder().encode('<html><script>alert(1)</script></html>');
  await assertRejects(() => prepareSlide(html), ImageError, 'não é uma imagem');
  // WebP só com o começo do cabeçalho: é imagem, mas não dá para ler o tamanho
  const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  await assertRejects(() => prepareSlide(webp), ImageError, 'Não deu para abrir');
});

// WebP de uma cor só, nas três variantes do formato (com perda, sem perda e estendido)
const WEBP_COM_PERDA = 'UklGRtAAAABXRUJQVlA4IMQAAACwEgCdASrwACwBPrVaqlCnJSOioCgA4BaJaW7hd2Ee3AAAE9gHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5DeAD+/6I7//htVZW3//8s/8/vi73wjHa3fg0wtKBAAAAAAAAAAAAA';
const WEBP_SEM_PERDA = 'UklGRiYAAABXRUJQVlA4TBkAAAAv0cBAAAdQ5HrUo/8BAUni//9URP/T/rc2AA==';
const WEBP_ESTENDIDO = 'UklGRtwAAABXRUJQVlA4WAoAAAAQAAAA2wAA5QAAQUxQSBoAAAABDzD/ERGCTMAiwvqXtVsBIvo/AbGI998WAlZQOCCcAAAAcA4AnQEq3ADmAD61WqpQpyUjoqAoAOAWiWlu4XaxG0AJ7APfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99snIe+2TkPfbJyHvtk5D32ych77ZOQ99smIAD+/2ut///yz//Zb/st6k/6GjT6csHh0CAAAAAAAAAA';
const deBase64 = (texto: string) => Uint8Array.from(atob(texto), (c) => c.charCodeAt(0));

Deno.test('WebP: o tamanho sai do cabeçalho nas três variantes', () => {
  assertEquals(webpSize(deBase64(WEBP_COM_PERDA)), { width: 240, height: 300 });
  assertEquals(webpSize(deBase64(WEBP_SEM_PERDA)), { width: 210, height: 260 });
  assertEquals(webpSize(deBase64(WEBP_ESTENDIDO)), { width: 220, height: 230 });
  // imageSize segue só JPEG e PNG
  assertEquals(imageSize(deBase64(WEBP_COM_PERDA)), null);
});

Deno.test('WebP é aberto e vira o JPEG guardado, com os pixels certos', async () => {
  // o Instagram entrega a imagem inteira de alguns posts só em WebP (13/11/2026)
  const slide = await prepareSlide(deBase64(WEBP_COM_PERDA));
  assertEquals([slide.width, slide.height], [240, 300]);
  assertEquals([slide.jpeg[0], slide.jpeg[1]], [0xff, 0xd8]);
  const [r, g, b] = slide.pixels.data;
  assertEquals([r > 180, g < 60, b < 60], [true, true, true]);
  const semPerda = await prepareSlide(deBase64(WEBP_SEM_PERDA));
  assertEquals([semPerda.width, semPerda.height], [210, 260]);
  const estendido = await prepareSlide(deBase64(WEBP_ESTENDIDO));
  assertEquals([estendido.width, estendido.height], [220, 230]);
});

Deno.test('WebP animado é recusado com o motivo e o próximo passo', async () => {
  const animado = deBase64('UklGRlQCAABXRUJQVlA4WAoAAAACAAAA7wAA7wAAQU5JTQYAAAAAAAAAAABBTk1GFAEAAAAAAAAAAO8AAO8AAMgAAAJWUDgg/AAAANAYAJ0BKvAA8AA+bTaaSaQjIqEgKACADYlpbt/wL0C8AfoBI+00B+AALzoQKKdXVL8p6imMNWg8Y6Og0B4x0dBoDxjo6DQHjHR0GgPGOjoNAeMdHQaA8Y6Og0B4x0dBoDxjo6DQHjHR0GgPGOjoNAeMdHQaA8Y6Og0B4x0dBoDxjo6DQHjHR0GgPGOjoNAeMdHQaA8Y6Og0B4x0dBoDxjo6DQHjHR0GgPGOjoNAeMdHQaA8Y6Og0B4x0dBoDxjo6DQHjHR0GgPGOjoNAeLsAAD+8KIv//kFywuuRr//8gP+QH/ID/+PxaS9A991CLqEXUIuoRdQi6X4gQAAAEFOTUYMAQAAAAAAAAAA7wAA7wAAyAAAAFZQOCD0AAAA9BcAnQEq8ADwAD5tNJNJggIAANiWlu3/AvQLwB+gEj7TQALjgQGi8ySJXbsqOzNvNck5uTEwN8GTWJpGZt5rknNyYmBvgyaxNIzNvNck5uTEwN8GTWJpGZt5rknNyYmBvgyaxNIzNvNck5uTEwN8GTWJpGZt5rknNyYmBvgyaxNIzNvNck5uTEwN8GTWJpGZt5rknNyYmBvgyaxNIzNvNck5uTEwN8GTWJpGZt5rknNyYmBvgyaxNIzNvNck5uTEwN8GTWJpE4AA/vkmL//5Af/5Af/5Af/yA//4hd7IZj8N6UTGecB/koAXgtfelExndQAAAA==');
  await assertRejects(() => prepareSlide(animado), ImageError, 'animada');
});

Deno.test('WebP grande demais é recusado pelo cabeçalho, antes de decodificar', async () => {
  const grande = deBase64(WEBP_COM_PERDA);
  // largura e altura do quadro VP8 (14 bits cada): 4000 × 3000
  grande[26] = 4000 & 0xff;
  grande[27] = 4000 >> 8;
  grande[28] = 3000 & 0xff;
  grande[29] = 3000 >> 8;
  await assertRejects(() => prepareSlide(grande), ImageError, 'grande demais');
});

/** JPEG mínimo só com o cabeçalho: SOI, um APP0 e o SOF0 com as dimensões. */
function jpegHeader(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  ]);
}

Deno.test('tamanho lido do cabeçalho, sem decodificar', () => {
  assertEquals(imageSize(jpegHeader(4096, 2731)), { width: 4096, height: 2731 });
  const png = new Uint8Array(24);
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0x04, 0x38, 0, 0, 0x05, 0x46]);
  assertEquals(imageSize(png), { width: 1080, height: 1350 });
  assertEquals(imageSize(new Uint8Array([1, 2, 3])), null);
});

Deno.test('imagem acima do teto de pontos é recusada antes de decodificar (4096×2731 derrubou a função)', async () => {
  assertEquals(4096 * 2731 > MAX_PIXELS, true);
  assertEquals(1451 * 1934 < MAX_PIXELS, true);
  await assertRejects(() => prepareSlide(jpegHeader(4096, 2731)), ImageError, 'grande demais');
});

/** PNG de teste: "foto" com textura e, se pedido, tarjas pretas em cima e embaixo. */
async function foto(width: number, height: number, tarja: number): Promise<Uint8Array> {
  const img = new Image(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const naTarja = y < tarja || y >= height - tarja;
      const cor = naTarja
        ? Image.rgbaToColor(6, 6, 6, 255)
        : Image.rgbaToColor(90 + ((x * 7 + y * 3) % 120), 70 + ((x * 3 + y * 11) % 110), 60 + ((x * 5 + y * 5) % 90), 255);
      img.setPixelAt(x + 1, y + 1, cor);
    }
  }
  return await img.encode(1);
}

Deno.test('foto gerada com tarjas: acha as faixas e devolve o PNG cortado', async () => {
  const check = await checkBars(await foto(256, 320, 40));
  assertEquals(check.bars, { top: 40, bottom: 40, left: 0, right: 0 });
  assertEquals(check.share, 0.25);
  // folga de 1,2% do lado (4 pontos em 320): 320 − 44 − 44 = 232 de altura, largura intacta
  assertEquals(imageSize(check.cropped!), { width: 256, height: 232 });
  // o corte não tem mais tarja
  assertEquals((await checkBars(check.cropped!)).cropped, null);
});

Deno.test('foto que ocupa o quadro inteiro e arquivo que não é imagem seguem como vieram', async () => {
  assertEquals((await checkBars(await foto(256, 320, 0))).cropped, null);
  assertEquals((await checkBars(new TextEncoder().encode('<html>'))).cropped, null);
});

Deno.test('recorteSemFundo: o branco da borda some, a figura e o branco dentro dela ficam', async () => {
  const { recorteSemFundo } = await import('../../functions/_shared/reference-images.ts');
  const img = new Image(40, 40).fill(0xffffffff);
  // figura escura no meio com um "olho" branco dentro
  for (let x = 10; x < 30; x++) for (let y = 10; y < 30; y++) img.setPixelAt(x + 1, y + 1, 0x333333ff);
  for (let x = 18; x < 22; x++) for (let y = 18; y < 22; y++) img.setPixelAt(x + 1, y + 1, 0xffffffff);
  const out = await Image.decode(await recorteSemFundo(await img.encode()));
  const alpha = (x: number, y: number) => out.getPixelAt(x + 1, y + 1) & 0xff;
  if (alpha(0, 0) !== 0) throw new Error('canto devia ficar transparente');
  if (alpha(15, 15) !== 255) throw new Error('figura devia ficar');
  if (alpha(20, 20) !== 255) throw new Error('branco dentro da figura devia ficar');
  // cortado rente à figura (20 px + folga), não os 40 px de antes
  if (out.width >= 40 || out.width < 20) throw new Error(`largura rente: ${out.width}`);
});

Deno.test('recortarImagem: corta o retângulo pedido e devolve JPEG; fora da imagem ou arquivo ruim, null', async () => {
  const { recortarImagem } = await import('../../functions/_shared/reference-images.ts');
  const { corteParaACaixa } = await import('../../functions/_shared/foto-base.ts');
  // paisagem 1344×768: esquerda vermelha, faixa central verde (os 614 px que a capa 4:5 mostra), direita azul
  const image = new Image(1344, 768);
  image.fill(0xff0000ff);
  image.drawBox(366, 1, 614, 768, 0x00ff00ff);
  image.drawBox(980, 1, 365, 768, 0x0000ffff);
  const png = await image.encode(1);
  const corte = corteParaACaixa({ width: 1344, height: 768 }, 0.8)!;
  const cortada = await recortarImagem(png, corte);
  assertEquals(cortada && [cortada.width, cortada.height], [614, 768]);
  assertEquals(imageSize(cortada!.bytes), { width: 614, height: 768 });
  // é JPEG, e só ficou o miolo verde
  assertEquals([cortada!.bytes[0], cortada!.bytes[1]], [0xff, 0xd8]);
  const volta = await Image.decode(cortada!.bytes);
  for (const x of [5, 307, 608]) {
    const [r, g, b] = Image.colorToRGBA(volta.getPixelAt(x, 384));
    assertEquals(r < 60 && g > 200 && b < 60, true, `x=${x}: ${r},${g},${b}`);
  }
  // retângulo que não cabe, e arquivo que não é imagem: null (quem chama segue com a imagem inteira)
  assertEquals(await recortarImagem(png, { x: 1000, y: 0, w: 614, h: 768 }), null);
  assertEquals(await recortarImagem(png, { x: 0, y: 0, w: 0, h: 768 }), null);
  assertEquals(await recortarImagem(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), corte), null);
});

Deno.test('orientação EXIF: lida do cabeçalho do JPEG, nas duas ordens de bytes', async () => {
  const { orientacaoExif } = await import('../../functions/_shared/reference-images.ts');
  /** JPEG mínimo: SOI + APP1 (Exif, um IFD com a tag 0x0112) + SOS. Só o cabeçalho; não abre. */
  const jpeg = (orientacao: number | null, le: boolean) => {
    const u16 = (v: number) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
    const u32 = (v: number) => (le ? [v & 255, (v >> 8) & 255, 0, 0] : [0, 0, (v >> 8) & 255, v & 255]);
    const entrada = (tag: number, valor: number) => [...u16(tag), ...u16(3), ...u32(1), ...u16(valor), 0, 0];
    const entradas = [entrada(0x010f, 0), ...(orientacao === null ? [] : [entrada(0x0112, orientacao)])];
    const tiff = [...(le ? [0x49, 0x49] : [0x4d, 0x4d]), ...u16(42), ...u32(8), ...u16(entradas.length), ...entradas.flat(), 0, 0, 0, 0];
    const exif = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const tamanho = exif.length + 2;
    return new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 2, 0xff, 0xe1, tamanho >> 8, tamanho & 255, ...exif, 0xff, 0xda, 0, 2]);
  };
  for (const le of [true, false]) {
    assertEquals(orientacaoExif(jpeg(6, le)), 6);
    assertEquals(orientacaoExif(jpeg(1, le)), 1);
    assertEquals(orientacaoExif(jpeg(3, le)), 3);
    // EXIF sem a tag, ou com valor fora de 1 a 8: sem orientação
    assertEquals(orientacaoExif(jpeg(null, le)), null);
    assertEquals(orientacaoExif(jpeg(9, le)), null);
  }
  // JPEG sem EXIF (o que o servidor grava), PNG e lixo: null
  assertEquals(orientacaoExif(await (await new Image(8, 8).fill(0xff0000ff)).encodeJPEG(80)), null);
  assertEquals(orientacaoExif(await new Image(8, 8).encode(1)), null);
  assertEquals(orientacaoExif(new Uint8Array([0xff, 0xd8, 0xff])), null);
  assertEquals(orientacaoExif(new Uint8Array()), null);
});

// ── Lote B (14/11/2026): recorte que já veio transparente não passa pela remoção de fundo ──

Deno.test('recorte: transparência de verdade × PNG opaco, xadrez desenhado e meia dúzia de pontos vazados', async () => {
  const { recortePronto, temTransparenciaDeVerdade } = await import('../../functions/_shared/reference-images.ts');
  const figura = (img: Image, cor: number) => {
    for (let x = 12; x < 28; x++) for (let y = 12; y < 28; y++) img.setPixelAt(x + 1, y + 1, cor);
    return img;
  };
  // fundo transparente de verdade, com uma figura CLARA: nada dela pode sumir
  const transparente = figura(new Image(40, 40).fill(0x00000000), 0xf5f5f5ff);
  assertEquals(temTransparenciaDeVerdade(transparente.bitmap, 40, 40), true);
  const nativo = await recortePronto(await transparente.encode());
  assertEquals(nativo.nativa, true);
  const saida = await Image.decode(nativo.bytes);
  // cortado rente à figura e com o alfa como veio: a figura clara continua opaca
  if (saida.width >= 40 || saida.width < 16) throw new Error(`largura rente: ${saida.width}`);
  const meio = saida.getPixelAt(Math.round(saida.width / 2), Math.round(saida.height / 2));
  assertEquals([meio & 0xff, (meio >>> 8) & 0xff], [255, 0xf5]);
  assertEquals(saida.getPixelAt(1, 1) & 0xff, 0);

  // fundo branco opaco: não tem transparência; o servidor tira o branco
  const branco = figura(new Image(40, 40).fill(0xffffffff), 0x333333ff);
  assertEquals(temTransparenciaDeVerdade(branco.bitmap, 40, 40), false);
  const tirado = await recortePronto(await branco.encode());
  assertEquals(tirado.nativa, false);
  assertEquals((await Image.decode(tirado.bytes)).getPixelAt(1, 1) & 0xff, 0);

  // xadrez desenhado (opaco) não é transparência
  const xadrez = new Image(40, 40);
  for (let x = 0; x < 40; x++) for (let y = 0; y < 40; y++) xadrez.setPixelAt(x + 1, y + 1, (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? 0xccccccff : 0xffffffff);
  assertEquals(temTransparenciaDeVerdade(xadrez.bitmap, 40, 40), false);
  assertEquals((await recortePronto(await xadrez.encode())).nativa, false);

  // meia dúzia de pontos vazados num PNG opaco (menos de 2%) não conta
  const quase = new Image(40, 40).fill(0x336699ff);
  for (let x = 0; x < 6; x++) quase.setPixelAt(x + 1, 1, 0x00000000);
  assertEquals(temTransparenciaDeVerdade(quase.bitmap, 40, 40), false);
  // entradas ruins
  assertEquals(temTransparenciaDeVerdade(new Uint8Array(0), 0, 0), false);
  assertEquals(temTransparenciaDeVerdade(new Uint8Array(8), 40, 40), false);
  const lixo = new TextEncoder().encode('<html>');
  assertEquals(await recortePronto(lixo), { bytes: lixo, nativa: false });
});
