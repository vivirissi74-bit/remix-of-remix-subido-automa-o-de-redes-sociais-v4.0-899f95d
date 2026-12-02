// Ajuste à mão do slide (23/11/2026), lado da tela. O formato guardado e a
// validação são os mesmos do servidor (supabase/functions/_shared/ajuste-manual.ts).
// Desenho: docs/prototipos/editar-slide-manual.html.
//
// O ajuste entra no desenho como CSS por cima do slide, sem mexer no React de
// cada layout: `translate` nos blocos e `object-position` + `scale` na foto de
// fundo. As propriedades individuais (translate, scale) somam com o transform
// que o desenho já tiver, e o export (html-to-image) copia o estilo calculado.
//  - editorial: fundo = a foto da capa ou a do miolo; blocos = titulo, corpo,
//    chamada, a assinatura (logo e @) e cada grafismo pedido ("g:<n>": ícone, seta);
//  - camadas: fundo = a imagem que cobre o desenho todo (imagemDeFundoDasCamadas:
//    "fundo" ou a foto sangrada); blocos = cada data-bloco, cada imagem
//    ("img:<nome>") e cada grafismo solto ("g:<n>": aspas, linha, selo, número).
//    Só depois do encaixe conferido (data-camadas-pronto): a conferência mede o
//    desenho sem o ajuste e não encolhe o texto que a pessoa pôs ali de propósito;
//  - imagem inteira: só o corte e o zoom da imagem.

export * from "../../supabase/functions/_shared/ajuste-manual";
import type {
  AjusteManual,
  Caixa,
  EnquadroManual,
} from "../../supabase/functions/_shared/ajuste-manual";
import {
  comOcultos,
  comTamanho,
  TAMANHO_MAX,
  TAMANHO_MIN,
  ZOOM_MAX,
  ZOOM_MIN,
} from "../../supabase/functions/_shared/ajuste-manual";

export type TipoDoAjuste = "editorial" | "camadas" | "inteiro";

/** Margem segura das guias, em % do slide. */
export const MARGEM_SEGURA = 6;
/** Distância em % do slide em que o bloco gruda numa guia. */
export const IMA = 1.6;

/** Blocos do layout editorial que se movem. `texto`: dá para escrever nele. */
export const BLOCOS_EDITORIAIS: Record<
  string,
  { seletor: string; nome: string; tipo: "texto" | "grafismo"; texto: boolean }
> = {
  titulo: { seletor: ":scope > .mid > .title", nome: "Título", tipo: "texto", texto: true },
  corpo: { seletor: ":scope > .mid > .body", nome: "Corpo", tipo: "texto", texto: true },
  chamada: { seletor: ":scope > .mid > .cta", nome: "Chamada", tipo: "texto", texto: false },
  assinatura: {
    seletor: ":scope > .mid > .byline",
    nome: "Logo e @",
    tipo: "grafismo",
    texto: false,
  },
};

const ID_VALIDO = /^[A-Za-z0-9_-]{1,40}(?::[A-Za-z0-9_-]{1,40})?$/;
const NOME_VALIDO = /^[A-Za-z0-9_-]{1,40}$/;

const FUNDO_EDITORIAL = [":scope > .photo img", ":scope > .mid > figure.media img"];

/**
 * Seletor CSS do alvo dentro do slide (`:scope` = o próprio .via-slide).
 * `fundoCamadas`: o data-img da imagem de fundo do desenho em camadas.
 */
export function seletorDoAlvo(
  tipo: TipoDoAjuste,
  alvo: string,
  fundoCamadas: string | null = null,
): string | null {
  if (alvo === "fundo") {
    if (tipo === "inteiro") return ":scope img[data-inteiro]";
    if (tipo === "camadas")
      return fundoCamadas && NOME_VALIDO.test(fundoCamadas)
        ? `:scope [data-camadas-pronto] img[data-img="${fundoCamadas}"]`
        : null;
    return FUNDO_EDITORIAL.join(", ");
  }
  if (!ID_VALIDO.test(alvo) || tipo === "inteiro") return null;
  const grafismo = /^g:(\d{1,3})$/.exec(alvo);
  if (tipo === "editorial") {
    // os ícones, setas e linhas pedidos na edição: um por filho do SVG da camada solta
    if (grafismo) return `:scope > svg.via-ed-overlay > :nth-child(${Number(grafismo[1]) + 1})`;
    return BLOCOS_EDITORIAIS[alvo]?.seletor ?? null;
  }
  if (grafismo) return `:scope [data-camadas-pronto] [data-grafismo="${grafismo[1]}"]`;
  if (alvo.startsWith("img:")) {
    const nome = alvo.slice(4);
    return nome === fundoCamadas ? null : `:scope [data-camadas-pronto] [data-img-caixa="${nome}"]`;
  }
  return `:scope [data-camadas-pronto] [data-bloco="${alvo}"]`;
}

