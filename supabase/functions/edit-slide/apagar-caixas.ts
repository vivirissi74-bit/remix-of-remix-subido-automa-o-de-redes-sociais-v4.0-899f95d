// edit-slide/apagar-caixas.ts — o caminho de reserva da arte e do fundo limpo (24/11/2026,
// teste do Lote 64: 2 de 7 slides ficaram 'texto_sobrou' e 1 com o fundo limpo 'falhou',
// e esses slides abriam só como imagem). Regra do Samuel: todo slide abre editável.
//
// Sem IA e sem cota: quando as tentativas da IA de Imagem se esgotam, a arte sai da
// própria imagem do slide, com cada caixa de texto lida nela (`atual.textos`) pintada com
// o fundo de volta dela; o fundo limpo sai da arte, com a caixa de cada elemento pintada
// do mesmo jeito. A pintura (`apagarCaixas`) amostra a borda de fora da caixa, linha a
// linha e coluna a coluna (mediana de poucos pontos, suavizada), e preenche por dentro
// misturando o degradê horizontal (esquerda → direita) e o vertical (cima → baixo), cada
// um pesando mais perto da borda dele. Fundo liso sai liso; degradê sai degradê; foto ou
// textura saem borradas, por baixo do texto (ou do elemento) que volta por cima em camadas.
//
// A biblioteca é a mesma da referência desfocada (referencia-sem-identidade.ts): a
// imagescript 1.3.0 pelo endereço literal, carregada só quando usada. PNG e JPEG; WebP ou
// qualquer falha devolve null (o slide fica como estava e o estado diz por quê).

import { MAX_PIXELS } from '../_shared/reference-images.ts';

