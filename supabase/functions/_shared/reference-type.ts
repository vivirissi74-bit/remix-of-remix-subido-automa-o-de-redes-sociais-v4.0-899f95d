// _shared/reference-type.ts — a tipografia do post original MEDIDA nos pixels.
//
// Até 13/11/2026 o tamanho da letra, a entrelinha e a caixa de cada texto eram
// o que a IA de visão dizia olhando a imagem. Medido no modelo da Riachuelo, ela
// errava o tamanho em cerca de 30% para menos (corpo 1,9 onde o post tinha 2,7)
// e não informava a entrelinha: a cópia saía com letra miúda, sobra de branco e
// manchete encolhida. Remendo no desenho (crescer cada parágrafo até encher a
// caixa) deixava parágrafos irmãos com tamanhos diferentes.
//
// Aqui a IA só diz ONDE está cada texto. O resto é medido:
// - a faixa do corpo de cada linha (a altura do "x", ou da maiúscula quando o
//   texto é todo em caixa alta), pela densidade de tinta linha a linha;
// - a linha de base de cada linha, e daí a entrelinha e o espaço entre itens;
// - as bordas da tinta, e daí a caixa e o alinhamento.
// Depois, uma escala única para o post: blocos do mesmo estilo ficam com o mesmo
// tamanho e a mesma entrelinha em todos os slides (harmonizeType).
//
// A caixa de um bloco medido segue UMA convenção: é a pilha das caixas de linha
// do texto original (linhas × entrelinha), com a linha de base a 0,26 em abaixo
// do meio de cada linha. O desenho põe o texto novo com a mesma entrelinha e ele
// cai nas mesmas linhas de base.
//
// Puro (sem rede e sem Deno): testado no vitest em src/lib/reference-type.test.ts.

import { blockColors, type Pixels, type PlanBlock, type PlanSlide } from './reference-plan.ts';

/** Imagem em RGB565 (2 bytes por ponto), na largura de análise (1080). */
export interface FinePixels {
  data: Uint16Array;
  width: number;
  height: number;
}

/** RGBA (4 bytes por ponto) → RGB565. Guarda a imagem inteira em metade da memória de um cinza+cor. */
export function packPixels(rgba: Uint8Array | Uint8ClampedArray, width: number, height: number): FinePixels {
  const data = new Uint16Array(width * height);
  for (let i = 0, j = 0; i < data.length; i++, j += 4) {
    data[i] = ((rgba[j] >> 3) << 11) | ((rgba[j + 1] >> 2) << 5) | (rgba[j + 2] >> 3);
  }
  return { data, width, height };
}

/** Altura do "x" ÷ tamanho da letra, na média das fontes de texto (Inter 0,55; Georgia 0,48). */
export const X_RATIO = 0.52;
/** Altura da maiúscula ÷ tamanho da letra (varia pouco: 0,69 a 0,73). */
export const CAP_RATIO = 0.71;
/** Entrelinha de um bloco de uma linha só, quando o post não dá outra. */
export const DEFAULT_LEADING = 1.2;
/**
 * Da linha de base ao meio da caixa de linha, em em. No CSS a área da fonte
 * (subida + descida) fica centrada na linha, e a base cai (subida − descida) ÷ 2
 * abaixo do meio: 0,35 na Arial, 0,36 na Inter, 0,33 na Georgia. O desenho
 * corrige a diferença para a fonte em uso (medida no canvas).
 */
export const BASE_SHIFT = 0.35;

const TEXT = new Set(['manchete', 'texto', 'numero', 'rotulo', 'botao']);
const isText = (block: Pick<PlanBlock, 'papel'>) => TEXT.has(block.papel);
const round2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

type Box = Pick<PlanBlock, 'x' | 'y' | 'l' | 'a'>;

/** O que a medição achou num bloco de texto. Distâncias em pontos da imagem. */
export interface TypeMeasure {
  /** a faixa medida é a altura do "x" (texto com minúsculas) ou a da maiúscula */
  medida: 'x' | 'cap';
  /** altura da faixa do corpo */
  corpo: number;
  /** linha de base de cada linha, de cima para baixo */
  bases: number[];
  /** distância entre linhas de base dentro do parágrafo (2 linhas ou mais) */
  passo: number | null;
  /** espaço a mais entre parágrafos ou itens de lista, além do passo */
  entre: number | null;
  /** bordas da tinta */
  esquerda: number;
  direita: number;
  alinhamento: 'esquerda' | 'centro' | 'direita' | null;
  /**
   * A cor da letra: a que mais aparece entre os pontos de tinta cheia das faixas
   * de linha. Só quando a medida foi feita pelo fundo (tinta = o que difere dele);
   * medida que partiu da cor que a IA disse não confirma cor nenhuma (null).
   * `applyMeasuredType` só a usa onde a medida de cor por área não achou nada.
   */
  cor: string | null;
}

interface Band {
  top: number;
  base: number;
  /** densidade típica da faixa (soma de tinta por linha de pontos) */
  level: number;
  left: number;
  right: number;
}

