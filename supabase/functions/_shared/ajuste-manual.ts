// _shared/ajuste-manual.ts: ajuste à mão do slide na página da peça (23/11/2026).
//
// Pedido do Samuel: na Biblioteca, mover o fundo e os textos do slide à mão.
// Desenho aprovado: docs/prototipos/editar-slide-manual.html (fases E1 e E2).
//  - O ajuste fica no próprio slide, em `ajustes.manual`: ONDE cada coisa fica
//    (deslocamento e zoom). Nunca muda a cor nem a foto. O texto escrito à mão no
//    slide (comTextosNoSlide) vai para os campos de texto do próprio slide.
//  - fundo: x e y de 0 a 100 dizem o ponto da foto que fica à vista (50 = centro),
//    z de 1 a 3 é o zoom. `de` é o arquivo da foto em que o corte foi feito: se a
//    foto muda (a IA trocou, o slide virou outra imagem), o corte deixa de valer.
//  - blocos: o deslocamento de cada texto ou imagem, em % da largura (dx) e da
//    altura (dy) do slide. O id é o do bloco no desenho (camadas: o data-bloco;
//    imagem das camadas: "img:<nome>"; editorial: titulo, corpo, chamada).
//  - Salvar cria uma versão da peça ("Com as suas mudanças"), como as do Claude.
// Sem imports: a tela usa o mesmo arquivo (src/lib/ajuste-manual.ts).

export interface FundoManual {
  x: number;
  y: number;
  z: number;
  /** arquivo da foto em que o corte foi feito (bucket renders) */
  de: string;
}

export interface DeslocamentoManual {
  dx: number;
  dy: number;
}

export interface AjusteManual {
  fundo?: FundoManual;
  blocos?: Record<string, DeslocamentoManual>;
  /**
   * Elementos excluídos do slide (texto, imagem, grafismo, a foto de fundo): somem
   * da tela e da arte, mas o texto continua guardado na peça e volta com "Mostrar
   * de novo" ou "Voltar ao original deste slide".
   */
  ocultos?: string[];
  /**
   * Quem saiu junto com cada excluído, no mesmo clique (o cartão → os textos de dentro;
   * revisão do Lote 65): "Mostrar de novo" do cartão traz só esses, nunca um texto que a
   * pessoa tinha excluído antes, separado. Só ids que estão em `ocultos`.
   */
  juntos?: Record<string, string[]>;
  /** a ordem das camadas (z-index) de cada elemento reordenado; o fundo fica sempre atrás */
  ordem?: Record<string, number>;
  /** o tamanho de cada elemento (escala; x e y iguais = proporção mantida). O fundo usa o zoom. */
  tamanhos?: Record<string, { x: number; y: number }>;
  /**
   * O enquadramento da foto dentro da moldura dela (a imagem do cartão): o ponto
   * à vista (x, y de 0 a 100) e o zoom (z), como o fundo. A moldura não sai do lugar.
   */
  enquadros?: Record<string, EnquadroManual>;
}

/** Enquadramento de uma foto de cartão. `de`: o arquivo da foto em que foi feito
 * (foto trocada = enquadramento recomeça, como o corte do fundo); sem `de`, vale sempre. */
export interface EnquadroManual {
  x: number;
  y: number;
  z: number;
  de?: string;
}

export const TAMANHO_MIN = 0.2;
export const TAMANHO_MAX = 4;

export const ZOOM_MIN = 1;
export const ZOOM_MAX = 3;
/** blocos por slide (um desenho em camadas tem uns poucos) */
export const BLOCOS_MAX = 40;
/** id de bloco aceito: o que o desenho usa, curto e sem nada que vire seletor perigoso */
export const ID_DE_BLOCO = /^[A-Za-z0-9_-]{1,40}(?::[A-Za-z0-9_-]{1,40})?$/;
/** slides por envio */
export const SLIDES_POR_ENVIO_MAX = 30;

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const arred = (v: number) => Math.round(v * 100) / 100;
const entre = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * O ajuste como deve ser guardado: números no intervalo, ids válidos, nada que
 * não mude o slide. null = sem ajuste (o slide volta ao que a IA fez).
 */
