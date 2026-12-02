import { describe, expect, it } from "vitest";

import {
  andamentoDasCamadas,
  avisoDasCamadas,
  camadasServem,
  comCamadasNosSlides,
  contraste,
  corLegivel,
  luminancia,
  luminanciaCss,
  quantoSaiDoSlide,
  slidesDoDeNovo,
  textoDoLugar,
  type CamadasDoSlide,
} from "./camadas";

const camadas: CamadasDoSlide = {
  versao: 1,
  html: '<div data-slide style="width:1080px;height:1350px"><div data-bloco="b2"></div><p data-bloco="b3"></p></div>',
  fontes: ["Inter"],
  largura: 1080,
  altura: 1350,
};

describe("textoDoLugar", () => {
  it("escapa tudo: texto nunca vira tag", () => {
    expect(textoDoLugar('<img src=x onerror="a()">')).toBe(
      "&lt;img src=x onerror=&quot;a()&quot;&gt;",
    );
  });
  it("**negrito** vira <b> e [[destaque]] vira a cor do lugar", () => {
    expect(textoDoLugar("Use **IA** para [[criar]]", "#0195fc")).toBe(
      'Use <b>IA</b> para <span style="color:#0195fc">criar</span>',
    );
  });
  it("cor de destaque estranha é ignorada; quebra de linha vira <br>", () => {
    expect(textoDoLugar("a [[b]]\nc", "red;background:url(x)")).toBe("a b<br>c");
  });
});

describe("camadasServem", () => {
  it("serve quando a versão, a proporção e os lugares batem", () => {
    expect(camadasServem(camadas, { b2: "Título", b3: "Texto" }, 1.25)).toBe(true);
  });
  it("não serve em outra proporção (4:5 desenhado em 1:1)", () => {
    expect(camadasServem(camadas, { b2: "Título" }, 1)).toBe(false);
  });
  it("não serve quando um texto preenchido não tem lugar (edição criou bloco novo)", () => {
    expect(camadasServem(camadas, { b2: "Título", b7: "novo" }, 1.25)).toBe(false);
  });
  it("texto vazio não exige lugar; versão desconhecida não serve", () => {
    expect(camadasServem(camadas, { b2: "Título", b7: "  " }, 1.25)).toBe(true);
    expect(camadasServem({ ...camadas, versao: 2 }, { b2: "Título" }, 1.25)).toBe(false);
    expect(camadasServem(undefined, { b2: "Título" }, 1.25)).toBe(false);
  });
});

describe("comCamadasNosSlides", () => {
  it("põe o desenho de cada slide no próprio slide, pelo índice", () => {
    const peca = {
      id: "p",
      adapted_content: {
        slides: [
          { index: 0, text: "a" },
          { index: 1, text: "b" },
        ],
        camadas: { "1": camadas },
      },
    };
    const out = comCamadasNosSlides(peca) as unknown as {
      adapted_content: { slides: { camadas?: unknown }[] };
    };
    expect(out.adapted_content.slides[0].camadas).toBeUndefined();
    expect(out.adapted_content.slides[1].camadas).toBe(camadas);
  });
  it("peça sem camadas volta como veio (mesmo objeto)", () => {
    const peca = { adapted_content: { slides: [{ index: 0, text: "a" }] } };
    expect(comCamadasNosSlides(peca)).toBe(peca);
  });
});

// Capa do teste de 15/11/2026: título de 220px em left:240px; top:-25px, sem largura,
// saindo pela direita e pelo topo. A soma do que sai é a medida de avanço do encaixe.
describe("quantoSaiDoSlide", () => {
  const slide = { left: 0, right: 1080, top: 0, bottom: 1350 };

  it("texto dentro do slide (com a margem) não sai nada", () => {
    expect(quantoSaiDoSlide([{ left: 8, right: 1072, top: 8, bottom: 1342 }], slide, 8)).toBe(0);
  });

  it("soma o que sai pela direita e pelo topo, contando a margem como borda", () => {
    // direita: 1255 - 1072 = 183; topo: 8 - (-25) = 33
    expect(quantoSaiDoSlide([{ left: 240, right: 1255, top: -25, bottom: 228 }], slide, 8)).toBe(
      216,
    );
  });

  it("soma esquerda e base, e todas as linhas que saem", () => {
    const linhas = [
      { left: -10, right: 500, top: 100, bottom: 200 }, // esquerda: 18
      { left: 100, right: 500, top: 1300, bottom: 1400 }, // base: 1400 - 1342 = 58
      { left: 100, right: 500, top: 400, bottom: 500 }, // dentro
    ];
    expect(quantoSaiDoSlide(linhas, slide, 8)).toBe(76);
  });

  it("diminuir a letra reduz a soma (é isso que conta como avanço)", () => {
    const linha = (fs: number) => ({ left: 240, right: 240 + 4.6 * fs, top: 100, bottom: 200 });
    expect(quantoSaiDoSlide([linha(220 * 0.96)], slide, 8)).toBeLessThan(
      quantoSaiDoSlide([linha(220)], slide, 8) - 1,
    );
  });
});

describe("andamentoDasCamadas", () => {
  it("só fala enquanto desenha", () => {
    expect(andamentoDasCamadas({ status: "running", total: 10, done: 3, started_at: "" })).toBe(
      "Desenhando os slides no estilo do modelo · 3 de 10",
    );
    expect(andamentoDasCamadas({ status: "done", total: 10, done: 10, started_at: "" })).toBeNull();
    expect(andamentoDasCamadas(undefined)).toBeNull();
  });
});