/** A janela em que se procura a tinta do bloco: a caixa da IA com folga, sem entrar nos vizinhos. */
function windowOf(px: FinePixels, block: PlanBlock, others: PlanBlock[], markers: Box[] = []) {
  const W = px.width;
  const H = px.height;
  const toPx = (box: Box) => ({
    x0: (box.x / 100) * W,
    x1: ((box.x + box.l) / 100) * W,
    y0: (box.y / 100) * H,
    y1: ((box.y + box.a) / 100) * H,
  });
  const own = toPx(block);
  // etiqueta e botão (fundo próprio): a tinta fica dentro da pílula, sem folga
  const margin = block.fundo ? 0 : 0.02 * W;
  let x0 = own.x0 - margin;
  let x1 = own.x1 + margin;
  let y0 = own.y0 - margin * 0.75;
  let y1 = own.y1 + margin * 0.75;
  const cx = (own.x0 + own.x1) / 2;
  const cy = (own.y0 + own.y1) / 2;
  // as caixas dos outros textos que dividem a coluna com este bloco
  const textos: { y0: number; y1: number }[] = [];
  for (const other of others) {
    if (other.id === block.id) continue;
    const o = toPx(other);
    if (isText(other) && Math.min(o.x1, own.x1) - Math.max(o.x0, own.x0) > 0) textos.push({ y0: o.y0, y1: o.y1 });
    // o que fica ATRÁS do bloco (foto de fundo, painel de cor) não é vizinho
    const behind = o.x0 <= own.x0 + 1 && o.x1 >= own.x1 - 1 && o.y0 <= own.y0 + 1 && o.y1 >= own.y1 - 1;
    if (behind && !isText(other)) continue;
    const overX = Math.min(o.x1, own.x1) - Math.max(o.x0, own.x0);
    const overY = Math.min(o.y1, own.y1) - Math.max(o.y0, own.y0);
    // vizinho acima ou abaixo: o limite é o meio do vão entre as duas caixas
    if (overX > 0 && o.y0 > cy) y1 = Math.min(y1, Math.max(cy, (own.y1 + o.y0) / 2));
    else if (overX > 0 && o.y1 < cy) y0 = Math.max(y0, Math.min(cy, (own.y0 + o.y1) / 2));
    else if (overY > 0 && o.x0 > cx) x1 = Math.min(x1, Math.max(cx, (own.x1 + o.x0) / 2));
    else if (overY > 0 && o.x1 < cx) x0 = Math.max(x0, Math.min(cx, (own.x0 + o.x1) / 2));
  }
  // Ícone desenhado ao lado do texto (o marcador de cada item) não é tinta do
  // texto: a janela para na borda dele. Sem isso a caixa medida começava no
  // ícone e ele era desenhado por cima da primeira letra (13/11/2026). Lista
  // com marcador de texto fica como está: ali o símbolo faz parte do bloco.
  if (!block.marcador) {
    const gap = 0.004 * W;
    for (const marker of markers) {
      const m = toPx(marker);
      if (Math.min(m.y1, y1) - Math.max(m.y0, y0) <= 0) continue;
      const center = (m.x0 + m.x1) / 2;
      if (center < cx && m.x1 > x0) x0 = Math.max(x0, Math.min(cx, m.x1 + gap));
      else if (center > cx && m.x0 < x1) x1 = Math.min(x1, Math.max(cx, m.x0 - gap));
    }
  }
  return {
    x0: clamp(Math.floor(x0), 0, W - 1),
    x1: clamp(Math.ceil(x1), 1, W),
    y0: clamp(Math.floor(y0), 0, H - 1),
    y1: clamp(Math.ceil(y1), 1, H),
    own,
    textos,
  };
}

const rgbOf = (hex: string) => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
});

/** Um canal de 5 ou 6 bits de volta a 0–255 (31 e 63 viram 255: branco continua branco). */
const full5 = (v: number) => Math.round((v * 255) / 31);
const full6 = (v: number) => Math.round((v * 255) / 63);
const hex2 = (v: number) => Math.round(v).toString(16).padStart(2, '0');

/**
 * A cor da letra de um bloco medido pelo fundo: entre os pontos de tinta cheia
 * (0,75 ou mais) dentro das faixas de linha, a cor que mais aparece (faixas de 16
 * tons por canal), na média dela. A borda suavizada da letra se espalha por
 * muitas faixas e perde; a palavra em destaque no meio do texto é minoria e
 * perde também. Linha clara e fina num fundo escuro, em caixa larga, ocupa
 * menos de 1,5% da caixa: a medida de cor por área (blockColors) não a via e
 * ficava a cor que a IA chutou. null com menos de 8 pontos na cor vencedora.
 */