export function limparAjusteManual(bruto: unknown): AjusteManual | null {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return null;
  const b = bruto as Record<string, unknown>;
  const out: AjusteManual = {};

  const f = b.fundo && typeof b.fundo === 'object' ? (b.fundo as Record<string, unknown>) : null;
  if (f && typeof f.de === 'string' && f.de.trim() && f.de.length <= 300) {
    const x = numero(f.x), y = numero(f.y), z = numero(f.z);
    if (x !== null && y !== null && z !== null) {
      const fundo = { x: arred(entre(x, 0, 100)), y: arred(entre(y, 0, 100)), z: arred(entre(z, ZOOM_MIN, ZOOM_MAX)), de: f.de };
      if (fundo.x !== 50 || fundo.y !== 50 || fundo.z !== 1) out.fundo = fundo;
    }
  }

  const bl = b.blocos && typeof b.blocos === 'object' && !Array.isArray(b.blocos) ? (b.blocos as Record<string, unknown>) : null;
  if (bl) {
    const blocos: Record<string, DeslocamentoManual> = {};
    for (const [id, valor] of Object.entries(bl).slice(0, BLOCOS_MAX)) {
      if (!ID_DE_BLOCO.test(id) || !valor || typeof valor !== 'object') continue;
      const dx = numero((valor as Record<string, unknown>).dx), dy = numero((valor as Record<string, unknown>).dy);
      if (dx === null || dy === null) continue;
      const d = { dx: arred(entre(dx, -100, 100)), dy: arred(entre(dy, -100, 100)) };
      if (d.dx || d.dy) blocos[id] = d;
    }
    if (Object.keys(blocos).length) out.blocos = blocos;
  }

  if (Array.isArray(b.ocultos)) {
    const ocultos = [...new Set(b.ocultos.filter((id): id is string => typeof id === 'string' && ID_DE_BLOCO.test(id)))]
      .slice(0, BLOCOS_MAX)
      .sort();
    if (ocultos.length) out.ocultos = ocultos;
  }

  const ju = b.juntos && typeof b.juntos === 'object' && !Array.isArray(b.juntos) ? (b.juntos as Record<string, unknown>) : null;
  if (ju && out.ocultos) {
    const fora = new Set(out.ocultos);
    const juntos: Record<string, string[]> = {};
    for (const [id, lista] of Object.entries(ju).slice(0, BLOCOS_MAX)) {
      if (!fora.has(id) || !Array.isArray(lista)) continue;
      const membros = [...new Set(lista.filter((m): m is string => typeof m === 'string' && m !== id && fora.has(m)))].sort();
      if (membros.length) juntos[id] = membros;
    }
    if (Object.keys(juntos).length) out.juntos = juntos;
  }

  const or = b.ordem && typeof b.ordem === 'object' && !Array.isArray(b.ordem) ? (b.ordem as Record<string, unknown>) : null;
  if (or) {
    const ordem: Record<string, number> = {};
    for (const [id, z] of Object.entries(or).slice(0, BLOCOS_MAX)) {
      const n = numero(z);
      if (ID_DE_BLOCO.test(id) && id !== 'fundo' && n !== null) ordem[id] = Math.round(entre(n, -99, 999));
    }
    if (Object.keys(ordem).length) out.ordem = ordem;
  }

  const ta = b.tamanhos && typeof b.tamanhos === 'object' && !Array.isArray(b.tamanhos) ? (b.tamanhos as Record<string, unknown>) : null;
  if (ta) {
    const tamanhos: Record<string, { x: number; y: number }> = {};
    for (const [id, v] of Object.entries(ta).slice(0, BLOCOS_MAX)) {
      if (!ID_DE_BLOCO.test(id) || id === 'fundo' || !v || typeof v !== 'object') continue;
      const x = numero((v as Record<string, unknown>).x), y = numero((v as Record<string, unknown>).y);
      if (x === null || y === null) continue;
      const t = {
        x: Math.round(entre(x, TAMANHO_MIN, TAMANHO_MAX) * 1000) / 1000,
        y: Math.round(entre(y, TAMANHO_MIN, TAMANHO_MAX) * 1000) / 1000,
      };
      if (t.x !== 1 || t.y !== 1) tamanhos[id] = t;
    }
    if (Object.keys(tamanhos).length) out.tamanhos = tamanhos;
  }

  const en = b.enquadros && typeof b.enquadros === 'object' && !Array.isArray(b.enquadros) ? (b.enquadros as Record<string, unknown>) : null;
  if (en) {
    const enquadros: Record<string, EnquadroManual> = {};
    for (const [id, v] of Object.entries(en).slice(0, BLOCOS_MAX)) {
      if (!/^img:[A-Za-z0-9_-]{1,40}$/.test(id) || !v || typeof v !== 'object') continue;
      const o = v as Record<string, unknown>;
      const x = numero(o.x), y = numero(o.y), z = numero(o.z);
      if (x === null || y === null || z === null) continue;
      const e: EnquadroManual = { x: arred(entre(x, 0, 100)), y: arred(entre(y, 0, 100)), z: arred(entre(z, ZOOM_MIN, ZOOM_MAX)) };
      if (typeof o.de === 'string' && o.de.trim() && o.de.length <= 300) e.de = o.de;
      if (e.x !== 50 || e.y !== 50 || e.z !== 1) enquadros[id] = e;
    }
    if (Object.keys(enquadros).length) out.enquadros = enquadros;
  }

  return out.fundo || out.blocos || out.ocultos || out.ordem || out.tamanhos || out.enquadros ? out : null;
}

