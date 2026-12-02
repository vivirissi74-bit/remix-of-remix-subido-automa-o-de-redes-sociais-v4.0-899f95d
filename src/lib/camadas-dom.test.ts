// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  IMAGEM_VAZIA,
  ajustarEncaixe,
  caberNaCaixa,
  desenhoDaArte,
  enderecoChegando,
  esperarFontesDoDesenho,
  garantirContraste,
  preencherCamadas,
  sanearCamadas,
} from "./camadas";

const BOM = `<div data-slide style="position:relative;width:1080px;height:1350px;background:#0a1f2b">
  <img data-img="foto" style="position:absolute;inset:0;width:100%">
  <div data-bloco="b2" data-destaque="#0195fc" style="color:#fff"></div>
  <svg viewBox="0 0 10 10" width="10" height="10"><defs><linearGradient id="g1"><stop offset="0" stop-color="#fff"/></linearGradient></defs><rect width="10" height="10" fill="url(#g1)"/></svg>
</div>`;

describe("sanearCamadas", () => {
  it("guarda os lugares de texto e imagem (data-bloco, data-img, data-destaque)", () => {
    const out = sanearCamadas(BOM);
    expect(out).toContain('data-bloco="b2"');
    expect(out).toContain('data-img="foto"');
    expect(out).toContain('data-destaque="#0195fc"');
    expect(out).toContain('fill="url(#g1)"');
  });
  // Tags perigosas (script, style, form, a, image, foreignObject, use, animate)
  // foram conferidas num Chromium de verdade em 15/11/2026, com a mesma
  // configuração: todas saem. O happy-dom não reproduz o parser do navegador
  // nessa parte; aqui fica o que é dos atributos.
  it("tira src, onerror, srcset, class e url() de fora", () => {
    const out = sanearCamadas(
      `<div data-slide><img data-img="foto" src="https://e.x/a.png" onerror="alert(1)" srcset="a 1x">` +
        `<div data-bloco="b2" class="x" style="background:url(https://e.x)"></div></div>`,
    );
    expect(out).not.toMatch(/onerror|srcset|src=|class=|url\(/i);
    expect(out).toContain('data-bloco="b2"');
    expect(out).toContain('data-img="foto"');
  });
  // <a>, <style> e <script> com data-atras: conferidos no Chromium (o happy-dom deixa o <a>)
  it('data-atras fica só com o valor "1" e sai junto com a tag fora da lista', () => {
    const out = sanearCamadas(
      `<div data-slide><div data-bloco="b1" data-atras="1"></div>` +
        `<div data-bloco="b2" data-atras="x"></div><div data-bloco="b3" data-atras=""></div>` +
        `<section data-atras="1">s</section></div>`,
    );
    expect(out).toContain('data-bloco="b1" data-atras="1"');
    expect(out.match(/data-atras/g)).toHaveLength(1);
    expect(out).not.toContain("<section");
  });
});

// O happy-dom não mede layout: as caixas de cada texto e imagem vêm daqui, com a
// largura da linha proporcional à letra (como no navegador).
interface Medida {
  x: number;
  y: number;
  /** largura da linha em letras: largura = fator × tamanho da letra */
  fator: number;
}
function slideMedido(
  html: string,
  medidas: Record<string, Medida>,
  imagens: Record<string, DOMRect>,
) {
  const host = document.createElement("div");
  host.innerHTML = sanearCamadas(html);
  document.body.appendChild(host);
  const raiz = host.firstElementChild as HTMLElement;
  const caixa = (left: number, top: number, width: number, height: number) =>
    ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
    }) as DOMRect;
  raiz.getBoundingClientRect = () => caixa(0, 0, 1080, 1350);
  for (const [id, r] of Object.entries(imagens)) {
    const img = raiz.querySelector<HTMLElement>(`img[data-img="${id}"]`);
    if (img) img.getBoundingClientRect = () => r;
  }
  vi.spyOn(document, "createRange").mockImplementation(() => {
    let alvo: HTMLElement | null = null;
    return {
      selectNodeContents: (el: HTMLElement) => (alvo = el),
      getClientRects: () => {
        const m = alvo && medidas[alvo.getAttribute("data-bloco") ?? ""];
        if (!alvo || !m) return [];
        const fs = parseFloat(alvo.style.fontSize);
        return [caixa(m.x, m.y, m.fator * fs, 1.15 * fs)];
      },
    } as unknown as Range;
  });
  return { raiz, caixa };
}

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("ajustarEncaixe · texto que sai do slide", () => {
  // capa do teste de 15/11/2026: "WhatsApp" de 220px em left:240px saía pela direita
  const CAPA = `<div data-slide style="position:relative;width:1080px;height:1350px">
    <div data-bloco="t" style="position:absolute;left:240px;top:100px;font-size:220px"></div>
    <div data-bloco="p" style="position:absolute;left:80px;top:1100px;font-size:30px"></div>
  </div>`;

  it("diminui o título até caber, mesmo sem o número de problemas cair no caminho", () => {
    const { raiz } = slideMedido(
      CAPA,
      { t: { x: 240, y: 100, fator: 4.613 }, p: { x: 80, y: 1100, fator: 10 } },
      {},
    );
    preencherCamadas(raiz, { t: "WhatsApp", p: "texto pequeno" }, {});
    const r = ajustarEncaixe(raiz);
    const t = raiz.querySelector<HTMLElement>('[data-bloco="t"]')!;
    const fs = parseFloat(t.style.fontSize);
    expect(r.problemas).toEqual([]);
    // antes parava no 3º passo (o título ainda saía); agora vai até a borda direita caber
    expect(r.passos).toBeGreaterThan(3);
    expect(240 + 4.613 * fs).toBeLessThanOrEqual(1072);
    expect(fs).toBeGreaterThanOrEqual(0.6 * 220);
  });

  it("no piso, o título que ainda sai fica como está (sem quebra nova)", () => {
    const { raiz } = slideMedido(
      CAPA,
      { t: { x: 240, y: 100, fator: 9 }, p: { x: 80, y: 1100, fator: 10 } },
      {},
    );
    preencherCamadas(raiz, { t: "WhatsApp", p: "texto pequeno" }, {});
    const r = ajustarEncaixe(raiz);
    const t = raiz.querySelector<HTMLElement>('[data-bloco="t"]')!;
    expect(parseFloat(t.style.fontSize)).toBeGreaterThanOrEqual(0.6 * 220);
    expect(parseFloat(t.style.fontSize)).toBeLessThan(0.64 * 220);
    expect(r.passos).toBe(12);
    expect(r.problemas).toEqual(["fora:t"]);
    expect(t.style.overflowWrap).toBe("normal");
  });

  it("só borda ou largura: diminui só o texto citado; o resto do slide não muda", () => {
    const { raiz } = slideMedido(
      CAPA,
      { t: { x: 240, y: 100, fator: 4.613 }, p: { x: 80, y: 1100, fator: 10 } },
      {},
    );
    preencherCamadas(raiz, { t: "WhatsApp", p: "texto pequeno" }, {});
    const r = ajustarEncaixe(raiz);
    expect(r.passos).toBe(5);
    expect(
      parseFloat(raiz.querySelector<HTMLElement>('[data-bloco="t"]')!.style.fontSize),
    ).toBeCloseTo(220 * 0.96 ** 5);
    expect(raiz.querySelector<HTMLElement>('[data-bloco="p"]')!.style.fontSize).toBe("30px");
  });

  it("texto sobre texto: todos os textos diminuem, como antes", () => {
    const { raiz } = slideMedido(
      `<div data-slide style="position:relative;width:1080px;height:1350px">
        <div data-bloco="p" style="position:absolute;font-size:36px"></div>
        <div data-bloco="q" style="position:absolute;font-size:36px"></div>
        <div data-bloco="r" style="position:absolute;font-size:50px"></div>
      </div>`,
      // p termina em 420 e q começa em 400: dois passos e deixam de se cruzar
      {
        p: { x: 60, y: 600, fator: 10 },
        q: { x: 400, y: 600, fator: 5 },
        r: { x: 60, y: 100, fator: 8 },
      },
      {},
    );
    preencherCamadas(raiz, { p: "um texto", q: "outro", r: "título" }, {});
    const r = ajustarEncaixe(raiz);
    expect(r.passos).toBe(2);
    expect(r.problemas).toEqual([]);
    expect(
      parseFloat(raiz.querySelector<HTMLElement>('[data-bloco="r"]')!.style.fontSize),
    ).toBeCloseTo(50 * 0.96 ** 2);
  });

  it("passos sem avanço no fim são desfeitos: o topo que sangra não custa letra", () => {
    // o topo fica em -25 qualquer que seja a letra: depois que a direita cabe (5º passo),
    // os 3 passos seguintes não melhoram nada e voltam
    const { raiz } = slideMedido(
      CAPA,
      { t: { x: 240, y: -25, fator: 4.613 }, p: { x: 80, y: 1100, fator: 10 } },
      {},
    );
    preencherCamadas(raiz, { t: "WhatsApp", p: "texto pequeno" }, {});
    const r = ajustarEncaixe(raiz);
    expect(r.passos).toBe(5);
    expect(r.problemas).toEqual(["fora:t"]);
    expect(
      parseFloat(raiz.querySelector<HTMLElement>('[data-bloco="t"]')!.style.fontSize),
    ).toBeCloseTo(220 * 0.96 ** 5);
    expect(raiz.querySelector<HTMLElement>('[data-bloco="p"]')!.style.fontSize).toBe("30px");
  });

  it("modo de todos: sobreposição que a letra não resolve volta ao tamanho do desenho", () => {
    const { raiz } = slideMedido(
      `<div data-slide style="position:relative;width:1080px;height:1350px">
        <div data-bloco="p" style="position:absolute;font-size:36px"></div>
        <div data-bloco="q" style="position:absolute;font-size:36px"></div>
      </div>`,
      { p: { x: 60, y: 600, fator: 10 }, q: { x: 60, y: 600, fator: 10 } },
      {},
    );
    preencherCamadas(raiz, { p: "um texto", q: "outro texto" }, {});
    // trecho com tamanho próprio dentro do texto: volta junto
    const span = document.createElement("span");
    span.style.fontSize = "40px";
    span.textContent = "!";
    raiz.querySelector('[data-bloco="p"]')!.appendChild(span);
    const r = ajustarEncaixe(raiz);
    expect(r.passos).toBe(0);
    expect(r.problemas).toEqual(["sobre:p:q"]);
    expect(raiz.querySelector<HTMLElement>('[data-bloco="p"]')!.style.fontSize).toBe("36px");
    expect(raiz.querySelector<HTMLElement>('[data-bloco="q"]')!.style.fontSize).toBe("36px");
    expect(span.style.fontSize).toBe("40px");
  });
});