function inkColor(
  px: FinePixels,
  win: { x0: number; y0: number },
  ink: Float32Array,
  w: number,
  lines: Band[],
): string | null {
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  for (const line of lines) {
    const y0 = Math.max(0, Math.floor(line.top));
    const y1 = Math.ceil(line.base);
    const x0 = Math.max(0, Math.floor(line.left));
    const x1 = Math.min(w, Math.ceil(line.right));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        if (!(ink[y * w + x] >= 0.75)) continue;
        const v = px.data[(win.y0 + y) * px.width + win.x0 + x];
        const key = ((v >> 12) << 8) | (((v >> 7) & 15) << 4) | ((v >> 1) & 15);
        const bucket = counts.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
        bucket.n += 1;
        bucket.r += full5(v >> 11);
        bucket.g += full6((v >> 5) & 63);
        bucket.b += full5(v & 31);
        counts.set(key, bucket);
      }
    }
  }
  let best: { n: number; r: number; g: number; b: number } | null = null;
  for (const bucket of counts.values()) if (!best || bucket.n > best.n) best = bucket;
  if (!best || best.n < 8) return null;
  return `#${hex2(best.r / best.n)}${hex2(best.g / best.n)}${hex2(best.b / best.n)}`;
}

const red = (v: number) => (v >> 11) << 3;
const green = (v: number) => ((v >> 5) & 63) << 2;
const blue = (v: number) => (v & 31) << 3;

/** Cor que mais ocupa a janela (o fundo atrás do texto). */
function background(px: FinePixels, x0: number, y0: number, x1: number, y1: number) {
  const counts = new Uint32Array(4096);
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 30_000)));
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const v = px.data[y * px.width + x];
      counts[((v >> 12) << 8) | (((v >> 7) & 15) << 4) | ((v >> 1) & 15)] += 1;
    }
  }
  let best = 0;
  for (let i = 1; i < 4096; i++) if (counts[i] > counts[best]) best = i;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const v = px.data[y * px.width + x];
      if ((((v >> 12) << 8) | (((v >> 7) & 15) << 4) | ((v >> 1) & 15)) !== best) continue;
      r += red(v);
      g += green(v);
      b += blue(v);
      n += 1;
    }
  }
  return n ? { r: r / n, g: g / n, b: b / n } : { r: 255, g: 255, b: 255 };
}

/**
 * Quanto de tinta há em cada ponto da janela (0 a 1). `near` nulo: tinta é o que
 * difere do fundo (texto sobre cor lisa). Com `near`: tinta é o que se parece com
 * a cor da letra (texto sobre foto, em que "difere do fundo" não quer dizer nada).
 */
function inkMap(
  px: FinePixels,
  win: { x0: number; y0: number; x1: number; y1: number },
  near: { r: number; g: number; b: number } | null,
): { ink: Float32Array; w: number; h: number; share: number } | null {
  const w = win.x1 - win.x0;
  const h = win.y1 - win.y0;
  if (w < 8 || h < 4) return null;
  const ink = new Float32Array(w * h);
  if (near) {
    let total = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = px.data[(win.y0 + y) * px.width + win.x0 + x];
        const d = Math.max(Math.abs(red(v) - near.r), Math.abs(green(v) - near.g), Math.abs(blue(v) - near.b));
        const c = clamp((72 - d) / 40, 0, 1);
        ink[y * w + x] = c;
        total += c;
      }
    }
    return { ink, w, h, share: total / (w * h) };
  }
  const bg = background(px, win.x0, win.y0, win.x1, win.y1);
  const hist = new Uint32Array(256);
  let marked = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = px.data[(win.y0 + y) * px.width + win.x0 + x];
      const d = Math.max(Math.abs(red(v) - bg.r), Math.abs(green(v) - bg.g), Math.abs(blue(v) - bg.b));
      ink[y * w + x] = d;
      if (d >= 28) {
        hist[Math.min(255, Math.round(d))] += 1;
        marked += 1;
      }
    }
  }
  if (marked < w * h * 0.003) return null;
  // a tinta cheia: 85% dos pontos marcados ficam abaixo dela (a borda suavizada é mais fraca)
  let acc = 0;
  let full = 255;
  for (let d = 28; d < 256; d++) {
    acc += hist[d];
    if (acc >= marked * 0.85) {
      full = d;
      break;
    }
  }
  const floor = Math.max(18, full * 0.2);
  let total = 0;
  for (let i = 0; i < ink.length; i++) {
    const c = clamp((ink[i] - floor) / Math.max(1, full - floor), 0, 1);
    ink[i] = c;
    total += c;
  }
  return { ink, w, h, share: total / (w * h) };
}

/**
 * Faixas de corpo (uma por linha de texto) no perfil de tinta por linha de pontos.
 * A faixa cresce em volta do pico e depois é acertada pelo nível típico DELA: ficam
 * as linhas de pontos com pelo menos metade desse nível. A zona das hastes (b, d,
 * l, maiúsculas de um Título Assim) e a das pernas (g, p) ficam abaixo disso; os
 * arcos de uma fonte fina (bem mais densos que o meio da letra) ficam dentro.
 */
