// Tipografia medida nos pixels (supabase/functions/_shared/reference-type.ts).
// As "letras" aqui são desenhadas à mão: duas hastes e uma barra em cima, com
// haste subindo (b, d, l) a cada 5 letras e perna descendo (g, p) a cada 7. A
// conferência com fontes de verdade (13 fontes, 371 combinações) foi feita no
// navegador em 13/11/2026: corpo com erro de −2% a +4%, entrelinha ±2%.
import { describe, expect, it } from "vitest";
import {
  blockColors,
  type Pixels,
  type PlanBlock,
  type PlanSlide,
} from "../../supabase/functions/_shared/reference-plan";
import {
  BASE_SHIFT,
  CAP_RATIO,
  X_RATIO,
  applyMeasuredType,
  calibrateUnmeasured,
  harmonizeType,
  measureBlock,
  measurePost,
  packPixels,
  typeFactor,
  type FinePixels,
} from "../../supabase/functions/_shared/reference-type";

const W = 1080;
const H = 1350;

type Rgb = [number, number, number];

function canvas(bg: Rgb = [255, 255, 255]) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([...bg, 255], i * 4);
  const rect = (x0: number, y0: number, x1: number, y1: number, color: Rgb) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(H, Math.round(y1)); y++) {
      for (let x = Math.max(0, Math.round(x0)); x < Math.min(W, Math.round(x1)); x++) {
        data.set([...color, 255], (y * W + x) * 4);
      }
    }
  };
  return {
    data,
    rect,
    pack: (): FinePixels => packPixels(data, W, H),
    /** a mesma imagem como a medida de cor por área recebe (RGBA) */
    pixels: (): Pixels => ({ data, width: W, height: H }),
  };
}

/** Uma linha de "texto": `letters` letras com corpo `body`, a linha de base em `base`. */
function drawLine(
  c: ReturnType<typeof canvas>,
  x: number,
  base: number,
  body: number,
  letters: number,
  options: { caps?: boolean; ink?: Rgb } = {},
): number {
  const ink = options.ink ?? [20, 20, 20];
  const stem = Math.max(2, Math.round(body * 0.2));
  const advance = Math.round(body * 1.1);
  let right = x;
  for (let i = 0; i < letters; i++) {
    if (i % 6 === 5) continue; // espaço entre palavras
    const lx = x + i * advance;
    const up = !options.caps && i % 5 === 1 ? body * 0.42 : 0;
    const down = !options.caps && i % 7 === 3 ? body * 0.4 : 0;
    c.rect(lx, base - body - up, lx + stem, base + down, ink);
    c.rect(lx + body * 0.6, base - body, lx + body * 0.6 + stem, base, ink);
    c.rect(lx, base - body, lx + body * 0.6 + stem, base - body + stem, ink);
    right = lx + body * 0.6 + stem;
  }
  return right;
}

const block = (over: Partial<PlanBlock>): PlanBlock => ({
  id: "b1",
  papel: "texto",
  x: 8,
  y: 20,
  l: 80,
  a: 12,
  tamanho: 1.9,
  peso: 400,
  alinhamento: "esquerda",
  ...over,
});

/** Parágrafo de 4 linhas (a última curta), corpo 15, passo 40, começando em x=100. */
function paragraph(c: ReturnType<typeof canvas>, top = 300, body = 15, pitch = 40, lines = 4) {
  const bases: number[] = [];
  let right = 0;
  for (let i = 0; i < lines; i++) {
    const base = top + i * pitch;
    bases.push(base);
    right = Math.max(right, drawLine(c, 100, base, body, i === lines - 1 ? 14 : 40));
  }
  return { bases, right };
}

