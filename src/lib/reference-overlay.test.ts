import { describe, expect, it } from "vitest";

import { planOverlaySvg } from "../../supabase/functions/_shared/reference-overlay";

describe("planta desenhada sobre o original", () => {
  const plan = {
    blocos: [
      { id: "b1", papel: "manchete" as const, x: 10, y: 10, l: 50, a: 20 },
      { id: "b2", papel: "foto" as const, x: 0, y: 50, l: 100, a: 50 },
    ],
    grafismos: [
      {
        tipo: "linha" as const,
        pontos: [
          { x: 10, y: 40 },
          { x: 90, y: 40 },
        ],
        cor: "#000000",
        espessura: 0.2,
        tracejado: "solido" as const,
      },
    ],
  };

  it("contorna cada bloco na sua cor, em pontos do slide, e diz a cor de cada um", () => {
    const { svg, legenda } = planOverlaySvg(plan, 1080, 1350, "QUJD");
    expect(legenda).toEqual([
      "b1 (manchete): vermelho",
      "b2 (foto): verde",
      "grafismos: branco com borda preta",
    ]);
    expect(svg).toContain('xlink:href="data:image/jpeg;base64,QUJD"');
    // b1: 10% de 1080 = 108; 10% de 1350 = 135; 50% × 20%
    expect(svg).toContain(
      '<rect x="108" y="135" width="540" height="270" fill="none" stroke="#e6194b"',
    );
    // a linha do grafismo a 40% da altura, com borda preta por baixo
    expect(svg).toContain('points="108,540 972,540" fill="none" stroke="#000000"');
    expect(svg).toContain('points="108,540 972,540" fill="none" stroke="#ffffff"');
  });

  it("sem grafismo, a legenda só tem os blocos", () => {
    const { legenda } = planOverlaySvg({ blocos: plan.blocos }, 540, 675, "");
    expect(legenda).toHaveLength(2);
  });
});