function bandsOf(rows: Float32Array, startCut: number): { top: number; base: number; level: number }[] | null {
  const positive = [...rows].filter((v) => v > 0.5).sort((a, b) => a - b);
  if (positive.length < 3) return null;
  const peak = positive[Math.floor(positive.length * 0.9)];
  const found: { top: number; base: number; level: number }[] = [];
  const taken = new Uint8Array(rows.length);
  const last = rows.length - 1;
  const grow = (at: number) => {
    const run = (cut: number) => {
      let a = at;
      let b = at;
      while (a > 0 && rows[a - 1] >= cut && !taken[a - 1]) a -= 1;
      while (b < last && rows[b + 1] >= cut && !taken[b + 1]) b += 1;
      return { a, b, level: median([...rows.subarray(a, b + 1)]) };
    };
    let band = run(rows[at] * startCut);
    for (let i = 0; i < 4; i++) {
      const next = run(band.level * 0.5);
      const same = next.a === band.a && next.b === band.b;
      band = next;
      if (same) break;
    }
    const { a, b, level } = band;
    // Borda em fração de ponto: a linha de pontos vizinha entra na proporção da
    // tinta dela, descontado o patamar que vem de fora (hastes, maiúsculas).
    const part = (near: number, far: number) => clamp((near - far) / Math.max(0.001, level - far), 0, 1);
    const top = a - (a > 0 ? part(rows[a - 1], a > 1 ? Math.min(rows[a - 2], rows[a - 1]) : 0) : 0);
    const base = b + 1 + (b < last ? part(rows[b + 1], b < last - 1 ? Math.min(rows[b + 2], rows[b + 1]) : 0) : 0);
    // Encosta numa faixa já achada: é a zona de hastes ou de pernas dela (ou as duas
    // se cruzando, em entrelinha justa), não outra linha de texto.
    const touches = (a > 0 && taken[a - 1] === 1) || (b < last && taken[b + 1] === 1);
    return { a, b, top, base, level, touches };
  };
  for (let guard = 0; guard < 60; guard++) {
    let at = -1;
    for (let y = 0; y < rows.length; y++) if (!taken[y] && (at < 0 || rows[y] > rows[at])) at = y;
    // linha curta (a última do parágrafo) tem pico menor; abaixo de 8% do pico é ruído
    if (at < 0 || rows[at] < peak * 0.08) break;
    const band = grow(at);
    for (let y = Math.max(0, band.a - 1); y <= Math.min(last, band.b + 1); y++) taken[y] = 1;
    // faixa cortada pela borda da janela não é uma linha inteira
    if (band.a === 0 || band.b === last || band.touches) continue;
    found.push({ top: band.top, base: band.base, level: band.level });
  }
  if (!found.length) return null;
  found.sort((a, b) => a.top - b.top);
  // resto de haste, sublinhado e filete são finos: não são linha de texto
  const tallest = Math.max(...found.map((band) => band.base - band.top));
  const lines = found.filter((band) => band.base - band.top >= tallest * 0.5);
  const heights = lines.map((band) => band.base - band.top);
  const typical = median(heights);
  if (typical < 3) return null;
  // linhas de um bloco têm o mesmo corpo; se não têm, a caixa pegou dois estilos
  if (heights.some((height) => height < typical * 0.72 || height > typical * 1.38)) return null;
  return lines;
}

/** Bordas da tinta de uma linha: o trecho contínuo (vãos de palavra contam) mais perto da caixa da IA. */
function extent(
  ink: Float32Array,
  w: number,
  h: number,
  band: { top: number; base: number },
  from: number,
  to: number,
  ownLeft: number,
  ownRight: number,
): { left: number; right: number; sum: number } | null {
  const height = band.base - band.top;
  const y0 = clamp(Math.floor(Math.max(from, band.top - height * 0.5)), 0, h - 1);
  const y1 = clamp(Math.ceil(Math.min(to, band.base + height * 0.4)), 1, h);
  const cols = new Float32Array(w);
  for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) cols[x] += ink[y * w + x];
  const gap = height * 2.5;
  const runs: { left: number; right: number; sum: number }[] = [];
  let run: { left: number; right: number; sum: number } | null = null;
  for (let x = 0; x < w; x++) {
    if (cols[x] < 0.6) continue;
    if (run && x - run.right <= gap) {
      run.right = x + 1;
      run.sum += cols[x];
    } else {
      run = { left: x, right: x + 1, sum: cols[x] };
      runs.push(run);
    }
  }
  if (!runs.length) return null;
  const overlap = (r: { left: number; right: number }) => Math.min(r.right, ownRight) - Math.max(r.left, ownLeft);
  const inside = runs.filter((r) => overlap(r) > 0);
  const best = (inside.length ? inside : runs).sort((a, b) => b.sum - a.sum)[0];
  return best;
}