describe("measureBlock", () => {
  it("mede corpo, linhas, passo e bordas de um parágrafo, com a caixa da IA frouxa", () => {
    const c = canvas();
    const { bases, right } = paragraph(c);
    const m = measureBlock(c.pack(), block({ x: 8.5, y: 20.5, l: 62, a: 12.5 }), []);
    expect(m).not.toBeNull();
    expect(m!.medida).toBe("x");
    expect(m!.bases).toHaveLength(4);
    expect(m!.corpo).toBeGreaterThan(14);
    expect(m!.corpo).toBeLessThan(15.5);
    expect(Math.abs(m!.passo! - 40)).toBeLessThan(0.6);
    expect(Math.abs(m!.bases[0] - bases[0])).toBeLessThan(1);
    expect(Math.abs(m!.esquerda - 100)).toBeLessThan(2);
    expect(Math.abs(m!.direita - right)).toBeLessThan(2);
    expect(m!.alinhamento).toBe("esquerda");
  });

  it("texto em caixa alta: a faixa é a maiúscula", () => {
    const c = canvas();
    for (let i = 0; i < 3; i++) drawLine(c, 100, 300 + i * 34, 26, 22, { caps: true });
    const m = measureBlock(c.pack(), block({ caixa_alta: true, y: 19, a: 9 }), []);
    expect(m!.medida).toBe("cap");
    expect(m!.bases).toHaveLength(3);
    expect(Math.abs(m!.corpo - 26 * 0.98)).toBeLessThan(1);
  });

  it("entrelinha justa (pernas e hastes se cruzam) ainda separa as linhas", () => {
    const c = canvas();
    // corpo 30, passo 52: a perna de uma linha (12) e a haste da de baixo (12,6) dividem o vão de 22
    for (let i = 0; i < 4; i++) drawLine(c, 100, 300 + i * 52, 30, 24);
    const m = measureBlock(c.pack(), block({ papel: "manchete", y: 18, a: 16, tamanho: 4 }), []);
    expect(m!.bases).toHaveLength(4);
    expect(Math.abs(m!.passo! - 52)).toBeLessThan(0.6);
    expect(m!.medida).toBe("x");
  });

  it("não entra na linha do bloco vizinho", () => {
    const c = canvas();
    drawLine(c, 100, 240, 26, 12); // título
    const { bases } = paragraph(c, 300);
    const titulo = block({ id: "b1", papel: "manchete", y: 15, a: 5.5, tamanho: 3.5 });
    const texto = block({ id: "b2", y: 20.3, a: 12 });
    const m = measureBlock(c.pack(), texto, [titulo, texto]);
    expect(m!.bases).toHaveLength(4);
    expect(Math.abs(m!.bases[0] - bases[0])).toBeLessThan(1);
    const t = measureBlock(c.pack(), titulo, [titulo, texto]);
    expect(t!.bases).toHaveLength(1);
    expect(Math.abs(t!.corpo - 26 * 0.98)).toBeLessThan(1);
  });

  it("letra clara sobre fundo escuro", () => {
    const c = canvas([11, 31, 58]);
    for (let i = 0; i < 3; i++) drawLine(c, 100, 300 + i * 40, 15, 30, { ink: [255, 255, 255] });
    const m = measureBlock(c.pack(), block({ y: 20.5, a: 9 }), []);
    expect(m!.bases).toHaveLength(3);
  });

  it("espaço entre itens de uma lista sai separado do passo da linha", () => {
    const c = canvas();
    // dois itens de duas linhas: passo 40 dentro do item, 64 entre itens
    for (const base of [300, 340, 404, 444]) drawLine(c, 100, base, 15, 36);
    const m = measureBlock(c.pack(), block({ y: 20.5, a: 13.5, marcador: "→", itens: 2 }), []);
    expect(Math.abs(m!.passo! - 40)).toBeLessThan(0.6);
    expect(Math.abs(m!.entre! - 24)).toBeLessThan(1);
  });

  it("sublinhado sob o texto não vira linha", () => {
    const c = canvas();
    for (let i = 0; i < 2; i++) {
      const right = drawLine(c, 100, 300 + i * 60, 30, 16);
      c.rect(100, 300 + i * 60 + 6, right, 300 + i * 60 + 9, [20, 20, 20]);
    }
    const m = measureBlock(c.pack(), block({ papel: "manchete", y: 18.5, a: 9.5, tamanho: 4 }), []);
    expect(m!.bases).toHaveLength(2);
  });

  it("linha sobre a foto que a medição não vê é reposta pelo passo, se a caixa da IA a cobre", () => {
    const c = canvas([11, 31, 58]);
    // foto movimentada de y=0 a y=300; a 1ª linha da manchete (base 290) fica sobre ela
    let seed = 3;
    for (let y = 0; y < 300; y += 5) {
      for (let x = 0; x < W; x += 5) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const v = 40 + (seed % 120);
        c.rect(x, y, x + 5, y + 5, [v, (v * 5) % 160, (v * 3) % 160]);
      }
    }
    for (let i = 0; i < 4; i++)
      drawLine(c, 150, 290 + i * 70, 44, 14, { caps: true, ink: [252, 253, 253] });
    const manchete = block({
      papel: "manchete",
      x: 10,
      y: 17,
      l: 80,
      a: 24,
      tamanho: 6.8,
      caixa_alta: true,
      cor: "#fcfdfd",
    });
    const foto = block({ id: "b0", papel: "foto", x: 0, y: 0, l: 100, a: 22.2 });
    const m = measureBlock(c.pack(), manchete, [foto, manchete]);
    expect(m!.bases).toHaveLength(4);
    expect(Math.abs(m!.bases[0] - 290)).toBeLessThan(2);
    // sem a cor da letra não há como conferir: fica com as linhas vistas
    const semCor = measureBlock(c.pack(), { ...manchete, cor: undefined }, [foto, manchete]);
    expect(semCor!.bases).toHaveLength(3);
  });

  it("título logo acima do parágrafo, na mesma cor e com as caixas sobrepostas: não vira linha do parágrafo", () => {
    const c = canvas();
    drawLine(c, 100, 250, 15, 20); // título, 50 pontos acima da 1ª linha do parágrafo
    for (let i = 0; i < 4; i++) drawLine(c, 100, 300 + i * 40, 15, 30);
    const titulo = block({ id: "b1", papel: "manchete", y: 16.5, a: 3.5, cor: "#141414" });
    // a caixa do parágrafo sobe até cobrir o título
    const texto = block({ id: "b2", y: 17, a: 16, cor: "#141414" });
    const m = measureBlock(c.pack(), texto, [titulo, texto]);
    expect(m!.bases).toHaveLength(4);
    expect(Math.abs(m!.bases[0] - 300)).toBeLessThan(1);
  });

  it("caixa da IA alta demais, sem tinta ali: não inventa linha", () => {
    const c = canvas();
    for (let i = 0; i < 3; i++) drawLine(c, 100, 400 + i * 40, 15, 30);
    const m = measureBlock(c.pack(), block({ y: 21, a: 16, cor: "#141414" }), []);
    expect(m!.bases).toHaveLength(3);
  });

  it("fundo que não é liso (foto) e letra sem cor conhecida: não mede", () => {
    const c = canvas();
    // ruído de foto: blocos de tons variados por toda a caixa
    let seed = 7;
    for (let y = 240; y < 460; y += 6) {
      for (let x = 60; x < 1000; x += 6) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const v = seed % 256;
        c.rect(x, y, x + 6, y + 6, [v, (v * 7) % 256, (v * 13) % 256]);
      }
    }
    expect(measureBlock(c.pack(), block({ y: 19, a: 14, cor: undefined }), [])).toBeNull();
  });

  it("bloco que não é texto não é medido", () => {
    const c = canvas();
    paragraph(c);
    expect(measureBlock(c.pack(), block({ papel: "foto" }), [])).toBeNull();
  });
});

