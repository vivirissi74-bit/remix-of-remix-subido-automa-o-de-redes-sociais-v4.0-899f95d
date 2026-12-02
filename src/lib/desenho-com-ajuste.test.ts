// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";

import { ajusteVaiAoDesenho, desenhoComAjuste } from "./desenho-com-ajuste";

// o slide 2 da peça e41714dc do TESTE 2: o desenho guardado e a prévia montada dele,
// com o texto preenchido, a escala da tela, a letra que o encaixe reduziu e o CSS do
// ajuste à mão
const GUARDADO =
  '<div data-slide style="position:relative;width:1080px;height:1350px;background:#016243">' +
  '<div style="position:absolute;left:824px;top:60px;width:190px;height:270px;border:4px solid #fff"><img data-img="foto" style="width:100%;height:100%;object-fit:cover"></div>' +
  '<img data-img="foto" style="position:absolute;left:315px;top:80px;width:180px;height:250px">' +
  '<svg viewBox="0 0 10 10" style="position:absolute;left:10px;top:10px;width:40px;height:40px"><path d="M0 0 L10 10"></path></svg>' +
  '<div data-bloco="b5" style="position:absolute;left:290px;top:427px;font-size:100px"></div>' +
  '<div data-bloco="b6" style="position:absolute;left:120px;top:720px"></div></div>';

function montar(css: string) {
  document.body.innerHTML = `<style>${css}</style>
  <div data-aj="x"><div data-camadas-pronto="1">
    <div data-slide style="position:relative;width:1080px;height:1350px;background:#016243;transform:scale(0.5);transform-origin:top left">
      <div data-img-caixa="foto" style="position:absolute;left:824px;top:60px;width:190px;height:270px;border:4px solid #fff">
        <img data-img="foto" data-img-quadro="foto" src="https://exemplo/foto.jpg" style="width:100%;height:100%;object-fit:cover">
      </div>
      <img data-img="foto" data-img-caixa="foto-2" src="https://exemplo/foto.jpg" style="position:absolute;left:315px;top:80px;width:180px;height:250px">
      <svg data-grafismo="0" viewBox="0 0 10 10" style="position:absolute;left:10px;top:10px;width:40px;height:40px"><path d="M0 0 L10 10"></path></svg>
      <div data-bloco="b5" style="position:absolute;left:290px;top:427px;font-size:61px;color:#000;z-index:9">COM <span>ACIDEZ</span></div>
      <div data-bloco="b6" style="position:absolute;left:120px;top:720px">Peça à equipe</div>
    </div>
  </div></div>`;
  return document.querySelector<HTMLElement>("[data-slide]")!;
}

const TAM = { largura: 1080, altura: 1350 };

