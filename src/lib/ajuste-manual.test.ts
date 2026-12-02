// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import {
  corpoGanhaDaAlca,
  arquivoDaFoto,
  alcaCede,
  alvoNasCaixas,
  caixaSemZoom,
  sobrepoem,
  caixaDaEscrita,
  comBlocoMovido,
  comEnquadro,
  cortesDoEnquadro,
  enquadroAtual,
  comFundo,
  comOculto,
  comOrdem,
  comTamanho,
  cssDoAjuste,
  encaixarNasGuias,
  foraDoSlide,
  passoDentroDoSlide,
  trazerParaDentro,
  fundoAtual,
  imagemDeFundoDasCamadas,
  marcarCaixasDasImagens,
  marcarGrafismos,
  novaOrdem,
  tamanhoPreso,
  tamanhoProporcional,
  passoDoFundo,
  seletorDoAlvo,
  sobraDaFoto,
} from "@/lib/ajuste-manual";
import {
  comExcluidosJuntos,
  comGrupoDeslocado,
  comGrupoNoTamanho,
  comMostradoDeNovo,
  comOcultos,
  nomeDoExcluido,
  ocultosDeTopo,
  quemVaiJunto,
  type Caixa,
  type CaixaDoAlvo,
  type MembroDoGrupo,
} from "@/lib/ajuste-manual";

describe("ajuste à mão: o CSS", () => {
  it("editorial: fundo e blocos no escopo do slide, em px do slide", () => {
    const css = cssDoAjuste(
      { fundo: { x: 30, y: 60, z: 1.5, de: "a.png" }, blocos: { titulo: { dx: 10, dy: -5 } } },
      { tipo: "editorial", escopo: "r1", base: { w: 540, h: 675 }, fundoDe: "a.png" },
    );
    expect(css).toContain('[data-aj="r1"] > .photo img, [data-aj="r1"] > .mid > figure.media img{');
    expect(css).toContain("object-position:30% 60%!important");
    expect(css).toContain("scale:1.5!important");
    expect(css).toContain('[data-aj="r1"] > .mid > .title{translate:54px -33.75px!important}');
  });

  it("corte feito em outra foto não vale; os blocos continuam", () => {
    const css = cssDoAjuste(
      { fundo: { x: 30, y: 60, z: 2, de: "velha.png" }, blocos: { corpo: { dx: 1, dy: 0 } } },
      { tipo: "editorial", escopo: "r1", base: { w: 100, h: 100 }, fundoDe: "nova.png" },
    );
    expect(css).not.toContain("scale");
    expect(css).toContain("translate:1px 0px");
  });

  it("camadas: só depois do encaixe, nas medidas do desenho; imagem pela caixa dela", () => {
    const css = cssDoAjuste(
      { blocos: { t1: { dx: 10, dy: 10 }, "img:foto": { dx: -10, dy: 0 } } },
      { tipo: "camadas", escopo: "x", base: { w: 1080, h: 1350 }, fundoDe: null },
    );
    expect(css).toContain(
      '[data-aj="x"] [data-camadas-pronto] [data-bloco="t1"]{translate:108px 135px!important}',
    );
    expect(css).toContain(
      '[data-aj="x"] [data-camadas-pronto] [data-img-caixa="foto"]{translate:-108px 0px!important}',
    );
  });

  it("imagem inteira: só o corte; bloco não entra", () => {
    const css = cssDoAjuste(
      { fundo: { x: 40, y: 50, z: 1.2, de: "i.png" }, blocos: { t: { dx: 5, dy: 5 } } },
      { tipo: "inteiro", escopo: "x", base: { w: 1, h: 1 }, fundoDe: "i.png" },
    );
    expect(css).toContain('[data-aj="x"] img[data-inteiro]{');
    expect(css).not.toContain("translate");
  });

  it("id fora do formato não vira seletor; escopo é limpo", () => {
    expect(seletorDoAlvo("camadas", 'a"]{x}')).toBeNull();
    expect(seletorDoAlvo("editorial", "logo")).toBeNull();
    const css = cssDoAjuste(
      { blocos: { titulo: { dx: 1, dy: 1 } } },
      { tipo: "editorial", escopo: ':r1"]', base: { w: 10, h: 10 }, fundoDe: null },
    );
    expect(css.startsWith('[data-aj="r1"]')).toBe(true);
  });
});

describe("ajuste à mão: as contas do arrasto", () => {
  it("foto 3:2 num slide 4:5 anda para os lados sem zoom e não anda na altura", () => {
    const { kx, ky } = sobraDaFoto({ w: 1500, h: 1000 }, { w: 400, h: 500 });
    expect(kx).toBeCloseTo(1.875);
    expect(ky).toBeCloseTo(1);
    expect(passoDoFundo(-35, 400, 1, kx)).toBeCloseTo(10);
    expect(passoDoFundo(-35, 500, 1, ky)).toBe(0);
    expect(passoDoFundo(-50, 500, 2, ky)).toBeCloseTo(10);
  });

  it("o bloco gruda no centro e na margem e não sai do slide", () => {
    const caixa = { l: 10, t: 10, w: 40, h: 10 };
    const centro = encaixarNasGuias(caixa, 19.2, 0);
    expect(centro.l).toBeCloseTo(30);
    expect(centro.guiaV).toBe(50);
    const margem = encaixarNasGuias(caixa, -3.5, 0);
    expect(margem.l).toBeCloseTo(6);
    expect(margem.guiaV).toBe(6);
    const fora = encaixarNasGuias(caixa, 0, 200);
    expect(fora.t).toBe(90);
    expect(fora.guiaH).toBeNull();
  });

  it("mover soma ao que já tinha; fundo preso aos limites", () => {
    const a = comBlocoMovido({ blocos: { t: { dx: 1, dy: 2 } } }, "t", 3, -2);
    expect(a.blocos?.t).toEqual({ dx: 4, dy: 0 });
    expect(comFundo(null, { x: 120, y: -1, z: 5 }, "f.png").fundo).toEqual({
      x: 100,
      y: 0,
      z: 3,
      de: "f.png",
    });
    expect(fundoAtual({ fundo: { x: 1, y: 2, z: 2, de: "a" } }, "b")).toEqual({
      x: 50,
      y: 50,
      z: 1,
    });
  });

  it("a imagem das camadas se move pela caixa que só a contém", () => {
    const raiz = document.createElement("div");
    raiz.innerHTML =
      '<div class="cartao"><img data-img="foto"></div><div><img data-img="logo"><span>texto</span></div><img data-img="fundo">';
    marcarCaixasDasImagens(raiz);
    expect(raiz.querySelector(".cartao")?.getAttribute("data-img-caixa")).toBe("foto");
    expect(raiz.querySelector('img[data-img="logo"]')?.getAttribute("data-img-caixa")).toBe("logo");
    expect(raiz.querySelector('img[data-img="fundo"]')?.hasAttribute("data-img-caixa")).toBe(false);
  });
});