/** Os dois ajustes deixam o slide igual? */
export function mesmoAjuste(a: AjusteManual | null | undefined, b: AjusteManual | null | undefined): boolean {
  const ordenado = (v: AjusteManual | null) =>
    v
      ? JSON.stringify([
          v.fundo ? [v.fundo.x, v.fundo.y, v.fundo.z, v.fundo.de] : null,
          Object.keys(v.blocos ?? {}).sort().map((k) => [k, v.blocos![k].dx, v.blocos![k].dy]),
          v.ocultos ?? [],
          Object.keys(v.ordem ?? {}).sort().map((k) => [k, v.ordem![k]]),
          Object.keys(v.tamanhos ?? {}).sort().map((k) => [k, v.tamanhos![k].x, v.tamanhos![k].y]),
          Object.keys(v.enquadros ?? {}).sort().map((k) => [k, v.enquadros![k].x, v.enquadros![k].y, v.enquadros![k].z, v.enquadros![k].de ?? null]),
        ])
      : 'null';
  return ordenado(limparAjusteManual(a ?? null)) === ordenado(limparAjusteManual(b ?? null));
}

/** O ajuste guardado no slide (o que estiver fora do formato não conta). */
export function ajusteDoSlide(slide: unknown): AjusteManual | null {
  const ajustes = (slide as { ajustes?: { manual?: unknown } } | null)?.ajustes;
  return limparAjusteManual(ajustes?.manual ?? null);
}

/** O slide com o ajuste novo (null tira o ajuste); os outros ajustes do slide ficam. */
export function comAjusteNoSlide<T extends Record<string, unknown>>(slide: T, ajuste: AjusteManual | null): T {
  const ajustes = { ...((slide.ajustes as Record<string, unknown> | undefined) ?? {}) };
  if (ajuste) ajustes.manual = ajuste;
  else delete ajustes.manual;
  const out: Record<string, unknown> = { ...slide };
  if (Object.keys(ajustes).length) out.ajustes = ajustes;
  else delete out.ajustes;
  return out as T;
}

/** "slide 2" / "slides 1 e 3" / "slides 1, 2 e 4" (números contados de 1). */
export function listaDeSlides(numeros: number[], unidade = 'slide'): string {
  const n = [...new Set(numeros)].sort((a, b) => a - b);
  if (!n.length) return '';
  if (n.length === 1) return `${unidade} ${n[0]}`;
  return `${unidade}s ${n.slice(0, -1).join(', ')} e ${n[n.length - 1]}`;
}

/** A frase da versão: "Ajuste à mão no slide 2". */
export function oQueDoAjuste(numeros: number[], unidade = 'slide'): string {
  const lista = listaDeSlides(numeros, unidade);
  if (!lista) return 'Ajuste à mão';
  return `Ajuste à mão ${new Set(numeros).size > 1 ? 'nos' : 'no'} ${lista}`;
}

// ── a foto de fundo do desenho em camadas ───────────────────────────────────
// O fundo de um slide de modelo nem sempre se chama "fundo": no modelo com foto
// sangrada, a foto do slide (data-img="foto") cobre o slide inteiro, com um
// degradê por cima (peça f06e6c30 do TESTE 2, 23/11/2026). O fundo é a imagem
// que cobre o desenho todo; ela tem corte e zoom, e não se move como caixa.

