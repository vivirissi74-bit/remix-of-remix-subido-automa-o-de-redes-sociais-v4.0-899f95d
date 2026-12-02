// _shared/reference-check.ts — confere a planta de um slide contra a imagem do
// post original, sem IA, e dá uma nota de fidelidade. Puro (sem rede e sem
// Deno), testado no vitest em src/lib/reference-check.test.ts.
//
// Até 11/11/2026 os erros da leitura (sublinhado como linha solta, pílula sem
// fundo, elemento esquecido) só eram achados por alguém olhando a tela. Aqui o
// próprio sistema aponta o que não bate, para a análise corrigir e para a tela
// mostrar a nota do modelo.

import {
  TEXT_ROLES,
  normalizeHex,
  type PlanBlock,
  type PlanGraphic,
  type PlanSlide,
  type Pixels,
} from './reference-plan.ts';

export type FindingKind = 'sem_tinta' | 'sem_fundo' | 'perdido';

export interface Finding {
  tipo: FindingKind;
  /** bloco da planta a que o achado se refere */
  bloco?: string;
  /** área do slide (%), para o elemento perdido */
  area?: { x: number; y: number; l: number; a: number };
  /** frase curta para a tela */
  mensagem: string;
}

export interface SlideCheck {
  /** 0 a 100 */
  nota: number;
  achados: Finding[];
}

type Rgb = { r: number; g: number; b: number };
const rgbOf = (hex: string): Rgb => ({
  r: parseInt(hex.slice(1, 3), 16),
  g: parseInt(hex.slice(3, 5), 16),
  b: parseInt(hex.slice(5, 7), 16),
});
const distance = (a: Rgb, b: Rgb) => Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
const isText = (block: PlanBlock) => (TEXT_ROLES as readonly string[]).includes(block.papel);
const round1 = (v: number) => Math.round(v * 10) / 10;

/** Colunas da grade de conferência; as linhas seguem a proporção da imagem. */
const COLS = 32;
/** Diferença entre pontos vizinhos (0–255) a partir da qual há uma borda forte (letra, contorno). */
const EDGE = 60;
/** Parte mínima de pontos com borda forte para a célula ter "detalhe". */
const BUSY = 0.06;
/** Elemento perdido menor que isso (em % da área do slide) é ruído. */
const MIN_LOST = 0.5;
/** Cada elemento perdido tira tantos pontos da nota. */
const LOST_PENALTY = 10;
/** Faixa encostada na borda com até esta espessura (%) é moldura/textura, não elemento. */
const EDGE_STRIP = 4;
/** Parte mínima de pontos com borda forte dentro de uma caixa para ela "ter letra". */
const INK = 0.02;

/**
 * A caixa tem letra? Conta as bordas fortes dentro dela, como a grade faz. Medir
 * pela cor não serve: letra fina numa caixa larga ocupa menos de 1,5% da área
 * e sumia (terceiro tópico da Petz, 11/11/2026).
 */
function hasInk(px: Pixels, box: { x: number; y: number; l: number; a: number }): boolean {
  const x0 = Math.max(0, Math.floor((box.x / 100) * px.width));
  const y0 = Math.max(0, Math.floor((box.y / 100) * px.height));
  const x1 = Math.min(px.width - 1, Math.ceil(((box.x + box.l) / 100) * px.width));
  const y1 = Math.min(px.height - 1, Math.ceil(((box.y + box.a) / 100) * px.height));
  if (x1 - x0 < 2 || y1 - y0 < 2) return false;
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 20_000)));
  let n = 0;
  let edges = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const i = (y * px.width + x) * 4;
      const right = i + 4;
      const down = i + px.width * 4;
      let diff = 0;
      for (let k = 0; k < 3; k++) {
        diff = Math.max(diff, Math.abs(px.data[i + k] - px.data[right + k]), Math.abs(px.data[i + k] - px.data[down + k]));
      }
      n += 1;
      if (diff >= EDGE) edges += 1;
    }
  }
  return n > 0 && edges / n >= INK;
}