describe("ajuste à mão: o fundo e os grafismos das camadas (peça f06e6c30 do TESTE 2)", () => {
  // o modelo com foto sangrada: a foto do slide cobre tudo, o degradê fica por cima e as aspas são SVG soltos
  const HTML =
    '<div data-slide style="position:relative;width:1080px;height:1350px"><img data-img="foto" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;"><div style="position:absolute;inset:0;background:linear-gradient(180deg,#0953BA 0%,transparent 72%);z-index:1;"></div><div data-bloco="b3" style="position:absolute;left:133px;top:207px;width:865px;height:122px">Texto</div><svg width="36" height="37" viewBox="0 0 36 37" style="position:absolute;left:89px;top:360px;"><path d="M4 29V18"/></svg></div>';

  it("a foto sangrada é o fundo: corte e zoom nela, e ela não vira caixa que se move", () => {
    const fundo = imagemDeFundoDasCamadas(HTML, 1080, 1350);
    expect(fundo).toBe("foto");
    const css = cssDoAjuste(
      { fundo: { x: 20, y: 70, z: 1.4, de: "p/slide-1.jpg" } },
      {
        tipo: "camadas",
        escopo: "s",
        base: { w: 1080, h: 1350 },
        fundoDe: "p/slide-1.jpg",
        fundoCamadas: fundo,
      },
    );
    expect(css).toContain('[data-aj="s"] [data-camadas-pronto] img[data-img="foto"]{');
    expect(css).toContain("scale:1.4!important");
    expect(seletorDoAlvo("camadas", "img:foto", fundo)).toBeNull();

    const raiz = document.createElement("div");
    raiz.innerHTML = HTML;
    const desenho = raiz.firstElementChild as HTMLElement;
    marcarCaixasDasImagens(desenho, fundo);
    expect(desenho.querySelector("[data-img-caixa]")).toBeNull();
  });

  it("as aspas (SVG solto) viram grafismo que se move; texto, imagem e degradê não", () => {
    const raiz = document.createElement("div");
    raiz.innerHTML = HTML;
    const desenho = raiz.firstElementChild as HTMLElement;
    marcarGrafismos(desenho);
    const marcados = [...desenho.querySelectorAll("[data-grafismo]")].map((el) =>
      el.tagName.toLowerCase(),
    );
    expect(marcados).toContain("svg");
    expect(desenho.querySelector("[data-bloco][data-grafismo], img[data-grafismo]")).toBeNull();
    const n = desenho.querySelector("svg")?.getAttribute("data-grafismo");
    const css = cssDoAjuste(
      { blocos: { [`g:${n}`]: { dx: 10, dy: 0 } } },
      {
        tipo: "camadas",
        escopo: "s",
        base: { w: 1080, h: 1350 },
        fundoDe: null,
        fundoCamadas: "foto",
      },
    );
    expect(css).toContain(
      `[data-camadas-pronto] [data-grafismo="${n}"]{translate:108px 0px!important}`,
    );
  });

  it("qualquer grafismo, também o que fica num grupo junto com um texto (ícone ao lado do título)", () => {
    const raiz = document.createElement("div");
    raiz.innerHTML =
      '<div data-slide><div class="grupo"><svg class="icone"><path d="M0 0"/></svg><div data-bloco="t1">Título</div></div><div class="linha" style="width:200px;height:4px"></div><div class="selo">01</div><span class="emlinha" style="display:inline">x</span></div>';
    document.body.append(raiz);
    const desenho = raiz.firstElementChild as HTMLElement;
    marcarGrafismos(desenho);
    expect(desenho.querySelector(".icone")?.hasAttribute("data-grafismo")).toBe(true);
    expect(desenho.querySelector(".selo")?.hasAttribute("data-grafismo")).toBe(true);
    // em linha não se desloca com translate: fica de fora
    expect(desenho.querySelector(".emlinha")?.hasAttribute("data-grafismo")).toBe(false);
    expect(desenho.querySelector(".grupo")?.hasAttribute("data-grafismo")).toBe(false);
    expect(desenho.querySelector("[data-bloco]")?.hasAttribute("data-grafismo")).toBe(false);
  });

  it("grafismo do editorial anda em unidades do viewBox; logo e @ pela assinatura", () => {
    const css = cssDoAjuste(
      { blocos: { "g:1": { dx: 10, dy: 10 }, assinatura: { dx: 0, dy: -5 } } },
      { tipo: "editorial", escopo: "e", base: { w: 540, h: 675 }, fundoDe: null, proporcao: 1.25 },
    );
    expect(css).toContain(
      '[data-aj="e"] > svg.via-ed-overlay > :nth-child(2){translate:10px 12.5px!important}',
    );
    expect(css).toContain('[data-aj="e"] > .mid > .byline{translate:0px -33.75px!important}');
  });
});