describe("ajustarEncaixe · imagem não cobre texto", () => {
  const FOTO = {
    left: 320,
    top: 400,
    width: 760,
    height: 950,
    right: 1080,
    bottom: 1350,
  } as DOMRect;
  const CAPA = (
    atras = "",
  ) => `<div data-slide style="position:relative;width:1080px;height:1350px">
    <div data-bloco="t" ${atras} style="position:absolute;left:60px;top:500px;font-size:100px;z-index:1"></div>
    <img data-img="foto" style="position:absolute;right:0;bottom:0;width:760px;height:950px;z-index:2">
    <div data-bloco="p" style="position:absolute;left:60px;top:1200px;font-size:30px;z-index:3"></div>
    <div data-bloco="q" style="position:absolute;left:60px;top:100px;font-size:30px;z-index:1"></div>
  </div>`;
  const medidas = {
    t: { x: 60, y: 500, fator: 5 },
    p: { x: 60, y: 1200, fator: 12 },
    q: { x: 60, y: 100, fator: 8 },
  };
  const textos = { t: "Título", p: "texto pequeno", q: "fora da foto" };

  it("o texto que cruza a foto passa para a frente dela; o que não cruza fica como estava", () => {
    const { raiz } = slideMedido(CAPA(), medidas, { foto: FOTO });
    preencherCamadas(raiz, textos, { foto: "https://x/f.jpg" });
    const bloco = (id: string) => raiz.querySelector<HTMLElement>(`[data-bloco="${id}"]`)!;
    const qAntes = bloco("q").getAttribute("style");
    ajustarEncaixe(raiz);
    expect(bloco("t").style.zIndex).toBe("5");
    expect(bloco("t").style.position).toBe("absolute");
    expect(bloco("t").style.left).toBe("60px");
    expect(bloco("p").style.zIndex).toBe("3");
    expect(bloco("q").getAttribute("style")).toBe(qAntes);
  });

  it('texto marcado com data-atras="1" continua atrás da foto', () => {
    const { raiz } = slideMedido(CAPA('data-atras="1"'), medidas, { foto: FOTO });
    preencherCamadas(raiz, textos, { foto: "https://x/f.jpg" });
    const bloco = (id: string) => raiz.querySelector<HTMLElement>(`[data-bloco="${id}"]`)!;
    ajustarEncaixe(raiz);
    expect(bloco("t").style.zIndex).toBe("1");
    expect(bloco("p").style.zIndex).toBe("3");
  });

  it("texto dentro de um grupo atrás da foto: o grupo sobe também", () => {
    const { raiz } = slideMedido(
      `<div data-slide style="position:relative;width:1080px;height:1350px">
        <img data-img="foto" style="position:absolute;right:0;bottom:0;width:760px;height:950px;z-index:2">
        <div style="position:absolute;left:0;top:0;width:1080px;height:1350px;z-index:1">
          <p data-bloco="t" style="margin:0;font-size:100px"></p>
        </div>
      </div>`,
      { t: { x: 60, y: 500, fator: 5 } },
      { foto: FOTO },
    );
    preencherCamadas(raiz, { t: "Título" }, { foto: "https://x/f.jpg" });
    ajustarEncaixe(raiz);
    const t = raiz.querySelector<HTMLElement>('[data-bloco="t"]')!;
    expect((t.parentElement as HTMLElement).style.zIndex).toBe("3");
    expect(t.style.position).toBe("relative");
    expect(t.style.zIndex).toBe("5");
  });

  it("o fundo não conta: texto sobre o fundo fica como estava", () => {
    const { raiz } = slideMedido(
      `<div data-slide style="position:relative;width:1080px;height:1350px">
        <img data-img="fundo" style="position:absolute;inset:0;width:1080px;height:1350px;z-index:2">
        <div data-bloco="t" style="position:absolute;left:60px;top:500px;font-size:100px;z-index:1"></div>
      </div>`,
      { t: { x: 60, y: 500, fator: 5 } },
      {
        fundo: { left: 0, top: 0, width: 1080, height: 1350, right: 1080, bottom: 1350 } as DOMRect,
      },
    );
    preencherCamadas(raiz, { t: "Título" }, { fundo: "https://x/f.jpg" });
    ajustarEncaixe(raiz);
    expect(raiz.querySelector<HTMLElement>('[data-bloco="t"]')!.style.zIndex).toBe("1");
  });
});

