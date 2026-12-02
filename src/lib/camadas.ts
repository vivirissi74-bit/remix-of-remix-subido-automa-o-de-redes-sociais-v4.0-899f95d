// ---------------------------------------------------------------------------
// Desenho em camadas do slide de modelo de referência (15/11/2026), lado da tela.
//
// O servidor (supabase/functions/_shared/slide-camadas.ts) guarda em
// adapted_content.camadas[índice] o slide em HTML com lugares vazios: data-bloco
// para cada texto, data-img para cada imagem. Aqui o HTML é saneado de novo
// (lista fechada de tags e atributos, nenhum url() no estilo), os lugares são
// preenchidos com o texto e as imagens da peça e o encaixe é conferido: texto
// que sai do slide ou fica por cima de outro faz as letras diminuírem um pouco.
// Sem camadas válidas, o slide é desenhado pela planta como sempre.
// ---------------------------------------------------------------------------

import DOMPurify from "dompurify";

export const VERSAO_CAMADAS = 1;

export interface CamadasDoSlide {
  versao: number;
  html: string;
  fontes: string[];
  largura: number;
  altura: number;
  provider?: string;
  model?: string;
  gerado_em?: string;
}

export interface CamadasJob {
  status: "running" | "done" | "error";
  total: number;
  done: number;
  started_at: string;
  ended_at?: string;
  falhas?: number[];
  erro?: string;
  /** os slides do trabalho (com os pedidos que entraram no meio); trabalho antigo não tem */
  alvos?: number[];
  /** os alvos que já têm o desenho deste trabalho */
  feitos?: number[];
  /** a última gravação do trabalho: "parado" conta daqui (sem ele, do started_at) */
  atualizado_em?: string;
}