/** O alvo é um grafismo do SVG editorial (as medidas dele são as do viewBox, não px). */
export const ehGrafismoDoSvg = (tipo: TipoDoAjuste, alvo: string) =>
  tipo === "editorial" && /^g:\d{1,3}$/.test(alvo);

const comEscopo = (escopo: string, seletor: string) =>
  seletor
    .split(", ")
    .map((s) => s.replace(":scope", escopo))
    .join(", ");

const px = (v: number) => `${Math.round(v * 100) / 100}px`;

/**
 * O CSS do ajuste para o slide com `data-aj="<escopo>"`. `base` é o tamanho em px
 * em que os blocos são desenhados (o slide; nas camadas, o desenho de 1080).
 * `fundoDe` é o arquivo da foto de agora: corte feito em outra foto não vale.
 */
export function cssDoAjuste(
  ajuste: AjusteManual | null | undefined,
  opcoes: {
    tipo: TipoDoAjuste;
    escopo: string;
    base: { w: number; h: number };
    fundoDe: string | null;
    /** o data-img da imagem de fundo das camadas */
    fundoCamadas?: string | null;
    /** altura ÷ largura do slide (o viewBox do SVG dos grafismos editoriais) */
    proporcao?: number;
    /** camadas: o arquivo de cada imagem do desenho (data-img → caminho); enquadramento
     * feito em outra foto não vale */
    arquivos?: Record<string, string | null>;
  },
): string {
  if (!ajuste) return "";
  const raiz = `[data-aj="${opcoes.escopo.replace(/[^A-Za-z0-9_-]/g, "")}"]`;
  const regras: string[] = [];
  const f = ajuste.fundo;
  if (f && opcoes.fundoDe && f.de === opcoes.fundoDe) {
    const sel = seletorDoAlvo(opcoes.tipo, "fundo", opcoes.fundoCamadas ?? null);
    if (sel) {
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, f.z));
      regras.push(
        `${comEscopo(raiz, sel)}{object-fit:cover!important;object-position:${f.x}% ${f.y}%!important;transform-origin:${f.x}% ${f.y}%!important;scale:${z}!important}`,
      );
      // a foto do miolo fica dentro da moldura dela quando cresce
      if (opcoes.tipo === "editorial")
        regras.push(`${raiz} > .mid > figure.media{overflow:hidden}`);
    }
  }
  // a ordem das camadas: z-index de cada elemento reordenado (o SVG dos grafismos editoriais não tem)
  if (opcoes.tipo !== "inteiro") {
    for (const [id, z] of Object.entries(ajuste.ordem ?? {})) {
      if (id === "fundo" || ehGrafismoDoSvg(opcoes.tipo, id)) continue;
      const sel = seletorDoAlvo(opcoes.tipo, id, opcoes.fundoCamadas ?? null);
      if (sel) regras.push(`${comEscopo(raiz, sel)}{z-index:${Math.round(z)}!important}`);
    }
  }
  // o enquadramento da foto do cartão: zoom e ponto à vista dentro da moldura; o
  // clip-path corta a imagem ampliada no tamanho da moldura (vale também para a
  // foto que é a própria caixa, sem moldura em volta)
  if (opcoes.tipo === "camadas") {
    for (const [id, e] of Object.entries(ajuste.enquadros ?? {})) {
      const nome = id.slice(4);
      if (!id.startsWith("img:") || !NOME_VALIDO.test(nome) || nome === opcoes.fundoCamadas)
        continue;
      // foto trocada (a IA pôs outra): o enquadramento feito na de antes recomeça
      // (arquivo desconhecido agora, como enquanto a foto é refeita: vale, como na barra)
      const agora = e.de && opcoes.arquivos ? arquivoDaFoto(nome, opcoes.arquivos) : null;
      if (agora && agora !== e.de) continue;
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, e.z));
      const c = cortesDoEnquadro(e.x, e.y, z);
      // o canto redondo da foto (marcarCaixasDasImagens guarda o raio em --aj-r1..4):
      // o recorte arredonda com o raio ÷ zoom, que a escala devolve ao tamanho do desenho;
      // o border-radius do próprio img sai (cresceria com a escala no canto da foto).
      // Foto com borda ou sombra no contorno não tem enquadramento (nem o salvo antes)
      const r = (n: number) => `calc(var(--aj-r${n}, 0px) / ${z})`;
      regras.push(
        `${raiz} [data-camadas-pronto] img[data-img-quadro="${nome}"]:not([data-img-contorno]){border-radius:0!important;object-fit:cover!important;object-position:${e.x}% ${e.y}%!important;transform-origin:${e.x}% ${e.y}%!important;scale:${z}!important;clip-path:inset(${c.t}% ${c.r}% ${c.b}% ${c.l}% round ${r(1)} ${r(2)} ${r(3)} ${r(4)})!important;--aj-enquadro:${z}}`,
      );
    }
  }
  // o tamanho: escala em volta do centro (a posição fica)
  if (opcoes.tipo !== "inteiro") {
    for (const [id, t] of Object.entries(ajuste.tamanhos ?? {})) {
      if (id === "fundo") continue;
      const sel = seletorDoAlvo(opcoes.tipo, id, opcoes.fundoCamadas ?? null);
      if (!sel) continue;
      const x = Math.min(TAMANHO_MAX, Math.max(TAMANHO_MIN, t.x));
      const y = Math.min(TAMANHO_MAX, Math.max(TAMANHO_MIN, t.y));
      regras.push(
        `${comEscopo(raiz, sel)}{scale:${x} ${y}!important;transform-origin:50% 50%!important;transform-box:fill-box!important}`,
      );
    }
  }
  // excluídos: somem da tela e da arte (o lugar fica: o resto do slide não pula)
  for (const id of ajuste.ocultos ?? []) {
    if (opcoes.tipo === "inteiro") break;
    const sel = seletorDoAlvo(opcoes.tipo, id, opcoes.fundoCamadas ?? null);
    if (sel) regras.push(`${comEscopo(raiz, sel)}{visibility:hidden!important}`);
  }
  if (opcoes.tipo !== "inteiro") {
    for (const [id, d] of Object.entries(ajuste.blocos ?? {})) {
      const sel = seletorDoAlvo(opcoes.tipo, id, opcoes.fundoCamadas ?? null);
      if (!sel) continue;
      // grafismo do SVG editorial: em unidades do viewBox (100 de largura)
      const base = ehGrafismoDoSvg(opcoes.tipo, id)
        ? { w: 100, h: 100 * (opcoes.proporcao ?? 1.25) }
        : opcoes.base;
      regras.push(
        `${comEscopo(raiz, sel)}{translate:${px((d.dx / 100) * base.w)} ${px((d.dy / 100) * base.h)}!important}`,
      );
    }
  }
  return regras.join("\n");
}