/** Um retângulo em pontos da imagem: x1 e y1 ficam fora (como num corte). */
export interface Retangulo {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Uma caixa em % da imagem (a leitura dos textos e dos elementos). */
export interface CaixaEmPorcento {
  x: number;
  y: number;
  l: number;
  a: number;
  /** quantas linhas o texto ocupa (a folga do texto é pela altura de uma linha) */
  linhas?: number;
}

/** Quantos pontos de fora a borda olha de cada lado (mediana deles). */
const AMOSTRA = 4;
/** Até onde a borda procura um ponto que não está em nenhuma caixa. */
const BUSCA = 32;
/** A borda é suavizada nesta vizinhança (linhas ou colunas para cada lado). */
const SUAVE = 3;

/** As caixas em pontos, com a folga de cada uma, dentro da imagem (pura). */
export function caixasEmPontos(
  caixas: readonly CaixaEmPorcento[],
  largura: number,
  altura: number,
  folga: (c: CaixaEmPorcento, alturaEmPontos: number) => number,
): Retangulo[] {
  const out: Retangulo[] = [];
  for (const c of caixas) {
    if (![c.x, c.y, c.l, c.a].every(Number.isFinite) || c.l <= 0 || c.a <= 0) continue;
    const h = (c.a / 100) * altura;
    const f = Math.max(0, folga(c, h));
    const x0 = Math.max(0, Math.floor((c.x / 100) * largura - f));
    const y0 = Math.max(0, Math.floor((c.y / 100) * altura - f));
    const x1 = Math.min(largura, Math.ceil(((c.x + c.l) / 100) * largura + f));
    const y1 = Math.min(altura, Math.ceil(((c.y + c.a) / 100) * altura + f));
    if (x1 > x0 && y1 > y0) out.push({ x0, y0, x1, y1 });
  }
  return out;
}

/**
 * Folga da caixa de um texto: 40% da altura de uma linha, de 4 a 28 pontos (revisão do
 * Lote 65: a reserva marca a arte como feita sem conferir sobra de letra, e a caixa lida
 * pela IA às vezes corta a ponta da última letra, o acento ou a sombra). Limite: caixa
 * a menos de uma folga da borda de um cartão leva um pedaço da borda junto (pintado
 * com a cor de fora); letra fora da caixa lida por mais que a folga fica na arte.
 */
export const folgaDoTexto = (c: CaixaEmPorcento, h: number) =>
  Math.min(28, Math.max(4, (0.4 * h) / Math.max(1, c.linhas ?? 1)));

/** Folga da caixa de um elemento: a sombra e o contorno, 0,6% do lado maior (mínimo 4 pontos). */
export const folgaDoElemento = (largura: number, altura: number) => () =>
  Math.max(4, 0.006 * Math.max(largura, altura));

type Cor = [number, number, number];

function mediana(valores: number[]): number {
  const v = [...valores].sort((a, b) => a - b);
  return v[v.length >> 1];
}

/** A cor de poucos pontos de fora da caixa, andando de (x, y) no passo (dx, dy) e pulando o que está em caixa. */
function amostra(
  px: Uint8ClampedArray, w: number, h: number, mascara: Uint8Array,
  x: number, y: number, dx: number, dy: number,
): Cor | null {
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  for (let k = 0; k < BUSCA && r.length < AMOSTRA; k++, x += dx, y += dy) {
    if (x < 0 || y < 0 || x >= w || y >= h) break;
    const p = y * w + x;
    if (mascara[p]) continue;
    r.push(px[p * 4]);
    g.push(px[p * 4 + 1]);
    b.push(px[p * 4 + 2]);
  }
  return r.length ? [mediana(r), mediana(g), mediana(b)] : null;
}

/** As cores de uma borda suavizadas (mediana na vizinhança); a que faltou pega da vizinha. */
function suavizar(borda: (Cor | null)[]): (Cor | null)[] {
  return borda.map((_c, i) => {
    const viz: Cor[] = [];
    for (let j = Math.max(0, i - SUAVE); j <= Math.min(borda.length - 1, i + SUAVE); j++) {
      const c = borda[j];
      if (c) viz.push(c);
    }
    return viz.length ? [mediana(viz.map((c) => c[0])), mediana(viz.map((c) => c[1])), mediana(viz.map((c) => c[2]))] : null;
  });
}

/** A cor média do que não está em caixa (quando a caixa não tem borda nenhuma). */
function corMedia(px: Uint8ClampedArray, mascara: Uint8Array): Cor {
  let r = 0, g = 0, b = 0, n = 0;
  for (let p = 0; p < mascara.length; p += 7) {
    if (mascara[p]) continue;
    r += px[p * 4];
    g += px[p * 4 + 1];
    b += px[p * 4 + 2];
    n++;
  }
  return n ? [r / n, g / n, b / n] : [255, 255, 255];
}

/**
 * Pinta cada caixa com o fundo de volta dela (pura, muda `px`, RGBA): a borda de fora,
 * linha a linha e coluna a coluna, sem os pontos de outra caixa; por dentro, o degradê
 * horizontal e o vertical, cada um pesando mais perto da própria borda. O alfa fica.
 */
export function apagarCaixas(px: Uint8ClampedArray, w: number, h: number, caixas: readonly Retangulo[]): void {
  if (!(w > 0) || !(h > 0) || px.length < w * h * 4) return;
  const mascara = new Uint8Array(w * h);
  for (const c of caixas) {
    for (let y = c.y0; y < c.y1; y++) mascara.fill(1, y * w + c.x0, y * w + c.x1);
  }
  let media: Cor | null = null;
  for (const c of caixas) {
    const cw = c.x1 - c.x0;
    const ch = c.y1 - c.y0;
    if (cw <= 0 || ch <= 0) continue;
    const esq = suavizar(Array.from({ length: ch }, (_v, i) => amostra(px, w, h, mascara, c.x0 - 1, c.y0 + i, -1, 0)));
    const dir = suavizar(Array.from({ length: ch }, (_v, i) => amostra(px, w, h, mascara, c.x1, c.y0 + i, 1, 0)));
    const cima = suavizar(Array.from({ length: cw }, (_v, i) => amostra(px, w, h, mascara, c.x0 + i, c.y0 - 1, 0, -1)));
    const baixo = suavizar(Array.from({ length: cw }, (_v, i) => amostra(px, w, h, mascara, c.x0 + i, c.y1, 0, 1)));
    for (let j = 0; j < ch; j++) {
      const L = esq[j] ?? dir[j];
      const R = dir[j] ?? esq[j];
      const v = (j + 0.5) / ch;
      const wV = 1 / (Math.min(j, ch - 1 - j) + 1);
      for (let i = 0; i < cw; i++) {
        const T = cima[i] ?? baixo[i];
        const B = baixo[i] ?? cima[i];
        const p = ((c.y0 + j) * w + c.x0 + i) * 4;
        // sem alocar por ponto: a caixa grande (um cartão) tem centenas de milhares
        const u = (i + 0.5) / cw;
        const wH = L && R ? 1 / (Math.min(i, cw - 1 - i) + 1) : 0;
        const pV = T && B ? wV : 0;
        if (!wH && !pV) {
          media ??= corMedia(px, mascara);
          px[p] = media[0];
          px[p + 1] = media[1];
          px[p + 2] = media[2];
          continue;
        }
        const t = wH / (wH + pV);
        for (let k = 0; k < 3; k++) {
          const hor = L && R ? L[k] + (R[k] - L[k]) * u : 0;
          const ver = T && B ? T[k] + (B[k] - T[k]) * v : 0;
          px[p + k] = ver + (hor - ver) * t;
        }
      }
    }
  }
}

/** A imagem aberta: o que a reserva usa da imagescript. */
export interface ImagemAberta {
  width: number;
  height: number;
  bitmap: Uint8ClampedArray;
  encodeJPEG(quality?: number): Promise<Uint8Array>;
}
export type Abrir = (bytes: Uint8Array) => Promise<ImagemAberta>;

let decodificador: Promise<Abrir> | null = null;

/** A imagescript, carregada na primeira vez; a carga que falha não fica guardada. */
function abrirComImagescript(): Promise<Abrir> {
  if (!decodificador) {
    const carga: Promise<Abrir> = import('https://deno.land/x/imagescript@1.3.0/mod.ts').then(
      (mod) => (bytes: Uint8Array) => mod.decode(bytes) as unknown as Promise<ImagemAberta>,
    );
    decodificador = carga;
    carga.catch(() => {
      if (decodificador === carga) decodificador = null;
    });
  }
  return decodificador;
}

/** Largura e altura de um PNG (IHDR) ou JPEG (SOF), sem abrir; null fora disso. */
function medidaDoCabecalho(b: Uint8Array): { width: number; height: number } | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b.length >= 24) {
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    return { width: v.getUint32(16), height: v.getUint32(20) };
  }
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length && b[i] === 0xff) {
    const m = b[i + 1];
    const tam = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8] };
    }
    if (tam < 2) return null;
    i += 2 + tam;
  }
  return null;
}

