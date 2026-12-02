// _shared/slide-design.ts — o DESENHO de um slide muda por um pedido em texto.
//
// Decisão do Samuel (12/11/2026): o campo "O que mudar neste slide" muda o slide
// inteiro, não só o texto: texto, foto, layout (mover, redimensionar, alinhar,
// camada, letra, cor, fonte) e elementos de design (ícone, seta, sublinhado,
// aspas, moldura, botão, linha, marcador). Os ícones são desenhados pela própria
// IA, em vetor, no estilo do slide; não há biblioteca de ícones.
//
// A IA não devolve uma planta nova: devolve um PATCH (alterar, remover ou
// acrescentar blocos e grafismos), e o que o pedido não toca fica idêntico. O
// patch passa pela mesma lista fechada da planta (reference-plan.ts): números em
// %, cores hex, valores de lista e caminho de ícone conferido por
// `sanitizeIconPath`. Depois do patch, o desenho é conferido (nada fora do
// slide, texto que cabe, nada por cima das letras, foto sem faixa por cima); o
// motivo de uma recusa volta para a IA corrigir uma vez.
//
// Puro (sem rede e sem Deno): testado em slide-design_test.ts.

import { crossesText } from './reference-anchor.ts';
import {
  ALIGNS,
  DASHES,
  DESIGN_GRAPHIC_TYPES,
  ICON_MAX_AREA,
  MAX_BLOCKS,
  MAX_GRAPHICS,
  normalizeGraphic,
  normalizeHex,
  sanitizeIconPath,
  semMarcas,
  fecharMarcas,
  TEXT_ROLES,
  tidyPlan,
  TIPS,
  WEIGHTS,
  type BlockRole,
  type PlanBlock,
  type PlanGraphic,
  type PlanSlide,
} from './reference-plan.ts';
import { ehLinhaUnica, estouroDoBloco, limitePorLargura } from './reference-fit.ts';

export const SIM_NAO = ['manter', 'sim', 'nao'] as const;
export const ACOES = ['alterar', 'remover', 'acrescentar'] as const;
/** O que a IA pode acrescentar como bloco: texto, forma de cor e lugar de foto. */
export const PAPEIS_NOVOS = [...TEXT_ROLES, 'forma', 'foto'] as const;
export const FONTES_DO_BLOCO = ['titulo', 'texto'] as const;
export const CAMADAS = ['manter', 'frente', 'tras'] as const;
/**
 * "a_partir_de" (13/11/2026): foto nova criada a partir de outra (a atual do
 * slide ou uma imagem do pedido). Só é oferecida quando a tela manda as imagens.
 */
export const ACOES_DA_FOTO = ['manter', 'trocar', 'remover', 'marca', 'anexo', 'a_partir_de'] as const;
export type AcaoDaFoto = (typeof ACOES_DA_FOTO)[number];
/** "nenhum" em fundo ou preenchimento tira a cor. */
export const SEM_COR = 'nenhum';
/** O carrossel é 4:5: 1% de altura vale 1,25% de largura. */
const RATIO = 1.25;
/** Quanto a IA pode passar do limite na segunda tentativa antes de recusar (o resto é cortado). */
const FOLGA = 1.3;

export interface PatchDeBloco {
  acao: (typeof ACOES)[number];
  id: string;
  papel: 'manter' | (typeof PAPEIS_NOVOS)[number];
  texto: string;
  x: number;
  y: number;
  l: number;
  a: number;
  tamanho: number;
  peso: number;
  alinhamento: 'manter' | (typeof ALIGNS)[number];
  cor: string;
  /**
   * Cor dos trechos marcados com [[...]] no texto do bloco (só bloco de texto):
   * "" = manter; hex = trocar. Patch antigo, sem o campo, vale como "".
   */
  destaque?: string;
  fundo: string;
  raio: number;
  caixa_alta: (typeof SIM_NAO)[number];
  sublinhado: (typeof SIM_NAO)[number];
  fonte: 'manter' | (typeof FONTES_DO_BLOCO)[number];
  camada: (typeof CAMADAS)[number];
}

export interface PatchDeGrafismo {
  acao: (typeof ACOES)[number];
  indice: number;
  tipo: 'manter' | (typeof DESIGN_GRAPHIC_TYPES)[number];
  pontos: { x: number; y: number }[];
  x: number;
  y: number;
  l: number;
  a: number;
  cor: string;
  espessura: number;
  tracejado: 'manter' | (typeof DASHES)[number];
  ponta_inicial: 'manter' | (typeof TIPS)[number];
  ponta_final: 'manter' | (typeof TIPS)[number];
  preenchimento: string;
  raio: number;
  d: string;
  cheio: (typeof SIM_NAO)[number];
}

export interface PatchDaPlanta {
  /** o que mudou, numa frase curta para a tela */
  resumo: string;
  blocos: PatchDeBloco[];
  grafismos: PatchDeGrafismo[];
  foto: AcaoDaFoto;
  image_brief: string;
  /** foto "marca": o número (1, 2…) da foto da marca na lista do pedido */
  foto_marca: number;
  /**
   * foto "a_partir_de": 0 = a foto atual do slide; 1, 2… = a imagem do pedido.
   * foto "anexo" com mais de uma imagem no pedido: qual delas. Só existe no
   * schema quando o pedido traz imagens.
   */
  foto_base?: number;
  /** o que o pedido quer e o desenho não alcança; vazio quando deu para fazer tudo */
  fora_do_alcance: string;
}

// ── Schemas (estritos: todo campo obrigatório, sem minItems, sem formatos) ────

const NUMERO = { type: 'number' } as const;
const TEXTO = { type: 'string' } as const;
const lista = (valores: readonly string[]) => ({ type: 'string', enum: [...valores] });