describe("desenhoComAjuste", () => {
  it("aspas sem largura e altura, só movidas: o lugar vai em left/top (TESTE 2, 70ede3c4 slide 4)", () => {
    const G =
      '<div data-slide style="position:relative;width:1080px;height:1350px">' +
      '<div style="position:absolute;left:87px;top:294px;font-size:86px">“</div>' +
      '<div data-bloco="b5" style="position:absolute;left:290px;top:427px"></div></div>';
    document.body.innerHTML = `<style>[data-aj] [data-grafismo="0"]{translate:44px 338px!important}</style>
      <div data-aj><div data-camadas-pronto>
        <div data-slide style="position:relative;width:1080px;height:1350px">
          <div data-grafismo="0" style="position:absolute;left:87px;top:294px;font-size:86px">“</div>
          <div data-bloco="b5" style="position:absolute;left:290px;top:427px">Título</div>
        </div></div></div>`;
    const raiz = document.querySelector<HTMLElement>("[data-slide]")!;
    const html = desenhoComAjuste(raiz, G, { blocos: { "g:0": { dx: 4, dy: 25 } } }, TAM)!;
    expect(html).toMatch(/left: 131px; top: 632px; font-size: 86px/);
    expect(html).not.toMatch(/translate/);
  });

  it("linha esticada por left e right, só movida, vai pelo translate (o right fica)", () => {
    const G =
      '<div data-slide style="position:relative;width:1080px;height:1350px">' +
      '<div style="position:absolute;left:80px;right:80px;top:600px;height:4px;background:#fff"></div>' +
      '<div data-bloco="b5" style="position:absolute;left:290px;top:427px"></div></div>';
    document.body.innerHTML = `<style>[data-aj] [data-grafismo="0"]{translate:30px -20px!important}</style>
      <div data-aj><div data-camadas-pronto>
        <div data-slide style="position:relative;width:1080px;height:1350px">
          <div data-grafismo="0" style="position:absolute;left:80px;right:80px;top:600px;height:4px;background:#fff"></div>
          <div data-bloco="b5" style="position:absolute;left:290px;top:427px">Título</div>
        </div></div></div>`;
    const raiz = document.querySelector<HTMLElement>("[data-slide]")!;
    const html = desenhoComAjuste(raiz, G, { blocos: { "g:0": { dx: 3, dy: -1 } } }, TAM)!;
    expect(html).toMatch(/right:\s*80px/);
    expect(html).toMatch(/translate: 30px -20px/);
  });

  it("parte do guardado e escreve só o ajuste de imagens e grafismos", () => {
    const raiz = montar(`
      [data-aj="x"] [data-img-caixa="foto"]{translate:120px -40px!important}
      [data-aj="x"] [data-img-caixa="foto-2"]{visibility:hidden!important}
      [data-aj="x"] [data-grafismo="0"]{scale:2 2!important}
      [data-aj="x"] [data-bloco="b5"]{translate:0px 30px!important}
    `);
    const ajuste = {
      blocos: { "img:foto": { dx: 11, dy: -3 }, b5: { dx: 0, dy: 2 } },
      tamanhos: { "g:0": { x: 2, y: 2 } },
      ocultos: ["img:foto-2", "b6"],
    };
    const html = desenhoComAjuste(raiz, GUARDADO, ajuste, TAM)!;
    expect(html).toBeTruthy();
    // a foto movida leva o lugar novo como left/top de verdade, no cartão dela (824+120, 60-40)
    expect(html).toMatch(
      /left: 944px; top: 20px; width: 190px; height: 270px; border: 4px solid #fff/,
    );
    expect(html).not.toMatch(/translate/);
    // a foto excluída à mão saiu; a outra ficou
    expect(html.match(/data-img="foto"/g)?.length).toBe(1);
    expect(html).not.toContain("left:315px");
    // o grafismo aumentado cresce do centro: 40px vira 80px e o canto anda 20px para trás
    expect(html).toMatch(/<svg[^>]*left: -10px; top: -10px; width: 80px; height: 80px/);
    expect(html).not.toMatch(/scale:/);
    // o texto: nem o ajuste (fica no ajuste à mão), nem o que a tela calculou (encaixe, cor, camada)
    expect(html).toMatch(
      /data-bloco="b5" style="position:absolute;left:290px;top:427px;font-size:100px"/,
    );
    expect(html).not.toMatch(/61px|#000|z-index:9|ACIDEZ|Peça à equipe/);
    expect(html).toMatch(/data-bloco="b6" style="position:absolute;left:120px;top:720px"/);
    // nada da tela
    expect(html).not.toMatch(/src=|data-img-caixa|data-img-quadro|data-grafismo|scale\(0\.5\)/);
  });

  it("sem ajuste de imagem ou grafismo, não manda nada (o texto fica no ajuste à mão)", () => {
    const raiz = montar("");
    expect(ajusteVaiAoDesenho({ blocos: { b5: { dx: 1, dy: 1 } }, ocultos: ["b6"] })).toBe(false);
    expect(desenhoComAjuste(raiz, GUARDADO, { blocos: { b5: { dx: 1, dy: 1 } } }, TAM)).toBeNull();
    expect(desenhoComAjuste(raiz, GUARDADO, null, TAM)).toBeNull();
  });

  it("prévia que não bate com o guardado não manda nada", () => {
    const raiz = montar("");
    const outro = GUARDADO.replace("<svg", "<div></div><svg");
    expect(desenhoComAjuste(raiz, outro, { ocultos: ["img:foto-2"] }, TAM)).toBeNull();
  });
});