const estiloDe = (tag: string) => (/\sstyle\s*=\s*"([^"]*)"/i.exec(tag)?.[1] ?? '').toLowerCase().replace(/\s+/g, '');
const valorPx = (estilo: string, prop: string) => {
  const m = new RegExp(`(?:^|;)${prop}:(-?[\\d.]+)(px|%)?(?:;|$)`).exec(estilo);
  return m ? { v: Number(m[1]), u: m[2] ?? 'px' } : null;
};

/** Nome (data-img) da imagem que cobre o desenho inteiro, ou null. */
export function imagemDeFundoDasCamadas(html: string, largura: number, altura: number): string | null {
  // a imagem chamada "fundo" é o fundo onde estiver
  if (/<img\b[^>]*\sdata-img\s*=\s*"fundo"/i.test(html)) return 'fundo';
  for (const tag of imagensNaRaiz(html)) {
    const nome = /\sdata-img\s*=\s*"([A-Za-z0-9_-]{1,40})"/i.exec(tag)?.[1];
    if (!nome) continue;
    if (nome === 'fundo') return nome;
    const e = estiloDe(tag);
    const inset0 = /(?:^|;)inset:0(?:px)?(?:;|$)/.test(e);
    const ponta = (p: string) => {
      const v = valorPx(e, p);
      return !v || v.v === 0;
    };
    const cobre = (p: string, total: number) => {
      const v = valorPx(e, p);
      return Boolean(v && (v.u === '%' ? v.v >= 98 : v.v >= total * 0.98));
    };
    const esticada = ['left', 'top', 'right', 'bottom'].every((p) => valorPx(e, p)?.v === 0);
    if ((inset0 || esticada || (ponta('left') && ponta('top'))) && (inset0 || esticada || (cobre('width', largura) && cobre('height', altura)))) {
      return nome;
    }
  }
  return null;
}

const VAZIAS = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'source', 'wbr']);

/**
 * As <img> que são filhas diretas da raiz do desenho (o primeiro elemento): só
 * elas podem ser o fundo. Foto com inset:0 dentro de um cartão cobre o cartão,
 * não o slide.
 */
function imagensNaRaiz(html: string): string[] {
  const out: string[] = [];
  let nivel = 0;
  for (const m of html.matchAll(/<(\/?)([A-Za-z][\w-]*)\b[^>]*?(\/?)>/g)) {
    const [tag, fecha, nome, autoFecha] = m;
    const n = nome.toLowerCase();
    if (fecha) {
      nivel = Math.max(0, nivel - 1);
      continue;
    }
    if (n === 'img' && nivel === 1) out.push(tag);
    if (!autoFecha && !VAZIAS.has(n)) nivel += 1;
  }
  return out;
}

// ── o texto escrito à mão no slide ──────────────────────────────────────────

/** id do texto: o data-bloco das camadas ou, no editorial, titulo e corpo. */
export const TEXTO_MAX = 400;
export const TEXTOS_EDITORIAIS = ['titulo', 'corpo'] as const;

/** O texto sem as marcas do desenho: negrito (**) e destaque de cor ([[ ]]). */
const semMarcas = (t: string) => t.replace(/\*\*|\[\[|\]\]/g, '');