export const GRAFISMO_PATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['acao', 'indice', 'tipo', 'pontos', 'x', 'y', 'l', 'a', 'cor', 'espessura', 'tracejado', 'ponta_inicial', 'ponta_final', 'preenchimento', 'raio', 'd', 'cheio'],
  properties: {
    acao: lista(ACOES),
    indice: NUMERO,
    tipo: lista(['manter', ...DESIGN_GRAPHIC_TYPES]),
    pontos: {
      type: 'array',
      items: { type: 'object', additionalProperties: false, required: ['x', 'y'], properties: { x: NUMERO, y: NUMERO } },
    },
    x: NUMERO,
    y: NUMERO,
    l: NUMERO,
    a: NUMERO,
    cor: TEXTO,
    espessura: NUMERO,
    tracejado: lista(['manter', ...DASHES]),
    ponta_inicial: lista(['manter', ...TIPS]),
    ponta_final: lista(['manter', ...TIPS]),
    preenchimento: TEXTO,
    raio: NUMERO,
    d: TEXTO,
    cheio: lista(SIM_NAO),
  },
} as const;

export const BLOCO_PATCH_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['acao', 'id', 'papel', 'texto', 'x', 'y', 'l', 'a', 'tamanho', 'peso', 'alinhamento', 'cor', 'destaque', 'fundo', 'raio', 'caixa_alta', 'sublinhado', 'fonte', 'camada'],
  properties: {
    acao: lista(ACOES),
    id: TEXTO,
    papel: lista(['manter', ...PAPEIS_NOVOS]),
    texto: TEXTO,
    x: NUMERO,
    y: NUMERO,
    l: NUMERO,
    a: NUMERO,
    tamanho: NUMERO,
    peso: NUMERO,
    alinhamento: lista(['manter', ...ALIGNS]),
    cor: TEXTO,
    destaque: TEXTO,
    fundo: TEXTO,
    raio: NUMERO,
    caixa_alta: lista(SIM_NAO),
    sublinhado: lista(SIM_NAO),
    fonte: lista(['manter', ...FONTES_DO_BLOCO]),
    camada: lista(CAMADAS),
  },
} as const;

/** As escolhas de foto que fazem sentido agora: "marca" só com foto da marca, "anexo" só com anexo. */
export function acoesDeFoto(opts: { fotosDaMarca: number; anexo: boolean; aPartirDe?: boolean }): AcaoDaFoto[] {
  return ACOES_DA_FOTO.filter((acao) =>
    acao === 'marca' ? opts.fotosDaMarca > 0 : acao === 'anexo' ? opts.anexo : acao === 'a_partir_de' ? opts.aPartirDe === true : true
  );
}

/**
 * Qual imagem do pedido a foto usa (1, 2…), ou 0 = a foto atual do slide (só em
 * "a_partir_de"). Devolve o motivo, para a IA corrigir, quando o número não serve.
 */
export function fotoBaseDoPatch(
  foto: AcaoDaFoto,
  bruto: unknown,
  opts: { imagens: number; temFoto: boolean },
): { numero: number; erro?: string } {
  const pedido = typeof bruto === 'number' && Number.isFinite(bruto) ? Math.round(bruto) : -1;
  if (foto === 'anexo') {
    if (!opts.imagens) return { numero: 0, erro: 'Não há foto anexada a este pedido.' };
    // uma imagem só (ou pedido antigo, sem foto_base): é ela
    if (opts.imagens === 1 || pedido < 0) return { numero: 1 };
    if (pedido < 1 || pedido > opts.imagens) {
      return { numero: 0, erro: `foto_base precisa ser o número de uma das ${opts.imagens} imagens do pedido.` };
    }
    return { numero: pedido };
  }
  if (pedido >= 1 && pedido <= opts.imagens) return { numero: pedido };
  if (pedido === 0 && opts.temFoto) return { numero: 0 };
  if (pedido === 0) {
    return {
      numero: 0,
      erro: opts.imagens
        ? 'Este slide ainda não tem foto para servir de base: use foto_base com o número de uma imagem do pedido, ou foto "trocar".'
        : 'Este slide ainda não tem foto para servir de base: use foto "trocar" com a cena em image_brief.',
    };
  }
  return {
    numero: 0,
    erro: opts.imagens
      ? `foto_base precisa ser 0 (a foto atual do slide) ou o número de uma das ${opts.imagens} imagens do pedido.`
      : 'foto_base precisa ser 0 (a foto atual do slide): o pedido não trouxe imagens.',
  };
}

/** O patch da planta de um slide de modelo. */
export function schemaDoDesenho(fotos: readonly AcaoDaFoto[]): Record<string, unknown> {
  const comBase = fotos.includes('a_partir_de');
  return {
    type: 'object',
    additionalProperties: false,
    required: ['resumo', 'blocos', 'grafismos', 'foto', 'image_brief', 'foto_marca', ...(comBase ? ['foto_base'] : []), 'fora_do_alcance'],
    properties: {
      resumo: TEXTO,
      blocos: { type: 'array', items: BLOCO_PATCH_SCHEMA },
      grafismos: { type: 'array', items: GRAFISMO_PATCH_SCHEMA },
      foto: lista(fotos),
      image_brief: TEXTO,
      foto_marca: NUMERO,
      // só com as imagens do pedido (ação "a_partir_de"): sem elas o schema é o de sempre
      ...(comBase ? { foto_base: NUMERO } : {}),
      fora_do_alcance: TEXTO,
    },
  };
}

// ── Utilidades ───────────────────────────────────────────────────────────────

