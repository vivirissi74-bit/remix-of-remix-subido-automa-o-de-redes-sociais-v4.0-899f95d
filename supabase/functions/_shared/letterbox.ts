// _shared/letterbox.ts — detecta TARJAS numa foto gerada: faixas de cor lisa em
// lados opostos (em cima e embaixo, ou à esquerda e à direita), com borda seca.
// A IA de imagem às vezes devolve a cena em outro formato e preenche o resto do
// quadro com preto ou branco (visto em 11/11/2026 numa peça de modelo de
// referência). Puro (sem rede e sem Deno), testado no vitest em
// src/lib/letterbox.test.ts.
//
// O critério é propositalmente estreito, para não confundir com fundo de
// estúdio escuro ou céu liso, que são parte da foto:
// - a faixa é quase uma cor só, linha a linha;
// - existe nos DOIS lados opostos, na mesma cor;
// - a foto começa logo depois dela: a borda pode ter um degradê curto (visto em
//   11/11/2026: a tarja escura fundia com a cena em poucas linhas), mas não um
//   escurecimento longo, que é vinheta.

import type { Pixels } from './reference-plan.ts';

export interface Bars {
  /** espessura de cada tarja, em pontos da imagem (0 = não há) */
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** Faixa menor que isso (em fração do lado) é borda da própria foto, não tarja. */
const MIN_BAND = 0.035;
/** Quanto um ponto pode fugir da cor da faixa (0–255) e ela ainda ser "lisa". */
const FLAT = 20;
/** Variação dentro de uma linha a partir da qual ela já é foto, não faixa. */
const PHOTO = 40;
/** Em quanto do lado (fração) a foto tem que aparecer depois do fim da faixa. */
const FADE = 0.06;
/** Diferença máxima de cor entre as duas tarjas opostas. */
const SAME = 20;

type Rgb = [number, number, number];

const dist = (a: Rgb, b: Rgb) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));

/**
 * Cor média de uma linha (ou coluna) e o quanto os pontos dela variam. Lê ~64
 * pontos por linha: o bastante para saber se é lisa.
 */
function line(px: Pixels, index: number, horizontal: boolean): { mean: Rgb; spread: number } {
  const length = horizontal ? px.width : px.height;
  const step = Math.max(1, Math.floor(length / 64));
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  const samples: Rgb[] = [];
  for (let i = 0; i < length; i += step) {
    const x = horizontal ? i : index;
    const y = horizontal ? index : i;
    const at = (y * px.width + x) * 4;
    const sample: Rgb = [px.data[at], px.data[at + 1], px.data[at + 2]];
    samples.push(sample);
    r += sample[0];
    g += sample[1];
    b += sample[2];
    n += 1;
  }
  const mean: Rgb = [r / n, g / n, b / n];
  return { mean, spread: Math.max(...samples.map((s) => dist(s, mean))) };
}

/**
 * Espessura da faixa lisa a partir de uma borda, e a cor dela. 0 quando a borda
 * não é lisa, quando a faixa é fina demais ou quando ela some num degradê.
 */
function band(px: Pixels, horizontal: boolean, fromStart: boolean): { size: number; color: Rgb } {
  const count = horizontal ? px.height : px.width;
  const at = (i: number) => (fromStart ? i : count - 1 - i);
  const first = line(px, at(0), horizontal);
  const none = { size: 0, color: first.mean };
  if (first.spread > FLAT) return none;
  let size = 1;
  // no máximo 45% do lado: mais que isso não é tarja, é a imagem
  const limit = Math.floor(count * 0.45);
  while (size < limit) {
    const next = line(px, at(size), horizontal);
    if (next.spread > FLAT || dist(next.mean, first.mean) > FLAT) break;
    size += 1;
  }
  if (size >= limit || size < count * MIN_BAND) return none;
  // logo depois da faixa (em até 6% do lado) tem que aparecer uma linha de foto.
  // Vinheta e degradê longo continuam lisos linha a linha e não passam aqui.
  const reach = Math.min(count - 1, size + Math.max(3, Math.ceil(count * FADE)));
  for (let i = size; i <= reach; i++) {
    if (line(px, at(i), horizontal).spread > PHOTO) return { size, color: first.mean };
  }
  return none;
}

/** As tarjas da imagem. Só conta o par: uma faixa de um lado só não é tarja. */
export function letterbox(px: Pixels): Bars {
  const bars: Bars = { top: 0, bottom: 0, left: 0, right: 0 };
  if (px.width < 32 || px.height < 32) return bars;
  const top = band(px, true, true);
  const bottom = band(px, true, false);
  if (top.size && bottom.size && dist(top.color, bottom.color) <= SAME) {
    bars.top = top.size;
    bars.bottom = bottom.size;
  }
  const left = band(px, false, true);
  const right = band(px, false, false);
  if (left.size && right.size && dist(left.color, right.color) <= SAME) {
    bars.left = left.size;
    bars.right = right.size;
  }
  return bars;
}

export const hasBars = (bars: Bars) => bars.top + bars.bottom + bars.left + bars.right > 0;

/** Fração do quadro que as tarjas ocupam (0–1), somando os dois eixos. */
export function barShare(px: Pick<Pixels, 'width' | 'height'>, bars: Bars): number {
  return (bars.top + bars.bottom) / px.height + (bars.left + bars.right) / px.width;
}

/** A área da foto de verdade, sem as tarjas (com folga para o degradê da borda). */
export function contentBox(px: Pick<Pixels, 'width' | 'height'>, bars: Bars): { x: number; y: number; w: number; h: number } {
  const padX = Math.max(2, Math.ceil(px.width * 0.012));
  const padY = Math.max(2, Math.ceil(px.height * 0.012));
  const x = bars.left ? bars.left + padX : 0;
  const y = bars.top ? bars.top + padY : 0;
  const w = px.width - x - (bars.right ? bars.right + padX : 0);
  const h = px.height - y - (bars.bottom ? bars.bottom + padY : 0);
  return { x, y, w: Math.max(1, w), h: Math.max(1, h) };
}