describe("ajuste à mão: a caixa de escrita não vaza do slide", () => {
  // a captura do Samuel (23/11): frase longa no bloco de aspas, slide de 540 px na tela
  const slide = { l: 100, t: 40, w: 540, h: 675 };

  it("fica na largura do bloco e cresce só para baixo, até a borda do slide", () => {
    const aspas = { l: 166, t: 219, w: 414, h: 47 };
    const c = caixaDaEscrita(aspas, slide);
    expect(c.w).toBe(414);
    expect(c.l + c.w).toBeLessThanOrEqual(slide.l + slide.w);
    expect(c.alturaMax).toBe(slide.t + slide.h - aspas.t);
    expect(c.minAltura).toBe(47);
  });

  it("bloco que passa da borda (texto movido para fora) volta para dentro do slide", () => {
    const fora = { l: 500, t: 690, w: 300, h: 60 };
    const c = caixaDaEscrita(fora, slide);
    expect(c.l + c.w).toBeLessThanOrEqual(slide.l + slide.w);
    expect(c.t + c.minAltura).toBeLessThanOrEqual(slide.t + slide.h);
    expect(c.alturaMax).toBeGreaterThan(0);
  });

  it("corpo de várias linhas mais largo que o slide fica na largura do slide", () => {
    const corpo = { l: 80, t: 300, w: 700, h: 200 };
    const c = caixaDaEscrita(corpo, slide);
    expect(c.w).toBe(slide.w);
    expect(c.l).toBe(slide.l);
    expect(c.alturaMax).toBe(slide.t + slide.h - corpo.t);
  });
});

describe("ajuste à mão: excluir um elemento", () => {
  it("o excluído some da tela e da arte; volta com Mostrar de novo", () => {
    const a = comOculto(comOculto(null, "b5", true), "g:3", true);
    expect(a.ocultos).toEqual(["b5", "g:3"]);
    const css = cssDoAjuste(a, {
      tipo: "camadas",
      escopo: "s",
      base: { w: 1080, h: 1350 },
      fundoDe: null,
      fundoCamadas: "foto",
    });
    expect(css).toContain(
      '[data-aj="s"] [data-camadas-pronto] [data-bloco="b5"]{visibility:hidden!important}',
    );
    expect(css).toContain(
      '[data-aj="s"] [data-camadas-pronto] [data-grafismo="3"]{visibility:hidden!important}',
    );
    expect(comOculto(a, "b5", false).ocultos).toEqual(["g:3"]);
    expect(comOculto(comOculto(null, "b5", true), "b5", false).ocultos).toBeUndefined();
  });

  it("na imagem inteira nada se exclui (é o slide todo)", () => {
    const css = cssDoAjuste(
      { ocultos: ["fundo"] },
      { tipo: "inteiro", escopo: "s", base: { w: 1, h: 1 }, fundoDe: "i.png" },
    );
    expect(css).not.toContain("visibility");
  });
});

describe("ajuste à mão: as setas não tiram o elemento do slide (peça e41714dc, slide 2)", () => {
  // a foto do slide 2: caixa presa embaixo (top 350 de 1350, altura 1000) → t 25,9%, h 74,1%
  const foto = { l: 25, t: 25.93, w: 50, h: 74.07 };

  it("descer não passa da borda de baixo; 38 setas com Shift não somam 76%", () => {
    let dy = 0;
    for (let i = 0; i < 38; i++) dy += passoDentroDoSlide({ ...foto, t: foto.t + dy }, 0, 2).dy;
    expect(foto.t + dy + foto.h).toBeLessThanOrEqual(100.0001);
    expect(dy).toBeLessThan(0.01);
  });

  it("subir anda e para no topo; elemento fora do slide é reconhecido", () => {
    expect(passoDentroDoSlide(foto, 0, -2).dy).toBeCloseTo(-2);
    expect(passoDentroDoSlide({ ...foto, t: 0.5 }, 0, -2).dy).toBeCloseTo(-0.5);
    expect(foraDoSlide({ ...foto, t: foto.t + 75.93 })).toBe(true);
    expect(foraDoSlide(foto)).toBe(false);
    // trazer de volta: o passo zero leva a caixa para dentro
    const volta = trazerParaDentro({ ...foto, t: foto.t + 75.93 });
    expect(foto.t + 75.93 + volta.dy + foto.h).toBeLessThanOrEqual(100.0001);
  });
});

describe("ajuste à mão: camadas (trazer para frente, mandar para trás)", () => {
  // de trás para a frente; o fundo está na camada 0
  const pilha = ["b5", "g:2", "b6", "img:foto"];

  it("um degrau para frente e para trás; topo e fundo; todos acima do fundo", () => {
    expect(novaOrdem(pilha, "b5", "frente", 0)).toEqual({ "g:2": 1, b5: 2, b6: 3, "img:foto": 4 });
    expect(novaOrdem(pilha, "b6", "tras", 0)).toEqual({ b5: 1, b6: 2, "g:2": 3, "img:foto": 4 });
    expect(novaOrdem(pilha, "b5", "topo", 0)).toEqual({ "g:2": 1, b6: 2, "img:foto": 3, b5: 4 });
    expect(novaOrdem(pilha, "img:foto", "fundo", 0)).toEqual({
      "img:foto": 1,
      b5: 2,
      "g:2": 3,
      b6: 4,
    });
    expect(Math.min(...Object.values(novaOrdem(pilha, "b6", "fundo", 5)!))).toBe(6);
  });

  it("no limite não muda; a ordem vai para o CSS (fora o SVG editorial)", () => {
    expect(novaOrdem(pilha, "img:foto", "frente", 0)).toBeNull();
    expect(novaOrdem(pilha, "b5", "fundo", 0)).toBeNull();
    const css = cssDoAjuste(comOrdem(null, { b5: 4, "g:2": 1 }), {
      tipo: "camadas",
      escopo: "s",
      base: { w: 1080, h: 1350 },
      fundoDe: null,
      fundoCamadas: "foto",
    });
    expect(css).toContain(
      '[data-aj="s"] [data-camadas-pronto] [data-bloco="b5"]{z-index:4!important}',
    );
    const ed = cssDoAjuste(comOrdem(null, { titulo: 2, "g:0": 9 }), {
      tipo: "editorial",
      escopo: "e",
      base: { w: 540, h: 675 },
      fundoDe: null,
    });
    expect(ed).toContain('[data-aj="e"] > .mid > .title{z-index:2!important}');
    expect(ed).not.toContain("via-ed-overlay");
  });
});