interface Caixa {
  x: number;
  y: number;
  l: number;
  a: number;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
// as marcas de estilo (**negrito**, [[destaque]]) não contam: o limite é o das letras que aparecem
const letras = (texto: string) => [...semMarcas(texto)].length;
const limpo = (texto: unknown) => (typeof texto === 'string' ? texto.replace(/\s+/g, ' ').trim() : '');
const ehTexto = (b: Pick<PlanBlock, 'papel'>) => (TEXT_ROLES as readonly string[]).includes(b.papel);
const numeroValido = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
/** "manter", "", null, undefined e número negativo = o campo não muda. */
const mantem = (v: unknown) =>
  v === undefined || v === null || v === 'manter' || (typeof v === 'string' && !v.trim()) || (typeof v === 'number' && (!Number.isFinite(v) || v < 0));

function sobreposicao(p: Caixa, q: Caixa): number {
  const dx = Math.min(p.x + p.l, q.x + q.l) - Math.max(p.x, q.x);
  const dy = Math.min(p.y + p.a, q.y + q.a) - Math.max(p.y, q.y);
  return dx > 0 && dy > 0 ? dx * dy : 0;
}

const dentro = (fora: Caixa, caixa: Caixa, folga = 0) =>
  caixa.x >= fora.x - folga &&
  caixa.y >= fora.y - folga &&
  caixa.x + caixa.l <= fora.x + fora.l + folga &&
  caixa.y + caixa.a <= fora.y + fora.a + folga;

/** A parte de dentro da caixa de um texto: encostar na borda não é passar por cima. */
const miolo = (b: Caixa): Caixa => ({ x: b.x + 0.8, y: b.y + 0.8, l: Math.max(0, b.l - 1.6), a: Math.max(0, b.a - 1.6) });

/** A caixa que um grafismo ocupa (linha: a caixa em volta dos pontos). */
export function caixaDoGrafismo(g: PlanGraphic): Caixa {
  if (g.tipo === 'linha' && g.pontos?.length) {
    const xs = g.pontos.map((p) => p.x);
    const ys = g.pontos.map((p) => p.y);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, l: Math.max(...xs) - x, a: Math.max(...ys) - y };
  }
  return { x: g.x ?? 0, y: g.y ?? 0, l: g.l ?? 0, a: g.a ?? 0 };
}

/**
 * Quantas letras cabem numa caixa de texto com a letra no tamanho dado
 * (estimativa: letra média de 0,55 em, entrelinha de 1,25). Serve para o
 * limite de um bloco novo e para escalar o limite medido de um bloco que mudou
 * de caixa ou de tamanho de letra.
 */
export function capacidade(b: Pick<PlanBlock, 'l' | 'a' | 'tamanho'>, ratio = RATIO): number {
  const t = Math.max(1.2, b.tamanho ?? 4);
  const porLinha = Math.max(1, Math.floor(b.l / (t * 0.55)));
  const linhas = Math.max(1, Math.floor((b.a * ratio) / (t * 1.25)));
  return Math.max(5, Math.floor((porLinha * linhas) / 5) * 5);
}

/**
 * O limite de letras de um bloco na edição. Bloco de UMA linha: o que cabe na
 * largura (reference-fit.ts), o mesmo teto da geração; sem isso a edição
 * aceitava um texto que a geração recusaria, e ele quebrava em duas linhas. O
 * texto que JÁ está no bloco nunca vira estouro (peça criada antes do teto, ou
 * peça nova em que a reescrita deixou o texto um pouco acima dele): o limite
 * não fica abaixo do tamanho do texto de agora. Pedido só de cor, ou a IA que
 * devolve o mesmo texto, não pode falhar por causa do teto.
 */
export function limiteDeEdicao(
  bloco: PlanBlock,
  planta: Pick<PlanSlide, 'blocos' | 'grafismos'>,
  marca: boolean,
  textoAtual = '',
): number {
  const guardado = bloco.max_caracteres ?? 0;
  const teto = limitePorLargura(bloco, planta, { marca });
  if (teto === null) return guardado;
  return Math.max(teto, letras(textoAtual));
}

/** O que a pessoa lê quando o texto não cabe num bloco de uma linha; a tela separa o próximo passo (src/lib/slide-edit.ts). */
export const PROXIMO_DA_LINHA = 'Encurte o texto ou peça uma caixa mais larga.';
/** Sem o id interno do bloco: o começo do texto diz à pessoa (e à IA, na nova tentativa) de qual linha se fala. */
const linhaLonga = (texto: string, tem: number, leva: number) => {
  const limpo = semMarcas(texto).replace(/\s+/g, ' ').trim();
  const trecho = [...limpo].length > 40 ? `${[...limpo].slice(0, 40).join('').trimEnd()}…` : limpo;
  return `O texto “${trecho}” tem ${tem} letras e essa linha leva ${leva}. ${PROXIMO_DA_LINHA}`;
};

/** Corta no último espaço antes do limite, sem pontuação solta no fim. */
function cortar(texto: string, max: number): string {
  if (letras(texto) <= max) return texto;
  const corte = [...texto].slice(0, max).join('');
  const espaco = corte.lastIndexOf(' ');
  return (espaco > max * 0.6 ? corte.slice(0, espaco) : corte).replace(/[\s,;:–-]+$/, '');
}

const pesoMaisPerto = (v: number) =>
  WEIGHTS.reduce((melhor, peso) => (Math.abs(peso - v) < Math.abs(melhor - v) ? peso : melhor), WEIGHTS[0] as number);

// ── Grafismos (planta do modelo e camada solta do editorial) ─────────────────

