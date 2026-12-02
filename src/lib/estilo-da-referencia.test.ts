import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  CAMERAS,
  ENQUADRAMENTOS,
  esquemaDoEstilo,
  LUZES,
  normalizarEstilo,
  PLANOS_MAX,
  planoDaCena,
  REFERENCIA_MAX_S,
  resumoDoEstilo,
  RITMOS,
  rotuloDoPlano,
  type EstiloDaReferencia,
  type PlanoDaReferencia,
} from "@/lib/estilo-da-referencia";

const plano = (
  inicio_s: number,
  fim_s: number,
  enquadramento: unknown = "plano_medio",
  camera: unknown = "parada",
  luz: unknown = "estudio",
) => ({ inicio_s, fim_s, enquadramento, camera, luz });

const estiloCom = (planos: PlanoDaReferencia[], extra: Partial<EstiloDaReferencia> = {}) =>
  ({ versao: 1, duracao_s: 15, ritmo: null, planos, ...extra }) as EstiloDaReferencia;

describe("estilo-da-referencia", () => {
  it("é a mesma cópia do servidor", () => {
    const raiz = resolve(__dirname, "../..");
    const front = readFileSync(resolve(raiz, "src/lib/estilo-da-referencia.ts"), "utf8");
    const edge = readFileSync(
      resolve(raiz, "supabase/functions/_shared/estilo-da-referencia.ts"),
      "utf8",
    );
    expect(front).toBe(edge);
  });

  describe("normalizarEstilo", () => {
    it("entrada boa passa inteira, com a duração lida", () => {
      const { estilo, fora } = normalizarEstilo({
        duracao_s: 15,
        ritmo: "cortes_calmos",
        planos: [
          plano(0, 5, "plano_medio", "parada", "estudio"),
          plano(5, 15, "detalhe", "avanca", "contraluz"),
        ],
      });
      expect(fora).toEqual([]);
      expect(estilo).toEqual({
        versao: 1,
        duracao_s: 15,
        ritmo: "cortes_calmos",
        planos: [
          { inicio_s: 0, fim_s: 5, enquadramento: "plano_medio", camera: "parada", luz: "estudio" },
          { inicio_s: 5, fim_s: 15, enquadramento: "detalhe", camera: "avanca", luz: "contraluz" },
        ],
      });
    });

    it("valor fora da lista vira null e vai para `fora` (só o pedaço seguro do texto)", () => {
      const { estilo, fora } = normalizarEstilo({
        duracao_s: 8,
        ritmo: "frenetico",
        planos: [plano(0, 8, "close <b>extremo</b>", "drone", "estudio")],
      });
      expect(estilo?.planos[0]).toEqual({
        inicio_s: 0,
        fim_s: 8,
        enquadramento: null,
        camera: null,
        luz: "estudio",
      });
      expect(estilo?.ritmo).toBeNull();
      expect(fora).toEqual([
        "plano 1, enquadramento: close bextremob",
        "plano 1, câmera: drone",
        "ritmo: frenetico",
      ]);
    });

    it('"nenhum" (em qualquer caixa) vira null sem ir para `fora`', () => {
      const { estilo, fora } = normalizarEstilo({
        duracao_s: 6,
        ritmo: "nenhum",
        planos: [plano(0, 6, " NENHUM ", "nenhum", "natural_suave")],
      });
      expect(fora).toEqual([]);
      expect(estilo?.ritmo).toBeNull();
      expect(estilo?.planos[0]).toMatchObject({
        enquadramento: null,
        camera: null,
        luz: "natural_suave",
      });
    });

    it("tempos fora de ordem saem em ordem, arredondados a décimo", () => {
      const { estilo } = normalizarEstilo({
        duracao_s: 12,
        ritmo: null,
        planos: [plano(6.04, 12), plano(0, 3.26), plano(3.26, 6.04)],
      });
      expect(estilo?.planos.map((p) => [p.inicio_s, p.fim_s])).toEqual([
        [0, 3.3],
        [3.3, 6],
        [6, 12],
      ]);
    });

    it(`plano depois de ${REFERENCIA_MAX_S} s é descartado e anotado; o que cruza o limite é cortado`, () => {
      const { estilo, fora } = normalizarEstilo({
        duracao_s: 90,
        ritmo: "cortes_calmos",
        planos: [plano(0, 50), plano(50, 75), plano(75, 90)],
      });
      expect(estilo?.planos.map((p) => [p.inicio_s, p.fim_s])).toEqual([
        [0, 50],
        [50, REFERENCIA_MAX_S],
      ]);
      expect(estilo?.duracao_s).toBe(REFERENCIA_MAX_S);
      expect(fora).toEqual([`plano 3: depois de ${REFERENCIA_MAX_S} s`]);
    });

    it(`mais de ${PLANOS_MAX} planos: ficam os ${PLANOS_MAX} primeiros`, () => {
      const planos = Array.from({ length: PLANOS_MAX + 2 }, (_, i) => plano(i * 2, i * 2 + 2));
      const { estilo, fora } = normalizarEstilo({ duracao_s: 20, ritmo: null, planos });
      expect(estilo?.planos).toHaveLength(PLANOS_MAX);
      expect(estilo?.planos[PLANOS_MAX - 1].inicio_s).toBe((PLANOS_MAX - 1) * 2);
      expect(fora).toEqual([`2 plano(s) além dos ${PLANOS_MAX} primeiros`]);
    });

    it("plano com os três campos vazios some; sem nenhum plano útil, estilo null", () => {
      const vazio = plano(0, 4, "nenhum", null, "");
      const util = plano(4, 9, "plano_aberto", "nenhum", "nenhum");
      const { estilo } = normalizarEstilo({ duracao_s: 9, ritmo: null, planos: [vazio, util] });
      expect(estilo?.planos).toEqual([
        { inicio_s: 4, fim_s: 9, enquadramento: "plano_aberto", camera: null, luz: null },
      ]);
      expect(
        normalizarEstilo({ duracao_s: 4, ritmo: "cortes_calmos", planos: [vazio] }).estilo,
      ).toBeNull();
    });

    it("plano sem tempo em número, ou mais curto que meio segundo, não entra", () => {
      const { estilo } = normalizarEstilo({
        duracao_s: 10,
        ritmo: null,
        planos: [plano(0, 0.3), { ...plano(1, 2), inicio_s: "1" }, plano(2, 10)],
      });
      expect(estilo?.planos.map((p) => [p.inicio_s, p.fim_s])).toEqual([[2, 10]]);
    });

    it("lixo vira estilo null", () => {
      for (const bruto of [null, undefined, "planos", 42, [], [plano(0, 5)], {}, { planos: "x" }]) {
        expect(normalizarEstilo(bruto).estilo, JSON.stringify(bruto)).toBeNull();
      }
    });

    it("campo desconhecido não passa (nem na raiz, nem no plano)", () => {
      const { estilo } = normalizarEstilo({
        duracao_s: 5,
        ritmo: "tomada_unica",
        pessoa: "fulano",
        texto_na_tela: "compre já",
        planos: [{ ...plano(0, 5), fala: "olá", logo: "marca" }],
      });
      expect(Object.keys(estilo!).sort()).toEqual(["duracao_s", "planos", "ritmo", "versao"]);
      expect(Object.keys(estilo!.planos[0]).sort()).toEqual([
        "camera",
        "enquadramento",
        "fim_s",
        "inicio_s",
        "luz",
      ]);
    });

    it("duração: a maior entre a lida e o fim do último plano, até o teto", () => {
      expect(normalizarEstilo({ ritmo: null, planos: [plano(0, 7)] }).estilo?.duracao_s).toBe(7);
      expect(
        normalizarEstilo({ duracao_s: 9.44, ritmo: null, planos: [plano(0, 7)] }).estilo?.duracao_s,
      ).toBe(9.4);
      expect(
        normalizarEstilo({ duracao_s: 300, ritmo: null, planos: [plano(0, 7)] }).estilo?.duracao_s,
      ).toBe(REFERENCIA_MAX_S);
    });
  });

  describe("normalizarEstilo · casos da revisão", () => {
    it("normalizar de novo dá o mesmo resultado (tempos com duas casas)", () => {
      const primeiro = normalizarEstilo({
        ritmo: "nenhum",
        planos: [plano(0.24, 0.74), plano(1.24, 1.74)],
      });
      expect(primeiro.estilo?.planos).toHaveLength(2);
      const segundo = normalizarEstilo(primeiro.estilo);
      expect(segundo.estilo).toEqual(primeiro.estilo);
      expect(segundo.fora).toEqual([]);
    });

    it("plano por cima de outro é aparado ou sai, e vai para fora", () => {
      const { estilo, fora } = normalizarEstilo({
        planos: [plano(0, 10), plano(0, 10), plano(2, 3), plano(8, 12)],
      });
      expect(estilo?.planos.map((p) => [p.inicio_s, p.fim_s])).toEqual([
        [0, 10],
        [10, 12],
      ]);
      expect(fora).toContain("2 plano(s) por cima de outro");
    });

    it("plano vazio não apaga um plano útil que está por cima dele", () => {
      const { estilo } = normalizarEstilo({
        planos: [
          plano(0, 10, "nenhum", "nenhum", "nenhum"),
          plano(2, 8, "nenhum", "na_mao", "nenhum"),
        ],
      });
      expect(estilo?.planos.map((p) => [p.inicio_s, p.fim_s, p.camera])).toEqual([
        [2, 8, "na_mao"],
      ]);
      const foraDaLista = normalizarEstilo({
        planos: [plano(0, 10, "xx", "xx", "xx"), plano(2, 8, "nenhum", "na_mao", "nenhum")],
      });
      expect(foraDaLista.estilo?.planos).toHaveLength(1);
    });

    it("plano com fim antes do começo vai para fora", () => {
      const { estilo, fora } = normalizarEstilo({ planos: [plano(5, 2), plano(0, 3)] });
      expect(estilo?.planos).toHaveLength(1);
      expect(fora).toContain("plano 1: fim antes do começo");
    });
  });

  describe("planoDaCena", () => {
    const tres = estiloCom([
      { inicio_s: 0, fim_s: 5, enquadramento: "detalhe", camera: null, luz: null },
      { inicio_s: 5, fim_s: 10, enquadramento: "plano_medio", camera: null, luz: null },
      { inicio_s: 10, fim_s: 15, enquadramento: "plano_aberto", camera: null, luz: null },
    ]);

    it("cena 1 → plano 0, na ordem", () => {
      expect(planoDaCena(tres, 1)).toBe(0);
      expect(planoDaCena(tres, 2)).toBe(1);
      expect(planoDaCena(tres, 3)).toBe(2);
    });

    it("depois do último plano, volta ao começo", () => {
      expect(planoDaCena(tres, 4)).toBe(0);
      expect(planoDaCena(tres, 8)).toBe(1);
    });

    it("ordem fora do esperado não quebra", () => {
      expect(planoDaCena(tres, 0)).toBe(0);
      expect(planoDaCena(tres, -3)).toBe(0);
      expect(planoDaCena(tres, 2.9)).toBe(1);
      expect(planoDaCena(estiloCom([]), 5)).toBe(0);
    });
  });

  it("planoDaCena com ordem inválida volta ao primeiro plano", () => {
    const estilo = estiloCom([plano(0, 3) as PlanoDaReferencia, plano(3, 6) as PlanoDaReferencia]);
    expect(planoDaCena(estilo, Number.NaN)).toBe(0);
    expect(planoDaCena(estilo, Number.POSITIVE_INFINITY)).toBe(0);
  });

  describe("rotuloDoPlano e resumoDoEstilo", () => {
    it("rótulo com o que o plano tem, na ordem enquadramento · câmera · luz", () => {
      expect(
        rotuloDoPlano({
          inicio_s: 0,
          fim_s: 3,
          enquadramento: "plano_fechado",
          camera: "na_mao",
          luz: "natural_de_lado",
        }),
      ).toBe("Plano fechado · câmera na mão · luz natural de lado");
      expect(
        rotuloDoPlano({
          inicio_s: 0,
          fim_s: 3,
          enquadramento: null,
          camera: "panoramica",
          luz: null,
        }),
      ).toBe("câmera gira no eixo");
      expect(
        rotuloDoPlano({
          inicio_s: 0,
          fim_s: 3,
          enquadramento: null,
          camera: null,
          luz: "hora_dourada",
        }),
      ).toBe("luz fim de tarde");
      expect(
        rotuloDoPlano({ inicio_s: 0, fim_s: 3, enquadramento: null, camera: null, luz: null }),
      ).toBe("");
    });

    it("resumo do selo: planos, segundos e ritmo", () => {
      const p: PlanoDaReferencia = {
        inicio_s: 0,
        fim_s: 1,
        enquadramento: "detalhe",
        camera: null,
        luz: null,
      };
      expect(
        resumoDoEstilo(estiloCom([p, p, p, p], { duracao_s: 14.6, ritmo: "cortes_secos_rapidos" })),
      ).toBe("4 planos em 15 s, cortes secos, ritmo rápido");
      expect(resumoDoEstilo(estiloCom([p], { duracao_s: 8, ritmo: null }))).toBe("1 plano em 8 s");
    });
  });

  describe("esquemaDoEstilo", () => {
    type Prop = { type: string; enum?: string[] };
    const esquema = esquemaDoEstilo() as {
      additionalProperties: boolean;
      required: string[];
      properties: {
        duracao_s: Prop;
        ritmo: Prop;
        planos: {
          type: string;
          items: {
            additionalProperties: boolean;
            required: string[];
            properties: Record<string, Prop>;
          };
        };
      };
    };

    it('as listas fechadas vão como enum, com "nenhum"', () => {
      const itens = esquema.properties.planos.items.properties;
      expect(esquema.properties.ritmo.enum).toEqual([...Object.keys(RITMOS), "nenhum"]);
      expect(itens.enquadramento.enum).toEqual([...Object.keys(ENQUADRAMENTOS), "nenhum"]);
      expect(itens.camera.enum).toEqual([...Object.keys(CAMERAS), "nenhum"]);
      expect(itens.luz.enum).toEqual([...Object.keys(LUZES), "nenhum"]);
      expect(itens.inicio_s.type).toBe("number");
      expect(itens.fim_s.type).toBe("number");
    });

    it("estrito: sem campo a mais e com todo campo obrigatório (saída estruturada)", () => {
      expect(esquema.additionalProperties).toBe(false);
      expect(esquema.required.sort()).toEqual(Object.keys(esquema.properties).sort());
      const itens = esquema.properties.planos.items;
      expect(itens.additionalProperties).toBe(false);
      expect(itens.required.sort()).toEqual(Object.keys(itens.properties).sort());
      // nenhum campo de texto livre: só número ou valor de lista
      for (const prop of Object.values(itens.properties)) {
        expect(prop.type === "number" || Array.isArray(prop.enum)).toBe(true);
      }
    });
  });
});