/**
 * Imagem das camadas que se move: a caixa dela (o pai que só a contém, como um
 * cartão com borda) ou ela mesma. Marca com data-img-caixa para o CSS achar.
 */
export function marcarCaixasDasImagens(raiz: HTMLElement, fundo: string | null = "fundo"): void {
  // o mesmo nome em várias fotos (o desenho repete data-img="foto"): cada uma ganha
  // o seu (foto, foto-2, foto-3…), senão mover ou excluir uma mexeria em todas
  // A primeira guarda o nome do desenho: o ajuste salvo antes ("img:foto") continua nela.
  const imgs = [...raiz.querySelectorAll<HTMLImageElement>("img[data-img]")];
  const usados = new Set(imgs.map((img) => img.getAttribute("data-img") ?? ""));
  const vistos = new Map<string, number>();
  imgs.forEach((img) => {
    const nome = img.getAttribute("data-img") ?? "";
    if (!nome || nome === "fundo" || nome === fundo || !NOME_VALIDO.test(nome)) return;
    let unico = nome;
    if (vistos.has(nome)) {
      // nunca o nome de outra foto do desenho (um data-img="foto-2" de verdade)
      let n = vistos.get(nome) ?? 1;
      do {
        n += 1;
        unico = `${nome.slice(0, 36)}-${n}`;
      } while (usados.has(unico));
      vistos.set(nome, n);
      usados.add(unico);
    } else {
      vistos.set(nome, 1);
    }
    let caixa: HTMLElement = img;
    for (let p = img.parentElement; p && p !== raiz; p = p.parentElement) {
      if (p.children.length !== 1 || p.textContent?.trim()) break;
      caixa = p;
    }
    caixa.setAttribute("data-img-caixa", unico);
    // a foto em si (o enquadramento mexe nela, a caixa é a moldura)
    img.setAttribute("data-img-quadro", unico);
    marcarContornoDaFoto(img);
  });
}