const TAGS = [
  "div",
  "span",
  "p",
  "h1",
  "h2",
  "h3",
  "img",
  "svg",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "g",
  "defs",
  "linearGradient",
  "radialGradient",
  "stop",
  "b",
  "strong",
];
const ATRIBUTOS = [
  "style",
  "data-slide",
  "data-bloco",
  "data-img",
  "data-destaque",
  // texto que o original põe de propósito atrás da figura recortada (só o valor "1")
  "data-atras",
  "viewBox",
  "xmlns",
  "width",
  "height",
  "d",
  "x",
  "y",
  "x1",
  "y1",
  "x2",
  "y2",
  "cx",
  "cy",
  "r",
  "rx",
  "ry",
  "fx",
  "fy",
  "points",
  "fill",
  "stroke",
  "stroke-width",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-opacity",
  "fill-opacity",
  "opacity",
  "transform",
  "offset",
  "stop-color",
  "stop-opacity",
  "gradientUnits",
  "gradientTransform",
  "id",
  "preserveAspectRatio",
  "fill-rule",
  "clip-rule",
  "src",
];
const CSS_PROIBIDO = /url\s*\(|expression\s*\(|javascript:|@import|behavior\s*:|-moz-binding/i;

// instância própria: o gancho abaixo não vale para mais ninguém que use o DOMPurify
let purificador: ReturnType<typeof DOMPurify> | null = null;
function purificar(): ReturnType<typeof DOMPurify> | null {
  if (purificador || typeof window === "undefined") return purificador;
  purificador = DOMPurify(window);
  // estilo com endereço de fora ou código: o atributo inteiro sai
  purificador.addHook("uponSanitizeAttribute", (_node, data) => {
    if (data.attrName === "style" && CSS_PROIBIDO.test(data.attrValue)) data.keepAttr = false;
    // a imagem só recebe endereço depois, pelo código da tela
    if (data.attrName === "src") data.keepAttr = false;
    // "texto atrás da imagem" só com o valor combinado; qualquer outro sai
    if (data.attrName === "data-atras" && data.attrValue !== "1") data.keepAttr = false;
    // em atributo de SVG, só referência interna (fill="url(#grad)")
    if (/url\s*\(/i.test(data.attrValue) && !/^\s*url\(\s*#[\w-]+\s*\)\s*$/i.test(data.attrValue)) {
      data.keepAttr = false;
    }
  });
  return purificador;
}

/** HTML guardado → HTML seguro para desenhar (lista fechada, sem src nem url()). */
export function sanearCamadas(html: string): string {
  const p = purificar();
  if (!p) return "";
  // Só as listas explícitas: USE_PROFILES trocaria a lista pelo perfil inteiro
  // de html+svg (style, form, a, image…). data-* liberado: sem ele os lugares
  // (data-bloco, data-img) sumiam e o slide saía em branco; atributo data-* não
  // executa nada.
  return p.sanitize(html, {
    ALLOWED_TAGS: TAGS,
    ALLOWED_ATTR: ATRIBUTOS,
    ALLOW_DATA_ATTR: true,
    ALLOW_UNKNOWN_PROTOCOLS: false,
    FORBID_TAGS: [
      "style",
      "script",
      "foreignObject",
      "image",
      "use",
      "animate",
      "set",
      "a",
      "form",
    ],
    FORBID_ATTR: ["href", "xlink:href", "srcset", "class", "background"],
  }) as unknown as string;
}

const escapar = (t: string) =>
  t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Texto da peça → HTML do lugar: **trecho** vira negrito e [[trecho]] vira a cor
 * de destaque. Todo o resto é escapado (o texto nunca vira tag).
 */
export function textoDoLugar(texto: string, destaque?: string | null): string {
  const cor = destaque && /^#[0-9a-f]{3,8}$/i.test(destaque) ? destaque : null;
  return escapar(texto)
    .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
    .replace(/\[\[([^\]]+)\]\]/g, (_t, trecho: string) =>
      cor ? `<span style="color:${cor}">${trecho}</span>` : trecho,
    )
    .replace(/\n/g, "<br>");
}

/**
 * As camadas servem para este slide? Versão conhecida, mesma proporção do
 * desenho na tela (4:5 com 4:5) e todo texto preenchido com o seu lugar.
 */
export function camadasServem(
  camadas: CamadasDoSlide | null | undefined,
  blocos: Record<string, string> | undefined,
  proporcaoDaTela: number,
  /** "Usar cores e fontes da minha marca": o desenho é o da planta, com a marca */
  usarMarca = false,
): camadas is CamadasDoSlide {
  if (usarMarca) return false;
  if (!camadas || camadas.versao !== VERSAO_CAMADAS || typeof camadas.html !== "string")
    return false;
  if (!camadas.largura || !camadas.altura) return false;
  if (Math.abs(camadas.altura / camadas.largura - proporcaoDaTela) > 0.03) return false;
  for (const [id, texto] of Object.entries(blocos ?? {})) {
    if (texto?.trim() && !camadas.html.includes(`data-bloco="${id}"`)) return false;
  }
  return true;
}

/** Lugares de imagem da marca na planta: id do bloco → caminho no bucket renders. */
export function lugaresDaPlanta(
  plan: { blocos?: { id: string; papel: string; imagem?: { path?: string } }[] } | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of plan?.blocos ?? [])
    if (b.papel === "imagem" && b.imagem?.path) out[b.id] = b.imagem.path;
  return out;
}

/** Põe o desenho de cada slide (adapted_content.camadas) no próprio slide. */
export function comCamadasNosSlides<T extends { adapted_content?: unknown }>(peca: T): T {
  const adapted = peca.adapted_content as
    | { slides?: { index: number }[]; camadas?: Record<string, CamadasDoSlide> }
    | null
    | undefined;
  if (!adapted?.camadas || !Array.isArray(adapted.slides)) return peca;
  const mapa = adapted.camadas;
  return {
    ...peca,
    adapted_content: {
      ...adapted,
      slides: adapted.slides.map((slide) =>
        mapa[String(slide.index)] ? { ...slide, camadas: mapa[String(slide.index)] } : slide,
      ),
    },
  };
}

/**
 * Algum endereço assinado de imagem do slide ainda está chegando (nem chegou, nem
 * falhou). `null` = lugar sem arquivo para assinar, que não é esperado.
 */
export function enderecoChegando(
  consultas: ReadonlyArray<{ data?: unknown; isError: boolean } | null>,
): boolean {
  return consultas.some((q) => q !== null && q.data === undefined && !q.isError);
}

/** GIF transparente de 1×1: o src de um lugar de imagem que ainda não tem arquivo. */
export const IMAGEM_VAZIA =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

/**
 * Preenche os lugares do desenho já saneado: o texto de cada bloco e o endereço
 * de cada imagem. Imagem sem endereço (gerando, ou a arte de fundo que não
 * chegou) fica escondida, com a imagem vazia no src.
 */
export function preencherCamadas(
  raiz: HTMLElement,
  blocos: Record<string, string>,
  imagens: Record<string, string | null | undefined>,
  /** prefixo dos ids de SVG: dois slides na mesma página não trocam gradiente */
  prefixo = "c",
): void {
  raiz.querySelectorAll<HTMLElement>("[data-bloco]").forEach((el) => {
    const id = el.getAttribute("data-bloco") ?? "";
    el.innerHTML = textoDoLugar(blocos[id] ?? "", el.getAttribute("data-destaque"));
    // palavra nunca quebra no meio ("compatibilidade/retira-da", teste de 15/11/2026):
    // a palavra que não cabe passa da caixa e o encaixe diminui a letra até caber
    el.style.overflowWrap = "normal";
    el.style.wordBreak = "normal";
    el.style.hyphens = "manual";
  });
  raiz.querySelectorAll<HTMLImageElement>("img[data-img]").forEach((img) => {
    const url = imagens[img.getAttribute("data-img") ?? ""];
    img.alt = "";
    img.crossOrigin = "anonymous";
    if (url) {
      img.src = url;
      img.style.visibility = "";
    } else {
      // nunca <img> sem src: o html-to-image busca o src vazio, recebe o HTML da página
      // e a arte inteira falha (TESTE 1, 18/11/2026: a arte de fundo não chegou)
      img.src = IMAGEM_VAZIA;
      img.style.visibility = "hidden";
    }
  });
  const ids = new Map<string, string>();
  raiz.querySelectorAll<Element>("[id]").forEach((el) => {
    const novo = `${prefixo}-${el.id}`;
    ids.set(el.id, novo);
    el.id = novo;
  });
  if (ids.size) {
    raiz.querySelectorAll<Element>("*").forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const m = /^\s*url\(\s*#([\w-]+)\s*\)\s*$/i.exec(attr.value);
        if (m && ids.has(m[1])) el.setAttribute(attr.name, `url(#${ids.get(m[1])})`);
      }
    });
  }
}