/** Limpa o que a pessoa digitou: sem espaço sobrando nem linha vazia repetida. */
export function limparTexto(bruto: string): string {
  return bruto
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/**
 * O slide com os textos novos. Camadas (slide com `blocks`): o texto de cada
 * bloco. Editorial: a manchete (capa) ou título e corpo (um parágrafo por
 * linha). O negrito (**) de um trecho que a pessoa não mudou fica.
 */
export function comTextosNoSlide<T extends Record<string, unknown>>(slide: T, textos: Record<string, string>, capa: boolean): T {
  const out: Record<string, unknown> = { ...slide };
  const blocos = slide.blocks && typeof slide.blocks === 'object' ? (slide.blocks as Record<string, string>) : null;
  if (blocos) {
    const novos = { ...blocos };
    for (const [id, t] of Object.entries(textos)) {
      if (id in novos) novos[id] = semMarcas(novos[id] ?? '') === t ? novos[id] : t;
    }
    out.blocks = novos;
    return out as T;
  }
  const paragrafos = Array.isArray(slide.paragraphs) ? (slide.paragraphs as string[]) : [];
  if (capa) {
    if (typeof textos.titulo !== 'string') return out as T;
    const antes = paragrafos.join(' ');
    const manchete = semMarcas(antes) === textos.titulo ? antes : textos.titulo;
    out.paragraphs = [manchete];
    out.text = manchete;
    return out as T;
  }
  // peça antiga sem título e parágrafos guardados: os dois saem do texto corrido
  // (primeira linha = título), para mudar um sem perder o outro
  const linhas = String(slide.text ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
  if (typeof slide.title !== 'string' || !slide.title) out.title = linhas[0] ?? '';
  if (!paragrafos.length) out.paragraphs = linhas.slice(1);
  if (typeof textos.titulo === 'string') out.title = textos.titulo;
  if (typeof textos.corpo === 'string') {
    out.paragraphs = textos.corpo
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l, i) => (paragrafos[i] && semMarcas(paragrafos[i]) === l ? paragrafos[i] : l));
  }
  const titulo = typeof out.title === 'string' ? out.title : '';
  out.text = [titulo, ...((out.paragraphs as string[] | undefined) ?? []).map(semMarcas)].filter(Boolean).join('\n');
  return out as T;
}

export interface RegrasDoTexto {
  headlineMax: number;
  titleMax: number;
  paragraphMax: number;
  paragraphsMax: number;
}

/**
 * Confere e limpa os textos de um slide antes de gravar. Devolve os textos
 * limpos ou a frase do problema (para a pessoa). Camadas: só blocos que o slide
 * tem. Editorial: titulo (capa: a manchete) e corpo, nos limites do formato.
 */
export function conferirTextos(
  slide: Record<string, unknown>,
  bruto: unknown,
  capa: boolean,
  regras: RegrasDoTexto,
): { textos: Record<string, string> } | { erro: string } {
  if (!bruto || typeof bruto !== 'object' || Array.isArray(bruto)) return { erro: 'Texto inválido.' };
  const blocos = slide.blocks && typeof slide.blocks === 'object' ? (slide.blocks as Record<string, unknown>) : null;
  const textos: Record<string, string> = {};
  for (const [id, valor] of Object.entries(bruto as Record<string, unknown>)) {
    if (typeof valor !== 'string' || !ID_DE_BLOCO.test(id)) return { erro: 'Texto inválido.' };
    const t = limparTexto(valor);
    if (!t) return { erro: 'Um texto ficou vazio. Escreva algo ou desfaça.' };
    if (t.length > TEXTO_MAX) return { erro: `Um texto passou de ${TEXTO_MAX} letras. Encurte e salve de novo.` };
    if (blocos) {
      if (!(id in blocos)) return { erro: 'Um dos textos não existe mais neste slide. Feche o ajuste e abra de novo.' };
    } else if (!(TEXTOS_EDITORIAIS as readonly string[]).includes(id) || (capa && id !== 'titulo')) {
      return { erro: 'Um dos textos não existe neste slide. Feche o ajuste e abra de novo.' };
    } else if (id === 'titulo') {
      const max = capa ? regras.headlineMax : regras.titleMax;
      if (t.length > max) return { erro: `${capa ? 'A manchete' : 'O título'} passou de ${max} letras. Encurte e salve de novo.` };
    } else {
      const linhas = t.split('\n');
      if (linhas.length > regras.paragraphsMax) {
        return { erro: `O corpo leva até ${regras.paragraphsMax} parágrafos (um por linha). Junte as linhas e salve de novo.` };
      }
      if (linhas.some((l) => l.length > regras.paragraphMax)) {
        return { erro: `Cada parágrafo do corpo leva até ${regras.paragraphMax} letras. Encurte e salve de novo.` };
      }
    }
    textos[id] = t;
  }
  return { textos };
}

/** O texto de agora no slide (sem negrito), para saber se a pessoa mudou. */
export function textoAtualDoSlide(slide: Record<string, unknown>, id: string, capa: boolean): string {
  const blocos = slide.blocks && typeof slide.blocks === 'object' ? (slide.blocks as Record<string, unknown>) : null;
  if (blocos) return limparTexto(semMarcas(String(blocos[id] ?? '')));
  const paragrafos = Array.isArray(slide.paragraphs) ? (slide.paragraphs as unknown[]).map(String) : [];
  if (id === 'titulo') return limparTexto(semMarcas(capa ? paragrafos.join(' ') || String(slide.text ?? '') : String(slide.title ?? '')));
  if (id === 'corpo') return limparTexto(semMarcas(paragrafos.join('\n')));
  return '';
}