describe("garantirContraste · texto marcado para ficar atrás", () => {
  it("troca a cor do texto que não se lê, mas não a do marcado com data-atras", async () => {
    const { raiz } = slideMedido(
      `<div data-slide style="position:relative;width:1080px;height:1350px;background:#111">
        <div data-bloco="t" data-atras="1" style="position:absolute;left:60px;top:200px;font-size:100px;color:rgb(20, 20, 20)"></div>
        <div data-bloco="p" style="position:absolute;left:60px;top:900px;font-size:40px;color:rgb(20, 20, 20)"></div>
      </div>`,
      { t: { x: 60, y: 200, fator: 5 }, p: { x: 60, y: 900, fator: 10 } },
      {},
    );
    preencherCamadas(raiz, { t: "Título", p: "texto" }, {});
    // o "desenho" do slide sem os textos: tudo quase preto
    const desenhar = async (_no: HTMLElement, w: number, h: number) =>
      ({
        width: w,
        height: h,
        getContext: () => ({
          getImageData: () => ({
            data: new Uint8ClampedArray(w * h * 4).map((_, i) => (i % 4 === 3 ? 255 : 15)),
          }),
        }),
      }) as unknown as HTMLCanvasElement;
    const trocados = await garantirContraste(raiz, desenhar);
    expect(trocados).toEqual(["p"]);
    expect(raiz.querySelector<HTMLElement>('[data-bloco="t"]')!.style.color).toBe(
      "rgb(20, 20, 20)",
    );
  });
});

