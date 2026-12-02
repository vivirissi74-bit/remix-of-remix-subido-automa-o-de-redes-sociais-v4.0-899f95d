import { describe, expect, it } from "vitest";

import { SLIDES_DE_MODELO } from "@/components/__fixtures__/peca-de-modelo";
import {
  aberturaDaLinha,
  alvoDaLinha,
  comLimitePorLargura,
  ehLinhaUnica,
  estouroDoBloco,
  folgaLateral,
  letrasDoOriginal,
  limitePorLargura,
} from "../../supabase/functions/_shared/reference-fit";
import {
  normalizeSlide,
  untanglePlan,
  type PlanBlock,
  type PlanSlide,
} from "../../supabase/functions/_shared/reference-plan";

/**
 * A conta que morava em carousel-slide-render.tsx até 14/11/2026, copiada como
 * estava: a função compartilhada tem que dar os mesmos números.
 */
function folgaLateralDeAntes(
  block: PlanBlock,
  blocos: PlanBlock[],
): { esquerda: number; direita: number } {
  const fim = block.x + block.l;
  const margem = Math.max(3, Math.min(8, block.x, 100 - fim));
  let min = margem;
  let max = 100 - margem;
  for (const outro of blocos) {
    if (outro.id === block.id) continue;
    const vertical = Math.min(block.y + block.a, outro.y + outro.a) - Math.max(block.y, outro.y);
    if (vertical <= 0) continue;
    const envolve = outro.x <= block.x + 0.5 && outro.x + outro.l >= fim - 0.5;
    if (envolve) {
      if (outro.papel === "forma" || outro.fundo) {
        min = Math.max(min, outro.x + 1);
        max = Math.min(max, outro.x + outro.l - 1);
      }
      continue;
    }
    if (outro.x >= fim - 0.5) max = Math.min(max, outro.x - 1.5);
    else if (outro.x + outro.l <= block.x + 0.5) min = Math.max(min, outro.x + outro.l + 1.5);
  }
  return { esquerda: Math.max(0, block.x - min), direita: Math.max(0, max - fim) };
}

const slideDe = (index: number) =>
  SLIDES_DE_MODELO.find((s) => s.index === index)!.plan as PlanSlide;
const blocoDe = (index: number, id: string) => slideDe(index).blocos.find((b) => b.id === id)!;

/** Slide de teste: um título de uma linha (29 letras lidas, limite 35), com ou sem vizinho à direita. */
function capa(extra: Partial<PlanBlock> = {}, vizinho = false): PlanSlide {
  return {
    papel: "capa",
    fundo: "#ffffff",
    blocos: [
      {
        id: "b1",
        papel: "manchete",
        x: 10,
        y: 20,
        l: 40,
        a: 5,
        tamanho: 4,
        medida: "x",
        linhas: 1,
        letras: 29,
        max_caracteres: 35,
        ...extra,
      },
      ...(vizinho
        ? [{ id: "b2", papel: "foto" as const, x: 51.5, y: 10, l: 40, a: 40, estilo: "foto" }]
        : []),
    ],
  };
}

describe("abertura lateral compartilhada (folgaLateral)", () => {
  it("dá os mesmos números da conta que morava no desenho, em todos os blocos da peça real", () => {
    let conferidos = 0;
    for (const { plan } of SLIDES_DE_MODELO) {
      const blocos = plan.blocos as PlanBlock[];
      for (const block of blocos) {
        expect(folgaLateral(block, blocos)).toEqual(folgaLateralDeAntes(block, blocos));
        conferidos += 1;
      }
    }
    expect(conferidos).toBeGreaterThan(30);
  });
});