function mesclarGrafismo(base: Partial<PlanGraphic>, p: PatchDeGrafismo): Record<string, unknown> {
  const g: Record<string, unknown> = { ...base };
  if (!mantem(p.tipo)) g.tipo = p.tipo;
  if (Array.isArray(p.pontos) && p.pontos.length) g.pontos = p.pontos;
  for (const campo of ['x', 'y', 'l', 'a', 'espessura', 'raio'] as const) if (!mantem(p[campo])) g[campo] = p[campo];
  if (!mantem(p.cor)) g.cor = p.cor;
  if (!mantem(p.tracejado)) g.tracejado = p.tracejado;
  if (!mantem(p.ponta_inicial)) g.ponta_inicial = p.ponta_inicial;
  if (!mantem(p.ponta_final)) g.ponta_final = p.ponta_final;
  if (p.preenchimento === SEM_COR) delete g.preenchimento;
  else if (!mantem(p.preenchimento)) g.preenchimento = p.preenchimento;
  if (!mantem(p.d)) g.d = p.d;
  if (p.cheio === 'sim') g.cheio = true;
  else if (p.cheio === 'nao') g.cheio = false;
  return g;
}

/** O motivo, em uma frase para a IA, de um grafismo do patch não valer. */
function motivoDoGrafismo(bruto: Record<string, unknown>, rotulo: string): string {
  if (!(DESIGN_GRAPHIC_TYPES as readonly unknown[]).includes(bruto.tipo)) return `${rotulo} veio sem tipo (linha, retangulo, elipse ou icone).`;
  if (bruto.tipo === 'icone' && !sanitizeIconPath(bruto.d)) {
    return `${rotulo}: o desenho do ícone (d) veio inválido. Use só comandos de caminho SVG (M, L, H, V, C, S, Q, T, A, Z) e números, numa grade de 0 a 24, começando com M.`;
  }
  if (bruto.tipo === 'linha') return `${rotulo}: a linha precisa de 2 a 6 pontos dentro do slide.`;
  return `${rotulo}: a caixa (x, y, l, a) precisa estar dentro do slide, com pelo menos 1 de largura e de altura.`;
}

function corInvalida(p: PatchDeGrafismo): boolean {
  if (!mantem(p.cor) && !normalizeHex(p.cor)) return true;
  return !mantem(p.preenchimento) && p.preenchimento !== SEM_COR && !normalizeHex(p.preenchimento);
}

export interface ResultadoDosGrafismos {
  lista: PlanGraphic[];
  /** grafismos novos ou mudados (pela identidade do objeto na lista) */
  mexidos: Set<PlanGraphic>;
  erro?: string;
}

/**
 * Aplica o patch numa lista de grafismos. "alterar" e "remover" apontam pelo
 * índice na lista ATUAL (a que a IA recebeu); "acrescentar" vai no fim.
 */
export function aplicarGrafismos(
  atuais: PlanGraphic[],
  patches: PatchDeGrafismo[] | undefined,
  max: number,
): ResultadoDosGrafismos {
  const vagas: (PlanGraphic | null)[] = [...atuais];
  const novos: PlanGraphic[] = [];
  const mexidos = new Set<PlanGraphic>();
  const falha = (erro: string): ResultadoDosGrafismos => ({ lista: atuais, mexidos: new Set(), erro });
  for (const p of patches ?? []) {
    if (p.acao !== 'acrescentar') {
      if (!Number.isInteger(p.indice) || p.indice < 0 || p.indice >= atuais.length || vagas[p.indice] === null) {
        return falha(`O grafismo de indice ${p.indice} não existe. Use o indice da lista recebida, ou "acrescentar" com indice -1.`);
      }
      if (p.acao === 'remover') {
        vagas[p.indice] = null;
        continue;
      }
    }
    if (corInvalida(p)) return falha('Cor de grafismo inválida: use hex #rrggbb, "" para manter ou "nenhum" para tirar o preenchimento.');
    const base: Partial<PlanGraphic> = p.acao === 'alterar' ? vagas[p.indice]! : { tracejado: 'solido', espessura: 0.4, cor: '#111111' };
    const bruto = mesclarGrafismo(base, p);
    const g = normalizeGraphic(bruto, DESIGN_GRAPHIC_TYPES);
    const rotulo = p.acao === 'alterar' ? `O grafismo ${p.indice}` : 'O grafismo novo';
    if (!g) return falha(motivoDoGrafismo(bruto, rotulo));
    mexidos.add(g);
    if (p.acao === 'alterar') vagas[p.indice] = g;
    else novos.push(g);
  }
  const lista = [...vagas.filter((g): g is PlanGraphic => g !== null), ...novos];
  if (lista.length > max) return falha(`O slide ficaria com ${lista.length} grafismos; o máximo é ${max}. Tire algum.`);
  return { lista, mexidos };
}

// ── Patch na planta de um slide de modelo ────────────────────────────────────

const PESO_PADRAO: Partial<Record<BlockRole, number>> = { manchete: 800, numero: 800, texto: 400, rotulo: 700, botao: 700 };
const TAMANHO_PADRAO: Partial<Record<BlockRole, number>> = { manchete: 6, numero: 9, texto: 3.4, rotulo: 2.6, botao: 3.2 };

function proximoId(blocos: PlanBlock[]): string {
  const maior = blocos.reduce((m, b) => Math.max(m, Number(b.id.replace(/^b/, '')) || 0), 0);
  return `b${maior + 1}`;
}

/** A caixa do patch, dentro do slide: x e y até 99, largura e altura até a borda. */
function caixaDoPatch(atual: Partial<Caixa>, p: PatchDeBloco): Caixa | null {
  const x = numeroValido(p.x) ? p.x : atual.x;
  const y = numeroValido(p.y) ? p.y : atual.y;
  const l = numeroValido(p.l) ? p.l : atual.l;
  const a = numeroValido(p.a) ? p.a : atual.a;
  if ([x, y, l, a].some((v) => typeof v !== 'number')) return null;
  const cx = round1(clamp(x!, 0, 99));
  const cy = round1(clamp(y!, 0, 99));
  return { x: cx, y: cy, l: round1(clamp(l!, 1, 100 - cx)), a: round1(clamp(a!, 1, 100 - cy)) };
}