describe("ajuste à mão: aumentar e diminuir", () => {
  // um selo de 20% × 10% do slide
  const base = { w: 20, h: 10 };

  it("proporção mantida, entre 20% e 400%, e nunca maior que o slide", () => {
    expect(tamanhoProporcional(2, { x: 1, y: 1 }, base)).toEqual({ x: 2, y: 2 });
    expect(tamanhoProporcional(0.01, { x: 1, y: 1 }, base)).toEqual({ x: 0.2, y: 0.2 });
    // 20% de largura: no máximo 5× (o slide inteiro), e o teto geral é 4×
    expect(tamanhoProporcional(10, { x: 1, y: 1 }, base)).toEqual({ x: 4, y: 4 });
    const largo = tamanhoProporcional(10, { x: 1, y: 1 }, { w: 60, h: 10 });
    expect(largo.x * 60).toBeLessThanOrEqual(100.001);
    expect(largo.x).toBeCloseTo(largo.y);
  });

  it("proporção livre presa por eixo; 1 × 1 tira o tamanho; vai para o CSS em volta do centro", () => {
    expect(tamanhoPreso({ x: 9, y: 0.05 }, { w: 50, h: 10 })).toEqual({ x: 2, y: 0.2 });
    expect(
      comTamanho(comTamanho(null, "b5", { x: 2, y: 2 }), "b5", { x: 1, y: 1 }).tamanhos,
    ).toBeUndefined();
    const css = cssDoAjuste(comTamanho(null, "img:foto", { x: 1.5, y: 1.5 }), {
      tipo: "camadas",
      escopo: "s",
      base: { w: 1080, h: 1350 },
      fundoDe: null,
      fundoCamadas: null,
    });
    expect(css).toContain(
      '[data-aj="s"] [data-camadas-pronto] [data-img-caixa="foto"]{scale:1.5 1.5!important;transform-origin:50% 50%!important',
    );
  });
});

describe("ajuste à mão: setas com elemento que sangra para fora", () => {
  it("só o eixo que anda; o que já está fora não pula nem piora", () => {
    const sangra = { l: -10, t: 40, w: 50, h: 10 };
    expect(passoDentroDoSlide(sangra, 0, 2)).toEqual({ dx: 0, dy: 2 });
    expect(passoDentroDoSlide(sangra, -2, 0)).toEqual({ dx: 0, dy: 0 });
    expect(passoDentroDoSlide(sangra, 2, 0).dx).toBeCloseTo(2);
  });
});

describe("ajuste à mão: enquadramento da foto do cartão", () => {
  it("zoom e ponto à vista na imagem; o recorte deixa à vista só a moldura", () => {
    expect(cortesDoEnquadro(50, 50, 2)).toEqual({ t: 25, r: 25, b: 25, l: 25 });
    expect(cortesDoEnquadro(0, 100, 2)).toEqual({ t: 50, r: 50, b: 0, l: 0 });
    expect(cortesDoEnquadro(30, 30, 1)).toEqual({ t: 0, r: 0, b: 0, l: 0 });
    const a = comEnquadro(null, "img:foto", { x: 30, y: 70, z: 2 });
    const css = cssDoAjuste(a, {
      tipo: "camadas",
      escopo: "s",
      base: { w: 1080, h: 1350 },
      fundoDe: null,
      fundoCamadas: null,
    });
    expect(css).toContain(
      '[data-aj="s"] [data-camadas-pronto] img[data-img-quadro="foto"]:not([data-img-contorno]){border-radius:0!important;object-fit:cover!important',
    );
    expect(css).toContain(
      "scale:2!important;clip-path:inset(35% 35% 15% 15% round calc(var(--aj-r1, 0px) / 2) calc(var(--aj-r2, 0px) / 2) calc(var(--aj-r3, 0px) / 2) calc(var(--aj-r4, 0px) / 2))!important;--aj-enquadro:2}",
    );
    expect(comEnquadro(a, "img:foto", { x: 50, y: 50, z: 1 }).enquadros).toBeUndefined();
    expect(enquadroAtual(null, "img:foto")).toEqual({ x: 50, y: 50, z: 1 });
  });

  it("a foto que é o fundo das camadas não leva enquadramento (tem o zoom do fundo)", () => {
    const css = cssDoAjuste(comEnquadro(null, "img:foto", { x: 10, y: 10, z: 2 }), {
      tipo: "camadas",
      escopo: "s",
      base: { w: 1080, h: 1350 },
      fundoDe: "p.jpg",
      fundoCamadas: "foto",
    });
    expect(css).toBe("");
  });
});

describe("ajuste à mão: fotos repetidas com o mesmo data-img (peça e41714dc do TESTE 2, slide 2)", () => {
  // o desenho repete data-img="foto" em quatro cartões soltos
  const HTML =
    '<div data-slide style="position:relative;width:1080px;height:1350px"><img data-img="foto" style="position:absolute;left:824px;top:60px;width:190px;height:270px;z-index:0;"><img data-img="foto" style="position:absolute;left:315px;top:80px;width:180px;height:250px;z-index:0;"><img data-img="foto" style="position:absolute;left:65px;top:1025px;width:165px;height:260px;z-index:0;"><img data-img="foto" style="position:absolute;left:590px;top:985px;width:175px;height:300px;z-index:0;"><svg width="540" height="330" style="position:absolute;left:267px;top:369px;z-index:1;"><path d="M54 228"/></svg><div data-bloco="b5" style="position:absolute;left:290px;top:427px;width:500px;height:230px;z-index:2">Texto</div></div>';
  const montar = (html = HTML) => {
    const raiz = document.createElement("div");
    raiz.innerHTML = html;
    const desenho = raiz.firstElementChild as HTMLElement;
    marcarCaixasDasImagens(desenho, imagemDeFundoDasCamadas(html, 1080, 1350));
    return desenho;
  };

  it("cada foto ganha o seu nome; a primeira guarda o do desenho", () => {
    const d = montar();
    const nomes = [...d.querySelectorAll("img")].map((i) => i.getAttribute("data-img-caixa"));
    expect(nomes).toEqual(["foto", "foto-2", "foto-3", "foto-4"]);
    expect([...d.querySelectorAll("img")].map((i) => i.getAttribute("data-img-quadro"))).toEqual(
      nomes,
    );
    // o desenho continua com o data-img dele (a foto entra por ele)
    expect(d.querySelectorAll('img[data-img="foto"]')).toHaveLength(4);
  });

  it("o ajuste salvo antes (ocultos: img:foto) continua valendo, agora só na primeira foto", () => {
    const d = montar();
    const host = document.createElement("div");
    host.setAttribute("data-camadas-pronto", "1");
    host.append(d);
    const slide = document.createElement("div");
    slide.append(host);
    const sel = seletorDoAlvo("camadas", "img:foto", null)!.replace(":scope", "");
    expect([...slide.querySelectorAll(sel)]).toEqual([d.querySelectorAll("img")[0]]);
    const css = cssDoAjuste(
      { ocultos: ["img:foto"], enquadros: { "img:foto": { x: 30, y: 30, z: 2 } } },
      { tipo: "camadas", escopo: "s", base: { w: 1080, h: 1350 }, fundoDe: null },
    );
    expect(css).toContain('[data-img-caixa="foto"]{visibility:hidden!important}');
    expect(css).toContain('img[data-img-quadro="foto"]:not([data-img-contorno]){border-radius:0');
    expect(css).not.toContain('img[data-img="foto"]');
    // as outras se escolhem e se ajustam pelo nome delas
    expect(seletorDoAlvo("camadas", "img:foto-3", null)).toBe(
      ':scope [data-camadas-pronto] [data-img-caixa="foto-3"]',
    );
  });

  it("nome inventado nunca cai no de outra foto do desenho", () => {
    const d = montar(
      '<div data-slide><img data-img="foto"><img data-img="foto"><img data-img="foto-2"></div>',
    );
    const nomes = [...d.querySelectorAll("img")].map((i) => i.getAttribute("data-img-caixa"));
    expect(nomes).toEqual(["foto", "foto-3", "foto-2"]);
  });
});

