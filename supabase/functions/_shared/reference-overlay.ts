// _shared/reference-overlay.ts — a planta desenhada por cima do slide original:
// o contorno de cada bloco numa cor com nome, e os grafismos numa cor reservada.
// É o que a IA olha na revisão para comparar a leitura com o original.
//
// Sai em SVG (o original embutido + os contornos), convertido em PNG pelo resvg
// (WebAssembly). Pintar os pontos e gerar JPEG em JavaScript estourou o limite
// de processamento da função em 11/11/2026. Puro (sem rede e sem Deno), testado
// no vitest em src/lib/reference-overlay.test.ts.

import type { PlanGraphic, PlanSlide } from './reference-plan.ts';

/** Cores dos blocos, na ordem; o nome vai no pedido à IA. */
const BLOCK_COLORS: [string, string][] = [
  ['vermelho', '#e6194b'],
  ['verde', '#3cb44b'],
  ['azul', '#0082c8'],
  ['amarelo', '#ffe119'],
  ['laranja', '#f58230'],
  ['roxo', '#911eb4'],
  ['ciano', '#46f0f0'],
  ['rosa', '#f032e6'],
  ['lima', '#d2f53c'],
  ['marrom', '#aa6e28'],
  ['azul-marinho', '#000080'],
  ['verde-água', '#008080'],
];
/** Grafismos: uma cor só, fora da lista dos blocos. */
const GRAPHIC: [string, string] = ['branco com borda preta', '#ffffff'];

export interface Overlay {
  svg: string;
  /** "b1 (manchete): vermelho", na ordem dos blocos, e a linha dos grafismos */
  legenda: string[];
}

const n = (v: number) => Math.round(v * 100) / 100;

function graphicSvg(g: PlanGraphic, width: number, height: number, stroke: number): string {
  const px = (x: number) => n((x / 100) * width);
  const py = (y: number) => n((y / 100) * height);
  if (g.tipo === 'linha' && g.pontos && g.pontos.length >= 2) {
    const points = g.pontos.map((p) => `${px(p.x)},${py(p.y)}`).join(' ');
    return (
      `<polyline points="${points}" fill="none" stroke="#000000" stroke-width="${stroke + 2}"/>` +
      `<polyline points="${points}" fill="none" stroke="${GRAPHIC[1]}" stroke-width="${stroke}"/>`
    );
  }
  if (g.x === undefined || g.y === undefined || g.l === undefined || g.a === undefined) return '';
  const box = `x="${px(g.x)}" y="${py(g.y)}" width="${n((g.l / 100) * width)}" height="${n((g.a / 100) * height)}"`;
  const shape = g.tipo === 'elipse'
    ? (s: string, w: number) =>
        `<ellipse cx="${px(g.x! + g.l! / 2)}" cy="${py(g.y! + g.a! / 2)}" rx="${n((g.l! / 200) * width)}" ry="${n((g.a! / 200) * height)}" fill="none" stroke="${s}" stroke-width="${w}"/>`
    : (s: string, w: number) => `<rect ${box} fill="none" stroke="${s}" stroke-width="${w}"/>`;
  return shape('#000000', stroke + 2) + shape(GRAPHIC[1], stroke);
}

/**
 * SVG do slide com a planta por cima. `jpegBase64` é o slide original; `width` e
 * `height`, o tamanho dele em pontos. Os blocos além de 12 ficam sem contorno.
 */
export function planOverlaySvg(
  plan: Pick<PlanSlide, 'blocos' | 'grafismos'>,
  width: number,
  height: number,
  jpegBase64: string,
): Overlay {
  const stroke = Math.max(3, Math.round(width / 180));
  const legenda: string[] = [];
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<image x="0" y="0" width="${width}" height="${height}" xlink:href="data:image/jpeg;base64,${jpegBase64}"/>`,
  ];
  plan.blocos.slice(0, BLOCK_COLORS.length).forEach((block, index) => {
    const [name, color] = BLOCK_COLORS[index];
    parts.push(
      `<rect x="${n((block.x / 100) * width)}" y="${n((block.y / 100) * height)}" width="${n((block.l / 100) * width)}" height="${n((block.a / 100) * height)}" fill="none" stroke="${color}" stroke-width="${stroke}"/>`,
    );
    legenda.push(`${block.id} (${block.papel}): ${name}`);
  });
  for (const g of plan.grafismos ?? []) parts.push(graphicSvg(g, width, height, Math.max(2, stroke - 1)));
  if (plan.grafismos?.length) legenda.push(`grafismos: ${GRAPHIC[0]}`);
  parts.push('</svg>');
  return { svg: parts.join(''), legenda };
}