function measureWith(
  px: FinePixels,
  block: PlanBlock,
  win: ReturnType<typeof windowOf>,
  near: { r: number; g: number; b: number } | null,
): TypeMeasure | null {
  const map = inkMap(px, win, near);
  if (!map) return null;
  // tinta em mais da metade da janela: o fundo não é liso (foto, degradê)
  if (!near && map.share > 0.5) return null;
  if (near && (map.share > 0.4 || map.share < 0.01)) return null;
  const { ink, w, h } = map;
  const rows = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let sum = 0;
    for (let x = 0; x < w; x++) sum += ink[y * w + x];
    // linha de pontos quase toda pintada é filete, borda de painel ou outra área de cor
    rows[y] = sum > w * 0.9 ? 0 : sum;
  }
  // dois pontos de partida para a faixa; vale o primeiro que dá linhas coerentes
  for (const cutAt of [0.15, 0.3]) {
    const result = linesWith(rows, ink, w, h, win, block, cutAt);
    // medida pelo fundo: a cor da letra sai da própria tinta; pela cor da IA, não confirma nada
    if (result) return finish(px, block, win, rows, result, near ? null : inkColor(px, win, ink, w, result));
  }
  return null;
}

/** As linhas de texto do bloco para um corte, ou null quando o resultado não é texto coerente. */
function linesWith(
  rows: Float32Array,
  ink: Float32Array,
  w: number,
  h: number,
  win: ReturnType<typeof windowOf>,
  block: PlanBlock,
  cutAt: number,
): Band[] | null {
  const found = bandsOf(rows, cutAt);
  if (!found) return null;
  // só as linhas cujo meio cai dentro da caixa que a IA marcou (com meia linha de folga)
  const typical = median(found.map((band) => band.base - band.top));
  const ownTop = win.own.y0 - win.y0 - typical * 0.6;
  const ownBottom = win.own.y1 - win.y0 + typical * 0.6;
  const kept = found.filter((band) => {
    const mid = (band.top + band.base) / 2;
    return mid >= ownTop && mid <= ownBottom;
  });
  if (!kept.length) return null;
  const lines: Band[] = [];
  for (let i = 0; i < kept.length; i++) {
    const band = kept[i];
    const side = extent(
      ink,
      w,
      h,
      band,
      i > 0 ? kept[i - 1].base : 0,
      i < kept.length - 1 ? kept[i + 1].top : h,
      win.own.x0 - win.x0,
      win.own.x1 - win.x0,
    );
    if (!side) return null;
    const width = side.right - side.left;
    // numa linha de texto a tinta ocupa de ~10% a ~85% da largura da linha
    const fill = band.level / Math.max(1, width);
    if (fill < 0.08 || fill > 0.85) return null;
    lines.push({ ...band, left: side.left, right: side.right });
  }
  const corpo = median(lines.map((line) => line.base - line.top));
  // A faixa é o corpo da letra, não um pedaço dela: a tinta da linha inteira (da
  // haste à perna) não passa de ~2,6 corpos. Faixa rachada nos arcos falha aqui.
  for (let i = 0; i < lines.length; i++) {
    // até o meio do vão para a linha vizinha (em entrelinha justa, hastes e pernas se cruzam)
    const from = Math.max(
      lines[i].top - corpo * 1.2,
      i > 0 ? (lines[i - 1].base + lines[i].top) / 2 : 0,
    );
    const to = Math.min(
      lines[i].base + corpo,
      i < lines.length - 1 ? (lines[i].base + lines[i + 1].top) / 2 : h,
    );
    let top = lines[i].top;
    let bottom = lines[i].base;
    const floor = lines[i].level * 0.01;
    for (let y = Math.floor(lines[i].top) - 1; y >= from && rows[y] > floor; y--) top = y;
    for (let y = Math.ceil(lines[i].base); y < to && rows[y] > floor; y++) bottom = y + 1;
    if (bottom - top > corpo * 2.8) return null;
  }
  return lines;
}