describe("ajuste à mão: escolher no ponto (geometria da peça f06e6c30, slide 2, na tela a 50%)", () => {
  // b5 (texto) e as aspas de abertura (SVG 36 × 37 a 44 px da borda dele)
  const b5 = { left: 66.5, top: 179, width: 413.5, height: 47 };
  const aspas = { left: 44.5, top: 180, width: 18, height: 18.5 };
  const caixas = [
    { id: "b5", r: b5 },
    { id: "g:0", r: aspas },
  ];

  it("a alça do canto do texto escolhido cede o clique às aspas encostadas nele", () => {
    // a alça do canto de cima à esquerda do b5 pega 28 px em volta de (63.5, 176): metade das aspas
    expect(alcaCede(caixas, "b5", 58, 188)).toBe(true);
    expect(alvoNasCaixas(caixas, 58, 188)).toBe("g:0");
    // fora das aspas, a alça é do texto
    expect(alcaCede(caixas, "b5", 70, 170)).toBe(false);
    // as aspas escolhidas: a alça delas não cede ao texto (maior)
    expect(alcaCede(caixas, "g:0", 64, 196)).toBe(false);
    // foto escolhida com o título logo embaixo: o título (grande) não tira a alça da foto
    const foto = { left: 100, top: 100, width: 300, height: 300 };
    const titulo = { left: 90, top: 405, width: 200, height: 50 };
    expect(
      alcaCede(
        [
          { id: "img:foto", r: foto },
          { id: "b3", r: titulo },
        ],
        "img:foto",
        100,
        410,
      ),
    ).toBe(false);
  });

  it("o grafismo pequeno tem área de toque também em cima do texto", () => {
    expect(alvoNasCaixas(caixas, 68, 188)).toBe("g:0");
    expect(alvoNasCaixas(caixas, 200, 200)).toBe("b5");
    expect(alvoNasCaixas(caixas, 10, 600)).toBeNull();
  });

  it("grafismo debaixo de um texto maior (asterisco da peça e41714dc, slide 1) é escolhido", () => {
    const b2 = { left: 32.5, top: 70, width: 475, height: 63 };
    const asterisco = { left: 476.5, top: 85, width: 22.5, height: 23.5 };
    const c = [
      { id: "b2", r: b2 },
      { id: "g:0", r: asterisco },
    ];
    expect(alvoNasCaixas(c, 488, 96)).toBe("g:0");
  });

  it("foto ampliada no enquadramento: a caixa que vale é a da moldura", () => {
    // 100 × 100 na tela, zoom 2 em volta do centro: o retângulo medido é 200 × 200
    expect(caixaSemZoom({ left: -50, top: -50, width: 200, height: 200 }, 2, 0.5, 0.5)).toEqual({
      left: 0,
      top: 0,
      width: 100,
      height: 100,
    });
    // origem no canto de cima à esquerda: cresce só para a direita e para baixo
    expect(caixaSemZoom({ left: 10, top: 10, width: 300, height: 300 }, 3, 0, 0)).toEqual({
      left: 10,
      top: 10,
      width: 100,
      height: 100,
    });
    const foto = caixaSemZoom({ left: -50, top: -50, width: 200, height: 200 }, 2, 0.5, 0.5);
    const icone = { left: 120, top: 40, width: 20, height: 20 };
    // o ícone ao lado da moldura não fica "dentro" da foto ampliada
    expect(
      alvoNasCaixas(
        [
          { id: "img:foto", r: foto },
          { id: "g:0", r: icone },
        ],
        125,
        45,
      ),
    ).toBe("g:0");
    expect(alvoNasCaixas([{ id: "img:foto", r: foto }], 140, 140)).toBeNull();
  });
});