/** Quanto detalhe (bordas fortes) cada célula da grade tem, de 0 a 1. */
function detailGrid(px: Pixels): { cols: number; rows: number; cells: number[] } {
  const cols = COLS;
  const rows = Math.max(1, Math.round((COLS * px.height) / px.width));
  const cells: number[] = [];
  const cw = px.width / cols;
  const ch = px.height / rows;
  const at = (x: number, y: number) => (Math.min(px.height - 1, y) * px.width + Math.min(px.width - 1, x)) * 4;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const x0 = Math.floor(col * cw);
      const y0 = Math.floor(row * ch);
      const x1 = Math.floor((col + 1) * cw);
      const y1 = Math.floor((row + 1) * ch);
      const step = Math.max(1, Math.floor(Math.min(x1 - x0, y1 - y0) / 12));
      let n = 0;
      let busy = 0;
      for (let y = y0; y < y1; y += step) {
        for (let x = x0; x < x1; x += step) {
          const i = at(x, y);
          const right = at(x + 1, y);
          const down = at(x, y + 1);
          let diff = 0;
          for (let k = 0; k < 3; k++) {
            diff = Math.max(diff, Math.abs(px.data[i + k] - px.data[right + k]), Math.abs(px.data[i + k] - px.data[down + k]));
          }
          n += 1;
          if (diff >= EDGE) busy += 1;
        }
      }
      cells.push(n ? busy / n : 0);
    }
  }
  return { cols, rows, cells };
}

/** Caixa (em % do slide) que um grafismo ocupa, com folga para o traço. */
function graphicBox(g: PlanGraphic): { x: number; y: number; l: number; a: number } | null {
  if (g.tipo === 'linha' && g.pontos?.length) {
    const xs = g.pontos.map((p) => p.x);
    const ys = g.pontos.map((p) => p.y);
    const pad = 2;
    const x = Math.min(...xs) - pad;
    const y = Math.min(...ys) - pad;
    return { x, y, l: Math.max(...xs) - x + pad, a: Math.max(...ys) - y + pad };
  }
  if (g.x === undefined || g.y === undefined || g.l === undefined || g.a === undefined) return null;
  return { x: g.x - 1, y: g.y - 1, l: g.l + 2, a: g.a + 2 };
}

/**
 * Regiões com detalhe forte que nenhum bloco nem grafismo cobre: elementos que a
 * leitura esqueceu. A textura do próprio fundo (papel, grade) não conta: só vale
 * a célula bem acima do detalhe típico do slide.
 */
function lostRegions(plan: PlanSlide, px: Pixels): { x: number; y: number; l: number; a: number }[] {
  const { cols, rows, cells } = detailGrid(px);
  const boxes = [
    ...plan.blocos.map((b) => ({ x: b.x - 1, y: b.y - 1, l: b.l + 2, a: b.a + 2 })),
    ...(plan.grafismos ?? []).map(graphicBox).filter((b): b is NonNullable<typeof b> => !!b),
  ];
  const covered = (col: number, row: number) => {
    const cx = ((col + 0.5) / cols) * 100;
    const cy = ((row + 0.5) / rows) * 100;
    return boxes.some((b) => cx >= b.x && cx <= b.x + b.l && cy >= b.y && cy <= b.y + b.a);
  };
  const free = cells.map((_, i) => !covered(i % cols, Math.floor(i / cols)));
  const freeDetail = cells.filter((_, i) => free[i]).sort((a, b) => a - b);
  const typical = freeDetail.length ? freeDetail[Math.floor(freeDetail.length / 2)] : 0;
  const threshold = Math.max(BUSY, typical * 3);
  const busy = cells.map((d, i) => free[i] && d >= threshold);

  // junta as células vizinhas em regiões
  const seen = new Array<boolean>(cells.length).fill(false);
  const regions: { x: number; y: number; l: number; a: number }[] = [];
  for (let start = 0; start < cells.length; start++) {
    if (!busy[start] || seen[start]) continue;
    const stack = [start];
    seen[start] = true;
    let minC = cols;
    let maxC = 0;
    let minR = rows;
    let maxR = 0;
    let count = 0;
    while (stack.length) {
      const i = stack.pop()!;
      const c = i % cols;
      const r = Math.floor(i / cols);
      count += 1;
      minC = Math.min(minC, c);
      maxC = Math.max(maxC, c);
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc;
        const nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const j = nr * cols + nc;
        if (busy[j] && !seen[j]) {
          seen[j] = true;
          stack.push(j);
        }
      }
    }
    const share = (count / cells.length) * 100;
    if (share < MIN_LOST) continue;
    const region = {
      x: round1((minC / cols) * 100),
      y: round1((minR / rows) * 100),
      l: round1(((maxC - minC + 1) / cols) * 100),
      a: round1(((maxR - minR + 1) / rows) * 100),
    };
    // faixa fina colada na borda: moldura, sombra ou borda do papel (Petz, 11/11/2026)
    const onEdge = minC === 0 || minR === 0 || maxC === cols - 1 || maxR === rows - 1;
    if (onEdge && (region.l <= EDGE_STRIP || region.a <= EDGE_STRIP)) continue;
    regions.push(region);
  }
  return regions.sort((a, b) => b.l * b.a - a.l * a.a).slice(0, 3);
}