function finish(
  px: FinePixels,
  block: PlanBlock,
  win: ReturnType<typeof windowOf>,
  rows: Float32Array,
  lines: Band[],
  cor: string | null,
): TypeMeasure | null {
  // as letras redondas passam um pouco da linha: a faixa sai ~2% maior que o "x" (medido em 15 fontes)
  const corpo = median(lines.map((line) => line.base - line.top)) * 0.98;
  // A faixa é a altura do "x" ou a da letra inteira (maiúscula, haste)? Quem diz se
  // o texto é caixa alta é o texto lido (normalizeBlock): aí a faixa é a maiúscula.
  // Com minúsculas, a faixa é o "x" quando há tinta acima dela (hastes, maiúsculas)
  // até pelo menos 20% a mais de altura; numa palavra em que quase toda letra sobe
  // ("O detalhe") a faixa cresce até a haste, e a razão que vale é a da maiúscula.
  let medida: 'x' | 'cap' = 'cap';
  if (!block.caixa_alta) {
    const reach = median(
      lines.map((line, i) => {
        const stop = Math.max(i > 0 ? Math.ceil(lines[i - 1].base) : 0, Math.floor(line.top - corpo * 0.8));
        let top = line.top;
        for (let y = Math.floor(line.top) - 1; y >= stop; y--) if (rows[y] >= line.level * 0.012) top = y;
        return (line.base - top) / (line.base - line.top);
      }),
    );
    if (reach >= 1.2) medida = 'x';
  }
  const bases = lines.map((line) => win.y0 + line.base);
  const pitches = bases.slice(1).map((base, i) => base - bases[i]);
  let passo: number | null = null;
  let entre: number | null = null;
  if (pitches.length) {
    const shortest = Math.min(...pitches);
    const inner = pitches.filter((p) => p <= shortest * 1.18);
    const outer = pitches.filter((p) => p > shortest * 1.18);
    passo = median(inner);
    // parágrafos ou itens de lista: há passos claramente maiores que o da linha
    if (outer.length) entre = Math.max(0, median(outer) - passo);
    // passo menor que o corpo, ou corpo que é um fio perto do passo: a medida pegou outra coisa
    if (passo < corpo * 1.05 || corpo < passo * 0.2) return null;
  }
  const lefts = lines.map((line) => win.x0 + line.left);
  const rights = lines.map((line) => win.x0 + line.right);
  // Linhas que a medição não viu: a primeira linha da manchete que fica sobre a
  // foto (capa da Riachuelo, 13/11/2026: 3 de 4 linhas). A caixa da IA vai além
  // das linhas achadas em pelo menos 70% de um passo, e ali há tinta da cor da
  // letra: as linhas existem, no mesmo passo.
  if (passo) {
    const left = Math.round(Math.min(...lefts));
    const right = Math.round(Math.max(...rights));
    const letter = block.cor && /^#[0-9a-f]{6}$/i.test(block.cor) ? rgbOf(block.cor) : null;
    const hasInk = (base: number) => {
      const y0 = Math.max(0, Math.round(base - corpo));
      const y1 = Math.min(px.height, Math.round(base));
      if (!letter || y1 - y0 < 2 || right - left < 2) return false;
      let hit = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = left; x < right; x++) {
          const v = px.data[y * px.width + x];
          if (Math.max(Math.abs(red(v) - letter.r), Math.abs(green(v) - letter.g), Math.abs(blue(v) - letter.b)) < 56) hit += 1;
        }
      }
      const share = hit / ((y1 - y0) * (right - left));
      // letra ocupa de ~4% a ~60% da faixa; mais que isso é área clara da foto, não texto
      return share >= 0.04 && share <= 0.6;
    };
    // A linha reposta não pode ser de OUTRO texto: o título logo acima do
    // parágrafo, na mesma cor e com as caixas da IA sobrepostas, passava pela
    // conferência de tinta e virava uma quinta linha do parágrafo.
    const deOutro = (base: number) => {
      const mid = base - corpo / 2;
      return win.textos.some((t) => mid >= t.y0 && mid <= t.y1);
    };
    for (let n = 0; n < 3; n++) {
      const base = bases[0] - passo;
      if (base - corpo - win.own.y0 < -passo * 0.3 || deOutro(base) || !hasInk(base)) break;
      bases.unshift(base);
    }
    for (let n = 0; n < 3; n++) {
      const base = bases[bases.length - 1] + passo;
      if (win.own.y1 - base < -passo * 0.3 || deOutro(base) || !hasInk(base)) break;
      bases.push(base);
    }
  }
  let alinhamento: TypeMeasure['alinhamento'] = null;
  if (lines.length >= 2 && !block.marcador) {
    const widths = lines.map((line) => line.right - line.left);
    const spread = (values: number[]) => Math.max(...values) - Math.min(...values);
    if (spread(widths) > px.width * 0.03) {
      const tol = px.width * 0.012;
      const sl = spread(lefts);
      const sr = spread(rights);
      const sc = spread(lines.map((line) => (line.left + line.right) / 2));
      if (sl <= tol && sl <= sr) alinhamento = 'esquerda';
      else if (sr <= tol) alinhamento = 'direita';
      else if (sc <= tol) alinhamento = 'centro';
    }
  }
  return {
    medida,
    corpo,
    bases,
    passo,
    entre,
    esquerda: Math.min(...lefts),
    direita: Math.max(...rights),
    alinhamento,
    cor,
  };
}

/**
 * Mede a tipografia de um bloco de texto na imagem do slide. null quando não dá
 * para medir com segurança (texto sobre foto movimentada, caixa com dois estilos,
 * tinta de menos): o bloco fica com o que a IA disse, corrigido pelo fator do post.
 */
export function measureBlock(
  px: FinePixels,
  block: PlanBlock,
  others: PlanBlock[],
  markers: Box[] = [],
): TypeMeasure | null {
  if (!isText(block)) return null;
  const win = windowOf(px, block, others, markers);
  const byBackground = measureWith(px, block, win, null);
  if (byBackground) return byBackground;
  return block.cor && /^#[0-9a-f]{6}$/i.test(block.cor) ? measureWith(px, block, win, rgbOf(block.cor)) : null;
}

/** Entrelinha de um bloco: a medida, ou a padrão quando ele tinha uma linha só. */
export const leadingOf = (block: Pick<PlanBlock, 'entrelinha'>) => block.entrelinha ?? DEFAULT_LEADING;

/** Primeira e última linha de base de um bloco medido, em % da altura do slide. */
function basesOf(block: PlanBlock, ratio: number): { first: number; last: number } {
  const em = (block.tamanho ?? 4) / ratio;
  const lead = leadingOf(block);
  return {
    first: block.y + (lead / 2 + BASE_SHIFT) * em,
    last: block.y + block.a - (lead / 2 - BASE_SHIFT) * em,
  };
}