export interface EntradaDoDesenho {
  plano: PlanSlide;
  /** texto de cada bloco de texto (unidade.blocks) */
  textos: Record<string, string>;
  patch: PatchDaPlanta;
  /** segunda tentativa: texto até 30% acima do limite é cortado em vez de recusado */
  tolerante?: boolean;
  fotosDaMarca?: number;
  anexo?: boolean;
  /** quantas imagens o pedido trouxe (sem o campo: 1 se `anexo`, senão 0) */
  imagens?: number;
  /** o slide tem foto hoje (base de "a_partir_de" com foto_base 0) */
  temFoto?: boolean;
  /** a peça usa as cores da marca: a cor de destaque do bloco não muda por aqui */
  coresDaMarca?: boolean;
}

export interface ResultadoDoDesenho {
  plano?: PlanSlide;
  textos?: Record<string, string>;
  /** motivo que a IA pode corrigir numa nova tentativa */
  erro?: string;
  mudou: boolean;
  foto: AcaoDaFoto;
  /** a cena da foto nova (foto "trocar") */
  cena: string;
  fotoMarca: number;
  /** "anexo" e "a_partir_de": a imagem do pedido (1, 2…) ou 0 = a foto atual do slide */
  fotoBase: number;
  resumo: string;
  foraDoAlcance: string;
}

/**
 * Aplica o patch da IA na planta do slide, arruma (tidyPlan) e confere o
 * desenho. O que o patch não cita fica idêntico.
 */