/**
 * O contorno da própria foto, para o enquadramento respeitar: o raio de cada canto
 * vai para --aj-r1..4 (o recorte do zoom arredonda com ele) e a borda ou a sombra
 * no próprio img marca data-img-contorno (o zoom cortaria a borda e a sombra: nessa
 * foto o enquadramento fica desligado, com o motivo na tela).
 */
function marcarContornoDaFoto(img: HTMLImageElement): void {
  if (typeof getComputedStyle !== "function") return;
  const cs = getComputedStyle(img);
  const cantos = [
    cs.borderTopLeftRadius,
    cs.borderTopRightRadius,
    cs.borderBottomRightRadius,
    cs.borderBottomLeftRadius,
  ];
  cantos.forEach((v, k) => {
    // o raio elíptico ("20px 10px") fica com o primeiro valor
    const raio = (v || "").trim().split(/\s+/)[0];
    if (raio && /^[\d.]+(px|%)$/.test(raio) && parseFloat(raio) > 0)
      img.style.setProperty(`--aj-r${k + 1}`, raio);
  });
  const borda = ["Top", "Right", "Bottom", "Left"].some(
    (lado) =>
      parseFloat(cs.getPropertyValue(`border-${lado.toLowerCase()}-width`)) > 0 &&
      cs.getPropertyValue(`border-${lado.toLowerCase()}-style`) !== "none",
  );
  const sombra = Boolean(cs.boxShadow) && cs.boxShadow !== "none";
  if (borda || sombra) img.setAttribute("data-img-contorno", "");
}

/** O arquivo da foto do cartão (foto-2 é a mesma foto de "foto", repetida no desenho). */
export function arquivoDaFoto(
  nome: string,
  arquivos: Record<string, string | null>,
): string | null {
  if (nome in arquivos) return arquivos[nome] ?? null;
  const base = nome.replace(/-\d+$/, "");
  return arquivos[base] ?? null;
}

/**
 * Grafismos do desenho em camadas (aspas, linhas, selos, ícones, número do
 * slide, logo desenhado, molduras): todo elemento que não é texto da peça, nem
 * imagem, nem cobre o slide inteiro (fundo, degradê). Um grupo que tem texto da
 * peça dentro não se move inteiro: a busca entra nele e pega os grafismos de
 * dentro (o ícone ao lado do título). Marca com data-grafismo="<n>" na ordem do
 * desenho, que é sempre a mesma para o mesmo HTML.
 */
export function marcarGrafismos(raiz: HTMLElement): void {
  const W = raiz.offsetWidth || 1;
  const H = raiz.offsetHeight || 1;
  let n = 0;
  const visitar = (pai: Element) => {
    for (const filho of [...pai.children]) {
      const el = filho as HTMLElement;
      if (el.matches("[data-bloco], img")) continue;
      if (el.querySelector("[data-bloco], img[data-img]")) {
        visitar(el);
        continue;
      }
      // SVG não tem offsetWidth: a caixa na tela serve (só para saber se tem tamanho)
      const r = el.getBoundingClientRect?.();
      const largura = el.offsetWidth || r?.width || 0;
      const altura = el.offsetHeight || r?.height || 0;
      const naTela =
        Boolean(el.offsetWidth) || !r?.width
          ? 1
          : W / Math.max(1, raiz.getBoundingClientRect().width);
      // o que cobre quase tudo é fundo ou degradê; o que não tem tamanho não se pega
      if (largura * naTela >= W * 0.9 && altura * naTela >= H * 0.9) continue;
      // caixa de texto "em linha" não se desloca com translate (o SVG, sim): fica de fora
      if (
        el.tagName.toLowerCase() !== "svg" &&
        typeof getComputedStyle === "function" &&
        getComputedStyle(el).display === "inline"
      ) {
        continue;
      }
      if (
        largura < 2 &&
        altura < 2 &&
        el.tagName.toLowerCase() !== "svg" &&
        !el.textContent?.trim()
      ) {
        continue;
      }
      el.setAttribute("data-grafismo", String(n++));
    }
  };
  visitar(raiz);
}

// ── contas do arrasto (a tela de ajuste) ────────────────────────────────────

/**
 * Quanto o ponto da foto (0 a 100) anda quando o dedo anda `d` px. `caixa` é o
 * tamanho na tela da moldura da foto (sem o zoom) e `k` quanto a foto passa da
 * moldura no object-fit cover (1 = do tamanho certo). Sem sobra, não anda.
 */
export function passoDoFundo(d: number, caixa: number, z: number, k: number): number {
  const sobra = z * k - 1;
  if (caixa <= 0 || sobra <= 0.001) return 0;
  return (-d / (caixa * sobra)) * 100;
}