describe("limite de letras pela largura (bloco de uma linha)", () => {
  it("sem lado livre: o teto são as letras do original (o texto do post cabe no próprio teto)", () => {
    const slide = capa({}, true);
    // a foto começa 1,5% depois do fim do bloco: nenhuma abertura, nenhum ganho
    expect(aberturaDaLinha(slide.blocos[0], slide)).toBe(0);
    expect(limitePorLargura(slide.blocos[0], slide)).toBe(29);
    expect(limitePorLargura(slide.blocos[0], slide, { marca: true })).toBe(29);
  });

  it("com lado livre: o fator reduz só o ganho da abertura, até o limite guardado", () => {
    // foto 10% depois do fim: abre 8,5% → ganho 29 × 8,5 ÷ 40 × 0,97 = 5,98 → 29 + 5
    const perto = capa();
    perto.blocos.push({ id: "b2", papel: "foto", x: 60, y: 10, l: 30, a: 40 });
    expect(aberturaDaLinha(perto.blocos[0], perto)).toBeCloseTo(8.5, 5);
    expect(limitePorLargura(perto.blocos[0], perto)).toBe(34);
    // com as fontes da marca: ganho 29 × 8,5 ÷ 40 × 0,90 = 5,55 → 29 + 5
    expect(limitePorLargura(perto.blocos[0], perto, { marca: true })).toBe(34);
    const justo = capa({ letras: 20, max_caracteres: 30 });
    justo.blocos.push({ id: "b2", papel: "foto", x: 61.5, y: 10, l: 30, a: 40 });
    // abre 10%: ganho 20 × 10 ÷ 40 = 5 → × 0,97 = 4,85 (4); × 0,90 = 4,5 (4)
    expect(limitePorLargura(justo.blocos[0], justo)).toBe(24);
    const redondo = capa({ letras: 40, max_caracteres: 50 });
    redondo.blocos.push({ id: "b2", papel: "foto", x: 61.5, y: 10, l: 30, a: 40 });
    // ganho 40 × 10 ÷ 40 = 10 → × 0,97 = 9,7 (9); × 0,90 = 9 (9, sem perder uma letra por ponto flutuante)
    expect(limitePorLargura(redondo.blocos[0], redondo)).toBe(49);
    expect(limitePorLargura(redondo.blocos[0], redondo, { marca: true })).toBe(49);
    const marca = capa({ letras: 40, max_caracteres: 60 });
    marca.blocos.push({ id: "b2", papel: "foto", x: 71.5, y: 10, l: 20, a: 40 });
    // abre 20%: ganho 20 → × 0,97 = 19,4 (19); × 0,90 = 18
    expect(limitePorLargura(marca.blocos[0], marca)).toBe(59);
    expect(limitePorLargura(marca.blocos[0], marca, { marca: true })).toBe(58);
    // slide livre: a conta passa de 35 e para no limite guardado
    const livre = capa();
    expect(aberturaDaLinha(livre.blocos[0], livre)).toBeCloseTo(42, 5);
    expect(limitePorLargura(livre.blocos[0], livre)).toBe(35);
  });

  it("segue o alinhamento, como o desenho: centro abre igual para os dois lados; direita, para a esquerda", () => {
    const centro = capa({ alinhamento: "centro", x: 30 });
    // margem 8: livre 22 à esquerda e 22 à direita
    expect(aberturaDaLinha(centro.blocos[0], centro)).toBeCloseTo(44, 5);
    const direita = capa({ alinhamento: "direita", x: 50 });
    expect(aberturaDaLinha(direita.blocos[0], direita)).toBeCloseTo(42, 5);
    // texto que já entra na foto ao lado não abre para esse lado
    const sobre = capa();
    sobre.blocos.push({ id: "b2", papel: "foto", x: 45, y: 10, l: 40, a: 40 });
    expect(aberturaDaLinha(sobre.blocos[0], sobre)).toBe(0);
  });

  it("planta antiga sem `letras`: o meio do intervalo que o limite guardado permite, para baixo", () => {
    // limite = ceil5(letras × 1,15): com limite 30, as letras estão entre 21,7 e 26,1 → meio 23,9 → 23
    expect(letrasDoOriginal({ max_caracteres: 30 })).toBe(23);
    expect(letrasDoOriginal({ max_caracteres: 35 })).toBe(28);
    expect(letrasDoOriginal({ max_caracteres: 5 })).toBe(2);
    expect(letrasDoOriginal({ max_caracteres: 0 })).toBe(0);
    expect(letrasDoOriginal({ max_caracteres: 30, letras: 26 })).toBe(26);
    const slide = capa({ letras: undefined }, true);
    expect(limitePorLargura(slide.blocos[0], slide)).toBe(28);
  });

  it("caso medido na tela (14/11/2026): no bloco de limite 30, 27 letras couberam numa linha e 29 quebraram", () => {
    // modelo "Guia prático numerado", slide 1, bloco b9 e os vizinhos na mesma altura (planta real, sem `letras`)
    const slide: PlanSlide = {
      papel: "capa",
      fundo: "#000000",
      blocos: [
        { id: "b1", papel: "foto", x: 0, y: 0, l: 100, a: 100 },
        {
          id: "b8",
          papel: "manchete",
          x: 9.81,
          y: 71.97,
          l: 80.46,
          a: 7.25,
          alinhamento: "centro",
          medida: "x",
          linhas: 1,
          max_caracteres: 30,
        },
        {
          id: "b9",
          papel: "texto",
          x: 14.07,
          y: 77.87,
          l: 71.85,
          a: 7.37,
          alinhamento: "centro",
          medida: "x",
          linhas: 1,
          max_caracteres: 30,
        },
      ],
    };
    const b9 = slide.blocos[2];
    expect(aberturaDaLinha(b9, slide)).toBeCloseTo(12.14, 2);
    // 23 letras + ganho de 23 × 12,14 ÷ 71,85 × 0,97 = 3,77 → 26
    const teto = limitePorLargura(b9, slide)!;
    expect(teto).toBe(26);
    // o que coube na tela passa perto; o que quebrou fica acima do teto
    expect(teto).toBeLessThanOrEqual(28);
    expect([..."Para quem atende no Instagram"].length).toBeGreaterThan(teto);
  });

  it("selo e etiqueta com fundo ficam fora da regra; parágrafo com fundo, não", () => {
    for (const papel of ["rotulo", "botao", "manchete", "numero"] as const) {
      const selo = capa({ papel, fundo: "#0195fb", letras: 2, max_caracteres: 5 });
      expect(ehLinhaUnica(selo.blocos[0])).toBe(false);
      expect(limitePorLargura(selo.blocos[0], selo)).toBeNull();
      expect(comLimitePorLargura(selo)).toBe(selo);
    }
    // texto de uma linha sobre fundo próprio: não abre, o teto são as letras do original
    const painel = capa({ papel: "texto", fundo: "#0195fb" });
    expect(aberturaDaLinha(painel.blocos[0], painel)).toBe(0);
    expect(limitePorLargura(painel.blocos[0], painel)).toBe(29);
  });

  it("nunca passa do limite guardado", () => {
    const curto = capa({ letras: 30, max_caracteres: 25 }, true);
    expect(limitePorLargura(curto.blocos[0], curto)).toBe(25);
  });

  it("alvo pedido a quem escreve: as letras do original ou 90% do teto, o menor (nunca o próprio teto)", () => {
    expect(alvoDaLinha({ letras: 29, max_caracteres: 35 }, 29)).toBe(26);
    expect(alvoDaLinha({ letras: 29, max_caracteres: 35 }, 35)).toBe(29);
    expect(alvoDaLinha({ letras: 1, max_caracteres: 5 }, 1)).toBe(1);
  });

  it("bloco de várias linhas, lista e bloco sem medida ficam como estão", () => {
    for (const extra of [
      { linhas: 3 },
      { marcador: "•", itens: 3 },
      { medida: undefined },
      { linhas: undefined },
    ] as Partial<PlanBlock>[]) {
      const slide = capa(extra, true);
      expect(ehLinhaUnica(slide.blocos[0])).toBe(false);
      expect(limitePorLargura(slide.blocos[0], slide)).toBeNull();
      expect(estouroDoBloco(slide.blocos[0], 1.3)).toBe(1.3);
      // a planta volta a mesma, sem cópia
      expect(comLimitePorLargura(slide)).toBe(slide);
    }
    // foto e ornamento nunca
    const foto = capa({}, true);
    expect(limitePorLargura(foto.blocos[1], foto)).toBeNull();
  });

  it("na peça real: bloco de uma linha apertado ganha teto menor; com espaço, fica no limite; selo fica de fora", () => {
    // título do slide 5: limite 20 (15 letras pelo meio do intervalo), ocupa 82% da largura e só abre 1,26% → 15
    expect(limitePorLargura(blocoDe(5, "b3"), slideDe(5))).toBe(15);
    // título do slide 6: 40% livres à direita, o limite guardado (10) continua valendo
    expect(limitePorLargura(blocoDe(6, "b2"), slideDe(6))).toBe(10);
    // selo "01" do slide 5 e manchete com fundo do slide 2: limite guardado
    expect(limitePorLargura(blocoDe(5, "b1"), slideDe(5))).toBeNull();
    expect(limitePorLargura(blocoDe(2, "b6"), slideDe(2))).toBeNull();
    // parágrafo de 3 linhas do slide 1: fora da regra
    expect(limitePorLargura(blocoDe(1, "b1"), slideDe(1))).toBeNull();
  });

  it("comLimitePorLargura: grava o teto e as letras só nos blocos de uma linha, e refazer não muda nada", () => {
    const antes = slideDe(5);
    const depois = comLimitePorLargura(antes);
    const b3 = depois.blocos.find((b) => b.id === "b3")!;
    expect(b3.max_caracteres).toBe(15);
    expect(b3.letras).toBe(15);
    // o resto do slide é o mesmo objeto, bloco a bloco
    for (const block of antes.blocos) {
      const novo = depois.blocos.find((b) => b.id === block.id)!;
      if (ehLinhaUnica(block)) continue;
      expect(novo).toBe(block);
    }
    // o modelo guardado não muda
    expect(blocoDe(5, "b3").max_caracteres).toBe(20);
    expect(blocoDe(5, "b3").letras).toBeUndefined();
    // refeita sobre o resultado (peça já criada), a conta dá o mesmo
    expect(comLimitePorLargura(depois)).toBe(depois);
    // na edição o estouro tolerado desse bloco é 10%
    expect(estouroDoBloco(b3, 1.3)).toBe(1.1);
    expect(estouroDoBloco(b3, 1)).toBe(1);
  });
});