/**
 * O desenho da arte sem os textos (_shared/slide-arte.ts): todo lugar de texto tem
 * caixa própria (data-caixa). Nele as caixas já não se cruzam e o encaixe é só o
 * `caberNaCaixa`, que mede em px do layout: o mesmo na prévia, no export e na
 * miniatura, qualquer que seja a largura do contêiner.
 */
export function desenhoDaArte(raiz: HTMLElement): boolean {
  return (
    raiz.querySelector("[data-bloco][data-caixa]") !== null &&
    raiz.querySelector("[data-bloco]:not([data-caixa])") === null
  );
}

/** Quanto a espera pelas faces de letra do desenho segura o slide, no máximo. */
export const FONTES_PRAZO_MS = 5000;

/**
 * Espera as faces de letra que o desenho usa DE FATO (família, peso e estilo de
 * cada texto e dos trechos em negrito, com os próprios caracteres para baixar o
 * subset certo) e o `document.fonts.ready`. Sem isto, peso que não está entre os
 * pré-carregados (ex.: 600) era medido com a fonte de reserva: a prévia encolhia a
 * letra por uma fonte e o export, com a face já baixada, saía com outra medida
 * (Lote 61, peça 66c5eee1). Nunca segura mais que `prazoMs`.
 */
export async function esperarFontesDoDesenho(
  raiz: HTMLElement,
  prazoMs = FONTES_PRAZO_MS,
): Promise<void> {
  if (typeof document === "undefined" || !document.fonts?.load) return;
  const pedidos = new Map<string, string>();
  raiz.querySelectorAll<HTMLElement>("[data-bloco], [data-bloco] *").forEach((el) => {
    const texto = el.textContent?.trim();
    if (!texto) return;
    const cs = getComputedStyle(el);
    const chave = `${cs.fontStyle || "normal"} ${cs.fontWeight || "400"} 16px ${cs.fontFamily}`;
    pedidos.set(chave, `${pedidos.get(chave) ?? ""}${texto}`);
  });
  const cargas = [...pedidos].map(([fonte, texto]) =>
    document.fonts.load(fonte, texto).catch(() => []),
  );
  let espera: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.all(cargas).then(() => document.fonts.ready),
    new Promise((r) => {
      espera = setTimeout(r, prazoMs);
    }),
  ]).catch(() => undefined);
  clearTimeout(espera);
}

/**
 * Lugar de texto com caixa própria (o desenho da arte sem os textos, data-caixa;
 * _shared/slide-arte.ts): a letra diminui 5% por passo até o texto caber na altura e
 * na largura da caixa, até a metade do tamanho do desenho. Mede em px do layout
 * (scrollHeight × clientHeight), nunca em px da tela: a escala do contêiner (prévia,
 * export, miniatura) não muda o resultado. Devolve quantos passos deu.
 */
export function caberNaCaixa(raiz: HTMLElement): number {
  let passos = 0;
  // a letra de cada texto do grupo de irmãos (data-grupo, _shared/slide-arte.ts): no fim,
  // todos ficam com a menor, para não sair um grande e outro pequeno no mesmo cartão
  const grupos = new Map<string, { el: HTMLElement; tamanho: number }[]>();
  raiz.querySelectorAll<HTMLElement>("[data-bloco][data-caixa]").forEach((el) => {
    if (!el.textContent?.trim()) return;
    const inicial = parseFloat(getComputedStyle(el).fontSize) || 0;
    let tamanho = inicial;
    const passa = () =>
      el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
    while (tamanho > inicial * 0.5 && passa()) {
      tamanho *= 0.95;
      el.style.fontSize = `${tamanho.toFixed(2)}px`;
      passos++;
    }
    const grupo = el.getAttribute("data-grupo");
    if (grupo) grupos.set(grupo, [...(grupos.get(grupo) ?? []), { el, tamanho }]);
  });
  for (const membros of grupos.values()) {
    const menor = Math.min(...membros.map((m) => m.tamanho));
    for (const m of membros) {
      if (m.tamanho - menor > 0.01) m.el.style.fontSize = `${menor.toFixed(2)}px`;
    }
  }
  return passos;
}