// ── grupos, excluídos e tamanhos (movidos de src/lib/ajuste-manual.ts no Lote 68) ──
// Puros: a tela (o arrasto) e o conector do Claude (peca_editar) usam as mesmas regras.

export interface Caixa {
  l: number;
  t: number;
  w: number;
  h: number;
}

/** O ajuste com o tamanho novo do elemento (1 × 1 tira). */
export function comTamanho(
  ajuste: AjusteManual | null,
  id: string,
  t: { x: number; y: number },
): AjusteManual {
  const tamanhos = { ...(ajuste?.tamanhos ?? {}) };
  if (Math.abs(t.x - 1) < 0.001 && Math.abs(t.y - 1) < 0.001) delete tamanhos[id];
  else tamanhos[id] = { x: t.x, y: t.y };
  const out: AjusteManual = { ...(ajuste ?? {}) };
  if (Object.keys(tamanhos).length) out.tamanhos = tamanhos;
  else delete out.tamanhos;
  return out;
}

/** O ajuste com o elemento excluído (oculto = true) ou de volta (false). */
export function comOculto(ajuste: AjusteManual | null, id: string, oculto: boolean): AjusteManual {
  return comOcultos(ajuste, [id], oculto);
}

/** O ajuste com vários elementos excluídos (oculto = true) ou de volta (false) de uma vez. */
export function comOcultos(
  ajuste: AjusteManual | null,
  ids: readonly string[],
  oculto: boolean,
): AjusteManual {
  const atual = new Set(ajuste?.ocultos ?? []);
  for (const id of ids) {
    if (oculto) atual.add(id);
    else atual.delete(id);
  }
  const out: AjusteManual = { ...(ajuste ?? {}) };
  if (atual.size) out.ocultos = [...atual].sort();
  else delete out.ocultos;
  // quem saiu junto só vale para quem segue excluído
  const juntos: Record<string, string[]> = {};
  for (const [lider, membros] of Object.entries(ajuste?.juntos ?? {})) {
    if (!atual.has(lider)) continue;
    const ficam = membros.filter((m) => atual.has(m));
    if (ficam.length) juntos[lider] = ficam;
  }
  if (Object.keys(juntos).length) out.juntos = juntos;
  else delete out.juntos;
  return out;
}

/**
 * O ajuste com o elemento excluído e, no mesmo clique, os de dentro dele (`membros`, os
 * que ainda estavam à vista): ficam marcados como saídos juntos (`juntos`).
 */
export function comExcluidosJuntos(
  ajuste: AjusteManual | null,
  lider: string,
  membros: readonly string[],
): AjusteManual {
  const out = comOcultos(ajuste, [lider, ...membros], true);
  const juntos = { ...(out.juntos ?? {}) };
  if (membros.length) juntos[lider] = [...new Set(membros)].sort();
  else delete juntos[lider];
  if (Object.keys(juntos).length) out.juntos = juntos;
  else delete out.juntos;
  return out;
}

/** "Mostrar de novo": o excluído volta com os que saíram junto com ele, e só esses. */
export function comMostradoDeNovo(ajuste: AjusteManual | null, lider: string): AjusteManual {
  const fora = new Set(ajuste?.ocultos ?? []);
  const voltam = [lider, ...(ajuste?.juntos?.[lider] ?? []).filter((m) => fora.has(m))];
  return comOcultos(ajuste, voltam, false);
}

// ── o que fica dentro de um elemento anda com ele (teste do Lote 64, 24/11/2026) ──
// Na peça 90eb111f o cartão com 5 linhas de rótulo e valor se movia e os textos de
// dentro ficavam parados: o slide desmontava. Agora o texto (ou o elemento menor) cujo
// centro está dentro da caixa de um elemento que não é texto, no começo do gesto, anda,
// cresce e sai junto com ele. Mover só o texto continua como era.

/** Um alvo do slide e a caixa dele em % do slide (como está na tela no começo do gesto). */
export interface CaixaDoAlvo {
  id: string;
  caixa: Caixa;
  /** texto da peça (nunca leva ninguém junto; cresce sem deformar) */
  texto: boolean;
}

