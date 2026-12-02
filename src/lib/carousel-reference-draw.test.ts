import { describe, expect, it } from "vitest";

import {
  coresQuaseIguais,
  desenhoCorrigido,
  ehSelo,
  cartaoDaFoto,
  folgaDoSelo,
  fotoDentroDeCartao,
  fundoDoPainel,
  ladosComImagem,
  limitesDosGrafismos,
  puxaoDaPontuacao,
  sinalDe,
  sinalDoIcone,
  sinalRepetido,
  trechosRicos,
} from "@/lib/carousel-reference-draw";
import { SLIDES_DE_MODELO } from "@/components/__fixtures__/peca-de-modelo";

import type { PlanBlock } from "../../supabase/functions/_shared/reference-plan";

const slide = (index: number) => SLIDES_DE_MODELO.find((s) => s.index === index)!;
const bloco = (dados: Partial<PlanBlock> & { id: string }): PlanBlock =>
  ({ papel: "texto", x: 10, y: 10, l: 50, a: 8, ...dados }) as PlanBlock;

describe("versão do desenho", () => {
  it("só a versão 4 em diante usa as correções", () => {
    expect([undefined, null, 1, 2, 3].map(desenhoCorrigido)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(desenhoCorrigido(4)).toBe(true);
    expect(desenhoCorrigido(5)).toBe(true);
  });
});

describe("pontuação colada na palavra", () => {
  const junta = (texto: string) =>
    trechosRicos(texto)
      .map((t) => t.texto)
      .join("");

  it("o ponto depois do destaque vira um trecho de pontuação, sem espaço", () => {
    const trechos = trechosRicos("e depois [[silêncio]].");
    expect(trechos).toEqual([
      { texto: "e depois ", negrito: false, cor: false, pontuacao: false },
      { texto: "silêncio", negrito: false, cor: true, pontuacao: false },
      { texto: ".", negrito: false, cor: false, pontuacao: true },
    ]);
  });

  it("vírgula, interrogação e ponto no texto sem marca", () => {
    const trechos = trechosRicos("E se, na próxima reunião, você perguntar?");
    expect(trechos.filter((t) => t.pontuacao).map((t) => t.texto)).toEqual([",", ",", "?"]);
    expect(junta("E se, na próxima reunião, você perguntar?")).toBe(
      "E se, na próxima reunião, você perguntar?",
    );
  });

  it("o texto de todos os slides da peça sai inteiro, na ordem, sem as marcas", () => {
    for (const s of SLIDES_DE_MODELO) {
      for (const texto of Object.values(s.blocks)) {
        expect(junta(texto)).toBe(texto.replace(/\*\*|\[\[|\]\]/g, ""));
      }
    }
  });

  it("marca dentro de marca soma os estilos", () => {
    expect(trechosRicos("**a [[b]] c**")).toEqual([
      { texto: "a ", negrito: true, cor: false, pontuacao: false },
      { texto: "b", negrito: true, cor: true, pontuacao: false },
      { texto: " c", negrito: true, cor: false, pontuacao: false },
    ]);
  });

  it("número decimal e pontuação solta não são mexidos", () => {
    expect(trechosRicos("custa 3,5 mil").some((t) => t.pontuacao)).toBe(false);
    expect(trechosRicos("... e então").some((t) => t.pontuacao)).toBe(false);
    expect(trechosRicos("antes : depois").some((t) => t.pontuacao)).toBe(false);
  });

  it("ponto dentro de endereço, e-mail, hora e número não é pontuação de frase", () => {
    const sinais = (texto: string) =>
      trechosRicos(texto)
        .filter((t) => t.pontuacao)
        .map((t) => t.texto);
    expect(sinais("Acesse site.com.br agora")).toEqual([]);
    expect(sinais("Escreva para a@b.com hoje")).toEqual([]);
    expect(sinais("Veja https://exemplo.com/guia")).toEqual([]);
    expect(sinais("Às 10:30 em ponto")).toEqual([]);
    expect(sinais("São 1.200 pedidos")).toEqual([]);
    // o ponto que fecha a frase depois do endereço continua colado
    expect(sinais("Acesse site.com.br.")).toEqual(["."]);
    expect(sinais("Escreva para a@b.com, hoje.")).toEqual([",", "."]);
    // endereço dentro de destaque
    expect(sinais("Acesse [[site.com]].")).toEqual(["."]);
  });

  it("só aproxima quando a fonte afasta a pontuação quase um espaço inteiro", () => {
    // Plus Jakarta Sans 800, medido no Chromium: vírgula 0,11, ponto 0,129, espaço 0,18
    expect(puxaoDaPontuacao(0.11, 0.18)).toBe(0.083);
    expect(puxaoDaPontuacao(0.129, 0.18)).toBe(0.102);
    // Helvetica (ponto 0,087, espaço 0,278) e parecidas: nada muda
    expect(puxaoDaPontuacao(0.087, 0.278)).toBe(0);
    expect(puxaoDaPontuacao(0.05, 0.25)).toBe(0);
    expect(puxaoDaPontuacao(Number.NaN, 0.2)).toBe(0);
    expect(puxaoDaPontuacao(0.1, 0)).toBe(0);
  });
});

describe("selo", () => {
  const numero = slide(6).plan.blocos.find((b) => b.id === "b1")!;
  it("número do passo com fundo é selo; também quando recebe uma palavra curta", () => {
    expect(ehSelo(numero, "03")).toBe(true);
    expect(ehSelo(numero, "Caso")).toBe(true);
  });
  it("texto longo, parágrafo com fundo e bloco sem fundo não são selo", () => {
    expect(ehSelo(numero, "Qual é a situação hoje?")).toBe(false);
    expect(ehSelo({ ...numero, papel: "texto" }, "03")).toBe(false);
    expect(ehSelo({ ...numero, fundo: undefined }, "03")).toBe(false);
    expect(ehSelo({ ...numero, linhas: 2 }, "03")).toBe(false);
    expect(ehSelo(numero, "")).toBe(false);
    // botão curto com fundo também fica numa linha e encolhe
    expect(ehSelo({ ...numero, papel: "botao" }, "Saiba +")).toBe(true);
    expect(ehSelo({ ...numero, papel: "botao" }, "Quero saber mais")).toBe(false);
    // os chips da fórmula do slide 6 (papel texto, fundo, duas linhas) nunca são selo
    for (const id of ["b7", "b9", "b11"]) {
      const chip = slide(6).plan.blocos.find((b) => b.id === id)!;
      expect(ehSelo(chip, slide(6).blocks[id])).toBe(false);
      expect(ehSelo(chip, "custo")).toBe(false);
    }
  });
});

describe("largura do selo antes de a letra passar de 60%", () => {
  it("abre para o lado livre, conforme a âncora da caixa", () => {
    const livre = { esquerda: 3, direita: 7.26 };
    expect(folgaDoSelo("esquerda", livre)).toBe(7.3);
    expect(folgaDoSelo("direita", livre)).toBe(3);
    expect(folgaDoSelo("centro", livre)).toBe(6);
    expect(folgaDoSelo("esquerda", { esquerda: 5, direita: 0 })).toBe(0);
  });
});

describe("sinal em dobro", () => {
  it("reconhece o sinal do ornamento e do ícone de traços", () => {
    expect(sinalDe("═")).toBe("=");
    expect(sinalDe("+")).toBe("+");
    expect(sinalDe("→")).toBe(">");
    expect(sinalDe("“")).toBeNull();
    expect(sinalDoIcone("M12 4 V20 M4 12 H20")).toBe("+");
    expect(sinalDoIcone("M4 9 H20 M4 15 H20")).toBe("=");
    expect(sinalDe("÷")).toBe("/");
    expect(sinalDe("×")).toBe("x");
    // traço não é sinal de conta: travessão no começo do texto é pontuação
    expect(sinalDoIcone("M4 12 H20")).toBeNull();
    for (const traco of ["-", "−", "–", "—"]) expect(sinalDe(traco)).toBeNull();
    // a letra "x" no começo de uma palavra não é o sinal de vezes
    expect(sinalDe("xícara")).toBeNull();
    expect(sinalDoIcone("M2 2 L22 11 L13 14 L10 22 Z")).toBeNull();
    expect(sinalDoIcone(undefined)).toBeNull();
  });

  const caixas = [
    bloco({ id: "c1", x: 11, y: 81.3, l: 20, a: 3.4 }),
    bloco({ id: "c2", x: 36, y: 81.3, l: 20, a: 3.4 }),
    bloco({ id: "c3", x: 62, y: 81.3, l: 24, a: 3.4 }),
  ];
  const igual = { x: 58, y: 81.5, l: 3, a: 3 };

  it("o texto vizinho já começa com o sinal: o ornamento não se repete", () => {
    const textos = { c1: "Tarefa", c2: "+ custo real", c3: "= [[proposta]] certa" };
    expect(sinalRepetido(igual, sinalDe("═"), caixas, textos)).toBe(true);
    expect(sinalRepetido({ x: 33, y: 82.2, l: 2, a: 1.6 }, "+", caixas, textos)).toBe(true);
  });
  it("texto sem o sinal, sinal diferente ou vizinho em outra linha: desenha", () => {
    expect(sinalRepetido(igual, "=", caixas, { c3: "proposta certa" })).toBe(false);
    expect(sinalRepetido(igual, "=", caixas, { c3: "+ proposta" })).toBe(false);
    expect(sinalRepetido({ ...igual, y: 40 }, "=", caixas, { c3: "= proposta" })).toBe(false);
    expect(sinalRepetido(igual, null, caixas, { c3: "= proposta" })).toBe(false);
    // ícone de traço deitado antes de uma fala com travessão: os dois ficam
    const traco = { x: 58, y: 82, l: 3, a: 1 };
    expect(sinalRepetido(traco, sinalDoIcone("M4 12 H20"), caixas, { c3: "— disse ela" })).toBe(
      false,
    );
    expect(sinalRepetido(traco, sinalDe("—"), caixas, { c3: "- item" })).toBe(false);
  });
  it("slide 6 da peça: o texto não traz o sinal, os dois ícones ficam", () => {
    const s = slide(6);
    for (const g of s.plan.grafismos ?? []) {
      const caixa = { x: g.x ?? 0, y: g.y ?? 0, l: g.l ?? 0, a: g.a ?? 0 };
      expect(sinalRepetido(caixa, sinalDoIcone(g.d), s.plan.blocos, s.blocks)).toBe(false);
    }
  });
});

describe("fundo quase da cor do painel", () => {
  it("slide 6 da peça: #fdfefd sobre o painel #fefffe não é desenhado", () => {
    const s = slide(6);
    for (const id of ["b7", "b9", "b11"]) {
      const b = s.plan.blocos.find((x) => x.id === id)!;
      expect(fundoDoPainel(b, s.plan.blocos, s.plan.grafismos ?? [])).toBe(true);
    }
  });
  it("selo azul sobre o slide e caixa de outra cor dentro do painel continuam com fundo", () => {
    const s = slide(6);
    const selo = s.plan.blocos.find((x) => x.id === "b1")!;
    expect(fundoDoPainel(selo, s.plan.blocos, [])).toBe(false);
    const b7 = s.plan.blocos.find((x) => x.id === "b7")!;
    expect(fundoDoPainel({ ...b7, fundo: "#e9eef2" }, s.plan.blocos, [])).toBe(false);
    // slide 2: textos com fundo #0195fc sobre a forma #0095fc
    const s2 = slide(2);
    const b7s2 = s2.plan.blocos.find((x) => x.id === "b7")!;
    expect(fundoDoPainel(b7s2, s2.plan.blocos, [])).toBe(true);
    expect(coresQuaseIguais("#0195fc", "#0095fc")).toBe(true);
    expect(coresQuaseIguais("#ffffff", "#f0f0f0")).toBe(false);
    expect(coresQuaseIguais(undefined, "#ffffff")).toBe(false);
  });
});

describe("abertura lateral do texto", () => {
  it("painel e ícone desenhados como grafismo entram na conta como forma e ornamento", () => {
    const limites = limitesDosGrafismos(slide(5).plan.grafismos ?? []);
    expect(limites.map((b) => b.papel)).toEqual(["forma", "ornamento"]);
    expect(limites[0]).toMatchObject({ x: 8.4, y: 64.4, l: 79.2, a: 15.1 });
  });
  it("slide 10 da peça: a manchete já entra na foto da direita e não abre para lá", () => {
    const s = slide(10);
    const manchete = s.plan.blocos.find((b) => b.id === "b2")!;
    expect(ladosComImagem(manchete, s.plan.blocos)).toEqual({ esquerda: false, direita: true });
    const chamada = s.plan.blocos.find((b) => b.id === "b3")!;
    expect(ladosComImagem(chamada, s.plan.blocos)).toEqual({ esquerda: false, direita: false });
  });
});

describe("foto dentro de cartão preenchido", () => {
  // slide 8 do modelo "Guia prático numerado com teaser" (remix de teste, 14/11/2026)
  const cartao = bloco({
    id: "b5",
    papel: "forma",
    fundo: "#0f0f10",
    x: 7.2,
    y: 55.4,
    l: 82.6,
    a: 30.6,
  });
  const foto = bloco({ id: "b6", papel: "foto", x: 11.4, y: 60, l: 23.3, a: 21.6 });

  it("a foto pequena dentro do cartão escuro é pintada por cima dele", () => {
    expect(fotoDentroDeCartao(foto, [cartao, foto])).toBe(true);
  });

  it("retângulo preenchido desenhado como grafismo também conta como cartão", () => {
    const grafismo = {
      tipo: "retangulo",
      x: 7.2,
      y: 55.4,
      l: 82.6,
      a: 30.6,
      cor: "#222",
      espessura: 0.2,
      tracejado: "solido",
      preenchimento: "#0f0f10",
    } as never;
    expect(fotoDentroDeCartao(foto, [foto], [grafismo])).toBe(true);
    expect(
      fotoDentroDeCartao(
        foto,
        [foto],
        [{ ...(grafismo as object), preenchimento: undefined } as never],
      ),
    ).toBe(false);
  });

  it("foto de fundo, maior que a forma ou só encostada nela, continua por baixo", () => {
    const fundo = bloco({ id: "f", papel: "foto", x: 0, y: 0, l: 100, a: 100 });
    const veu = bloco({ id: "v", papel: "forma", fundo: "#000", x: 0, y: 60, l: 100, a: 40 });
    expect(fotoDentroDeCartao(fundo, [fundo, veu])).toBe(false);
    const doTamanho = bloco({ id: "t", papel: "foto", x: 7.2, y: 55.4, l: 82.6, a: 30.6 });
    expect(fotoDentroDeCartao(doTamanho, [cartao, doTamanho])).toBe(false);
    const saindo = bloco({ id: "s", papel: "foto", x: 70, y: 60, l: 30, a: 21 });
    expect(fotoDentroDeCartao(saindo, [cartao, saindo])).toBe(false);
  });

  it("forma sem fundo (só contorno) não cobre a foto: nada muda", () => {
    const contorno = bloco({ id: "c", papel: "forma", x: 7.2, y: 55.4, l: 82.6, a: 30.6 });
    expect(fotoDentroDeCartao(foto, [contorno, foto])).toBe(false);
  });

  it("devolve o cartão que contém a foto: o bloco (com id) ou o grafismo (só a cor)", () => {
    expect(cartaoDaFoto(foto, [cartao, foto])).toEqual({ id: "b5", fundo: "#0f0f10" });
    const elipse = {
      tipo: "elipse",
      x: 5,
      y: 50,
      l: 60,
      a: 40,
      cor: "#222",
      espessura: 0.2,
      tracejado: "solido",
      preenchimento: "#123456",
    } as never;
    expect(cartaoDaFoto(foto, [foto], [elipse])).toEqual({ fundo: "#123456" });
    expect(cartaoDaFoto(foto, [foto])).toBeNull();
  });
});