describe("applyMeasuredType", () => {
  it("troca o tamanho chutado pelo medido e põe a caixa nas linhas do original", () => {
    const c = canvas();
    const { bases, right } = paragraph(c);
    const slide: PlanSlide = {
      papel: "miolo",
      fundo: "#ffffff",
      blocos: [block({ x: 8.5, y: 20.5, l: 62, a: 12.5 })],
    };
    const { slide: out, fatores } = applyMeasuredType(slide, c.pack());
    const b = out.blocos[0];
    const esperado = ((15 * 0.98) / X_RATIO / W) * 100;
    expect(b.medida).toBe("x");
    expect(b.linhas).toBe(4);
    expect(Math.abs(b.tamanho! - esperado)).toBeLessThan(0.12);
    expect(fatores[0]).toBeGreaterThan(1.3);
    // entrelinha = passo ÷ tamanho em pontos
    const em = (b.tamanho! / 100) * W;
    expect(Math.abs(b.entrelinha! - 40 / em)).toBeLessThan(0.04);
    // a caixa é a pilha das 4 linhas: altura = 3 passos + 1 entrelinha
    expect(Math.abs((b.a / 100) * H - (3 * 40 + b.entrelinha! * em))).toBeLessThan(2);
    // primeira linha de base: topo + (entrelinha/2 + BASE_SHIFT) em
    expect(
      Math.abs((b.y / 100) * H + (b.entrelinha! / 2 + BASE_SHIFT) * em - bases[0]),
    ).toBeLessThan(1.5);
    expect(Math.abs((b.x / 100) * W - 100)).toBeLessThan(2);
    expect(Math.abs(((b.x + b.l) / 100) * W - right)).toBeLessThan(2.5);
  });

  it("etiqueta (fundo próprio) fica com a caixa da pílula", () => {
    const c = canvas();
    c.rect(90, 270, 400, 320, [228, 0, 43]);
    drawLine(c, 110, 305, 20, 12, { caps: true, ink: [255, 255, 255] });
    const pill = block({
      papel: "rotulo",
      x: 8.3,
      y: 20,
      l: 28.7,
      a: 3.7,
      tamanho: 2,
      fundo: "#e4002b",
      caixa_alta: true,
    });
    const { slide: out } = applyMeasuredType(
      { papel: "miolo", fundo: "#ffffff", blocos: [pill] },
      c.pack(),
    );
    const b = out.blocos[0];
    expect(b.medida).toBe("cap");
    expect([b.x, b.y, b.l, b.a]).toEqual([8.3, 20, 28.7, 3.7]);
    expect(Math.abs(b.tamanho! - ((20 * 0.98) / CAP_RATIO / W) * 100)).toBeLessThan(0.15);
  });

  it("linha clara e fina sobre fundo escuro, em caixa larga: a medida por área não acha a cor, e entra a da tinta", () => {
    const c = canvas([11, 31, 58]);
    // uma linha só, de traço fino, numa caixa de 80% da largura: a tinta ocupa menos de 1,5% da caixa
    drawLine(c, 100, 300, 12, 14, { ink: [255, 255, 255] });
    const slide: PlanSlide = {
      papel: "capa",
      fundo: "#0b1f3a",
      // a IA disse letra escura (a cor do fundo): a medida por área não acha a tinta e ela ficava
      blocos: [block({ papel: "manchete", y: 17, a: 10, tamanho: 2, cor: "#102040" })],
    };
    expect(blockColors(c.pixels(), slide.blocos[0])?.texto).toBeNull();
    const { slide: out } = applyMeasuredType(slide, c.pack(), c.pixels());
    expect(out.blocos[0].medida).toBeDefined();
    expect(out.blocos[0].linhas).toBe(1);
    expect(out.blocos[0].cor).toBe("#ffffff");
    // sem a imagem das cores (medição de modelo antigo), a cor do bloco não muda
    expect(applyMeasuredType(slide, c.pack()).slide.blocos[0].cor).toBe("#102040");
  });

  it("onde a medida por área achou a cor do texto, ela fica: palavra em caixa de destaque não vira a cor do bloco", () => {
    const c = canvas();
    // manchete escura de uma linha, com uma palavra branca numa caixa azul no meio
    drawLine(c, 100, 300, 30, 6);
    c.rect(100 + 7 * 33 - 10, 255, 100 + 13 * 33, 315, [1, 149, 251]);
    drawLine(c, 100 + 7 * 33, 300, 30, 5, { ink: [255, 255, 255] });
    drawLine(c, 100 + 14 * 33, 300, 30, 6);
    const slide: PlanSlide = {
      papel: "capa",
      fundo: "#ffffff",
      blocos: [
        block({ papel: "manchete", x: 8, y: 18.5, l: 70, a: 5.5, tamanho: 5, cor: "#141414" }),
      ],
    };
    expect(blockColors(c.pixels(), slide.blocos[0])?.texto).not.toBeNull();
    expect(applyMeasuredType(slide, c.pack(), c.pixels()).slide.blocos[0].cor).toBe("#141414");
  });

  it("destaque em maioria (2 de 3 palavras): a cor do texto continua a base e o destaque fica", () => {
    const c = canvas();
    drawLine(c, 100, 300, 20, 5);
    drawLine(c, 100 + 6 * 22, 300, 20, 5, { ink: [0, 136, 255] });
    drawLine(c, 100 + 12 * 22, 300, 20, 5, { ink: [0, 136, 255] });
    const slide: PlanSlide = {
      papel: "capa",
      fundo: "#ffffff",
      blocos: [
        block({
          papel: "manchete",
          x: 8,
          y: 19.5,
          l: 40,
          a: 4,
          tamanho: 3.4,
          cor: "#141414",
          destaque: "#0088ff",
        }),
      ],
    };
    // a tinta que mais aparece é a do destaque
    const m = measureBlock(c.pack(), slide.blocos[0], []);
    expect(m?.cor).not.toBe("#141414");
    const out = applyMeasuredType(slide, c.pack(), c.pixels()).slide.blocos[0];
    expect(out.medida).toBeDefined();
    expect(out.cor).toBe("#141414");
    expect(out.destaque).toBe("#0088ff");
  });

  it("cor da tinta: a que mais aparece vence a palavra em destaque, e cada canal fica a menos de 5 do original", () => {
    const c = canvas([250, 248, 240]);
    for (let i = 0; i < 3; i++) drawLine(c, 100, 300 + i * 40, 15, 30, { ink: [40, 60, 90] });
    // uma palavra em vermelho na segunda linha
    drawLine(c, 100 + 31 * 17, 340, 15, 5, { ink: [220, 30, 30] });
    const m = measureBlock(c.pack(), block({ y: 20.5, a: 9 }), []);
    const canal = (i: number) => parseInt(m!.cor!.slice(1 + i * 2, 3 + i * 2), 16);
    expect(Math.abs(canal(0) - 40)).toBeLessThan(5);
    expect(Math.abs(canal(1) - 60)).toBeLessThan(5);
    expect(Math.abs(canal(2) - 90)).toBeLessThan(5);
  });

  it("medida que partiu da cor que a IA disse (texto sobre foto) não confirma cor: a do bloco fica", () => {
    const c = canvas([11, 31, 58]);
    let seed = 3;
    for (let y = 0; y < 300; y += 5) {
      for (let x = 0; x < W; x += 5) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        const v = 40 + (seed % 120);
        c.rect(x, y, x + 5, y + 5, [v, (v * 5) % 160, (v * 3) % 160]);
      }
    }
    for (let i = 0; i < 3; i++)
      drawLine(c, 150, 80 + i * 70, 44, 14, { caps: true, ink: [252, 253, 253] });
    const manchete = block({
      papel: "manchete",
      x: 10,
      y: 2,
      l: 80,
      a: 18,
      tamanho: 6.8,
      caixa_alta: true,
      cor: "#fcfdfd",
    });
    const m = measureBlock(c.pack(), manchete, [manchete]);
    expect(m).not.toBeNull();
    expect(m!.cor).toBeNull();
    const { slide: out } = applyMeasuredType(
      { papel: "capa", fundo: "#0b1f3a", blocos: [manchete] },
      c.pack(),
    );
    expect(out.blocos[0].cor).toBe("#fcfdfd");
  });

  it("medida absurda perto do que a IA viu é descartada", () => {
    const c = canvas();
    paragraph(c);
    const slide: PlanSlide = { papel: "miolo", fundo: "#ffffff", blocos: [block({ tamanho: 12 })] };
    const { slide: out, fatores } = applyMeasuredType(slide, c.pack());
    expect(out.blocos[0].medida).toBeUndefined();
    expect(fatores).toEqual([]);
  });
});