/** A caixa do bloco na convenção: a pilha das caixas de linha entre a primeira e a última base. */
function boxFromBases(block: PlanBlock, bases: { first: number; last: number }, ratio: number): PlanBlock {
  const em = (block.tamanho ?? 4) / ratio;
  const lead = leadingOf(block);
  const y = clamp(bases.first - (lead / 2 + BASE_SHIFT) * em, 0, 99);
  const bottom = clamp(bases.last + (lead / 2 - BASE_SHIFT) * em, y + 1, 100);
  return { ...block, y: round2(y), a: round2(bottom - y) };
}

export interface MeasuredSlide {
  slide: PlanSlide;
  /** tamanho medido ÷ tamanho que a IA disse, de cada bloco medido */
  fatores: number[];
}

/**
 * Troca o que a IA chutou da tipografia de cada bloco de texto pelo que a imagem
 * mostra. `ratio` = altura ÷ largura do slide.
 */
export function applyMeasuredType(
  slide: PlanSlide,
  px: FinePixels,
  /**
   * A imagem em que as cores foram medidas (applyMeasuredColors). Com ela, a cor
   * da tinta entra SÓ no bloco em que a medida por área não achou cor de texto
   * (linha clara e fina em caixa larga), o caso em que ficava a cor que a IA
   * disse. Onde a medida por área achou, a cor dela fica: a tinta que mais
   * aparece pode ser a da palavra em destaque ou a da caixa de destaque.
   * Sem a imagem, a cor do bloco não muda.
   */
  cores?: Pixels,
): MeasuredSlide {
  const ratio = px.height / px.width;
  const fatores: number[] = [];
  // só os ícones desenhados: símbolo solto (ornamento) já é bloco vizinho
  const markers = (slide.grafismos ?? [])
    .filter((g) => g.tipo === 'icone' && g.x !== undefined && g.y !== undefined && g.l && g.a && g.l <= 12 && g.a <= 14)
    .map((g) => ({ x: g.x!, y: g.y!, l: g.l!, a: g.a! }));
  const blocos = slide.blocos.map((block) => {
    if (!isText(block)) return block;
    const m = measureBlock(px, block, slide.blocos, markers);
    if (!m) return block;
    const tamanho = ((m.corpo / (m.medida === 'cap' ? CAP_RATIO : X_RATIO)) / px.width) * 100;
    const guessed = block.tamanho ?? 4;
    // medida muito longe do que a IA viu: pegou outra coisa (ruído, foto)
    if (tamanho < guessed * 0.55 || tamanho > guessed * 2.6 || tamanho < 1 || tamanho > 45) return block;
    fatores.push(tamanho / guessed);
    const next: PlanBlock = { ...block, tamanho: round2(tamanho), medida: m.medida, linhas: m.bases.length };
    delete next.entrelinha;
    delete next.entre_itens;
    const em = (tamanho / 100) * px.width;
    if (m.passo) next.entrelinha = round2(clamp(m.passo / em, 0.8, 2.2));
    if (m.entre && m.entre > em * 0.12) next.entre_itens = round2(clamp(m.entre / em, 0, 2));
    if (m.alinhamento) next.alinhamento = m.alinhamento;
    // a cor da tinta só entra onde a medida por área (na caixa da IA) não achou cor de texto
    if (m.cor && cores && blockColors(cores, block)?.texto === null) next.cor = m.cor;
    // etiqueta e botão ficam com a caixa da pílula; o resto, com a caixa das linhas
    if (block.fundo) return next;
    const x = clamp((m.esquerda / px.width) * 100, 0, 99);
    const right = clamp((m.direita / px.width) * 100, x + 1, 100);
    next.x = round2(x);
    next.l = round2(right - x);
    return boxFromBases(
      next,
      { first: (m.bases[0] / px.height) * 100, last: (m.bases[m.bases.length - 1] / px.height) * 100 },
      ratio,
    );
  });
  return { slide: { ...slide, blocos }, fatores };
}

/** O fator do post: quanto a IA errou o tamanho, pela mediana dos blocos medidos (1 = sem base). */
export function typeFactor(fatores: number[]): number {
  return fatores.length >= 2 ? round2(clamp(median(fatores), 0.7, 2)) : 1;
}

/** Bloco de texto que não deu para medir: o tamanho que a IA disse, corrigido pelo fator do post. */
export function calibrateUnmeasured(slide: PlanSlide, fator: number): PlanSlide {
  if (fator === 1) return slide;
  return {
    ...slide,
    blocos: slide.blocos.map((block) =>
      isText(block) && !block.medida && block.tamanho
        ? { ...block, tamanho: round2(block.tamanho * fator) }
        : block,
    ),
  };
}