/** Quanto a foto passa da moldura em cada eixo, no object-fit cover. */
export function sobraDaFoto(
  natural: { w: number; h: number },
  caixa: { w: number; h: number },
): { kx: number; ky: number } {
  if (!natural.w || !natural.h || !caixa.w || !caixa.h) return { kx: 1, ky: 1 };
  const s = Math.max(caixa.w / natural.w, caixa.h / natural.h);
  return { kx: (natural.w * s) / caixa.w, ky: (natural.h * s) / caixa.h };
}

/**
 * Onde o bloco fica depois de andar (dx, dy) em %: dentro do slide e grudado no
 * centro ou na margem segura quando chega perto. Devolve as guias acesas.
 */
export function encaixarNasGuias(
  caixa: Caixa,
  dx: number,
  dy: number,
): { l: number; t: number; guiaV: number | null; guiaH: number | null } {
  const dentro = (v: number, tam: number) =>
    Math.min(Math.max(v, Math.min(0, 100 - tam)), Math.max(0, 100 - tam));
  let l = dentro(caixa.l + dx, caixa.w);
  let t = dentro(caixa.t + dy, caixa.h);
  let guiaV: number | null = null;
  let guiaH: number | null = null;
  for (const [v, alvo] of [
    [l + caixa.w / 2, 50],
    [l, MARGEM_SEGURA],
    [l + caixa.w, 100 - MARGEM_SEGURA],
  ] as const) {
    if (Math.abs(v - alvo) < IMA) {
      l += alvo - v;
      guiaV = alvo;
      break;
    }
  }
  for (const [v, alvo] of [
    [t + caixa.h / 2, 50],
    [t, MARGEM_SEGURA],
    [t + caixa.h, 100 - MARGEM_SEGURA],
  ] as const) {
    if (Math.abs(v - alvo) < IMA) {
      t += alvo - v;
      guiaH = alvo;
      break;
    }
  }
  return { l, t, guiaV, guiaH };
}

/**
 * Quanto o bloco pode andar (dx, dy em % do slide) sem sair do slide: a mesma
 * trava do arrasto, para as setas também (sem ela, as setas empurravam a foto
 * para fora do slide — peça e41714dc do TESTE 2, slide 2, dy de 75,93%).
 */
export function passoDentroDoSlide(
  caixa: Caixa,
  dx: number,
  dy: number,
): { dx: number; dy: number } {
  // só o eixo que anda; o que o desenho já põe sangrando para fora não pula nem piora
  const eixo = (v: number, tam: number, d: number) => {
    if (!d) return 0;
    const lo = Math.min(0, 100 - tam);
    const hi = Math.max(0, 100 - tam);
    const novo = v + d;
    if (v >= lo && v <= hi) return Math.min(Math.max(novo, lo), hi) - v;
    // já fora: anda só para dentro, e no máximo até a borda
    if (v < lo) return d > 0 ? Math.min(novo, hi) - v : 0;
    return d < 0 ? Math.max(novo, lo) - v : 0;
  };
  return { dx: eixo(caixa.l, caixa.w, dx), dy: eixo(caixa.t, caixa.h, dy) };
}

/** O passo que põe a caixa inteira dentro do slide ("Trazer de volta"). */
export function trazerParaDentro(caixa: Caixa): { dx: number; dy: number } {
  const dentro = (v: number, tam: number) =>
    Math.min(Math.max(v, Math.min(0, 100 - tam)), Math.max(0, 100 - tam));
  return { dx: dentro(caixa.l, caixa.w) - caixa.l, dy: dentro(caixa.t, caixa.h) - caixa.t };
}

/** A caixa está fora do slide (nada dela aparece)? */
export const foraDoSlide = (c: Caixa) =>
  c.l >= 100 || c.t >= 100 || c.l + c.w <= 0 || c.t + c.h <= 0;

/** O ajuste com um bloco deslocado (soma ao que já tinha). */
export function comBlocoMovido(
  ajuste: AjusteManual | null,
  id: string,
  dx: number,
  dy: number,
): AjusteManual {
  const blocos = { ...(ajuste?.blocos ?? {}) };
  const atual = blocos[id] ?? { dx: 0, dy: 0 };
  blocos[id] = { dx: atual.dx + dx, dy: atual.dy + dy };
  return { ...(ajuste ?? {}), blocos };
}

/** O ajuste com o fundo em (x, y, z), presos aos limites. */
export function comFundo(
  ajuste: AjusteManual | null,
  fundo: { x: number; y: number; z: number },
  de: string,
): AjusteManual {
  const entre = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  return {
    ...(ajuste ?? {}),
    fundo: {
      x: entre(fundo.x, 0, 100),
      y: entre(fundo.y, 0, 100),
      z: entre(fundo.z, ZOOM_MIN, ZOOM_MAX),
      de,
    },
  };
}