// ES4 (revisão de 23/11): depois de "parou no meio", "Desenhar de novo" pedia a peça
// inteira e redesenhava do original os slides que tinham desenho feito com pedido.
describe("Desenhar de novo pede só o que falta", () => {
  const AGORA = Date.parse("2026-11-23T12:00:00Z");
  const parado = {
    status: "running" as const,
    total: 1,
    done: 0,
    started_at: "2026-11-23T11:00:00Z",
    alvos: [3],
    feitos: [],
  };
  it("o redesenho de um slide que parou pede só esse slide", () => {
    expect(slidesDoDeNovo(parado, AGORA)).toEqual([3]);
    expect(avisoDasCamadas(parado, AGORA)?.texto).toBe(
      "O desenho no estilo do modelo parou no meio: falta 1 slide.",
    );
  });
  it("a peça inteira que parou pede só os slides sem o desenho deste trabalho", () => {
    const job = {
      ...parado,
      total: 5,
      done: 3,
      alvos: [0, 1, 2, 3, 4],
      feitos: [0, 2],
      falhas: [1],
    };
    expect(slidesDoDeNovo(job, AGORA)).toEqual([1, 3, 4]);
    expect(avisoDasCamadas(job, AGORA)?.texto).toContain("faltam 3 slides");
  });
  it("tudo desenhado e só o fim sem gravar: nada a pedir, sem aviso", () => {
    const job = { ...parado, alvos: [0, 1], feitos: [1, 0] };
    expect(slidesDoDeNovo(job, AGORA)).toEqual([]);
    expect(avisoDasCamadas(job, AGORA)).toBeNull();
  });
  // revisão do diff: pedido que estava na fila quando o trabalho caiu também falta
  it("slide na fila de redesenho quando o trabalho caiu: entra no que falta", () => {
    const job = { ...parado, alvos: [0, 1], feitos: [0, 1] };
    expect(slidesDoDeNovo(job, AGORA, { "4": "mude a foto", "1": "" })).toEqual([1, 4]);
    expect(avisoDasCamadas(job, AGORA, { "4": "" })?.texto).toContain("falta 1 slide");
  });
  it("trabalho longo que segue gravando não é dado como parado pelo começo antigo", () => {
    const vivo = { ...parado, atualizado_em: "2026-11-23T11:58:00Z" };
    expect(slidesDoDeNovo(vivo, AGORA)).toBeNull();
    expect(avisoDasCamadas(vivo, AGORA)).toBeNull();
  });
  it("terminou com falhas: só as falhas; trabalho antigo sem a lista: a peça inteira", () => {
    expect(
      slidesDoDeNovo({ status: "done", total: 4, done: 4, started_at: "", falhas: [2] }, AGORA),
    ).toEqual([2]);
    const antigo = { status: "running" as const, total: 4, done: 1, started_at: parado.started_at };
    expect(slidesDoDeNovo(antigo, AGORA)).toBeNull();
    expect(avisoDasCamadas(antigo, AGORA)?.texto).toBe(
      "O desenho no estilo do modelo parou no meio.",
    );
    // ainda desenhando (não parado): nada a pedir
    expect(slidesDoDeNovo({ ...parado, started_at: "2026-11-23T11:58:00Z" }, AGORA)).toBeNull();
  });
});

// Rodada final 1 (15/11/2026): título vermelho sobre o vermelho da raiz e texto
// azul-escuro sobre a manga preta de uma foto clara.
describe("corLegivel", () => {
  const vermelho = luminancia(0xcf, 0x23, 0x0a);
  const fundoVermelho = luminancia(0xd8, 0x26, 0x0d);
  const marinho = luminancia(0x02, 0x21, 0x31);

  it("texto que se lê fica como está", () => {
    expect(corLegivel(marinho, Array(50).fill(luminancia(255, 255, 255)))).toBeNull();
    expect(corLegivel(luminancia(255, 255, 255), Array(50).fill(marinho))).toBeNull();
  });

  it("vermelho sobre vermelho vira branco", () => {
    const r = corLegivel(vermelho, Array(50).fill(fundoVermelho));
    expect(r?.cor).toBe("#ffffff");
  });

  it("escuro sobre fundo escuro vira branco; claro sobre claro vira quase preto", () => {
    expect(corLegivel(marinho, Array(50).fill(luminancia(10, 10, 10)))?.cor).toBe("#ffffff");
    expect(
      corLegivel(luminancia(240, 240, 240), Array(50).fill(luminancia(250, 250, 245)))?.cor,
    ).toBe("#111111");
  });

  it("metade do texto sobre a manga preta, metade sobre o fundo claro: cor que se lê com halo", () => {
    const atras = [
      ...Array(40).fill(luminancia(8, 8, 8)),
      ...Array(60).fill(luminancia(235, 235, 235)),
    ];
    const r = corLegivel(marinho, atras);
    expect(r).not.toBeNull();
    expect(r?.halo).toBeTruthy();
  });

  it("sem amostra, não muda nada", () => {
    expect(corLegivel(vermelho, [])).toBeNull();
  });

  it("lê a cor calculada do navegador", () => {
    expect(luminanciaCss("rgb(255, 255, 255)")).toBeCloseTo(1);
    expect(luminanciaCss("rgba(0, 0, 0, 1)")).toBeCloseTo(0);
    expect(luminanciaCss("transparent")).toBeNull();
    expect(contraste(1, 0)).toBeCloseTo(21);
  });
});