export function aplicarDesenho(entrada: EntradaDoDesenho): ResultadoDoDesenho {
  const { plano, patch } = entrada;
  const foraDoAlcance = limpo(patch.fora_do_alcance);
  const resumo = limpo(patch.resumo).slice(0, 200);
  const foto: AcaoDaFoto = (ACOES_DA_FOTO as readonly string[]).includes(patch.foto) ? patch.foto : 'manter';
  const base = { mudou: false, foto, cena: '', fotoMarca: 0, fotoBase: 0, resumo, foraDoAlcance };
  const falha = (erro: string): ResultadoDoDesenho => ({ ...base, erro });
  const imagens = entrada.imagens ?? (entrada.anexo ? 1 : 0);

  let blocos = plano.blocos.map((b) => ({ ...b }));
  const textos: Record<string, string> = { ...entrada.textos };
  const mexidos = new Set<string>();
  const fotosNovas = new Set<string>();
  const longos: string[] = [];
  /** blocos de uma linha em que o texto não cabe: frase inteira, sem id interno */
  const linhasLongas: string[] = [];

  const guardarTexto = (bloco: PlanBlock, bruto: string) => {
    // lista guarda um item por linha; marcas de estilo só ficam no bloco que tem o estilo
    let texto =
      bloco.marcador && typeof bruto === 'string'
        ? bruto
            .split(/\n+/)
            .map((item) => limpo(item))
            .filter(Boolean)
            .join('\n')
        : limpo(bruto);
    if (!bloco.negrito_parcial) texto = texto.replace(/\*\*/g, '');
    if (!bloco.destaque) texto = texto.replace(/\[\[|\]\]/g, '');
    texto = fecharMarcas(texto);
    // bloco de uma linha: o teto pela largura e estouro tolerado de 10%, como na geração
    const max = limiteDeEdicao(bloco, { blocos, grafismos: plano.grafismos }, entrada.coresDaMarca === true, textos[bloco.id]);
    if (max > 0 && letras(texto) > max) {
      if (!entrada.tolerante || letras(texto) > max * estouroDoBloco(bloco, FOLGA)) {
        if (ehLinhaUnica(bloco)) linhasLongas.push(linhaLonga(texto, letras(texto), max));
        else longos.push(`"${bloco.id}" tem ${letras(texto)} de ${max} caracteres`);
        return;
      }
      // lista perde itens do fim; o resto corta na palavra e fecha a marca aberta
      if (bloco.marcador) {
        const itens = texto.split('\n');
        while (itens.length > 1 && letras(itens.join('\n')) > max) itens.pop();
        textos[bloco.id] = fecharMarcas(itens.join('\n'));
      } else textos[bloco.id] = fecharMarcas(cortar(texto, max));
      return;
    }
    textos[bloco.id] = texto;
  };

  for (const p of patch.blocos ?? []) {
    if (p.acao === 'remover') {
      const antes = blocos.length;
      blocos = blocos.filter((b) => b.id !== p.id);
      if (blocos.length === antes) return falha(`O bloco "${p.id}" não existe.`);
      delete textos[p.id];
      continue;
    }
    if (!mantem(p.cor) && !normalizeHex(p.cor)) return falha('Cor inválida: use hex #rrggbb ou "" para manter.');
    if (!mantem(p.destaque) && !normalizeHex(p.destaque)) return falha('Cor de destaque inválida: use hex #rrggbb ou "" para manter.');
    if (!mantem(p.fundo) && p.fundo !== SEM_COR && !normalizeHex(p.fundo)) {
      return falha('Fundo inválido: use hex #rrggbb, "" para manter ou "nenhum" para tirar.');
    }

    let bloco: PlanBlock;
    let novo = false;
    if (p.acao === 'alterar') {
      const atual = blocos.find((b) => b.id === p.id);
      if (!atual) return falha(`O bloco "${p.id}" não existe. Para criar um bloco, use "acrescentar" com id "".`);
      bloco = atual;
      if (!mantem(p.papel) && p.papel !== bloco.papel) {
        // texto troca de papel entre os de texto; trocar por outra coisa é remover e acrescentar
        if (!ehTexto(bloco) || !(TEXT_ROLES as readonly string[]).includes(p.papel)) {
          return falha(`O bloco "${p.id}" não muda de ${bloco.papel} para ${p.papel}: remova e acrescente um novo.`);
        }
        bloco.papel = p.papel as BlockRole;
      }
    } else {
      if (mantem(p.papel)) return falha('Bloco novo sem papel: diga se é manchete, texto, numero, rotulo, botao, forma ou foto.');
      const caixa = caixaDoPatch({}, p);
      if (!caixa) return falha('Bloco novo sem caixa: preencha x, y, l e a, em % do slide.');
      bloco = { id: proximoId(blocos), papel: p.papel as BlockRole, ...caixa };
      novo = true;
      if (ehTexto(bloco)) {
        bloco.tamanho = TAMANHO_PADRAO[bloco.papel];
        bloco.peso = PESO_PADRAO[bloco.papel];
        bloco.alinhamento = 'esquerda';
      }
      blocos.push(bloco);
    }

    const antes = { l: bloco.l, a: bloco.a, tamanho: bloco.tamanho };
    const tinhaDestaque = Boolean(bloco.destaque);
    const desenhoAntes = JSON.stringify([bloco.x, bloco.y, bloco.l, bloco.a, bloco.fundo, bloco.papel]);
    const caixa = caixaDoPatch(bloco, p);
    if (caixa) Object.assign(bloco, caixa);
    if (ehTexto(bloco)) {
      if (numeroValido(p.tamanho)) bloco.tamanho = round1(clamp(p.tamanho, 1.2, 40));
      // Bloco com a tipografia medida: a caixa é a pilha das linhas do texto. Letra
      // maior numa caixa igual era encolhida de volta pelo desenho ("Manchete maior"
      // sem efeito); a altura acompanha a letra quando o pedido não mexeu na caixa.
      if (bloco.medida && antes.tamanho && bloco.tamanho && bloco.tamanho !== antes.tamanho && bloco.a === antes.a) {
        bloco.a = round1(clamp(bloco.a * (bloco.tamanho / antes.tamanho), 1, Math.max(1, 100 - bloco.y)));
      }
      if (numeroValido(p.peso)) bloco.peso = pesoMaisPerto(p.peso);
      if (!mantem(p.alinhamento)) bloco.alinhamento = p.alinhamento as PlanBlock['alinhamento'];
      if (p.caixa_alta === 'sim') bloco.caixa_alta = true;
      else if (p.caixa_alta === 'nao') delete bloco.caixa_alta;
      if (!mantem(p.fonte)) bloco.fonte = p.fonte as PlanBlock['fonte'];
    }
    if (!mantem(p.cor)) bloco.cor = normalizeHex(p.cor)!;
    // a cor dos trechos [[...]]: vale antes de guardar o texto, que só mantém as marcas em bloco com destaque
    if (ehTexto(bloco) && !entrada.coresDaMarca && !mantem(p.destaque)) bloco.destaque = normalizeHex(p.destaque)!;
    if (p.fundo === SEM_COR) delete bloco.fundo;
    else if (!mantem(p.fundo)) bloco.fundo = normalizeHex(p.fundo)!;
    if (numeroValido(p.raio)) {
      if (p.raio > 0) bloco.raio = round1(clamp(p.raio, 0, 50));
      else delete bloco.raio;
    }
    if (ehTexto(bloco)) {
      if (p.sublinhado === 'sim') {
        bloco.sublinhado ??= { cor: bloco.cor ?? '#111111', espessura: round1(Math.max(0.2, (bloco.tamanho ?? 4) * 0.08)) };
      } else if (p.sublinhado === 'nao') delete bloco.sublinhado;
      // o limite medido acompanha a caixa e a letra; bloco novo nasce com o que cabe
      // cabe menos que antes? Só então o texto que já estava no bloco pode deixar de caber
      let encolheu = false;
      if (novo) bloco.max_caracteres = capacidade(bloco);
      else if (bloco.l !== antes.l || bloco.a !== antes.a || bloco.tamanho !== antes.tamanho) {
        const k = capacidade(bloco) / capacidade({ ...bloco, ...antes });
        encolheu = k < 1;
        // Caixa praticamente igual (a capacidade estimada não mudou): o limite fica como
        // está. Arredondar de 5 em 5 aqui derrubava o limite sem motivo (teto 27, largura
        // de 40 para 40,5: virava 25 e o texto de 27 letras deixava de caber).
        if (k !== 1) {
          const base = bloco.max_caracteres ?? capacidade({ ...bloco, ...antes });
          // bloco com a contagem de letras do original: o limite é exato, sem passo de 5
          bloco.max_caracteres = bloco.letras ? Math.max(1, Math.round(base * k)) : Math.max(5, Math.round((base * k) / 5) * 5);
          // a contagem de letras do original acompanha (é dela que sai o teto por largura)
          if (bloco.letras) bloco.letras = Math.max(1, Math.round(bloco.letras * k));
        }
      }
      // a lista guarda as quebras de linha (um item por linha); o resto, texto corrido
      const pedido = bloco.marcador && typeof p.texto === 'string' ? p.texto.trim() : limpo(p.texto);
      if (pedido) guardarTexto(bloco, pedido);
      else if (novo) return falha(`O bloco novo de ${bloco.papel} veio sem texto.`);
      // ganhou cor de destaque agora e nenhum trecho está marcado: a tela não mudaria nada
      if (bloco.destaque && !tinhaDestaque && !/\[\[.+?\]\]/.test(textos[bloco.id] ?? '')) {
        return falha(`O bloco "${bloco.id}" ganhou cor de destaque, mas o texto não marca nenhum trecho com [[assim]]. Reescreva o texto do bloco marcando o trecho.`);
      }
      // Só quando a caixa ficou menor: texto que já estava no bloco (acima do limite ou
      // não) não vira erro num pedido que não mexe na caixa, nem quando ela cresce.
      else if (encolheu && textos[bloco.id] && letras(textos[bloco.id]) > (bloco.max_caracteres ?? Infinity)) {
        if (ehLinhaUnica(bloco)) linhasLongas.push(linhaLonga(textos[bloco.id], letras(textos[bloco.id]), bloco.max_caracteres!));
        else longos.push(`o texto de "${bloco.id}" (${letras(textos[bloco.id])} caracteres) não cabe na caixa nova, que leva ${bloco.max_caracteres}; encurte o texto ou aumente a caixa`);
      }
    }
    if (bloco.papel === 'forma' && !bloco.fundo) return falha(`A forma "${bloco.id}" precisa de uma cor de fundo (hex).`);
    if (bloco.papel === 'foto' && (bloco.l * bloco.a) / 100 < ICON_MAX_AREA) {
      return falha('A caixa da foto ficaria pequena demais. Use uma caixa de pelo menos 20 por 20, ou desenhe um ícone.');
    }
    if (novo && bloco.papel === 'foto') fotosNovas.add(bloco.id);
    if (!mantem(p.camada)) {
      blocos = blocos.filter((b) => b !== bloco);
      if (p.camada === 'frente') blocos.push(bloco);
      else blocos.unshift(bloco);
    }
    // só caixa, fundo e camada contam para a conferência: trocar o texto não mexe no desenho
    if (novo || !mantem(p.camada) || desenhoAntes !== JSON.stringify([bloco.x, bloco.y, bloco.l, bloco.a, bloco.fundo, bloco.papel])) {
      mexidos.add(bloco.id);
    }
  }
  if (linhasLongas.length || longos.length) {
    return falha([...linhasLongas, ...(longos.length ? [`Texto longo demais: ${longos.join('; ')}. Encurte.`] : [])].join(' '));
  }
  if (blocos.length > MAX_BLOCKS) return falha(`O slide ficaria com ${blocos.length} blocos; o máximo é ${MAX_BLOCKS}.`);

  // Forma de cor nunca cobre texto: ela vai para trás do primeiro texto que encosta nela.
  for (const id of mexidos) {
    const forma = blocos.find((b) => b.id === id && b.papel === 'forma');
    if (!forma) continue;
    const posicao = blocos.indexOf(forma);
    const primeiro = blocos.findIndex((b, i) => i < posicao && ehTexto(b) && sobreposicao(b, forma) > 0);
    if (primeiro >= 0) {
      blocos.splice(posicao, 1);
      blocos.splice(primeiro, 0, forma);
    }
  }

  const grafismos = aplicarGrafismos(plano.grafismos ?? [], patch.grafismos, MAX_GRAPHICS);
  if (grafismos.erro) return falha(grafismos.erro);

  // Foto
  let fotos = blocos.filter((b) => b.papel === 'foto');
  let cena = '';
  let fotoMarca = 0;
  let fotoBase = 0;
  if (foto === 'a_partir_de') {
    if (!fotos.length) return falha('Este slide não tem lugar de foto. Acrescente um bloco "foto" (caixa de pelo menos 20 por 20) para pôr a foto nova.');
    cena = limpo(patch.image_brief);
    if (!cena) return falha('Faltou dizer o que muda na foto (image_brief).');
    const escolha = fotoBaseDoPatch(foto, patch.foto_base, { imagens, temFoto: entrada.temFoto === true });
    if (escolha.erro) return falha(escolha.erro);
    fotoBase = escolha.numero;
  } else if (foto === 'trocar') {
    if (!fotos.length) return falha('Este slide não tem lugar de foto. Acrescente um bloco "foto" (caixa de pelo menos 20 por 20) para pôr a foto nova.');
    cena = limpo(patch.image_brief);
    if (!cena) return falha('Faltou dizer como é a foto nova (image_brief).');
  } else if (foto === 'marca' || foto === 'anexo') {
    if (!fotos.length) return falha('Este slide não tem lugar de foto. Acrescente um bloco "foto" para pôr a foto.');
    if (foto === 'marca') {
      fotoMarca = Math.round(patch.foto_marca);
      if (!(fotoMarca >= 1 && fotoMarca <= (entrada.fotosDaMarca ?? 0))) {
        return falha(`foto_marca precisa ser o número de uma das ${entrada.fotosDaMarca ?? 0} fotos da marca.`);
      }
    } else {
      const escolha = fotoBaseDoPatch(foto, patch.foto_base, { imagens, temFoto: false });
      if (escolha.erro) return falha(escolha.erro);
      fotoBase = escolha.numero;
    }
  } else if (foto === 'remover') {
    blocos = blocos.filter((b) => b.papel !== 'foto');
    fotos = [];
  } else if (fotos.some((b) => fotosNovas.has(b.id))) {
    return falha('O lugar de foto novo precisa de uma foto: use foto "trocar" com a cena em image_brief.');
  }

  const montado: PlanSlide = { ...plano, blocos };
  if (grafismos.lista.length) montado.grafismos = grafismos.lista;
  else delete montado.grafismos;
  const arrumado = tidyPlan(montado);
  const erro = conferirDesenho(plano, arrumado, mexidos, grafismos.mexidos);
  if (erro) return falha(erro);
  // texto de bloco que saiu (sublinhado virou estilo, bloco removido) não fica pendurado;
  // os itens do gráfico (grafico-N-rotulo/valor, reference-carousel › itensDoGrafico) ficam
  // enquanto a planta tiver o bloco do gráfico: uma vírgula na manchete apagava o gráfico
  const ids = new Set(arrumado.blocos.filter(ehTexto).map((b) => b.id));
  const temGrafico = arrumado.blocos.some((b) => b.papel === 'grafico');
  for (const id of Object.keys(textos)) {
    if (!ids.has(id) && !(temGrafico && /^grafico-\d+-(rotulo|valor)$/.test(id))) delete textos[id];
  }

  const mudou =
    foto !== 'manter' ||
    JSON.stringify(arrumado) !== JSON.stringify(tidyPlan(plano)) ||
    JSON.stringify(textos) !== JSON.stringify(entrada.textos);
  return { ...base, plano: arrumado, textos, mudou, cena, fotoMarca, fotoBase };
}