describe("a planta guarda a contagem de letras do original", () => {
  const raw = {
    papel: "capa",
    fundo: "#ffffff",
    blocos: [
      {
        papel: "manchete",
        x: 10,
        y: 20,
        l: 40,
        a: 5,
        tamanho: 4,
        texto_lido: "  Para quem atende no Instagram ",
      },
    ],
  };

  it("resposta da IA: conta as letras do texto lido e descarta o texto", () => {
    const [block] = normalizeSlide(raw, 0, 1, []).blocos;
    expect(block.letras).toBe(29);
    expect(block.max_caracteres).toBe(35);
    expect(JSON.stringify(block)).not.toContain("Instagram");
  });

  it("planta guardada: aceita `letras` (inteiro de 1 a 2000) e ignora o que não é número", () => {
    const guardada = (letras: unknown) =>
      normalizeSlide(
        {
          ...raw,
          blocos: [
            {
              ...raw.blocos[0],
              texto_lido: undefined,
              max_caracteres: 35,
              medida: "x",
              linhas: 1,
              letras,
            },
          ],
        },
        0,
        1,
        [],
        { origem: "guardada" },
      ).blocos[0];
    expect(guardada(29).letras).toBe(29);
    expect(guardada(28.6).letras).toBe(29);
    expect(guardada("29").letras).toBeUndefined();
    expect(guardada(undefined).letras).toBeUndefined();
    expect(guardada(undefined).linhas).toBe(1);
  });

  it("caixa cortada na borda da foto: limite e letras caem na mesma proporção", () => {
    const slide: PlanSlide = {
      papel: "capa",
      fundo: "#ffffff",
      blocos: [
        {
          id: "b1",
          papel: "manchete",
          x: 10,
          y: 20,
          l: 50,
          a: 5,
          tamanho: 4,
          medida: "x",
          linhas: 1,
          letras: 30,
          max_caracteres: 35,
        },
        { id: "b2", papel: "foto", x: 57, y: 10, l: 30, a: 40 },
      ],
    };
    const [texto] = untanglePlan(slide).blocos;
    // de 50 para 46 de largura (a foto começa em 57, o texto para em 56)
    expect(texto.l).toBe(46);
    expect(texto.max_caracteres).toBe(32);
    expect(texto.letras).toBe(27);
  });
});