describe("escala do post", () => {
  it("typeFactor é a mediana, e sem base suficiente vale 1", () => {
    expect(typeFactor([1.4, 1.5, 1.3])).toBe(1.4);
    expect(typeFactor([1.4])).toBe(1);
    expect(typeFactor([])).toBe(1);
  });

  it("calibrateUnmeasured só mexe em texto não medido", () => {
    const slide: PlanSlide = {
      papel: "miolo",
      fundo: "#fff",
      blocos: [
        block({ id: "b1", tamanho: 2 }),
        block({ id: "b2", tamanho: 2.7, medida: "x" }),
        block({ id: "b3", papel: "ornamento", tamanho: 8 }),
      ],
    };
    const out = calibrateUnmeasured(slide, 1.4);
    expect(out.blocos.map((b) => b.tamanho)).toEqual([2.8, 2.7, 8]);
  });

  it("harmonizeType: mesmo estilo, mesmo tamanho e entrelinha em todos os slides", () => {
    const corpo = (id: string, tamanho: number, entrelinha?: number) =>
      block({
        id,
        tamanho,
        medida: "x",
        linhas: entrelinha ? 3 : 1,
        ...(entrelinha ? { entrelinha } : {}),
      });
    const titulo = (id: string, tamanho: number) =>
      block({ id, papel: "manchete", peso: 700, tamanho, medida: "x", linhas: 1 });
    const slides: PlanSlide[] = [
      {
        papel: "miolo",
        fundo: "#fff",
        blocos: [titulo("b1", 4.4), corpo("b2", 2.69, 1.42), corpo("b3", 2.74, 1.45)],
      },
      {
        papel: "miolo",
        fundo: "#fff",
        blocos: [titulo("b1", 4.52), corpo("b2", 2.65, 1.4), corpo("b3", 2.7)],
      },
    ];
    const out = harmonizeType(slides, 1.25);
    const sizes = out.flatMap((s) =>
      s.blocos.filter((b) => b.papel === "texto").map((b) => b.tamanho),
    );
    expect(new Set(sizes).size).toBe(1);
    const leads = out.flatMap((s) =>
      s.blocos.filter((b) => b.papel === "texto").map((b) => b.entrelinha),
    );
    expect(new Set(leads).size).toBe(1);
    expect(leads[0]).toBe(1.42);
    const titles = out.flatMap((s) =>
      s.blocos.filter((b) => b.papel === "manchete").map((b) => b.tamanho),
    );
    expect(new Set(titles).size).toBe(1);
    // título (700) e corpo (400) não se misturam, mesmo que os tamanhos fossem próximos
    expect(titles[0]).not.toBe(sizes[0]);
    // repetível: rodar de novo não muda nada
    expect(harmonizeType(out, 1.25)).toEqual(out);
  });

  it("harmonizeType: dois estilos próximos não se fundem numa segunda passada (a revisão roda de novo)", () => {
    const corpo = (id: string, tamanho: number) => block({ id, tamanho, medida: "x", linhas: 1 });
    const slides: PlanSlide[] = [
      {
        papel: "miolo",
        fundo: "#fff",
        blocos: [
          corpo("b1", 2.63),
          corpo("b2", 2.7),
          corpo("b3", 2.72),
          corpo("b4", 2.9),
          corpo("b5", 2.95),
        ],
      },
    ];
    const uma = harmonizeType(slides, 1.25);
    expect(uma[0].blocos.map((b) => b.tamanho)).toEqual([2.7, 2.7, 2.7, 2.93, 2.93]);
    expect(harmonizeType(uma, 1.25)).toEqual(uma);
  });

  it("harmonizeType mantém as linhas de base quando muda a entrelinha", () => {
    const um = block({ id: "b1", tamanho: 2.7, medida: "x", linhas: 1, y: 30, a: 2.59 }); // 1,2 × 2,7 ÷ 1,25
    const tres = block({
      id: "b2",
      tamanho: 2.7,
      medida: "x",
      linhas: 3,
      entrelinha: 1.5,
      y: 50,
      a: 9.72,
    });
    const [out] = harmonizeType([{ papel: "miolo", fundo: "#fff", blocos: [um, tres] }], 1.25);
    const b = out.blocos[0];
    expect(b.entrelinha).toBe(1.5);
    const baseAntes = 30 + ((1.2 / 2 + BASE_SHIFT) * 2.7) / 1.25;
    const baseDepois = b.y + ((1.5 / 2 + BASE_SHIFT) * 2.7) / 1.25;
    expect(Math.abs(baseAntes - baseDepois)).toBeLessThan(0.02);
  });

  it("measurePost: mede, calibra o que não deu e devolve o fator e a proporção", () => {
    const c = canvas();
    drawLine(c, 100, 240, 26, 12);
    paragraph(c, 300);
    const slide: PlanSlide = {
      papel: "miolo",
      fundo: "#ffffff",
      blocos: [
        block({ id: "b1", papel: "manchete", peso: 700, y: 15, a: 5.5, tamanho: 3.3 }),
        block({ id: "b2", y: 20.3, a: 12, tamanho: 1.9 }),
        // fora de qualquer tinta: não mede e leva o fator
        block({ id: "b3", y: 80, a: 5, tamanho: 2 }),
      ],
    };
    const out = measurePost([slide], [c.pack()]);
    expect(out.tipografia?.proporcao).toBe(1.25);
    expect(out.tipografia!.fator).toBeGreaterThan(1.2);
    expect(out.slides[0].blocos[2].medida).toBeUndefined();
    expect(out.slides[0].blocos[2].tamanho).toBe(Math.round(2 * out.tipografia!.fator * 100) / 100);
  });

  it("measurePost sem nada medido devolve a planta como veio, marcada como medida (não mede de novo a cada peça)", () => {
    const slide: PlanSlide = { papel: "miolo", fundo: "#ffffff", blocos: [block({})] };
    const out = measurePost([slide], [canvas().pack()]);
    expect(out.tipografia).toEqual({ fator: 1, proporcao: 1.25 });
    expect(out.slides).toEqual([slide]);
    // sem nenhuma imagem não há o que medir
    expect(measurePost([slide], [undefined]).tipografia).toBeNull();
  });
  it("ícone desenhado ao lado do item não entra na medida: a caixa começa no texto, não no ícone", () => {
    // caso real de 13/11/2026: ícone em x=15,2% e a caixa medida do item começando em 15,19%
    const c = canvas();
    c.rect(164, 420, 190, 446, [30, 60, 200]); // o ícone, ~2,4% de largura
    const bases = [440, 480];
    drawLine(c, 215, bases[0], 15, 40);
    drawLine(c, 215, bases[1], 15, 22);
    const slide: PlanSlide = {
      papel: "miolo",
      fundo: "#ffffff",
      blocos: [block({ x: 15.5, y: 30.5, l: 62, a: 6.5 })],
      grafismos: [
        {
          tipo: "icone",
          x: 15.2,
          y: 31.1,
          l: 2.4,
          a: 2,
          cor: "#1e3cc8",
          espessura: 0.2,
          tracejado: "solido",
          d: "M2 2 L22 11 Z",
          cheio: true,
        },
      ],
    };
    const semIcone = applyMeasuredType({ ...slide, grafismos: [] }, c.pack()).slide.blocos[0];
    const comIcone = applyMeasuredType(slide, c.pack()).slide.blocos[0];
    // sem saber do ícone, a tinta dele puxa a borda esquerda para cima dele
    expect(semIcone.x).toBeLessThan(16);
    // sabendo, a caixa começa onde o texto começa (x=215 de 1080 = 19,9%)
    expect(comIcone.x).toBeGreaterThan(19.5);
    expect(comIcone.x).toBeLessThan(20.3);
    expect(comIcone.linhas).toBe(2);
  });
});