describe("ajuste à mão: uma camada passa pelo que se sobrepõe (peça e41714dc, slide 2)", () => {
  // de trás para a frente: as 4 fotos, o laço (SVG), o título, as duas linhas de baixo
  const r: Record<string, { left: number; top: number; width: number; height: number }> = {
    "img:foto": { left: 824, top: 60, width: 190, height: 270 },
    "img:foto-2": { left: 315, top: 80, width: 180, height: 250 },
    "g:0": { left: 267, top: 369, width: 540, height: 330 },
    b5: { left: 290, top: 427, width: 500, height: 230 },
    b6: { left: 110, top: 720, width: 860, height: 94 },
    b7: { left: 150, top: 846, width: 780, height: 56 },
  };
  const pilha = ["img:foto", "img:foto-2", "g:0", "b5", "b6", "b7"];
  const sobrepoe = (a: string, b: string) => sobrepoem(r[a], r[b]);

  it("trazer o laço para frente passa o título (o que está por cima dele), não um vizinho solto", () => {
    expect(novaOrdem(pilha, "g:0", "frente", 0, sobrepoe)).toEqual({
      "img:foto": 1,
      "img:foto-2": 2,
      b5: 3,
      "g:0": 4,
      b6: 5,
      b7: 6,
    });
    // o título para trás passa o laço
    expect(novaOrdem(pilha, "b5", "tras", 0, sobrepoe)).toEqual({
      "img:foto": 1,
      "img:foto-2": 2,
      b5: 3,
      "g:0": 4,
      b6: 5,
      b7: 6,
    });
  });

  it("nada se sobrepõe naquela direção: não muda (a tela já mostra isso); topo e fundo continuam", () => {
    expect(novaOrdem(pilha, "img:foto", "frente", 0, sobrepoe)).toBeNull();
    expect(novaOrdem(pilha, "b7", "frente", 0, sobrepoe)).toBeNull();
    expect(novaOrdem(pilha, "img:foto", "topo", 0, sobrepoe)?.["img:foto"]).toBe(6);
    // sem a conta de sobreposição, continua um degrau (o que já valia)
    expect(novaOrdem(pilha, "g:0", "frente", 0)?.b5).toBe(3);
  });

  it("encostar na borda não é sobrepor", () => {
    expect(
      sobrepoem(
        { left: 0, top: 0, width: 10, height: 10 },
        { left: 10, top: 0, width: 5, height: 5 },
      ),
    ).toBe(false);
    expect(
      sobrepoem(
        { left: 0, top: 0, width: 10, height: 10 },
        { left: 9, top: 9, width: 5, height: 5 },
      ),
    ).toBe(true);
  });
});

describe("ajuste à mão: enquadramento, canto redondo e foto trocada", () => {
  const opcoes = (arquivos?: Record<string, string | null>) => ({
    tipo: "camadas" as const,
    escopo: "s",
    base: { w: 1080, h: 1350 },
    fundoDe: null,
    arquivos,
  });

  it("a foto de canto redondo guarda o raio e o recorte do zoom arredonda com ele", () => {
    const raiz = document.createElement("div");
    raiz.innerHTML =
      '<div data-slide><img data-img="foto" style="position:absolute;width:300px;height:300px;border-radius:24px"><img data-img="lugar-b2" style="position:absolute;width:300px;height:300px;border-radius:50%"><img data-img="lugar-b3" style="position:absolute;width:100px;height:100px;border:4px solid #fff"></div>';
    document.body.append(raiz);
    const d = raiz.firstElementChild as HTMLElement;
    marcarCaixasDasImagens(d, null);
    const [a, b, c] = [...d.querySelectorAll("img")];
    expect(a.style.getPropertyValue("--aj-r1")).toBe("24px");
    expect(a.style.getPropertyValue("--aj-r4")).toBe("24px");
    expect(b.style.getPropertyValue("--aj-r2")).toBe("50%");
    // a borda no próprio img: o zoom cortaria, o enquadramento fica desligado
    expect(c.hasAttribute("data-img-contorno")).toBe(true);
    expect(a.hasAttribute("data-img-contorno")).toBe(false);
    raiz.remove();
    // com zoom 2 o raio vai pela metade no recorte (a escala devolve ao tamanho do desenho)
    const css = cssDoAjuste({ enquadros: { "img:foto": { x: 50, y: 50, z: 2 } } }, opcoes());
    expect(css).toContain("round calc(var(--aj-r1, 0px) / 2)");
  });

  it("enquadramento feito em outra foto não vale; o de antes (sem arquivo) continua", () => {
    const arquivos = { foto: "p/slide-2-novo.jpg", fundo: null };
    const velho = { enquadros: { "img:foto": { x: 20, y: 20, z: 2, de: "p/slide-2.jpg" } } };
    expect(cssDoAjuste(velho, opcoes(arquivos))).toBe("");
    expect(enquadroAtual(velho, "img:foto", "p/slide-2-novo.jpg")).toEqual({ x: 50, y: 50, z: 1 });
    expect(enquadroAtual(velho, "img:foto", "p/slide-2.jpg")).toEqual({ x: 20, y: 20, z: 2 });
    // a mesma foto, repetida no desenho (foto-3), segue o arquivo de "foto"
    const certo = { enquadros: { "img:foto-3": { x: 20, y: 20, z: 2, de: "p/slide-2-novo.jpg" } } };
    expect(cssDoAjuste(certo, opcoes(arquivos))).toContain('img[data-img-quadro="foto-3"]');
    expect(arquivoDaFoto("foto-3", arquivos)).toBe("p/slide-2-novo.jpg");
    // arquivo desconhecido agora (a foto sendo refeita): vale, como mostra a barra
    expect(cssDoAjuste(velho, opcoes({ foto: null }))).toContain('img[data-img-quadro="foto"]');
    // salvo antes desta mudança, sem `de`: vale como sempre
    const antigo = { enquadros: { "img:foto": { x: 20, y: 20, z: 2 } } };
    expect(cssDoAjuste(antigo, opcoes(arquivos))).toContain('img[data-img-quadro="foto"]');
  });

  it("o enquadramento guarda a foto em que foi feito; mexer de novo mantém", () => {
    const a = comEnquadro(null, "img:foto", { x: 30, y: 30, z: 2 }, "p/a.jpg");
    expect(a.enquadros?.["img:foto"]).toEqual({ x: 30, y: 30, z: 2, de: "p/a.jpg" });
    const b = comEnquadro(a, "img:foto", { x: 40, y: 30, z: 2 });
    expect(b.enquadros?.["img:foto"]?.de).toBe("p/a.jpg");
    expect(comEnquadro(b, "img:foto", { x: 50, y: 50, z: 1 }, "p/a.jpg").enquadros).toBeUndefined();
  });
});

