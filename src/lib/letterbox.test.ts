import { describe, expect, it } from "vitest";

import {
  barShare,
  contentBox,
  hasBars,
  letterbox,
} from "../../supabase/functions/_shared/letterbox";
import type { Pixels } from "../../supabase/functions/_shared/reference-plan";

type Rgb = [number, number, number];

/** Imagem de teste: `paint` devolve a cor de cada ponto. */
function image(width: number, height: number, paint: (x: number, y: number) => Rgb): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = paint(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

/** "Foto": textura que varia de ponto a ponto, como uma cena real. */
const scene = (x: number, y: number): Rgb => [
  90 + ((x * 7 + y * 3) % 120),
  70 + ((x * 3 + y * 11) % 110),
  60 + ((x * 5 + y * 5) % 90),
];

describe("letterbox", () => {
  it("acha as tarjas pretas em cima e embaixo (o caso visto em 11/11/2026)", () => {
    const px = image(200, 250, (x, y) => (y < 30 || y >= 222 ? [8, 8, 8] : scene(x, y)));
    const bars = letterbox(px);
    expect(bars).toEqual({ top: 30, bottom: 28, left: 0, right: 0 });
    expect(hasBars(bars)).toBe(true);
    // folga de 1,2% do lado (3 pontos em 250) para o degradê da borda
    expect(contentBox(px, bars)).toEqual({ x: 0, y: 33, w: 200, h: 186 });
    expect(barShare(px, bars)).toBeCloseTo(0.232, 3);
  });

  it("acha tarjas brancas dos lados", () => {
    const px = image(240, 200, (x, y) => (x < 40 || x >= 200 ? [250, 250, 250] : scene(x, y)));
    expect(letterbox(px)).toEqual({ top: 0, bottom: 0, left: 40, right: 40 });
  });

  it("tarja escura que funde com a cena num degradê curto também conta (caso real de 11/11/2026)", () => {
    // 26% em cima e 28% embaixo, com 6 linhas de transição até a foto
    const px = image(256, 256, (x, y) => {
      const topo = 66;
      const base = 256 - 72;
      const escuro: [number, number, number] = [12, 20, 18];
      if (y < topo || y >= base) return escuro;
      const dentro = Math.min(y - topo, base - 1 - y);
      if (dentro < 6) {
        const t = (dentro + 1) / 7;
        const cena = scene(x, y);
        return [0, 1, 2].map((k) => Math.round(escuro[k] * (1 - t) + cena[k] * t)) as [
          number,
          number,
          number,
        ];
      }
      return scene(x, y);
    });
    const bars = letterbox(px);
    expect(bars.left + bars.right).toBe(0);
    expect(bars.top).toBeGreaterThanOrEqual(66);
    expect(bars.top).toBeLessThanOrEqual(70);
    expect(bars.bottom).toBeGreaterThanOrEqual(72);
    expect(bars.bottom).toBeLessThanOrEqual(76);
  });

  it("foto que ocupa o quadro inteiro não tem tarja", () => {
    expect(hasBars(letterbox(image(200, 250, scene)))).toBe(false);
  });

  it("fundo escuro de um lado só é parte da foto (estúdio, céu), não tarja", () => {
    const soEmCima = image(200, 250, (x, y) => (y < 60 ? [6, 6, 6] : scene(x, y)));
    expect(hasBars(letterbox(soEmCima))).toBe(false);
  });

  it("faixas de cores diferentes em cima e embaixo não são tarja", () => {
    const px = image(200, 250, (x, y) =>
      y < 30 ? [8, 8, 8] : y >= 220 ? [240, 240, 240] : scene(x, y),
    );
    expect(hasBars(letterbox(px))).toBe(false);
  });

  it("degradê que escurece até a borda não é tarja (não tem borda seca)", () => {
    // vinheta: escurece aos poucos em direção ao topo e à base
    const px = image(200, 250, (_x, y) => {
      const d = Math.min(y, 249 - y);
      const v = Math.min(200, d * 2);
      return [v, v, v];
    });
    expect(hasBars(letterbox(px))).toBe(false);
  });

  it("filete fino na borda não conta", () => {
    const px = image(200, 250, (x, y) => (y < 4 || y >= 246 ? [0, 0, 0] : scene(x, y)));
    expect(hasBars(letterbox(px))).toBe(false);
  });

  it("imagem toda lisa não vira 'tarja' (não há foto para cortar)", () => {
    expect(hasBars(letterbox(image(200, 250, () => [10, 10, 10])))).toBe(false);
  });
});
