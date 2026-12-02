import { describe, expect, it } from "vitest";

import { checkSlide, modelScore } from "../../supabase/functions/_shared/reference-check";
import type { PlanSlide, Pixels } from "../../supabase/functions/_shared/reference-plan";

type Rgb = [number, number, number];
interface Area {
  x: number;
  y: number;
  w: number;
  h: number;
  /** liso numa cor, ou listrado (imita letras: bordas fortes) */
  color: Rgb;
  ink?: Rgb;
}

/** Imagem de teste 200×250: fundo, áreas lisas e "texto" em listras finas. */
function slide(background: Rgb, areas: Area[], texture?: (x: number, y: number) => Rgb): Pixels {
  const width = 200;
  const height = 250;
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let color: Rgb = texture ? texture(x, y) : background;
      for (const area of areas) {
        if (x >= area.x && x < area.x + area.w && y >= area.y && y < area.y + area.h) {
          color = area.ink && (x + y) % 5 === 0 ? area.ink : area.color;
        }
      }
      data.set([...color, 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

const KRAFT: Rgb = [219, 180, 143];
const DARK: Rgb = [58, 59, 56];

// um título "escrito" (listras escuras sobre o kraft) entre 10% e 90% da largura, 30% a 40% da altura
const titulo: Area = { x: 20, y: 75, w: 160, h: 25, color: KRAFT, ink: DARK };
const planta = (blocos: PlanSlide["blocos"], grafismos?: PlanSlide["grafismos"]): PlanSlide => ({
  papel: "miolo",
  fundo: "#dbb48f",
  blocos,
  ...(grafismos ? { grafismos } : {}),
});
const manchete = {
  id: "b1",
  papel: "manchete" as const,
  x: 10,
  y: 30,
  l: 80,
  a: 10,
  max_caracteres: 40,
};

describe("conferência da planta nos pixels", () => {
  it("planta que bate com o original: nota 100 e nenhum achado", () => {
    const check = checkSlide(planta([manchete]), slide(KRAFT, [titulo]));
    expect(check).toEqual({ nota: 100, achados: [] });
  });

  it("caixa de texto onde o original não tem letra é apontada (e o texto de verdade fica sem dono)", () => {
    const fora = { ...manchete, y: 70 };
    const check = checkSlide(planta([fora]), slide(KRAFT, [titulo]));
    expect(check.achados.map((a) => a.tipo)).toEqual(["sem_tinta", "perdido"]);
    expect(check.achados[1].area).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });
    expect(check.nota).toBe(0);
  });

  it('pílula sobre a foto sem o fundo dela é apontada; com o fundo, passa ("Guia de Raças" da Petz)', () => {
    // capa: foto escura no slide inteiro e uma pílula bege com texto escuro no alto
    const pilula: Area = { x: 10, y: 10, w: 82, h: 15, color: [222, 184, 140], ink: [25, 21, 23] };
    const px = slide([24, 23, 23], [pilula]);
    const foto = { id: "b1", papel: "foto" as const, x: 0, y: 0, l: 100, a: 100 };
    const rotulo = {
      id: "b2",
      papel: "rotulo" as const,
      x: 5,
      y: 4,
      l: 41,
      a: 6,
      raio: 3,
      max_caracteres: 15,
    };
    const sem = checkSlide({ ...planta([foto, rotulo]), fundo: "#181717" }, px);
    expect(sem.achados).toEqual([expect.objectContaining({ tipo: "sem_fundo", bloco: "b2" })]);
    const com = checkSlide(
      { ...planta([foto, { ...rotulo, fundo: "#deb88c" }]), fundo: "#181717" },
      px,
    );
    expect(com.achados).toEqual([]);
  });

  it("elemento que nenhum bloco cobre é apontado; coberto por um grafismo, não", () => {
    const selo: Area = { x: 140, y: 200, w: 40, h: 30, color: KRAFT, ink: DARK };
    const px = slide(KRAFT, [titulo, selo]);
    const semSelo = checkSlide(planta([manchete]), px);
    expect(semSelo.achados).toEqual([expect.objectContaining({ tipo: "perdido" })]);
    expect(semSelo.nota).toBe(90);
    const comSelo = checkSlide(
      planta(
        [manchete],
        [
          {
            tipo: "retangulo",
            x: 70,
            y: 80,
            l: 20,
            a: 12,
            cor: "#3a3b38",
            espessura: 0.2,
            tracejado: "solido",
          },
        ],
      ),
      px,
    );
    expect(comSelo.achados).toEqual([]);
  });

  it("textura suave do fundo (papel, grade fraca) não vira elemento perdido", () => {
    const grade = (x: number, y: number): Rgb =>
      x % 10 === 0 || y % 10 === 0 ? [205, 168, 133] : KRAFT;
    const check = checkSlide(planta([manchete]), slide(KRAFT, [titulo], grade));
    expect(check.achados).toEqual([]);
  });

  it("nota do modelo é a média dos slides", () => {
    expect(
      modelScore([
        { nota: 100, achados: [] },
        { nota: 80, achados: [] },
      ]),
    ).toBe(90);
    expect(modelScore([])).toBe(0);
  });
});

describe("casos reais que davam alarme falso (Petz, 11/11/2026)", () => {
  it("letra fina numa caixa larga ainda conta como texto", () => {
    // uma linha fina de "texto" ocupando só o começo da caixa
    const fina: Area = { x: 40, y: 120, w: 60, h: 6, color: KRAFT, ink: DARK };
    const topico = {
      id: "b1",
      papel: "texto" as const,
      x: 19.8,
      y: 47,
      l: 70,
      a: 8.5,
      max_caracteres: 100,
    };
    expect(checkSlide(planta([topico]), slide(KRAFT, [fina])).achados).toEqual([]);
  });

  it("faixa fina colada na borda do slide não vira elemento perdido", () => {
    const borda: Area = { x: 0, y: 12, w: 5, h: 220, color: KRAFT, ink: DARK };
    expect(checkSlide(planta([manchete]), slide(KRAFT, [titulo, borda])).achados).toEqual([]);
  });
});