/** Qualidade do JPEG da reserva. */
const QUALIDADE = 92;

/**
 * A imagem com as caixas pintadas (`apagarCaixas`), em JPEG, e a medida. `caixas` em % da
 * imagem, com a folga de cada uma. null quando não deu: não é PNG nem JPEG, passa do teto
 * de pontos, nenhuma caixa, a biblioteca não carregou ou a imagem não abriu. Nunca lança.
 * `abrir` existe para o teste (sem rede).
 */
export async function imagemSemAsCaixas(
  bytes: Uint8Array,
  caixas: readonly CaixaEmPorcento[],
  folga: (largura: number, altura: number) => (c: CaixaEmPorcento, alturaEmPontos: number) => number,
  abrir: () => Promise<Abrir> = abrirComImagescript,
): Promise<{ bytes: Uint8Array; largura: number; altura: number; caixas: number } | null> {
  try {
    const medida = medidaDoCabecalho(bytes);
    if (!medida || medida.width * medida.height > MAX_PIXELS || !caixas.length) return null;
    const imagem = await (await abrir())(bytes);
    const { width: w, height: h } = imagem;
    if (!(w > 0) || !(h > 0)) return null;
    const retangulos = caixasEmPontos(caixas, w, h, folga(w, h));
    if (!retangulos.length) return null;
    apagarCaixas(imagem.bitmap, w, h, retangulos);
    const jpeg = await imagem.encodeJPEG(QUALIDADE);
    return jpeg.length ? { bytes: jpeg, largura: w, altura: h, caixas: retangulos.length } : null;
  } catch (err) {
    console.warn('[edit-slide] reserva sem IA não saiu:', err instanceof Error ? err.message : String(err));
    return null;
  }
}