/**
 * O tamanho preso aos limites: de 20% a 400% e nunca maior que o slide.
 * `base` é o tamanho do elemento sem escala, em % do slide.
 */
export function tamanhoPreso(
  t: { x: number; y: number },
  base: { w: number; h: number },
): { x: number; y: number } {
  const maxX = Math.min(TAMANHO_MAX, base.w > 0 ? 100 / base.w : TAMANHO_MAX);
  const maxY = Math.min(TAMANHO_MAX, base.h > 0 ? 100 / base.h : TAMANHO_MAX);
  return {
    x: Math.min(Math.max(t.x, TAMANHO_MIN), Math.max(TAMANHO_MIN, maxX)),
    y: Math.min(Math.max(t.y, TAMANHO_MIN), Math.max(TAMANHO_MIN, maxY)),
  };
}

/** Proporção mantida: o fator preso para que os dois eixos fiquem nos limites. */
export function tamanhoProporcional(
  fator: number,
  t0: { x: number; y: number },
  base: { w: number; h: number },
): { x: number; y: number } {
  const maxX = Math.min(TAMANHO_MAX, base.w > 0 ? 100 / base.w : TAMANHO_MAX);
  const maxY = Math.min(TAMANHO_MAX, base.h > 0 ? 100 / base.h : TAMANHO_MAX);
  const fMax = Math.min(maxX / t0.x, maxY / t0.y);
  const fMin = Math.max(TAMANHO_MIN / t0.x, TAMANHO_MIN / t0.y);
  const f = Math.min(Math.max(fator, fMin), Math.max(fMin, fMax));
  return { x: t0.x * f, y: t0.y * f };
}

export type AcaoDeCamada = "frente" | "tras" | "topo" | "fundo";

