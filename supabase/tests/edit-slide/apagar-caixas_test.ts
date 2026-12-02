import { assert, assertEquals } from 'jsr:@std/assert@1';

import {
  apagarCaixas, caixasEmPontos, folgaDoElemento, folgaDoTexto, imagemSemAsCaixas, type Abrir, type ImagemAberta,
} from '../../functions/edit-slide/apagar-caixas.ts';

/** Uma imagem RGBA de w × h com a cor de cada ponto dada por `cor(x, y)`. */
function imagem(w: number, h: number, cor: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b] = cor(x, y);
      px.set([r, g, b, 255], (y * w + x) * 4);
    }
  }
  return px;
}

const ponto = (px: Uint8ClampedArray, w: number, x: number, y: number) => [px[(y * w + x) * 4], px[(y * w + x) * 4 + 1], px[(y * w + x) * 4 + 2]];

Deno.test('apagarCaixas: o texto escuro sobre o cartão liso some e fica a cor do cartão', () => {
  const w = 60, h = 40;
  // cartão roxo com "letras" pretas no meio
  const px = imagem(w, h, (x, y) => (x >= 20 && x < 40 && y >= 15 && y < 25 && (x + y) % 3 === 0 ? [0, 0, 0] : [120, 60, 200]));
  apagarCaixas(px, w, h, [{ x0: 18, y0: 13, x1: 42, y1: 27 }]);
  for (let y = 13; y < 27; y++) for (let x = 18; x < 42; x++) assertEquals(ponto(px, w, x, y), [120, 60, 200]);
});

Deno.test('apagarCaixas: no degradê, a caixa continua o degradê (sem faixa de outra cor)', () => {
  const w = 100, h = 20;
  const px = imagem(w, h, (x) => [Math.round(x * 2.5), 0, 0]);
  apagarCaixas(px, w, h, [{ x0: 30, y0: 5, x1: 70, y1: 15 }]);
  for (const x of [30, 45, 50, 60, 69]) {
    const [r] = ponto(px, w, x, 10);
    assert(Math.abs(r - x * 2.5) <= 8, `x=${x}: ${r} longe de ${x * 2.5}`);
  }
});

Deno.test('apagarCaixas: duas caixas vizinhas não pegam cor uma da outra; o alfa fica', () => {
  const w = 50, h = 30;
  const px = imagem(w, h, (x, y) => (y >= 10 && y < 20 && ((x >= 5 && x < 20) || (x >= 22 && x < 40)) ? [255, 255, 255] : [10, 20, 30]));
  apagarCaixas(px, w, h, [{ x0: 5, y0: 10, x1: 20, y1: 20 }, { x0: 20, y0: 10, x1: 40, y1: 20 }]);
  assertEquals(ponto(px, w, 21, 15), [10, 20, 30]);
  assertEquals(ponto(px, w, 10, 12), [10, 20, 30]);
  assertEquals(px[(15 * w + 10) * 4 + 3], 255);
});

Deno.test('caixasEmPontos: a folga do texto é 40% da linha (4 a 28 pontos) e a caixa não sai da imagem', () => {
  const [c] = caixasEmPontos([{ x: 10, y: 10, l: 50, a: 10, linhas: 2 }], 1000, 1000, folgaDoTexto);
  // linha de 50 pontos → folga 20
  assertEquals(c, { x0: 80, y0: 80, x1: 620, y1: 220 });
  // linha de 200 pontos → folga no teto de 28
  const [grande] = caixasEmPontos([{ x: 10, y: 10, l: 50, a: 20, linhas: 1 }], 1000, 1000, folgaDoTexto);
  assertEquals(grande.x0, 72);
  const [borda] = caixasEmPontos([{ x: 0, y: 95, l: 10, a: 5 }], 200, 200, folgaDoElemento(200, 200));
  assertEquals([borda.x0, borda.y1], [0, 200]);
  assertEquals(caixasEmPontos([{ x: Number.NaN, y: 0, l: 1, a: 1 }], 10, 10, folgaDoTexto), []);
});

/** Um PNG de mentira: só o cabeçalho (IHDR) com a medida; o "decodificador" devolve a imagem pronta. */
function pngDe(w: number, h: number): Uint8Array {
  const b = new Uint8Array(32);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  new DataView(b.buffer).setUint32(16, w);
  new DataView(b.buffer).setUint32(20, h);
  return b;
}

Deno.test('imagemSemAsCaixas: abre, pinta as caixas em % e devolve o JPEG; sem caixa ou formato estranho, null', async () => {
  const w = 40, h = 50;
  const bitmap = imagem(w, h, (x, y) => (x >= 10 && x < 30 && y >= 20 && y < 25 ? [0, 0, 0] : [250, 250, 250]));
  let codificou = 0;
  const aberta: ImagemAberta = {
    width: w, height: h, bitmap,
    encodeJPEG: () => {
      codificou++;
      return Promise.resolve(new Uint8Array([0xff, 0xd8, 0xff]));
    },
  };
  const abrir: () => Promise<Abrir> = () => Promise.resolve(() => Promise.resolve(aberta));
  const r = await imagemSemAsCaixas(pngDe(w, h), [{ x: 25, y: 40, l: 50, a: 10, linhas: 1 }], () => folgaDoTexto, abrir);
  assertEquals(r?.largura, w);
  assertEquals(r?.caixas, 1);
  assertEquals(codificou, 1);
  assertEquals(ponto(bitmap, w, 20, 22), [250, 250, 250]);
  assertEquals(await imagemSemAsCaixas(pngDe(w, h), [], () => folgaDoTexto, abrir), null);
  assertEquals(await imagemSemAsCaixas(new Uint8Array([1, 2, 3]), [{ x: 1, y: 1, l: 1, a: 1 }], () => folgaDoTexto, abrir), null);
  // falha ao abrir: null, nunca lança
  const quebra: () => Promise<Abrir> = () => Promise.reject(new Error('sem rede'));
  assertEquals(await imagemSemAsCaixas(pngDe(w, h), [{ x: 1, y: 1, l: 5, a: 5 }], () => folgaDoTexto, quebra), null);
});