/**
 * Confere o desenho depois do patch. Só o que o patch mexeu é cobrado (o que
 * veio do modelo fica como está). Devolve o motivo da recusa, ou null.
 */
export function conferirDesenho(
  antes: PlanSlide,
  depois: PlanSlide,
  blocosMexidos: Set<string>,
  grafismosMexidos: Set<PlanGraphic>,
): string | null {
  const textos = depois.blocos.filter(ehTexto);
  if (antes.blocos.some(ehTexto) && !textos.length) return 'O slide ficaria sem nenhum texto.';

  for (const bloco of textos.filter((b) => blocosMexidos.has(b.id))) {
    for (const outro of textos) {
      if (outro.id === bloco.id) continue;
      const menor = Math.min(bloco.l * bloco.a, outro.l * outro.a);
      if (sobreposicao(bloco, outro) > menor * 0.15) {
        return `Os textos "${bloco.id}" e "${outro.id}" ficariam um em cima do outro. Mova ou diminua um deles.`;
      }
    }
  }

  for (const g of depois.grafismos ?? []) {
    if (!grafismosMexidos.has(g)) continue;
    const caixa = caixaDoGrafismo(g);
    if (g.tipo === 'linha') {
      if (g.pontos && crossesText(g.pontos, depois.blocos)) {
        return 'A linha ou seta passaria por cima de um texto. Desvie do texto: ela pode sair da borda dele, mas não atravessar as letras.';
      }
      continue;
    }
    if (g.tipo === 'icone') {
      const texto = textos.find((t) => sobreposicao(caixa, miolo(t)) > 0);
      if (texto) return `O ícone ficaria em cima do texto "${texto.id}". Ponha ao lado, sem encostar nas letras.`;
      continue;
    }
    if (!g.preenchimento) {
      // moldura: em volta do texto inteiro, ou longe dele
      const texto = textos.find((t) => sobreposicao(caixa, miolo(t)) > 0 && !dentro(caixa, t, 1));
      if (texto) return `A moldura cortaria o texto "${texto.id}". Ponha a moldura em volta do bloco inteiro ou longe dele.`;
    }
  }

  // faixa de cor por cima da foto (formas e fundos de texto são desenhados depois da foto)
  const solidos: Caixa[] = [
    ...depois.blocos.filter((b) => blocosMexidos.has(b.id) && (b.papel === 'forma' || (ehTexto(b) && b.fundo))),
    ...(depois.grafismos ?? []).filter((g) => grafismosMexidos.has(g) && g.tipo !== 'linha' && g.tipo !== 'icone' && g.preenchimento).map(caixaDoGrafismo),
  ];
  for (const foto of depois.blocos.filter((b) => b.papel === 'foto')) {
    if (solidos.some((s) => sobreposicao(s, foto) > foto.l * foto.a * 0.3)) {
      return 'Uma faixa de cor cobriria boa parte da foto. Use uma faixa menor ou ponha a cor fora da foto.';
    }
  }
  return null;
}