describe("ajuste à mão: arrastar o grafismo pequeno escolhido (Lote 35, peça f06e6c30, slide 2)", () => {
  // as aspas escolhidas: 20 × 20 na tela; as 4 alças de 28 px nos cantos cobrem o corpo todo
  const aspas = { left: 440, top: 166, width: 20, height: 20 };

  it("o meio das aspas arrasta (antes, a alça pegava e o arrasto mudava o tamanho até 400%)", () => {
    expect(corpoGanhaDaAlca(aspas, 450, 176)).toBe(true);
    expect(corpoGanhaDaAlca(aspas, 441, 167)).toBe(true);
  });

  it("o clique no corpo das aspas escolhidas fica com elas, mesmo com as outras aspas perto", () => {
    const fecha = { left: 466, top: 170, width: 20, height: 20 };
    const c = [
      { id: "g:0", r: aspas },
      { id: "g:1", r: fecha },
    ];
    // (467, 180): no corpo das aspas de fechar e na área de toque das de abrir
    expect(alvoNasCaixas(c, 467, 180)).toBe("g:0");
    expect(alvoNasCaixas(c, 467, 180, "g:1")).toBe("g:1");
    // o ícone menor bem em cima do texto escolhido continua ganhando
    const b5 = { left: 66.5, top: 179, width: 413.5, height: 47 };
    const icone = { left: 300, top: 190, width: 18, height: 18 };
    expect(
      alvoNasCaixas(
        [
          { id: "b5", r: b5 },
          { id: "g:2", r: icone },
        ],
        305,
        195,
        "b5",
      ),
    ).toBe("g:2");
  });

  it("a parte da alça fora do corpo continua mudando o tamanho", () => {
    expect(corpoGanhaDaAlca(aspas, 433, 159)).toBe(false);
    expect(corpoGanhaDaAlca(aspas, 467, 193)).toBe(false);
  });

  it("no elemento grande, a alça vale também em cima do canto do corpo", () => {
    const texto = { left: 66, top: 179, width: 413, height: 94 };
    expect(corpoGanhaDaAlca(texto, 70, 183)).toBe(false);
    // texto baixo (uma linha de 40 px): o corpo arrasta, a alça fica para fora dele
    const linha = { left: 66, top: 179, width: 413, height: 40 };
    expect(corpoGanhaDaAlca(linha, 70, 183)).toBe(true);
  });
});

describe("ajuste à mão: o que está dentro do cartão anda com ele (Lote 64, peça 90eb111f)", () => {
  // o cartão com 5 linhas de rótulo e valor, um ícone dentro e um título fora
  const alvos: CaixaDoAlvo[] = [
    { id: "img:lugar-elabc-1", caixa: { l: 10, t: 30, w: 80, h: 50 }, texto: false },
    { id: "img:lugar-elabc-2", caixa: { l: 14, t: 34, w: 8, h: 6 }, texto: false },
    { id: "titulo", caixa: { l: 10, t: 8, w: 80, h: 12 }, texto: true },
    ...[0, 1, 2, 3, 4].map((k) => ({
      id: `grafico-${k}-rotulo`,
      caixa: { l: 25, t: 42 + k * 7, w: 30, h: 4 },
      texto: true,
    })),
  ];

  it("os textos e o ícone de dentro vão junto; o título de fora, não", () => {
    const grupo = quemVaiJunto("img:lugar-elabc-1", alvos);
    expect(grupo).toContain("img:lugar-elabc-2");
    expect(grupo).toContain("grafico-0-rotulo");
    expect(grupo).toContain("grafico-4-rotulo");
    expect(grupo).not.toContain("titulo");
    expect(grupo).not.toContain("img:lugar-elabc-1");
  });

  it("texto não leva ninguém, e o elemento pequeno só leva o que está dentro dele", () => {
    expect(quemVaiJunto("grafico-0-rotulo", alvos)).toEqual([]);
    expect(quemVaiJunto("img:lugar-elabc-2", alvos)).toEqual([]);
    expect(quemVaiJunto("fundo", alvos)).toEqual([]);
  });

  it("o cartão grande leva o cartão pequeno e o texto do pequeno, mesmo com o centro do texto fora do grande", () => {
    const aninhados: CaixaDoAlvo[] = [
      { id: "img:grande", caixa: { l: 10, t: 10, w: 40, h: 40 }, texto: false },
      { id: "img:pequeno", caixa: { l: 40, t: 40, w: 16, h: 16 }, texto: false },
      { id: "valor", caixa: { l: 50, t: 50, w: 4, h: 4 }, texto: true },
    ];
    expect(quemVaiJunto("img:grande", aninhados)).toEqual(["img:pequeno", "valor"]);
  });

  it("dois cartões do mesmo tamanho que se cruzam não levam um ao outro", () => {
    const vizinhos: CaixaDoAlvo[] = [
      { id: "img:a", caixa: { l: 10, t: 10, w: 40, h: 40 }, texto: false },
      { id: "img:b", caixa: { l: 25, t: 25, w: 40, h: 40 }, texto: false },
    ];
    expect(quemVaiJunto("img:a", vizinhos)).toEqual([]);
    expect(quemVaiJunto("img:b", vizinhos)).toEqual([]);
  });

  it("mover: cada um anda o mesmo tanto a partir de onde estava no começo do gesto", () => {
    const antes = { blocos: { "grafico-0-rotulo": { dx: 1, dy: 2 } } };
    const depois = comGrupoDeslocado(antes, ["img:a", "grafico-0-rotulo"], 5, -3);
    expect(depois.blocos?.["img:a"]).toEqual({ dx: 5, dy: -3 });
    expect(depois.blocos?.["grafico-0-rotulo"]).toEqual({ dx: 6, dy: -1 });
    // a cada passo do arrasto parte do começo, não soma em cima do passo anterior
    const outro = comGrupoDeslocado(depois, ["img:a", "grafico-0-rotulo"], 6, -3, antes);
    expect(outro.blocos?.["grafico-0-rotulo"]).toEqual({ dx: 7, dy: -1 });
  });

  it("redimensionar: o texto se afasta do centro e cresce na mesma proporção, sem deformar", () => {
    const lider = { id: "img:a", cx: 50, cy: 50, t0: { x: 1, y: 1 } };
    const membros: MembroDoGrupo[] = [
      { id: "rotulo", cx: 40, cy: 60, texto: true },
      { id: "img:icone", cx: 60, cy: 40, texto: false },
    ];
    const a = comGrupoNoTamanho(null, null, lider, { x: 1.5, y: 1.2 }, membros);
    expect(a.tamanhos?.["img:a"]).toEqual({ x: 1.5, y: 1.2 });
    expect(a.blocos?.rotulo?.dx).toBeCloseTo(-5);
    expect(a.blocos?.rotulo?.dy).toBeCloseTo(2);
    // a letra cresce pela menor proporção: cabe no cartão
    expect(a.tamanhos?.rotulo).toEqual({ x: 1.2, y: 1.2 });
    expect(a.tamanhos?.["img:icone"]?.x).toBeCloseTo(1.5);
    expect(a.tamanhos?.["img:icone"]?.y).toBeCloseTo(1.2);
    // de volta a 100%: ninguém fica com tamanho nem deslocamento sobrando
    const volta = comGrupoNoTamanho(a, null, lider, { x: 1, y: 1 }, membros);
    expect(volta.tamanhos).toBeUndefined();
    expect(volta.blocos?.rotulo).toEqual({ dx: 0, dy: 0 });
  });

  it("excluir e mostrar de novo: o grupo sai e volta junto, e a lista mostra só o de fora", () => {
    const fora = comOcultos(null, ["img:a", "rotulo", "valor"], true);
    expect(fora.ocultos).toEqual(["img:a", "rotulo", "valor"]);
    expect(ocultosDeTopo(fora.ocultos!, { "img:a": ["rotulo", "valor"] })).toEqual(["img:a"]);
    expect(comOcultos(fora, ["img:a", "rotulo", "valor"], false).ocultos).toBeUndefined();
  });
});

