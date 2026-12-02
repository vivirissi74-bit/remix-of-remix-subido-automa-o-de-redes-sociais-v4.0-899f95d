// O desenho do slide com o ajuste à mão dentro (24/11/2026).
//
// Decisão do Samuel ("MANTER"): o pedido no campo "O que mudar neste slide" parte do
// slide do jeito que a pessoa deixou à mão. O ajuste à mão é CSS aplicado na prévia
// (cssDoAjuste, src/lib/ajuste-manual.ts) e só a tela sabe qual elemento é qual.
//
// Parte do desenho GUARDADO (o HTML das camadas) e escreve nele só o que o ajuste
// fez, elemento por elemento, lendo da prévia o valor calculado de cada regra do
// ajuste: lugar (translate), tamanho (scale), camada (z-index), corte da foto e do
// fundo, e tira as imagens e os grafismos excluídos. O que a tela calcula sozinha
// (encaixe da letra, cor de contraste, a camada que sobe o texto) não vai: senão a
// letra encolheria e a cor ficaria presa a cada pedido (revisão de 24/11).
// Só imagens e grafismos vão: o nome deles segue a ordem do desenho e muda no redesenho.
// O ajuste dos textos (data-bloco, nome fixo) e o corte do fundo (preso ao arquivo da
// foto) continuam no ajuste à mão e valem sobre o desenho novo.
// O servidor confere o HTML (validarCamadas) antes de usar.

import type { AjusteManual } from "../../supabase/functions/_shared/ajuste-manual";

import { sanearCamadas } from "./camadas";

const CORTE = [
  "object-fit",
  "object-position",
  "transform-origin",
  "scale",
  "clip-path",
  "border-radius",
] as const;

const arred = (v: number) => Math.round(v * 100) / 100;

/** "12px -4px" ou "1.5" / "1.5 2" → [x, y]; vazio ou "none" → o padrão. */
function numeros(valor: string, padrao: number): [number, number] {
  const v = valor.trim();
  if (!v || v === "none") return [padrao, padrao];
  const n = v.split(/\s+/).map((p) => Number.parseFloat(p));
  const x = Number.isFinite(n[0]) ? n[0] : padrao;
  const y = Number.isFinite(n[1]) ? n[1] : x === padrao ? padrao : padrao === 1 ? x : padrao;
  return [x, y];
}

/** A caixa do elemento no estilo dele, em px (left, top, width, height); null sem as quatro em px. */
function caixaEmPx(
  el: HTMLElement,
): { left: number; top: number; width: number; height: number } | null {
  const px = (prop: string) => {
    const m = /^(-?[\d.]+)px$/.exec(el.style.getPropertyValue(prop).trim());
    return m ? Number(m[1]) : null;
  };
  const left = px("left");
  const top = px("top");
  const width = px("width");
  const height = px("height");
  return left === null || top === null || width === null || height === null
    ? null
    : { left, top, width, height };
}

/** left e top do estilo do elemento, em px; null sem os dois. */
function pontoEmPx(el: HTMLElement): { left: number; top: number } | null {
  const px = (prop: string) => {
    const m = /^(-?[\d.]+)px$/.exec(el.style.getPropertyValue(prop).trim());
    return m ? Number(m[1]) : null;
  };
  const left = px("left");
  const top = px("top");
  return left === null || top === null ? null : { left, top };
}

/** Os elementos do desenho fora dos lugares de texto (o texto da prévia não conta), na ordem. */
function elementos(raiz: Element): Element[] {
  return [raiz, ...raiz.querySelectorAll("*")].filter((el) => {
    const dono = el.parentElement?.closest("[data-bloco]");
    return el === raiz || !dono || !raiz.contains(dono);
  });
}

/** O ajuste tem algo que o desenho precisa levar (texto excluído não conta). */
export function ajusteVaiAoDesenho(ajuste: AjusteManual | null | undefined): boolean {
  if (!ajuste) return false;
  const deDesenho = (k: string) => k.startsWith("img:") || k.startsWith("g:");
  const algum = (m: Record<string, unknown> | undefined) => Object.keys(m ?? {}).some(deDesenho);
  return (
    algum(ajuste.blocos) ||
    algum(ajuste.tamanhos) ||
    algum(ajuste.ordem) ||
    algum(ajuste.enquadros) ||
    (ajuste.ocultos ?? []).some(deDesenho)
  );
}