// ── Camada solta do layout editorial ─────────────────────────────────────────
// O layout editorial (o da marca) não tem posição por bloco: o texto se ajusta
// no meio do slide. Por isso o que se desenha por cima dele (ícone, seta,
// linha, moldura, marcador) fica nas margens, onde nunca encosta no texto.

export const MAX_SOBREPOSICAO = 6;
const MARGEM_LATERAL = 8.4;
const FAIXA_DE_CIMA = 14;
const FAIXA_DE_BAIXO = 86;
/** Na capa a foto ocupa o alto do slide e o texto fica embaixo. */
const CAPA_TEXTO_DESDE = 55;

/** As áreas livres do editorial, em frase para a IA. */
export function zonasEditoriais(capa: boolean): string {
  return capa
    ? `faixa de cima (y + a até ${FAIXA_DE_CIMA}) ou as laterais (x + l até ${MARGEM_LATERAL}, ou x a partir de ${100 - MARGEM_LATERAL}) acima de y ${CAPA_TEXTO_DESDE}`
    : `faixa de cima (y + a até ${FAIXA_DE_CIMA}), faixa de baixo (y a partir de ${FAIXA_DE_BAIXO}) ou as laterais (x + l até ${MARGEM_LATERAL}, ou x a partir de ${100 - MARGEM_LATERAL})`;
}

/** O elemento cabe numa área livre do editorial (sem encostar no texto)? */
export function naZonaLivre(g: PlanGraphic, capa: boolean): boolean {
  const c = caixaDoGrafismo(g);
  const cima = c.y + c.a <= FAIXA_DE_CIMA;
  const baixo = !capa && c.y >= FAIXA_DE_BAIXO;
  const lado = (c.x + c.l <= MARGEM_LATERAL || c.x >= 100 - MARGEM_LATERAL) && (!capa || c.y + c.a <= CAPA_TEXTO_DESDE);
  return cima || baixo || lado;
}

/** Aplica o patch na camada solta do editorial e confere as áreas livres. */
export function aplicarSobreposicao(
  atuais: PlanGraphic[] | undefined,
  patches: PatchDeGrafismo[] | undefined,
  capa: boolean,
): ResultadoDosGrafismos {
  const r = aplicarGrafismos(atuais ?? [], patches, MAX_SOBREPOSICAO);
  if (r.erro) return r;
  for (const g of r.mexidos) {
    if (!naZonaLivre(g, capa)) {
      return {
        lista: atuais ?? [],
        mexidos: new Set(),
        erro: `Um elemento ficaria em cima do texto. Neste layout, ícone, seta, linha e moldura vão só nas áreas livres: ${zonasEditoriais(capa)}.`,
      };
    }
  }
  return r;
}