export interface Caixa {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Quanto as caixas de linha de um texto passam das bordas do slide (a margem conta
 * como borda): soma, em px, o que sai pela esquerda, direita, topo e base de cada uma.
 */
export function quantoSaiDoSlide(caixas: Caixa[], slide: Caixa, margem: number): number {
  return caixas.reduce(
    (soma, c) =>
      soma +
      Math.max(0, slide.left + margem - c.left) +
      Math.max(0, c.right - (slide.right - margem)) +
      Math.max(0, slide.top + margem - c.top) +
      Math.max(0, c.bottom - (slide.bottom - margem)),
    0,
  );
}

// --- texto na frente da imagem (15/11/2026) ---------------------------------
// Na capa do teste de 15/11 a foto (z-index 2) cobriu um título (z-index 1) e a
// ponta de um texto pequeno. Todo texto que cruza uma imagem (foto ou lugar-*; o
// fundo fica atrás de tudo) passa a ser pintado na frente dela, menos o marcado
// pelo desenho com data-atras="1" (título que o original põe de propósito atrás da
// figura recortada). Só muda a ordem de pintura, nunca tamanho nem posição.

/** position calculada ("static" quando o ambiente não informa) */
const posicao = (el: Element) => getComputedStyle(el).position || "static";

/** O elemento aceita z-index: posicionado, ou item de flex/grid. */
function aceitaZ(el: Element): boolean {
  if (posicao(el) !== "static") return true;
  const pai = el.parentElement;
  return Boolean(pai && /flex|grid/.test(getComputedStyle(pai).display));
}

/** z-index que vale para o elemento (auto, ou elemento que não aceita z-index = null). */
function zQueVale(el: Element): number | null {
  const z = parseInt(getComputedStyle(el).zIndex, 10);
  return Number.isFinite(z) && aceitaZ(el) ? z : null;
}

/** O elemento abre um contexto de empilhamento: o z-index de dentro só vale lá dentro. */
function formaContexto(el: Element): boolean {
  const cs = getComputedStyle(el);
  const ativo = (v: string) => Boolean(v) && v !== "none" && v !== "normal" && v !== "auto";
  return (
    zQueVale(el) !== null ||
    posicao(el) === "fixed" ||
    posicao(el) === "sticky" ||
    parseFloat(cs.opacity) < 1 ||
    cs.isolation === "isolate" ||
    /transform|opacity|filter|perspective/.test(cs.willChange ?? "") ||
    /paint|layout|strict|content/.test(cs.contain ?? "") ||
    [
      "transform",
      "filter",
      "perspective",
      "clip-path",
      "mix-blend-mode",
      "mask-image",
      "backdrop-filter",
    ].some((p) => ativo(cs.getPropertyValue(p)))
  );
}

/**
 * Põe o elemento num z-index sem mexer no desenho: estático vira relative (top/left
 * que não valiam continuam sem valer). Se alguma caixa dele ou de dentro dele mudar
 * (filho absoluto que trocaria de referência), desfaz e devolve false.
 */
function subirSemMover(el: HTMLElement, z: number): boolean {
  const antes = el.getAttribute("style");
  const caixas = () => [el, ...el.querySelectorAll("*")].map((e) => e.getBoundingClientRect());
  const c0 = caixas();
  if (posicao(el) === "static") {
    for (const lado of ["top", "right", "bottom", "left"] as const)
      if (el.style[lado] && el.style[lado] !== "auto") el.style[lado] = "auto";
    el.style.position = "relative";
  }
  el.style.zIndex = String(z);
  const c1 = caixas();
  const mudou = c0.some(
    (a, i) =>
      Math.abs(a.left - c1[i].left) > 0.5 ||
      Math.abs(a.top - c1[i].top) > 0.5 ||
      Math.abs(a.width - c1[i].width) > 0.5 ||
      Math.abs(a.height - c1[i].height) > 0.5,
  );
  if (mudou) {
    if (antes === null) el.removeAttribute("style");
    else el.setAttribute("style", antes);
  }
  return !mudou;
}

/** Texto marcado pelo desenho para ficar atrás da figura (ele ou quem o envolve). */
function marcadoAtras(el: Element, raiz: HTMLElement): boolean {
  const marcado = el.closest('[data-atras="1"]');
  return Boolean(marcado && raiz.contains(marcado));
}

/**
 * Confere o encaixe: texto que passa da borda do slide ou da própria caixa diminui as
 * letras 4% por passo (só ele); texto por cima de outro texto (ou de um símbolo grande,
 * como aspas) faz TODOS os textos diminuírem. Até 16 passos, parando depois de 3 sem
 * melhorar (menos problemas, ou os textos saindo menos do slide); os passos sem
 * melhora do fim são desfeitos. Antes de medir, todo texto que cruza uma imagem passa
 * para a frente dela (menos o marcado com data-atras="1"). Devolve quantos passos
 * ficaram e o que ainda ficou fora.
 */
export function ajustarEncaixe(raiz: HTMLElement): { passos: number; problemas: string[] } {
  const slide = raiz.getBoundingClientRect();
  const escala = slide.width / Math.max(1, raiz.offsetWidth || slide.width);
  const margem = 8 * escala;
  const lugares = () =>
    [...raiz.querySelectorAll<HTMLElement>("[data-bloco]")].filter((el) => el.textContent?.trim());
  const simbolos = () =>
    [...raiz.querySelectorAll<HTMLElement>("div, span, p, h1, h2, h3")].filter(
      (el) =>
        !el.closest("[data-bloco]") &&
        [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent?.trim()) &&
        !/[\p{L}\p{N}]/u.test(el.textContent ?? ""),
    );
  const caixasDoTexto = (el: HTMLElement): Caixa[] => {
    const r = document.createRange();
    r.selectNodeContents(el);
    return [...r.getClientRects()].filter((c) => c.width > 1);
  };
  const caixaDoSimbolo = (el: HTMLElement): Caixa[] => {
    const fs = parseFloat(getComputedStyle(el).fontSize) * escala;
    return caixasDoTexto(el).map((c) => ({
      left: c.left,
      right: c.right,
      top: c.top + 0.15 * fs,
      bottom: c.top + 0.6 * fs,
    }));
  };
  const cruza = (a: Caixa, b: Caixa, tol: number) =>
    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4 * escala &&
    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > tol;
  // contextos de empilhamento acima do elemento, dentro da raiz (de fora para dentro), e ele no fim
  const pilha = (el: Element): Element[] => {
    const out: Element[] = [el];
    for (let a = el.parentElement; a && a !== raiz; a = a.parentElement)
      if (formaContexto(a)) out.unshift(a);
    return out;
  };
  const porTextoNaFrente = () => {
    const imagens = [...raiz.querySelectorAll<HTMLElement>("img[data-img]")].filter(
      (img) => img.getAttribute("data-img") !== "fundo",
    );
    if (!imagens.length) return;
    for (const el of lugares()) {
      if (marcadoAtras(el, raiz)) continue;
      for (const img of imagens) {
        if (el.contains(img)) continue;
        const caixa = img.getBoundingClientRect();
        if (!caixasDoTexto(el).some((c) => cruza(c, caixa, 0))) continue;
        // os dois se comparam no primeiro nível em que as pilhas se separam
        const dele = pilha(el);
        const dela = pilha(img);
        let k = 0;
        while (k < dele.length - 1 && k < dela.length - 1 && dele[k] === dela[k]) k++;
        const zImagem = zQueVale(dela[k]) ?? 0;
        const naFrente = (alvo: Element) => (zQueVale(alvo) ?? -Infinity) > zImagem;
        const contexto = dele[k] as HTMLElement;
        // texto dentro de um contexto que perde para a imagem: o contexto sobe também,
        // menos quando leva junto um texto marcado para ficar atrás
        if (contexto !== el && !naFrente(contexto) && !contexto.querySelector('[data-atras="1"]'))
          subirSemMover(contexto, zImagem + 1);
        if (!naFrente(el)) subirSemMover(el, Math.max(zImagem + 1, 5));
      }
    }
  };
  const problemas = (): string[] => {
    const out: string[] = [];
    const textos = lugares().map((el) => ({
      el,
      fs: parseFloat(getComputedStyle(el).fontSize) * escala,
      caixas: caixasDoTexto(el),
    }));
    for (const t of textos) {
      // palavra mais larga que a caixa (sem quebra no meio, ela passa da caixa e do slide:
      // a causa é a largura, então não conta também como "fora")
      if (t.el.scrollWidth > t.el.clientWidth + 1) {
        out.push(`largura:${t.el.getAttribute("data-bloco")}`);
        continue;
      }
      for (const c of t.caixas) {
        if (
          c.left < slide.left + margem ||
          c.right > slide.right - margem ||
          c.top < slide.top + margem ||
          c.bottom > slide.bottom - margem
        ) {
          out.push(`fora:${t.el.getAttribute("data-bloco")}`);
          break;
        }
      }
    }
    for (let i = 0; i < textos.length; i++) {
      for (let j = i + 1; j < textos.length; j++) {
        if (textos[i].el.contains(textos[j].el) || textos[j].el.contains(textos[i].el)) continue;
        const tol = 0.3 * Math.min(textos[i].fs, textos[j].fs);
        if (textos[i].caixas.some((a) => textos[j].caixas.some((b) => cruza(a, b, tol)))) {
          out.push(
            `sobre:${textos[i].el.getAttribute("data-bloco")}:${textos[j].el.getAttribute("data-bloco")}`,
          );
        }
      }
    }
    const simbs = simbolos().map(caixaDoSimbolo).flat();
    for (const t of textos) {
      if (t.caixas.some((a) => simbs.some((b) => cruza(a, b, 0.3 * t.fs))))
        out.push(`simbolo:${t.el.getAttribute("data-bloco")}`);
    }
    return [...new Set(out)];
  };
  // quanto as palavras ainda passam das caixas: conta como avanço mesmo sem mudar o número de problemas
  const excesso = () =>
    lugares().reduce((soma, el) => soma + Math.max(0, el.scrollWidth - el.clientWidth), 0);
  // quanto os textos passam das bordas do slide, em px do desenho: no modo geral, cair 1px
  // conta como avanço (título muito maior que o slide só deixa de sair no último passo,
  // e o número de problemas só cai lá)
  // palavra mais larga que a caixa não entra aqui: ela conta como "largura", não como
  // "fora" (problemas()). Somada, cada passo do modo "todos" parecia avanço e todos os
  // textos caíam até o piso (revisão do R21n, 15/11/2026)
  const foraDoSlide = () =>
    lugares()
      .filter((el) => el.scrollWidth <= el.clientWidth + 1)
      .reduce((soma, el) => soma + quantoSaiDoSlide(caixasDoTexto(el), slide, margem), 0) / escala;
  porTextoNaFrente();
  // piso: nenhum texto fica menor que 60% do tamanho do desenho (a manchete do teste de
  // 15/11 precisou de 64% para a palavra caber inteira)
  const inicial = new Map(lugares().map((el) => [el, parseFloat(getComputedStyle(el).fontSize)]));
  let atual = problemas();
  let melhor = atual.length;
  let melhorExcesso = excesso();
  let melhorFora = foraDoSlide();
  let passos = 0;
  let parado = 0;
  // tamanhos de letra (do texto e dos trechos com tamanho próprio) no último passo com
  // avanço: os passos sem avanço do fim são desfeitos, para não custar letra à toa
  const guardarTamanhos = () =>
    new Map(
      [...raiz.querySelectorAll<HTMLElement>("[data-bloco], [data-bloco] *")].map((el) => [
        el,
        el.style.fontSize,
      ]),
    );
  let guardado = guardarTamanhos();
  let passosGuardados = 0;
  while (atual.length && parado < 3) {
    // só problema de borda ou de palavra larga: diminui só os textos citados (o resto do
    // slide fica como o original); com texto sobre texto ou sobre símbolo, todos os textos.
    // Só palavra larga mede o avanço pelo quanto ainda passa da caixa; os outros, pelo
    // quanto sai do slide
    const soLargura = atual.every((p) => p.startsWith("largura:"));
    const soDeQuemSai = atual.every((p) => p.startsWith("largura:") || p.startsWith("fora:"));
    // 16 nos dois modos: com 4% por passo, o piso de 60% chega no 12º
    if (passos >= 16) break;
    const alvos = soDeQuemSai ? new Set(atual.map((p) => p.slice(p.indexOf(":") + 1))) : null;
    let encolheu = false;
    for (const el of lugares()) {
      if (alvos && !alvos.has(el.getAttribute("data-bloco") ?? "")) continue;
      const fs = parseFloat(getComputedStyle(el).fontSize);
      if (fs * 0.96 < 0.6 * (inicial.get(el) ?? fs)) continue;
      encolheu = true;
      el.style.fontSize = `${fs * 0.96}px`;
      el.querySelectorAll<HTMLElement>("*").forEach((filho) => {
        if (filho.style.fontSize)
          filho.style.fontSize = `${parseFloat(filho.style.fontSize) * 0.96}px`;
      });
    }
    if (!encolheu) break;
    passos++;
    atual = problemas();
    const ex = soLargura ? excesso() : melhorExcesso;
    const fora = foraDoSlide();
    const avancou =
      atual.length < melhor ||
      (atual.length === melhor && (soLargura ? ex < melhorExcesso - 1 : fora <= melhorFora - 1));
    if (avancou) {
      melhor = atual.length;
      melhorExcesso = ex;
      melhorFora = fora;
      parado = 0;
      guardado = guardarTamanhos();
      passosGuardados = passos;
    } else parado++;
  }
  // terminou com passos sem avanço (parou, chegou ao limite ou ao piso): as letras voltam
  // ao último passo que melhorou, e só os passos mantidos contam
  if (parado > 0) {
    for (const [el, tamanho] of guardado) el.style.fontSize = tamanho;
    passos = passosGuardados;
    atual = problemas();
  }
  // sobrou palavra larga (o modo misto parou por outro problema que a letra não resolve):
  // segue diminuindo só esses textos até caber ou chegar ao piso
  const largos = () =>
    atual
      .filter((p) => p.startsWith("largura:"))
      .map((p) => raiz.querySelector<HTMLElement>(`[data-bloco="${p.slice("largura:".length)}"]`))
      .filter((el): el is HTMLElement => Boolean(el));
  const noPiso = (el: HTMLElement) => {
    const fs = parseFloat(getComputedStyle(el).fontSize);
    return fs * 0.96 < 0.6 * (inicial.get(el) ?? fs);
  };
  for (let extra = 0; extra < 16; extra++) {
    const alvo = largos().filter((el) => !noPiso(el));
    if (!alvo.length) break;
    for (const el of alvo) {
      el.style.fontSize = `${parseFloat(getComputedStyle(el).fontSize) * 0.96}px`;
      el.querySelectorAll<HTMLElement>("*").forEach((filho) => {
        if (filho.style.fontSize)
          filho.style.fontSize = `${parseFloat(filho.style.fontSize) * 0.96}px`;
      });
    }
    passos++;
    atual = problemas();
  }
  // palavra que nem no piso coube (endereço, palavra única enorme): só ela pode quebrar,
  // em vez de passar da caixa
  const quebrou = largos().filter(noPiso);
  for (const el of quebrou) el.style.overflowWrap = "anywhere";
  // depois da quebra, mede de novo: o retorno é o estado de agora (e a linha nova que
  // passou a cruzar uma imagem fica na frente dela também)
  if (quebrou.length) {
    porTextoNaFrente();
    atual = problemas();
  }
  return { passos, problemas: atual };
}

// --- contraste (15/11/2026) ------------------------------------------------
// No teste da rodada final 1, título vermelho sobre o vermelho da raiz (a arte de
// fundo que traria a onda bege nunca chegou) e texto azul-escuro sobre a manga
// preta da foto. A conferência olha o que fica DE VERDADE atrás de cada texto e
// só troca a cor quando não dá para ler.

/** Luminância relativa (WCAG) de uma cor sRGB 0–255. */
export function luminancia(r: number, g: number, b: number): number {
  const c = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

/** Razão de contraste entre duas luminâncias (1 a 21). */
export function contraste(a: number, b: number): number {
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const CLARO = { cor: "#ffffff", lum: 1 };
const ESCURO = { cor: "#111111", lum: luminancia(17, 17, 17) };

/** Abaixo disto, contra o meio do que está atrás, o texto não se lê. */
export const CONTRASTE_MINIMO = 3;
/** Contra as partes claras e escuras do que está atrás (foto com sombra e luz). */
const CONTRASTE_NAS_PONTAS = 1.8;

const quantil = (ordenados: number[], q: number) =>
  ordenados[Math.min(ordenados.length - 1, Math.max(0, Math.round(q * (ordenados.length - 1))))];

/**
 * Decide a cor de um texto pelo que está atrás dele (luminâncias amostradas). Devolve
 * null quando a cor de agora se lê; senão, branco ou quase preto (o que se lê melhor
 * nas partes claras e escuras) e, quando nem assim o fundo misturado deixa ler, um halo
 * da cor oposta.
 */
export function corLegivel(
  lumTexto: number,
  atras: number[],
): { cor: string; halo: string | null } | null {
  if (!atras.length) return null;
  const ord = [...atras].sort((a, b) => a - b);
  const meio = quantil(ord, 0.5);
  const escuro = quantil(ord, 0.15);
  const claro = quantil(ord, 0.85);
  const pior = (lum: number) => Math.min(contraste(lum, escuro), contraste(lum, claro));
  if (contraste(lumTexto, meio) >= CONTRASTE_MINIMO && pior(lumTexto) >= CONTRASTE_NAS_PONTAS)
    return null;
  const nota = (c: { lum: number }) => Math.min(pior(c.lum), contraste(c.lum, meio));
  const melhor = nota(CLARO) >= nota(ESCURO) ? CLARO : ESCURO;
  const precisaHalo = pior(melhor.lum) < CONTRASTE_MINIMO;
  const oposta = melhor === CLARO ? "rgba(0,0,0,0.75)" : "rgba(255,255,255,0.85)";
  return {
    cor: melhor.cor,
    halo: precisaHalo ? `0 0 0.18em ${oposta}, 0 0 0.05em ${oposta}` : null,
  };
}

const RGB = /rgba?\(\s*(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)[,\s]+(\d+(?:\.\d+)?)/i;

/** Luminância de uma cor CSS calculada (rgb/rgba); null se não der para ler. */
export function luminanciaCss(cor: string): number | null {
  const m = RGB.exec(cor);
  return m ? luminancia(Number(m[1]), Number(m[2]), Number(m[3])) : null;
}

type Desenhar = (no: HTMLElement, largura: number, altura: number) => Promise<HTMLCanvasElement>;

const desenharComHtmlToImage: Desenhar = async (no, largura, altura) => {
  const { toCanvas } = await import("html-to-image");
  return toCanvas(no, {
    canvasWidth: largura,
    canvasHeight: altura,
    pixelRatio: 1,
    skipFonts: true,
  });
};

/**
 * Confere o contraste de cada texto do slide já preenchido e encaixado: desenha uma
 * cópia do slide fora da vista, com os textos transparentes (o fundo próprio do texto,
 * como uma pílula, continua), mede a luminância atrás de cada linha e troca a cor do
 * texto que não se lê (corLegivel). Devolve os ids trocados. Falha no desenho = nada muda.
 */
export async function garantirContraste(
  raiz: HTMLElement,
  desenhar: Desenhar = desenharComHtmlToImage,
): Promise<string[]> {
  const caixaRaiz = raiz.getBoundingClientRect();
  if (!caixaRaiz.width || !caixaRaiz.height) return [];
  // texto marcado para ficar atrás da figura não entra: parte dele fica escondida de
  // propósito, e o que aparece está na cor que o desenho escolheu
  const lugares = [...raiz.querySelectorAll<HTMLElement>("[data-bloco]")].filter(
    (el) => el.textContent?.trim() && !marcadoAtras(el, raiz),
  );
  if (!lugares.length) return [];
  const largura = raiz.offsetWidth || 1080;
  const alturaRaiz = raiz.offsetHeight || 1350;
  // um quarto do tamanho basta para medir cor e é rápido
  const W = Math.max(1, Math.round(largura / 4));
  const H = Math.max(1, Math.round(alturaRaiz / 4));
  const medidas = lugares.map((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const linhas = [...r.getClientRects()].filter((c) => c.width > 1 && c.height > 1);
    return {
      el,
      lum: luminanciaCss(getComputedStyle(el).color),
      linhas: linhas.map((c) => ({
        x0: ((c.left - caixaRaiz.left) / caixaRaiz.width) * W,
        x1: ((c.right - caixaRaiz.left) / caixaRaiz.width) * W,
        y0: ((c.top - caixaRaiz.top) / caixaRaiz.height) * H,
        y1: ((c.bottom - caixaRaiz.top) / caixaRaiz.height) * H,
      })),
    };
  });
  const copia = raiz.cloneNode(true) as HTMLElement;
  copia.style.transform = "none";
  copia.querySelectorAll<HTMLElement>("[data-bloco], [data-bloco] *").forEach((el) => {
    el.style.setProperty("color", "transparent", "important");
    el.style.setProperty("-webkit-text-fill-color", "transparent", "important");
    el.style.setProperty("text-shadow", "none", "important");
  });
  const palco = document.createElement("div");
  palco.setAttribute("aria-hidden", "true");
  palco.style.cssText = `position:fixed;left:-20000px;top:0;width:${largura}px;height:${alturaRaiz}px;overflow:hidden;pointer-events:none;`;
  palco.appendChild(copia);
  document.body.appendChild(palco);
  let canvas: HTMLCanvasElement;
  try {
    canvas = await desenhar(copia, W, H);
  } finally {
    palco.remove();
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) return [];
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const sx = canvas.width / W;
  const sy = canvas.height / H;
  const trocados: string[] = [];
  for (const m of medidas) {
    if (m.lum === null || !m.linhas.length) continue;
    const atras: number[] = [];
    for (const l of m.linhas) {
      const passo = Math.max(1, Math.floor(Math.min(l.x1 - l.x0, l.y1 - l.y0) / 6));
      for (let y = Math.max(0, Math.floor(l.y0)); y < Math.min(H, Math.ceil(l.y1)); y += passo) {
        for (let x = Math.max(0, Math.floor(l.x0)); x < Math.min(W, Math.ceil(l.x1)); x += passo) {
          const i = (Math.floor(y * sy) * canvas.width + Math.floor(x * sx)) * 4;
          if (pixels[i + 3] < 128) continue;
          atras.push(luminancia(pixels[i], pixels[i + 1], pixels[i + 2]));
        }
      }
    }
    const nova = corLegivel(m.lum, atras);
    if (!nova) continue;
    const antiga = getComputedStyle(m.el).color;
    m.el.style.color = nova.cor;
    if (nova.halo) m.el.style.textShadow = nova.halo;
    // trecho com a mesma cor do texto (ou um destaque que também não se lê) acompanha
    m.el.querySelectorAll<HTMLElement>("*").forEach((filho) => {
      const cor = getComputedStyle(filho).color;
      const lum = luminanciaCss(cor);
      if (cor === antiga || (lum !== null && corLegivel(lum, atras))) filho.style.color = nova.cor;
    });
    trocados.push(m.el.getAttribute("data-bloco") ?? "");
  }
  return trocados;
}

/** Desenho em andamento há mais que isto parou (a função do servidor caiu). */
export const CAMADAS_PARADAS_MS = 10 * 60_000;

/** A última notícia do trabalho: a última gravação ou, sem ela, o começo. */
export const ultimaNoticiaDasCamadas = (job: Pick<CamadasJob, "started_at" | "atualizado_em">) =>
  Date.parse(job.atualizado_em ?? job.started_at);

const parado = (job: CamadasJob, agora: number) =>
  job.status === "running" && agora - ultimaNoticiaDasCamadas(job) > CAMADAS_PARADAS_MS;

/** Desenho em camadas em andamento de verdade (não parado). */
export function camadasEmAndamento(
  job: CamadasJob | null | undefined,
  agora = Date.now(),
): boolean {
  return Boolean(job && job.status === "running" && !parado(job, agora));
}

/** Andamento do desenho em camadas para a tela (null quando não há trabalho). */
export function andamentoDasCamadas(
  job: CamadasJob | null | undefined,
  agora = Date.now(),
): string | null {
  if (!job || !camadasEmAndamento(job, agora)) return null;
  if (job.total === 1) return "Redesenhando este slide no estilo do modelo";
  return `Desenhando os slides no estilo do modelo · ${Math.min(job.done, job.total)} de ${job.total}`;
}

/**
 * O que a pessoa precisa saber quando o desenho não saiu inteiro, com o próximo
 * passo: trocar a IA (quando ela não lê imagem) ou desenhar de novo. Nunca o
 * texto cru do servidor.
 */
export function avisoDasCamadas(
  job: CamadasJob | null | undefined,
  agora = Date.now(),
  /** a fila de pedidos de redesenho (adapted_content.camadas_pendentes) */
  pendentes?: Record<string, unknown> | null,
): { texto: string; acao: "ajustes" | "de_novo" } | null {
  if (!job) return null;
  if (job.status === "error") {
    return {
      texto:
        "Os slides ficaram no desenho simples. Para desenhar no estilo do modelo, escolha em Ajustes › IA uma IA que lê imagem.",
      acao: "ajustes",
    };
  }
  if (parado(job, agora)) {
    const faltam = slidesDoDeNovo(job, agora, pendentes);
    // tudo já desenhado, só o fim não foi gravado: não há o que desenhar de novo
    if (faltam && !faltam.length) return null;
    return {
      texto: !faltam
        ? "O desenho no estilo do modelo parou no meio."
        : faltam.length === 1
          ? "O desenho no estilo do modelo parou no meio: falta 1 slide."
          : `O desenho no estilo do modelo parou no meio: faltam ${faltam.length} slides.`,
      acao: "de_novo",
    };
  }
  const falhas = job.status === "done" ? (job.falhas?.length ?? 0) : 0;
  if (falhas > 0) {
    return {
      texto:
        falhas === 1
          ? "1 slide ficou no desenho simples."
          : `${falhas} slides ficaram no desenho simples.`,
      acao: "de_novo",
    };
  }
  return null;
}

/**
 * Os slides que "Desenhar de novo" pede: no desenho que terminou com falhas, só
 * elas; no que parou no meio, só os alvos que ainda não têm o desenho deste
 * trabalho (pedir a peça inteira redesenharia do original os slides que tinham
 * desenho feito com pedido). null = a peça inteira (trabalho antigo, sem a lista
 * dos alvos, ou nada a desenhar de novo).
 */
export function slidesDoDeNovo(
  job: CamadasJob | null | undefined,
  agora = Date.now(),
  /** a fila de redesenho: pedido que entrou na fila e o trabalho caiu antes dele também falta */
  pendentes?: Record<string, unknown> | null,
): number[] | null {
  if (!job) return null;
  if (job.status === "done") return job.falhas?.length ? [...job.falhas] : null;
  if (!parado(job, agora) || !Array.isArray(job.alvos)) return null;
  const feitos = new Set(job.feitos ?? []);
  const naFila = Object.keys(pendentes ?? {})
    .map(Number)
    .filter((k) => Number.isInteger(k) && k >= 0);
  return [...new Set([...job.alvos, ...naFila])].filter(
    (k) => Number.isInteger(k) && (!feitos.has(k) || naFila.includes(k)),
  );
}

/** O desenho acabou agora há pouco, inteiro: hora do efeito de conclusão. */
export function camadasConcluidasAgora(
  job: CamadasJob | null | undefined,
  agora = Date.now(),
): boolean {
  if (!job || job.status !== "done" || job.falhas?.length || !job.ended_at) return false;
  return agora - Date.parse(job.ended_at) < 90_000;
}