/** Caixa na tela (como DOMRect, só o que as contas usam). */
export interface Retangulo {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** As duas caixas se sobrepõem (encostar na borda não conta)? */
export const sobrepoem = (a: Retangulo, b: Retangulo) =>
  a.left < b.left + b.width &&
  b.left < a.left + a.width &&
  a.top < b.top + b.height &&
  b.top < a.top + a.height;

/** Área mínima de toque de um item na tela, em px (o dedo e o mouse acertam). */
export const ALVO_MIN = 40;

const contem = (r: Retangulo, x: number, y: number, folga: boolean) => {
  const fx = folga ? Math.max(0, (ALVO_MIN - r.width) / 2) : 0;
  const fy = folga ? Math.max(0, (ALVO_MIN - r.height) / 2) : 0;
  return (
    x >= r.left - fx && x <= r.left + r.width + fx && y >= r.top - fy && y <= r.top + r.height + fy
  );
};

/**
 * O que está no ponto (x, y): entre as caixas que o contêm, a menor (o que está
 * "mais na mão": o ícone ao lado do texto ganha do texto). O pequeno (aspas,
 * ícone, linha) conta com 40 px de área de toque mesmo em cima de um texto ou
 * de uma foto, senão só se pega acertando o pixel. null = nenhuma.
 */
export function alvoNasCaixas(
  caixas: readonly { id: string; r: Retangulo }[],
  x: number,
  y: number,
  /** o já escolhido: o clique no corpo dele fica com ele, se nada menor está bem ali
   * (a área de toque do vizinho pequeno não rouba o arrasto das aspas escolhidas) */
  sel?: string | null,
): string | null {
  const escolhido = sel ? caixas.find((c) => c.id === sel) : undefined;
  if (escolhido && contem(escolhido.r, x, y, false)) {
    const area = escolhido.r.width * escolhido.r.height;
    const menorAli = caixas.some(
      (c) => c.id !== sel && c.r.width * c.r.height < area && contem(c.r, x, y, false),
    );
    if (!menorAli) return escolhido.id;
  }
  let melhor: { id: string; area: number } | null = null;
  for (const { id, r } of caixas) {
    if (!contem(r, x, y, true)) continue;
    const area = Math.max(1, r.width * r.height);
    if (!melhor || area < melhor.area) melhor = { id, area };
  }
  return melhor?.id ?? null;
}

/**
 * A alça de tamanho do escolhido cede o clique? Sim quando o ponto cai num
 * elemento pequeno (menos de 40 px num lado) e menor que o escolhido, como as
 * aspas encostadas no canto do texto: o clique é para escolher esse, não para
 * mudar o tamanho do texto. Um texto grande debaixo da alça não a tira.
 */
export function alcaCede(
  caixas: readonly { id: string; r: Retangulo }[],
  sel: string,
  x: number,
  y: number,
): boolean {
  const escolhido = caixas.find((c) => c.id === sel)?.r;
  if (!escolhido) return false;
  const area = escolhido.width * escolhido.height;
  return caixas.some(
    (c) =>
      c.id !== sel &&
      (c.r.width < ALVO_MIN || c.r.height < ALVO_MIN) &&
      c.r.width * c.r.height < area &&
      contem(c.r, x, y, false),
  );
}

/** Área de toque de cada alça de tamanho na tela, em px (a tela desenha size-7). */
export const ALCA = 28;

/**
 * O clique dentro do próprio elemento escolhido é para arrastar, não para a alça,
 * quando ele é pequeno (menos de duas alças num lado): as quatro alças de 28 px
 * cobririam o corpo inteiro das aspas ou do ícone, e todo arrasto mudaria o tamanho.
 * No elemento grande, a alça vale também por cima do canto do corpo.
 */
export function corpoGanhaDaAlca(r: Retangulo, x: number, y: number): boolean {
  if (r.width >= 2 * ALCA && r.height >= 2 * ALCA) return false;
  return contem(r, x, y, false);
}

/**
 * A caixa da foto sem o zoom do enquadramento: a foto que é a própria caixa cresce
 * com `scale` (o clip-path corta o que sobra), mas a caixa na tela continua a da
 * moldura. `z` é a escala e (fx, fy) o ponto de origem dela, de 0 a 1.
 */
export function caixaSemZoom(r: Retangulo, z: number, fx: number, fy: number): Retangulo {
  if (!(z > 1)) return { left: r.left, top: r.top, width: r.width, height: r.height };
  const width = r.width / z;
  const height = r.height / z;
  return {
    left: r.left + fx * (r.width - width),
    top: r.top + fy * (r.height - height),
    width,
    height,
  };
}

/**
 * A ordem nova das camadas depois de mover `id` (frente/trás um degrau, topo ou
 * fundo). `pilha` são os elementos que se reordenam, de trás para a frente (pela
 * camada de agora e, no empate, pela ordem no desenho). `piso` é a camada do
 * fundo: todos ficam acima dela. Devolve a camada de cada um (todos renumerados,
 * para a ordem valer mesmo com camadas iguais no desenho) ou null se não muda.
 */
export function novaOrdem(
  pilha: string[],
  id: string,
  acao: AcaoDeCamada,
  piso: number,
  /**
   * Os dois se cobrem na tela? Com ele, "uma camada" passa pelo próximo elemento
   * que se sobrepõe a este (trocar com um vizinho que não encosta não muda nada
   * na tela). Se nenhum se sobrepõe naquela direção, não muda (null).
   */
  sobrepoe?: (a: string, b: string) => boolean,
): Record<string, number> | null {
  const i = pilha.indexOf(id);
  if (i < 0 || pilha.length < 2) return null;
  let destino: number;
  if (acao === "topo") destino = pilha.length - 1;
  else if (acao === "fundo") destino = 0;
  else {
    const passo = acao === "frente" ? 1 : -1;
    destino = i + passo;
    if (sobrepoe) {
      // nada encosta nele daquele lado: a tela já mostra o que a pessoa pediu
      destino = i;
      for (let k = i + passo; k >= 0 && k < pilha.length; k += passo) {
        if (sobrepoe(id, pilha[k])) {
          destino = k;
          break;
        }
      }
    }
  }
  if (destino < 0 || destino >= pilha.length || destino === i) return null;
  const nova = [...pilha];
  nova.splice(i, 1);
  nova.splice(destino, 0, id);
  return Object.fromEntries(nova.map((x, k) => [x, piso + 1 + k]));
}

/** O ajuste com a ordem das camadas nova (soma à que já tinha). */
export function comOrdem(ajuste: AjusteManual | null, ordem: Record<string, number>): AjusteManual {
  return { ...(ajuste ?? {}), ordem: { ...(ajuste?.ordem ?? {}), ...ordem } };
}

/** O nome do que saiu no aviso do excluir: "Imagem 1 e 5 textos de dentro". */
export function nomeDoExcluido(nome: string, textos: number, outros: number): string {
  const t = textos === 1 ? "1 texto" : `${textos} textos`;
  const o = outros === 1 ? "1 elemento" : `${outros} elementos`;
  if (textos && outros) return `${nome}, ${t} e ${o} de dentro`;
  if (textos) return `${nome} e ${t} de dentro`;
  if (outros) return `${nome} e ${o} de dentro`;
  return nome;
}

/**
 * Os excluídos que aparecem na lista "Mostrar de novo": só os que não saíram junto com
 * outro excluído (voltam com ele). `grupos`: id → quem saiu junto com ele (`juntos`).
 */
export function ocultosDeTopo(
  ocultos: readonly string[],
  grupos: Readonly<Record<string, readonly string[]>>,
): string[] {
  const fora = new Set(ocultos);
  const dentro = new Set<string>();
  for (const id of ocultos) for (const m of grupos[id] ?? []) if (fora.has(m)) dentro.add(m);
  return ocultos.filter((id) => !dentro.has(id));
}

/**
 * O recorte (em % da imagem, antes do zoom) que deixa à vista só a moldura
 * quando a imagem cresce z vezes em volta do ponto (x, y).
 */
export function cortesDoEnquadro(
  x: number,
  y: number,
  z: number,
): { t: number; r: number; b: number; l: number } {
  const k = 1 - 1 / Math.max(1, z);
  const r2 = (v: number) => Math.round(v * 1000) / 1000;
  return { t: r2(y * k), r: r2((100 - x) * k), b: r2((100 - y) * k), l: r2(x * k) };
}

/** O enquadramento da foto do cartão como está (sem ajuste: centro, sem zoom). */
export function enquadroAtual(
  ajuste: AjusteManual | null | undefined,
  id: string,
  /** o arquivo da foto de agora: enquadramento feito em outra foto não vale */
  de?: string | null,
): { x: number; y: number; z: number } {
  const e = ajuste?.enquadros?.[id];
  if (!e || (e.de && de && e.de !== de)) return { x: 50, y: 50, z: 1 };
  return { x: e.x, y: e.y, z: e.z };
}

/** O ajuste com o enquadramento novo (centro sem zoom tira). */
export function comEnquadro(
  ajuste: AjusteManual | null,
  id: string,
  e: { x: number; y: number; z: number },
  /** o arquivo da foto em que o enquadramento é feito (sem ele, fica o que já tinha) */
  de?: string | null,
): AjusteManual {
  const entre = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
  const novo: EnquadroManual = {
    x: entre(e.x, 0, 100),
    y: entre(e.y, 0, 100),
    z: entre(e.z, ZOOM_MIN, ZOOM_MAX),
  };
  const deFinal = de ?? ajuste?.enquadros?.[id]?.de;
  if (deFinal) novo.de = deFinal;
  const enquadros = { ...(ajuste?.enquadros ?? {}) };
  if (
    Math.abs(novo.x - 50) < 0.01 &&
    Math.abs(novo.y - 50) < 0.01 &&
    Math.abs(novo.z - 1) < 0.001
  ) {
    delete enquadros[id];
  } else enquadros[id] = novo;
  const out: AjusteManual = { ...(ajuste ?? {}) };
  if (Object.keys(enquadros).length) out.enquadros = enquadros;
  else delete out.enquadros;
  return out;
}

/** O fundo como está (sem ajuste ou com corte de outra foto: centro, sem zoom). */
export function fundoAtual(
  ajuste: AjusteManual | null | undefined,
  de: string | null,
): { x: number; y: number; z: number } {
  const f = ajuste?.fundo;
  return f && de && f.de === de ? { x: f.x, y: f.y, z: f.z } : { x: 50, y: 50, z: 1 };
}

// ── a caixa de escrita no slide ─────────────────────────────────────────────

export interface CaixaPx {
  l: number;
  t: number;
  w: number;
  h: number;
}

/**
 * Onde a caixa de escrita fica (px dentro da camada): na largura do bloco e
 * presa dentro do slide; ela quebra linha e cresce só para baixo, até a borda de
 * baixo do slide (`alturaMax`).
 */
export function caixaDaEscrita(
  bloco: CaixaPx,
  slide: CaixaPx,
): {
  l: number;
  t: number;
  w: number;
  minAltura: number;
  alturaMax: number;
} {
  const w = Math.max(1, Math.min(bloco.w, slide.w));
  const l = Math.min(Math.max(bloco.l, slide.l), slide.l + slide.w - w);
  const t = Math.min(Math.max(bloco.t, slide.t), slide.t + slide.h - Math.min(bloco.h, slide.h));
  const alturaMax = Math.max(1, slide.t + slide.h - t);
  return {
    l,
    t,
    w,
    minAltura: Math.min(bloco.h, alturaMax),
    alturaMax,
  };
}

/** Menor letra da caixa de escrita, em fração da letra do bloco (o encaixe desce até aqui). */
export const LETRA_MIN = 0.6;