const centroDentro = (c: Caixa, d: Caixa) => {
  const cx = c.l + c.w / 2;
  const cy = c.t + c.h / 2;
  return cx > d.l && cx < d.l + d.w && cy > d.t && cy < d.t + d.h;
};

/**
 * Quem anda junto com o elemento `lider`: os textos e os elementos menores com o centro
 * dentro da caixa dele, e o que estiver dentro desses (o cartão grande leva os cartões
 * pequenos e os textos deles). Texto e fundo não levam ninguém. Sem o próprio líder.
 */
export function quemVaiJunto(lider: string, alvos: readonly CaixaDoAlvo[]): string[] {
  const l = alvos.find((a) => a.id === lider);
  if (!l || l.texto || lider === 'fundo') return [];
  const area = (c: Caixa) => c.w * c.h;
  const grupo = new Set<string>();
  const fila: CaixaDoAlvo[] = [l];
  while (fila.length) {
    const pai = fila.shift()!;
    for (const a of alvos) {
      if (a.id === lider || a.id === 'fundo' || grupo.has(a.id)) continue;
      if (!centroDentro(a.caixa, pai.caixa)) continue;
      // elemento do mesmo tamanho ou maior não é "de dentro" (dois cartões vizinhos que se cruzam)
      if (!a.texto && area(a.caixa) >= area(pai.caixa)) continue;
      grupo.add(a.id);
      if (!a.texto) fila.push(a);
    }
  }
  return alvos.filter((a) => grupo.has(a.id)).map((a) => a.id);
}

/**
 * O ajuste com o grupo deslocado (dx, dy em % do slide) a partir do deslocamento que
 * cada um tinha em `de` (o ajuste do começo do gesto; sem ele, o de agora).
 */
export function comGrupoDeslocado(
  ajuste: AjusteManual | null,
  ids: readonly string[],
  dx: number,
  dy: number,
  de: AjusteManual | null = ajuste,
): AjusteManual {
  const blocos = { ...(ajuste?.blocos ?? {}) };
  for (const id of ids) {
    const b0 = de?.blocos?.[id] ?? { dx: 0, dy: 0 };
    blocos[id] = { dx: b0.dx + dx, dy: b0.dy + dy };
  }
  return { ...(ajuste ?? {}), blocos };
}

/** Um membro do grupo no começo do gesto: o centro em % do slide. */
export interface MembroDoGrupo {
  id: string;
  cx: number;
  cy: number;
  texto: boolean;
}

/**
 * O ajuste com o líder no tamanho `novo` e o grupo crescendo junto, em volta do centro
 * do líder (`lider.cx`, `lider.cy`, em % do slide; `t0`, o tamanho dele no começo): cada
 * membro se afasta (ou se aproxima) do centro na mesma proporção e cresce junto. Texto
 * cresce sem deformar (a menor das duas proporções: a letra cabe no cartão). `de` é o
 * ajuste do começo do gesto, de onde saem o lugar e o tamanho de cada membro.
 */
export function comGrupoNoTamanho(
  ajuste: AjusteManual | null,
  de: AjusteManual | null,
  lider: { id: string; cx: number; cy: number; t0: { x: number; y: number } },
  novo: { x: number; y: number },
  membros: readonly MembroDoGrupo[],
): AjusteManual {
  let out = comTamanho(ajuste, lider.id, novo);
  const fx = novo.x / (lider.t0.x || 1);
  const fy = novo.y / (lider.t0.y || 1);
  const preso = (v: number) => Math.min(TAMANHO_MAX, Math.max(TAMANHO_MIN, v));
  const blocos = { ...(out.blocos ?? {}) };
  for (const m of membros) {
    const b0 = de?.blocos?.[m.id] ?? { dx: 0, dy: 0 };
    blocos[m.id] = {
      dx: b0.dx + (m.cx - lider.cx) * (fx - 1),
      dy: b0.dy + (m.cy - lider.cy) * (fy - 1),
    };
    const t0 = de?.tamanhos?.[m.id] ?? { x: 1, y: 1 };
    const s = m.texto ? { x: Math.min(fx, fy), y: Math.min(fx, fy) } : { x: fx, y: fy };
    out = comTamanho(out, m.id, { x: preso(t0.x * s.x), y: preso(t0.y * s.y) });
  }
  return { ...out, blocos };
}