/**
 * O HTML guardado do slide com o ajuste à mão dentro. `raiz` é o `[data-slide]` da
 * prévia (montado de `htmlGuardado`, com o ajuste aplicado); `largura`/`altura`, o
 * tamanho do desenho. null quando não há o que levar ou a prévia não bate com o guardado.
 */
export function desenhoComAjuste(
  raiz: HTMLElement,
  htmlGuardado: string,
  ajuste: AjusteManual | null | undefined,
  tamanho: { largura: number; altura: number },
): string | null {
  if (!ajusteVaiAoDesenho(ajuste) || typeof getComputedStyle !== "function") return null;
  const molde = document.createElement("template");
  molde.innerHTML = sanearCamadas(htmlGuardado);
  const copia = molde.content.firstElementChild;
  if (!copia) return null;
  const vivos = elementos(raiz);
  const guardados = elementos(copia);
  if (vivos.length !== guardados.length) return null;
  const par = new Map<Element, HTMLElement>(vivos.map((v, k) => [v, guardados[k] as HTMLElement]));
  const copiar = (vivo: Element | null, props: readonly string[]) => {
    const alvo = vivo ? par.get(vivo) : undefined;
    if (!vivo || !alvo) return;
    const cs = getComputedStyle(vivo);
    for (const prop of props) {
      const v = cs.getPropertyValue(prop).trim();
      if (v) alvo.style.setProperty(prop, v);
    }
  };
  const achar = (id: string): Element | null => {
    const g = /^g:(\d{1,3})$/.exec(id);
    if (g) return raiz.querySelector(`[data-grafismo="${g[1]}"]`);
    if (id.startsWith("img:"))
      return raiz.querySelector(`[data-img-caixa="${CSS.escape(id.slice(4))}"]`);
    return raiz.querySelector(`[data-bloco="${CSS.escape(id)}"]`);
  };
  const a = ajuste!;
  const deDesenho = (id: string) => id.startsWith("img:") || id.startsWith("g:");
  const ids = (m: Record<string, unknown> | undefined) => Object.keys(m ?? {}).filter(deDesenho);
  // lugar e tamanho viram left/top/width/height de verdade (o tamanho cresce do centro,
  // como na tela): um ajuste à mão depois parte deles. translate e scale no estilo eram
  // trocados pelo próximo ajuste (o CSS do ajuste não soma), e a foto pulava de volta
  const movidos = new Set(ids(a.blocos));
  const crescidos = new Set(ids(a.tamanhos));
  for (const id of new Set([...movidos, ...crescidos])) {
    const vivo = achar(id);
    const alvo = vivo ? par.get(vivo) : undefined;
    if (!vivo || !alvo) continue;
    const cs = getComputedStyle(vivo);
    // só o que o ajuste mexeu: um translate em % do próprio desenho não é ajuste
    const tr = cs.getPropertyValue("translate");
    const [tx, ty] = movidos.has(id) && !tr.includes("%") ? numeros(tr, 0) : [0, 0];
    const [sx, sy] = crescidos.has(id) ? numeros(cs.getPropertyValue("scale"), 1) : [1, 1];
    const caixa = caixaEmPx(alvo);
    // o tamanho vira largura e altura só no que cresce inteiro com a caixa (foto, desenho
    // vetorial com viewBox, cartão que só contém a foto); o resto guarda a escala
    const cresceComACaixa = /^(img|svg)$/i.test(alvo.tagName)
      ? alvo.tagName.toLowerCase() === "img" || alvo.hasAttribute("viewBox")
      : alvo.children.length === 1 && alvo.children[0].tagName.toLowerCase() === "img";
    // estilo que muda a conta da caixa (centrar com margin, transform/translate/scale próprios,
    // moldura com padding ou borda): vai pela escala, como na tela (revisão de 24/11, no Chrome)
    // estilo que muda a conta da caixa vai pela escala, como na tela (revisão de 24/11, no
    // Chrome): centrar com margin e transform/translate/scale próprios em qualquer caso; a
    // moldura com padding ou borda só quando cresce (mover não muda a moldura)
    const estilo = alvo.getAttribute("style") ?? "";
    const muda = (props: string) => new RegExp(`(?:^|;)\\s*(?:${props})\\s*:`, "i").test(estilo);
    const estiloSimples =
      !muda("margin[\\w-]*|transform|translate|scale") &&
      !(crescidos.has(id) && muda("padding[\\w-]*|border[\\w-]*"));
    const medida = caixa && estiloSimples && (crescidos.has(id) ? cresceComACaixa : true);
    if (caixa && medida) {
      const w = caixa.width * sx;
      const h = caixa.height * sy;
      // inset é atalho de top/right/bottom/left: sai ANTES (apagá-lo depois apaga o left e o top)
      for (const p of ["inset", "right", "bottom"]) alvo.style.removeProperty(p);
      alvo.style.setProperty("left", `${arred(caixa.left + tx - (w - caixa.width) / 2)}px`);
      alvo.style.setProperty("top", `${arred(caixa.top + ty - (h - caixa.height) / 2)}px`);
      alvo.style.setProperty("width", `${arred(w)}px`);
      alvo.style.setProperty("height", `${arred(h)}px`);
      if (movidos.has(id) && !tr.includes("%")) alvo.style.removeProperty("translate");
    } else if (
      !crescidos.has(id) &&
      estiloSimples &&
      pontoEmPx(alvo) &&
      // preso só por left/top: com right, bottom ou inset o tamanho vem deles (linha esticada),
      // e sem position o left/top nem vale; esses vão pelo translate (revisão do b6f6106c)
      !muda("right|bottom|inset") &&
      /^(absolute|relative|fixed)$/.test(alvo.style.getPropertyValue("position").trim())
    ) {
      // só movido, com left/top em px mas sem largura e altura (aspas desenhadas como letra,
      // medido no TESTE 2 em 23/11): o lugar vai em left/top, e um novo arrasto parte dele
      const ponto = pontoEmPx(alvo)!;
      for (const p of ["inset", "right", "bottom"]) alvo.style.removeProperty(p);
      alvo.style.setProperty("left", `${arred(ponto.left + tx)}px`);
      alvo.style.setProperty("top", `${arred(ponto.top + ty)}px`);
      if (!tr.includes("%")) alvo.style.removeProperty("translate");
    } else {
      // sem caixa em px (ou tamanho de algo que não cresce com a caixa): o ajuste vai como
      // está na tela, com a origem do crescimento (o próximo ajuste à mão desse elemento
      // recomeça do lugar de antes; limite conhecido)
      if (tx || ty) alvo.style.setProperty("translate", `${arred(tx)}px ${arred(ty)}px`);
      if (sx !== 1 || sy !== 1) {
        alvo.style.setProperty("scale", `${sx} ${sy}`);
        for (const p of ["transform-origin", "transform-box"]) {
          const v = cs.getPropertyValue(p).trim();
          if (v) alvo.style.setProperty(p, v);
        }
      }
    }
  }
  for (const id of ids(a.ordem)) copiar(achar(id), ["z-index"]);
  for (const id of Object.keys(a.enquadros ?? {})) {
    if (!id.startsWith("img:")) continue;
    copiar(raiz.querySelector(`img[data-img-quadro="${CSS.escape(id.slice(4))}"]`), CORTE);
  }
  // imagens e grafismos excluídos saem do desenho (o texto excluído fica no ajuste)
  for (const id of a.ocultos ?? []) {
    if (!id.startsWith("img:") && !id.startsWith("g:")) continue;
    const vivo = achar(id);
    const alvo = vivo ? par.get(vivo) : undefined;
    alvo?.remove();
  }
  const html = (copia as HTMLElement).outerHTML;
  return html.length > 24_000 ? null : html;
}