describe("ajuste à mão: a regra do cartão num desenho em camadas comum (sem slide como imagem)", () => {
  // desenho em HTML de qualquer IA de texto: um cartão (grafismo) com dois textos dentro e o título fora
  const html =
    '<div data-slide="" style="position:relative;width:1080px;height:1350px">' +
    '<div data-bloco="titulo" style="position:absolute;left:80px;top:80px;width:920px;height:160px">T</div>' +
    '<div style="position:absolute;left:80px;top:400px;width:920px;height:600px;background:#5b2a86;border-radius:24px"></div>' +
    '<div data-bloco="rotulo" style="position:absolute;left:140px;top:460px;width:400px;height:60px">R</div>' +
    '<div data-bloco="valor" style="position:absolute;left:600px;top:460px;width:340px;height:60px">V</div>' +
    "</div>";

  /** A caixa em % do slide pelo estilo (o happy-dom não mede layout). */
  const caixa = (el: HTMLElement): Caixa => {
    const n = (p: string) => parseFloat(el.style.getPropertyValue(p));
    return {
      l: (n("left") / 1080) * 100,
      t: (n("top") / 1350) * 100,
      w: (n("width") / 1080) * 100,
      h: (n("height") / 1350) * 100,
    };
  };

  it("o cartão leva os textos de dentro no mover, e o CSS do ajuste desloca os três", () => {
    const host = document.createElement("div");
    host.innerHTML = html;
    const raiz = host.firstElementChild as HTMLElement;
    // o nome que marcarGrafismos dá na tela (o happy-dom não mede o tamanho para marcar)
    raiz.children[1].setAttribute("data-grafismo", "0");
    const cartao = raiz.querySelector<HTMLElement>("[data-grafismo]");
    expect(cartao).not.toBeNull();
    const idCartao = `g:${cartao!.getAttribute("data-grafismo")}`;
    const alvos: CaixaDoAlvo[] = [
      { id: idCartao, caixa: caixa(cartao!), texto: false },
      ...[...raiz.querySelectorAll<HTMLElement>("[data-bloco]")].map((el) => ({
        id: el.getAttribute("data-bloco")!,
        caixa: caixa(el),
        texto: true,
      })),
    ];
    const grupo = quemVaiJunto(idCartao, alvos);
    expect(grupo.sort()).toEqual(["rotulo", "valor"]);
    const ajuste = comGrupoDeslocado(null, [idCartao, ...grupo], 10, -5);
    const css = cssDoAjuste(ajuste, {
      tipo: "camadas",
      escopo: "s1",
      base: { w: 1080, h: 1350 },
      fundoDe: null,
    });
    expect(css).toContain('[data-bloco="rotulo"]{translate:108px -67.5px!important}');
    expect(css).toContain('[data-bloco="valor"]{translate:108px -67.5px!important}');
    expect(css).toContain(
      `[data-grafismo="${idCartao.slice(2)}"]{translate:108px -67.5px!important}`,
    );
    expect(css).not.toContain('[data-bloco="titulo"]');
  });
});

describe("ajuste à mão: excluir e mostrar de novo o grupo (revisão do Lote 65)", () => {
  it("mostrar de novo traz só os que saíram junto naquele clique, não o texto excluído antes", () => {
    // a pessoa exclui o rótulo sozinho e depois o cartão (com o valor de dentro)
    const so = comOcultos(null, ["rotulo"], true);
    const comCartao = comExcluidosJuntos(so, "img:c", ["valor"]);
    expect(comCartao.ocultos).toEqual(["img:c", "rotulo", "valor"]);
    expect(comCartao.juntos).toEqual({ "img:c": ["valor"] });
    // a lista mostra o cartão e o rótulo (o valor volta com o cartão)
    expect(ocultosDeTopo(comCartao.ocultos!, comCartao.juntos!)).toEqual(["img:c", "rotulo"]);
    const volta = comMostradoDeNovo(comCartao, "img:c");
    expect(volta.ocultos).toEqual(["rotulo"]);
    expect(volta.juntos).toBeUndefined();
  });

  it("sem `juntos` (ajuste salvo antes), cada excluído aparece na lista e volta sozinho", () => {
    const antigo = { ocultos: ["img:c", "valor"] };
    expect(ocultosDeTopo(antigo.ocultos, {})).toEqual(["img:c", "valor"]);
    expect(comMostradoDeNovo(antigo, "img:c").ocultos).toEqual(["valor"]);
  });

  it("o aviso diz quantos saíram junto", () => {
    expect(nomeDoExcluido("Imagem 1", 5, 0)).toBe("Imagem 1 e 5 textos de dentro");
    expect(nomeDoExcluido("Imagem 1", 1, 0)).toBe("Imagem 1 e 1 texto de dentro");
    expect(nomeDoExcluido("Imagem 1", 2, 1)).toBe("Imagem 1, 2 textos e 1 elemento de dentro");
    expect(nomeDoExcluido("Imagem 1", 0, 2)).toBe("Imagem 1 e 2 elementos de dentro");
    expect(nomeDoExcluido("Imagem 1", 0, 0)).toBe("Imagem 1");
  });
});