/**
 * Blocos do mesmo estilo: mesma medida (x ou maiúscula), mesma família de peso e
 * tamanhos encadeados a menos de 5% um do outro (a medida do mesmo estilo varia 2
 * ou 3%; estilos diferentes num post se afastam 15% ou mais). O corte é pelo VÃO
 * entre vizinhos, não pela distância ao menor: depois de igualar cada grupo, os
 * vãos entre grupos só aumentam, e rodar de novo dá o mesmo resultado. Com o corte
 * pela distância ao menor, dois estilos próximos se fundiam na segunda passada.
 */
const SAME_STYLE = 1.05;
const styleKey = (block: PlanBlock) => `${block.medida}|${(block.peso ?? 400) >= 600 ? 'forte' : 'leve'}`;

/**
 * Uma escala só para o post inteiro. Blocos do mesmo estilo (títulos de seção,
 * parágrafos) saem com EXATAMENTE o mesmo tamanho e a mesma entrelinha em todos
 * os slides: a medida de cada um varia 2 ou 3% e o olho vê parágrafos irmãos
 * desiguais. Bloco de uma linha ganha a entrelinha do estilo dele (o texto novo
 * pode quebrar em duas). A caixa acompanha, com as linhas de base no lugar.
 * Pura e repetível: rodar de novo sobre o resultado não muda nada.
 */
export function harmonizeType(slides: PlanSlide[], ratio: number): PlanSlide[] {
  const all = slides.flatMap((slide) => slide.blocos.filter((block) => isText(block) && block.medida && block.tamanho));
  const sizeOf = new Map<PlanBlock, number>();
  const leadOf = new Map<PlanBlock, number>();
  const groups = new Map<string, PlanBlock[]>();
  for (const block of all) groups.set(styleKey(block), [...(groups.get(styleKey(block)) ?? []), block]);
  for (const group of groups.values()) {
    const sorted = [...group].sort((a, b) => a.tamanho! - b.tamanho!);
    let cluster: PlanBlock[] = [];
    const close = () => {
      if (!cluster.length) return;
      const size = round2(median(cluster.map((block) => block.tamanho!)));
      const leads = cluster.filter((block) => block.entrelinha).map((block) => block.entrelinha!);
      const lead = leads.length ? round2(median(leads)) : null;
      for (const block of cluster) {
        sizeOf.set(block, size);
        // a entrelinha do estilo vale para quem a mediu perto dela e para quem tinha uma linha só
        if (lead && (!block.entrelinha || Math.abs(block.entrelinha - lead) <= lead * 0.08)) leadOf.set(block, lead);
      }
      cluster = [];
    };
    for (const block of sorted) {
      if (cluster.length && block.tamanho! > cluster[cluster.length - 1].tamanho! * SAME_STYLE) close();
      cluster.push(block);
    }
    close();
  }
  return slides.map((slide) => ({
    ...slide,
    blocos: slide.blocos.map((block) => {
      const size = sizeOf.get(block);
      if (size === undefined) return block;
      const lead = leadOf.get(block);
      if (size === block.tamanho && (lead === undefined || lead === block.entrelinha)) return block;
      const next: PlanBlock = { ...block, tamanho: size };
      if (lead !== undefined) next.entrelinha = lead;
      // etiqueta e botão ficam com a caixa da pílula
      return block.fundo ? next : boxFromBases(next, basesOf(block, ratio), ratio);
    }),
  }));
}

/**
 * Fecha a medição do post: o fator do post corrige o que não deu para medir e
 * tudo entra numa escala só. `proporcao` = altura ÷ largura do slide. O modelo
 * fica marcado como medido mesmo quando nenhum bloco deu medida (fator 1, planta
 * como veio): sem a marca, um post com todo o texto sobre foto seria medido de
 * novo a cada peça criada com ele.
 */
export function closePost(
  measured: MeasuredSlide[],
  proporcao: number,
): { slides: PlanSlide[]; tipografia: { fator: number; proporcao: number } } {
  const fatores = measured.flatMap((m) => m.fatores);
  const ratio = round2(proporcao);
  if (!fatores.length) return { slides: measured.map((m) => m.slide), tipografia: { fator: 1, proporcao: ratio } };
  const fator = typeFactor(fatores);
  return {
    slides: harmonizeType(
      measured.map((m) => calibrateUnmeasured(m.slide, fator)),
      ratio,
    ),
    tipografia: { fator, proporcao: ratio },
  };
}

/**
 * A tipografia do post inteiro: mede cada slide na imagem dele e fecha a medição
 * (closePost). `fines[i]` ausente = slide sem imagem (fica como veio). Sem
 * nenhuma imagem, `tipografia` volta null e a planta fica como a IA leu.
 */
export function measurePost(
  slides: PlanSlide[],
  fines: (FinePixels | undefined)[],
  /** a imagem de cada slide em que as cores foram medidas (ver `applyMeasuredType`) */
  cores: (Pixels | undefined)[] = [],
): { slides: PlanSlide[]; tipografia: { fator: number; proporcao: number } | null } {
  const first = fines.find(Boolean);
  if (!first) return { slides, tipografia: null };
  return closePost(
    slides.map((slide, index) => (fines[index] ? applyMeasuredType(slide, fines[index]!, cores[index]) : { slide, fatores: [] })),
    first.height / first.width,
  );
}