describe("enderecoChegando", () => {
  it("espera o endereço que ainda não chegou; o que chegou ou falhou não segura", () => {
    expect(enderecoChegando([{ data: undefined, isError: false }])).toBe(true);
    expect(enderecoChegando([{ data: "https://x/fundo.png", isError: false }])).toBe(false);
    expect(enderecoChegando([{ data: undefined, isError: true }])).toBe(false);
  });
  it("lugar sem arquivo para assinar (null) não é esperado", () => {
    expect(enderecoChegando([null])).toBe(false);
    expect(enderecoChegando([])).toBe(false);
    expect(enderecoChegando([null, { data: undefined, isError: false }])).toBe(true);
  });
});

describe("preencherCamadas", () => {
  it("põe o texto escapado e com destaque, a imagem e separa os ids de SVG por slide", () => {
    const host = document.createElement("div");
    host.innerHTML = sanearCamadas(BOM);
    const raiz = host.firstElementChild as HTMLElement;
    preencherCamadas(
      raiz,
      { b2: "Use **IA** para [[criar]] <b>" },
      { foto: "https://x/foto.jpg" },
      "c3",
    );
    const bloco = raiz.querySelector('[data-bloco="b2"]') as HTMLElement;
    expect(bloco.innerHTML).toBe(
      'Use <b>IA</b> para <span style="color:#0195fc">criar</span> &lt;b&gt;',
    );
    const img = raiz.querySelector("img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://x/foto.jpg");
    expect(img.alt).toBe("");
    expect(raiz.querySelector("linearGradient, lineargradient")?.id).toBe("c3-g1");
    expect(raiz.querySelector("rect")?.getAttribute("fill")).toBe("url(#c3-g1)");
  });
  // TESTE 1, 18/11/2026: o <img> do fundo sem src fez o html-to-image baixar o HTML da
  // página e a arte do slide falhar ao publicar ("falha no embed de fontes")
  it("imagem sem arquivo fica escondida, com a imagem vazia no src (nunca sem src)", () => {
    const host = document.createElement("div");
    host.innerHTML = sanearCamadas(BOM);
    const raiz = host.firstElementChild as HTMLElement;
    preencherCamadas(raiz, { b2: "x" }, { foto: null });
    const img = raiz.querySelector("img") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe(IMAGEM_VAZIA);
    expect(IMAGEM_VAZIA).toMatch(/^data:image\//);
    expect(img.style.visibility).toBe("hidden");
  });
  it("lugar de imagem que o pedido nem cita (a arte de fundo que não chegou) também leva a imagem vazia", () => {
    const host = document.createElement("div");
    host.innerHTML = sanearCamadas(
      `<div data-slide style="position:relative;width:1080px;height:1350px"><img data-img="fundo" style="position:absolute;inset:0"><img data-img="foto"></div>`,
    );
    const raiz = host.firstElementChild as HTMLElement;
    preencherCamadas(raiz, {}, { foto: "https://x/foto.jpg" });
    const [fundo, foto] = raiz.querySelectorAll("img");
    expect(fundo.getAttribute("src")).toBe(IMAGEM_VAZIA);
    expect(fundo.style.visibility).toBe("hidden");
    expect(foto.getAttribute("src")).toBe("https://x/foto.jpg");
    expect(raiz.querySelectorAll("img:not([src])")).toHaveLength(0);
  });
  it("o texto do lugar nunca quebra palavra no meio, mesmo que o desenho peça", () => {
    const host = document.createElement("div");
    host.innerHTML = sanearCamadas(BOM);
    const raiz = host.firstElementChild as HTMLElement;
    const bloco = raiz.querySelector('[data-bloco="b2"]') as HTMLElement;
    bloco.style.overflowWrap = "anywhere";
    bloco.style.wordBreak = "break-all";
    preencherCamadas(raiz, { b2: "compatibilidade/retirada" }, {});
    expect(bloco.style.overflowWrap).toBe("normal");
    expect(bloco.style.wordBreak).toBe("normal");
  });
});

// ── O desenho da arte sem os textos: o encaixe é o mesmo na prévia e no export (Lote 61) ──

describe("desenho da arte: caberNaCaixa, desenhoDaArte e esperarFontesDoDesenho", () => {
  const slideDaArte = {
    blocks: {
      b1: "Título curto",
      b2: "Resposta na hora em três canais traz clientes novos para a sua empresa todo dia.",
    },
    reference: {
      plan: {
        papel: "capa" as const,
        fundo: "#101010",
        blocos: [
          {
            id: "b1",
            papel: "manchete" as const,
            x: 8,
            y: 10,
            l: 84,
            a: 12,
            tamanho: 9,
            peso: 800,
          },
          { id: "b2", papel: "texto" as const, x: 8, y: 30, l: 60, a: 8, tamanho: 6, peso: 600 },
        ],
      },
      fontes: { titulo: "Inter", texto: "Inter" },
      usar_marca: false,
    },
  };

  // layout de mentira (o happy-dom não mede): linhas pela largura média da letra, em px do
  // layout. Como no navegador, scrollHeight e clientHeight não mudam com a escala da tela.
  const medidas = () => {
    const num = (v: string) => parseFloat(v) || 0;
    const linhas = (el: HTMLElement) => {
      const fs = num(el.style.fontSize);
      const largura = num(el.style.width);
      const letras = el.textContent?.length ?? 0;
      return largura ? Math.max(1, Math.ceil((letras * 0.6 * fs) / largura)) : 0;
    };
    const props: Record<string, (el: HTMLElement) => number> = {
      scrollHeight: (el) =>
        Math.ceil(linhas(el) * num(el.style.fontSize) * num(el.style.lineHeight)),
      clientHeight: (el) => num(el.style.height),
      scrollWidth: (el) => num(el.style.width),
      clientWidth: (el) => num(el.style.width),
    };
    const antes = Object.fromEntries(
      Object.keys(props).map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)]),
    );
    for (const [k, f] of Object.entries(props)) {
      Object.defineProperty(HTMLElement.prototype, k, {
        configurable: true,
        get(this: HTMLElement) {
          return f(this);
        },
      });
    }
    return () => {
      for (const [k, d] of Object.entries(antes)) {
        if (d) Object.defineProperty(HTMLElement.prototype, k, d);
        else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
      }
    };
  };

  const montar = async (escalaDoConteiner: number) => {
    const { camadasDaArte } = await import("../../supabase/functions/_shared/slide-arte");
    const c = camadasDaArte(slideDaArte as never, { gerado_em: "agora" });
    const conteiner = document.createElement("div");
    conteiner.style.transform = `scale(${escalaDoConteiner})`;
    conteiner.innerHTML = sanearCamadas(c.html);
    document.body.appendChild(conteiner);
    const raiz = conteiner.firstElementChild as HTMLElement;
    raiz.style.transform = `scale(${(540 * escalaDoConteiner) / 1080})`;
    preencherCamadas(raiz, slideDaArte.blocks, {});
    return { raiz, conteiner };
  };

  it("a mesma letra e o texto dentro da caixa em qualquer largura de contêiner (prévia, export, miniatura)", async () => {
    const desfazer = medidas();
    try {
      const tamanhos: string[][] = [];
      for (const escala of [1, 0.74, 0.37]) {
        const { raiz, conteiner } = await montar(escala);
        expect(desenhoDaArte(raiz)).toBe(true);
        caberNaCaixa(raiz);
        const lugares = [...raiz.querySelectorAll<HTMLElement>("[data-bloco]")];
        for (const el of lugares) expect(el.scrollHeight).toBeLessThanOrEqual(el.clientHeight + 1);
        tamanhos.push(lugares.map((el) => el.style.fontSize));
        conteiner.remove();
      }
      expect(tamanhos[1]).toEqual(tamanhos[0]);
      expect(tamanhos[2]).toEqual(tamanhos[0]);
    } finally {
      desfazer();
    }
  });

  it("textos irmãos (data-grupo) terminam com a mesma letra, a menor que cabe em todos", () => {
    const desfazer = medidas();
    try {
      const raiz = document.createElement("div");
      const lugar = (id: string, grupo: string, largura: number) =>
        `<div data-bloco="${id}" data-caixa="1" data-grupo="${grupo}" style="width:${largura}px;height:40px;font-size:30px;line-height:1.2"></div>`;
      raiz.innerHTML = lugar("a", "g1", 600) + lugar("b", "g1", 200) + lugar("c", "g2", 600);
      document.body.appendChild(raiz);
      preencherCamadas(raiz, { a: "Curto", b: "Aprovações erradas", c: "Sozinho" }, {});
      caberNaCaixa(raiz);
      const letra = (id: string) =>
        raiz.querySelector<HTMLElement>(`[data-bloco="${id}"]`)!.style.fontSize;
      // b precisou diminuir; a, irmão dele, acompanha; c, de outro grupo, fica
      expect(parseFloat(letra("b"))).toBeLessThan(30);
      expect(letra("a")).toBe(letra("b"));
      expect(letra("c")).toBe("30px");
      raiz.remove();
    } finally {
      desfazer();
    }
  });

  it("desenho da IA (lugar sem data-caixa) não é o da arte", () => {
    const raiz = document.createElement("div");
    raiz.innerHTML = '<div data-bloco="b1"></div><div data-bloco="b2" data-caixa="1"></div>';
    expect(desenhoDaArte(raiz)).toBe(false);
    raiz.innerHTML = '<div data-bloco="b1"></div>';
    expect(desenhoDaArte(raiz)).toBe(false);
  });

  it("espera as faces que o desenho usa (peso e texto de cada lugar), com prazo", async () => {
    const { raiz, conteiner } = await montar(1);
    const pedidas: string[] = [];
    const antes = Object.getOwnPropertyDescriptor(document, "fonts");
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: {
        load: (fonte: string) => {
          pedidas.push(fonte);
          return new Promise(() => undefined); // nunca chega: o prazo segura
        },
        ready: Promise.resolve(),
      },
    });
    try {
      const inicio = Date.now();
      await esperarFontesDoDesenho(raiz, 50);
      expect(Date.now() - inicio).toBeLessThan(1000);
      expect(pedidas.some((f) => f.includes("600") && f.includes("Inter"))).toBe(true);
      expect(pedidas.some((f) => f.includes("800") && f.includes("Inter"))).toBe(true);
    } finally {
      if (antes) Object.defineProperty(document, "fonts", antes);
      else delete (document as unknown as Record<string, unknown>).fonts;
      conteiner.remove();
    }
  });
});