/** Cor dominante da caixa e a parte dela (0–1), para saber se a área é lisa. */
function dominant(px: Pixels, box: { x: number; y: number; l: number; a: number }): { color: Rgb; share: number } | null {
  const x0 = Math.max(0, Math.floor((box.x / 100) * px.width));
  const y0 = Math.max(0, Math.floor((box.y / 100) * px.height));
  const x1 = Math.min(px.width, Math.ceil(((box.x + box.l) / 100) * px.width));
  const y1 = Math.min(px.height, Math.ceil(((box.y + box.a) / 100) * px.height));
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 10_000)));
  const map = new Map<number, { n: number; r: number; g: number; b: number }>();
  let total = 0;
  for (let y = y0; y < y1; y += step) {
    for (let x = x0; x < x1; x += step) {
      const i = (y * px.width + x) * 4;
      const r = px.data[i];
      const g = px.data[i + 1];
      const b = px.data[i + 2];
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const bucket = map.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
      bucket.n += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      map.set(key, bucket);
      total += 1;
    }
  }
  const top = [...map.values()].sort((a, b) => b.n - a.n)[0];
  if (!top || !total) return null;
  return { color: { r: top.r / top.n, g: top.g / top.n, b: top.b / top.n }, share: top.n / total };
}

const overPhoto = (block: PlanBlock, plan: PlanSlide) =>
  plan.blocos.some(
    (other) =>
      other.papel === 'foto' &&
      other.x <= block.x + 0.5 &&
      other.y <= block.y + 0.5 &&
      other.x + other.l >= block.x + block.l - 0.5 &&
      other.y + other.a >= block.y + block.a - 0.5,
  );

/**
 * Confere a planta de um slide contra a imagem original:
 * - sem_tinta: caixa de texto sem letra dentro (caixa vazia ou deslocada);
 * - sem_fundo: etiqueta ou botão com fundo próprio liso no original, mas sem
 *   `fundo` na planta (a pílula "Guia de Raças" da Petz, 11/11/2026);
 * - perdido: região com detalhe forte que nenhum bloco nem grafismo cobre.
 * Nota: parte dos blocos de texto sem achado, menos 10 pontos por elemento perdido.
 */
export function checkSlide(plan: PlanSlide, px: Pixels): SlideCheck {
  const achados: Finding[] = [];
  const fundo = rgbOf(normalizeHex(plan.fundo) ?? '#ffffff');
  const texts = plan.blocos.filter(isText);
  const flagged = new Set<string>();

  for (const block of texts) {
    if (!hasInk(px, block)) {
      achados.push({ tipo: 'sem_tinta', bloco: block.id, mensagem: 'Uma caixa de texto não tem letras no original: ficou fora do lugar.' });
      flagged.add(block.id);
      continue;
    }
    // sobre foto, só pílula (canto arredondado) tem fundo próprio de verdade
    if (block.fundo || (overPhoto(block, plan) && !block.raio)) continue;
    const dom = dominant(px, block);
    if (dom && dom.share >= 0.55 && distance(dom.color, fundo) >= 40) {
      achados.push({ tipo: 'sem_fundo', bloco: block.id, mensagem: 'Uma etiqueta perdeu a cor de fundo que tem no original.' });
      flagged.add(block.id);
    }
  }

  for (const area of lostRegions(plan, px)) {
    achados.push({ tipo: 'perdido', area, mensagem: 'Um elemento do original não foi reproduzido nesta área.' });
  }

  const base = texts.length ? (100 * (texts.length - flagged.size)) / texts.length : 100;
  const lost = achados.filter((a) => a.tipo === 'perdido').length;
  return { nota: Math.max(0, Math.round(base - lost * LOST_PENALTY)), achados };
}

/** Nota do modelo: a média das notas dos slides. */
export function modelScore(checks: SlideCheck[]): number {
  if (!checks.length) return 0;
  return Math.round(checks.reduce((sum, check) => sum + check.nota, 0) / checks.length);
}
