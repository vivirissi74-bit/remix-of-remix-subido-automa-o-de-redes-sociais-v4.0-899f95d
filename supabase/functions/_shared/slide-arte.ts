// _shared/slide-arte.ts — o slide criado como imagem, editável à mão (24/11/2026,
// pedido do Samuel: "tem que ficar igual às outras").
//
// Gravada a imagem do slide inteiro (que passou nas conferências), o edit-slide
// pede à mesma IA de Imagem a mesma imagem SEM os textos do slide (a "arte") e
// confere pela transcrição que o letreiro voltou vazio (edit-slide/arte-sem-texto.ts).
// A arte entra em `inteiros[k].atual.arte` e o slide passa a ser desenhado EM
// CAMADAS: a arte como fundo, ocupando o slide todo, e cada texto da planta como
// um lugar de texto por cima, na caixa, cor, letra e alinhamento da planta
// (`camadasDaArte`, sem IA). A tela monta as camadas na leitura da peça
// (src/lib/inteiro.ts › comInteirosNosSlides), então o ajuste à mão, o export e a
// publicação são os do desenho em camadas de qualquer peça.
//
// A arte não tem texto: ela vale enquanto a foto e o logotipo pedidos forem os
// mesmos (`assinaturaDaArte`), mesmo com o texto escrito à mão depois. Sem arte
// (peça antiga, limpeza que não passou, slide com texto fora da planta), o slide
// segue como a imagem inteira, como antes.
//
// Os elementos (Lote 62): a leitura da arte devolve também os ícones, cartões, fotos e
// formas; uma imagem a mais tira esses elementos (o fundo limpo), e cada um vira uma
// camada de imagem recortada da arte por cima dele. Sem o fundo limpo, a arte com os
// textos em camadas, como antes.
//
// Puro (sem rede e sem Deno): a tela importa direto. Testado em slide-arte_test.ts.
// Não entra no _shared/slide-inteiro.ts para não mudar o arquivo que o mcp-server importa.

import { TEXT_ROLES, type PlanBlock } from './reference-plan.ts';
import { textosDoSlide, VERSAO_CAMADAS, type CamadasDoSlide } from './slide-camadas.ts';
import {
  HISTORICO_MAX, inteiroValeParaOSlide, logoPedido, slideAtendido, temFotoNaPlanta, VERSAO_INTEIRO,
  type ImagemInteira, type Leitura, type ModoDoLogo, type SlideDaPlanta, type SlideInteiro,
} from './slide-inteiro.ts';

/** A arte do slide sem os textos (bucket renders, pasta da peça). */
export interface ArteDoSlide {
  /** renders/<peça>/arte-<índice>-<ts>.<png|jpg|webp> (nunca sobrescreve) */
  path: string;
  largura: number;
  altura: number;
  /** `assinaturaDaArte` do slide quando a arte saiu */
  assinatura: string;
  /** quantas imagens a limpeza gastou (1 ou 2) */
  imagens: number;
  gerado_em: string;
  /**
   * Onde cada texto estava escrito na imagem do slide (id do bloco → caixa), pela
   * leitura da imagem inteira (`caixasDosTextos`). As camadas usam estas caixas; a
   * planta do modelo fica para o texto que a leitura não achou. Arte antiga não tem.
   */
  textos?: Record<string, CaixaDoTexto>;
  /**
   * O fundo limpo (Lote 62): renders/<peça>/fundo-<índice>-<ts>, a arte sem os elementos
   * (só fundo, degradê e textura). Com ele, cada elemento (`atual.elementos`) vira uma
   * camada de imagem recortada da arte, por cima do fundo limpo.
   */
  fundo_limpo?: string;
  /** os elementos em camadas (lidos de `atual.elementos`; só com o fundo limpo), de trás para a frente */
  elementos?: ElementoDaArte[];
  /**
   * 'reserva': a arte saiu sem IA (edit-slide/apagar-caixas.ts), com as caixas dos textos
   * pintadas com o fundo de volta, depois de as tentativas da IA se esgotarem. Só para
   * diagnóstico: a tela desenha igual. Sem o campo: a IA de Imagem.
   */
  origem?: 'reserva';
  /**
   * O texto de cada lugar quando a imagem do slide foi criada (id → texto), lido da
   * assinatura da imagem (`arteDoRegistro`; não é gravado). A letra do lugar parte dele:
   * o texto escrito à mão depois, mais curto, não cresce sozinho (teste do Lote 64).
   */
  originais?: Record<string, string>;
}

/** Um elemento visual da arte que não é texto nem o fundo (ícone, cartão, foto…), em % do slide. */
export interface ElementoDaArte {
  tipo: TipoDeElemento;
  x: number;
  y: number;
  l: number;
  a: number;
  /** a leitura viu o elemento cobrindo um texto: a camada fica na frente dos textos */
  frente: boolean;
}

/**
 * O desfecho dos elementos em camadas, gravado na imagem (`atual.elementos_estado`, para
 * medir por SQL): 'pendente' (a arte saiu com elementos e o fundo limpo ainda vai sair),
 * 'feitos', 'nenhum' (a leitura da arte não achou elemento), 'sem_tempo' ou 'falhou'
 * (com `elementos_detalhe`). Fora de 'feitos', o slide fica como a arte com os textos.
 */
export type EstadoDosElementos = 'pendente' | 'feitos' | 'nenhum' | 'sem_tempo' | 'falhou';

export const TIPOS_DE_ELEMENTO = ['icone', 'cartao', 'foto', 'forma', 'logo', 'seta', 'barra', 'grafico', 'ilustracao'] as const;
export type TipoDeElemento = (typeof TIPOS_DE_ELEMENTO)[number];
/** Até quantos elementos viram camada por slide. */
export const ELEMENTOS_MAX = 12;
/** Imagens da cota para o fundo limpo, por imagem do slide: uma, a partir da arte. */
export const IMAGENS_DO_FUNDO_MAX = 1;

/** Onde um texto está escrito na imagem do slide, em % do slide (0 a 100), justa nas letras. */
export interface CaixaDoTexto {
  x: number;
  y: number;
  l: number;
  a: number;
  /** quantas linhas o texto ocupa na imagem */
  linhas: number;
  alinhamento?: 'esquerda' | 'centro' | 'direita';
  /** a cor das letras na imagem (#hex) */
  cor?: string;
}

/** Um texto do letreiro com a caixa onde a leitura o achou (a mesma chamada da conferência do texto). */
export interface CaixaLida extends CaixaDoTexto {
  texto: string;
}

/**
 * O desfecho da arte do slide, gravado na imagem (`atual.arte_estado`, para medir por
 * SQL): 'pendente' (a imagem foi gravada e a arte ainda vai sair), 'feita',
 * 'sem_tempo' (o processo estava perto do limite de 400 s), 'texto_sobrou' (as
 * imagens da limpeza ainda tinham letreiro), 'falhou' (geração, cota, leitura ou
 * gravação) ou 'fora_da_planta' (um texto do slide sem caixa na planta nem na leitura).
 */
export type EstadoDaArte = 'pendente' | 'feita' | 'sem_tempo' | 'texto_sobrou' | 'falhou' | 'fora_da_planta';

/** Quantas vezes a arte de uma imagem é tentada (a cadeia refaz 'pendente', 'sem_tempo' e 'falhou'). */
export const ARTE_VEZES_MAX = 3;

/** A imagem do slide inteiro com a leitura dos textos e a arte sem eles, quando ela saiu. */
export type ImagemComArte = ImagemInteira & {
  arte?: ArteDoSlide;
  /** onde cada texto está na imagem (id → caixa), pela conferência do texto (Lote 60) */
  textos?: Record<string, CaixaDoTexto>;
  arte_estado?: EstadoDaArte;
  /** os elementos que a leitura da arte achou (tipo e caixa), na ordem das camadas */
  elementos?: ElementoDaArte[];
  elementos_estado?: EstadoDosElementos;
  /** o porquê, curto, quando o fundo limpo não saiu */
  elementos_detalhe?: string;
  /** quantas vezes o fundo limpo foi tentado */
  elementos_vezes?: number;
  /** quantas imagens da cota o fundo limpo gastou (até IMAGENS_DO_FUNDO_MAX) */
  elementos_imagens?: number;
  /** quando a última imagem da arte (ou do fundo limpo) foi reservada; o desfecho tira (em curso: `arteEmCurso`) */
  arte_reservada_em?: string;
  elementos_reservada_em?: string;
  /** o porquê, curto, quando a arte não saiu */
  arte_detalhe?: string;
  /** quantas vezes a arte foi tentada */
  arte_vezes?: number;
  /** quantas imagens da cota as tentativas da arte gastaram (somadas, até IMAGENS_DA_ARTE_MAX) */
  arte_imagens?: number;
  /** quantas vezes a reserva sem IA da arte foi tentada (até RESERVA_VEZES_MAX) */
  arte_reserva_vezes?: number;
  /** 'reserva': o fundo limpo saiu sem IA (as caixas dos elementos pintadas); só diagnóstico */
  elementos_origem?: 'reserva';
  /** quantas vezes a reserva sem IA do fundo limpo foi tentada (até RESERVA_VEZES_MAX) */
  elementos_reserva_vezes?: number;
};

/** Teto de imagens da limpeza por slide: a primeira e uma nova tentativa se sobrou letreiro. */
export const IMAGENS_DA_ARTE_MAX = 2;
/** Quantas vezes a reserva sem IA (da arte ou do fundo limpo) é tentada por imagem do slide. */
export const RESERVA_VEZES_MAX = 2;
/** O desenho em camadas do carrossel sai em 1080×1350 (4:5), como o da IA de texto. */
export const LARGURA_DA_ARTE = 1080;
export const ALTURA_DA_ARTE = 1350;

const ID_RE = /^[\w-]{1,40}$/;
const COR_RE = /^#[0-9a-f]{3,8}$/i;
const FONTE_RE = /^[A-Za-z0-9 ]{2,40}$/;
const ehTexto = (papel: string) => (TEXT_ROLES as readonly string[]).includes(papel);
const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Do que a arte depende: a foto e o logotipo pedidos (o texto não está nela). */
export function assinaturaDaArte(slide: SlideDaPlanta | null | undefined): string {
  if (!slide) return '';
  return JSON.stringify(['arte', temFotoNaPlanta(slide), logoPedido(slide)]);
}

/** Os textos preenchidos do slide que não têm lugar: nem bloco de texto da planta com caixa, nem caixa lida na imagem. */
export function textosSemLugar(slide: SlideDaPlanta | null | undefined, textos?: Record<string, CaixaDoTexto>): string[] {
  const blocos = new Map((slide?.reference?.plan?.blocos ?? []).map((b) => [b.id, b]));
  return Object.entries(slide?.blocks ?? {}).filter(([id, texto]) => {
    if (typeof texto !== 'string' || !texto.trim()) return false;
    if (!ID_RE.test(id)) return true;
    if (textos?.[id]) return false;
    const b = blocos.get(id);
    return !(b && ehTexto(b.papel) && numero(b.x) && numero(b.y) && numero(b.l) && numero(b.a) && b.l > 0);
  }).map(([id]) => id);
}

/**
 * O slide cabe no desenho da arte (pura)? Slide de modelo em que todo texto
 * preenchido tem lugar: a caixa lida na imagem ou o bloco de texto da planta (é o
 * que a tela confere para usar as camadas: todo texto com o seu lugar). Item de
 * gráfico ou de lista sem caixa na leitura: o slide fica como imagem inteira.
 */
export function arteCabe(slide: SlideDaPlanta | null | undefined, textos?: Record<string, CaixaDoTexto>): boolean {
  return Boolean(slide && slideAtendido(slide) && !textosSemLugar(slide, textos).length);
}

/** A arte guardada no registro do slide inteiro (lixo, outra versão ou sem imagem atual: null). */
export function arteDoRegistro(registro: unknown): ArteDoSlide | null {
  const r = registro as { versao?: unknown; metodo?: unknown; atual?: { arte?: Partial<ArteDoSlide>; textos?: unknown } } | null | undefined;
  if (!r || typeof r !== 'object' || r.versao !== VERSAO_INTEIRO || r.metodo !== 'imagem') return null;
  const a = r.atual && typeof r.atual === 'object' ? r.atual.arte : undefined;
  if (!a || typeof a !== 'object' || typeof a.path !== 'string' || !a.path || typeof a.assinatura !== 'string') return null;
  if (!numero(a.largura) || !numero(a.altura) || a.largura <= 0 || a.altura <= 0) return null;
  const textos: Record<string, CaixaDoTexto> = {};
  // as caixas lidas vão com a arte; sem elas, as da imagem (`atual.textos`)
  const lidas = a.textos ?? (r.atual as { textos?: unknown }).textos;
  if (lidas && typeof lidas === 'object' && !Array.isArray(lidas)) {
    for (const [id, v] of Object.entries(lidas)) {
      const caixa = caixaValida(v);
      if (caixa && ID_RE.test(id)) textos[id] = caixa;
    }
  }
  const originais = textosDaAssinatura((r.atual as { assinatura?: unknown }).assinatura);
  return {
    path: a.path,
    largura: a.largura,
    altura: a.altura,
    assinatura: a.assinatura,
    imagens: numero(a.imagens) ? a.imagens : 1,
    gerado_em: typeof a.gerado_em === 'string' ? a.gerado_em : '',
    ...(Object.keys(textos).length ? { textos } : {}),
    ...elementosValidos(a.fundo_limpo, (r.atual as { elementos?: unknown }).elementos),
    ...(originais ? { originais } : {}),
  };
}

/**
 * Os textos de quando a imagem foi criada (pura), lidos da assinatura dela
 * (`assinaturaDoInteiro`: [[id, texto]…], foto, logotipo). null fora do formato.
 */
export function textosDaAssinatura(assinatura: unknown): Record<string, string> | null {
  if (typeof assinatura !== 'string' || !assinatura.startsWith('[[')) return null;
  try {
    const lida = JSON.parse(assinatura) as unknown;
    if (!Array.isArray(lida) || !Array.isArray(lida[0])) return null;
    const out: Record<string, string> = {};
    for (const par of lida[0] as unknown[]) {
      if (Array.isArray(par) && typeof par[0] === 'string' && ID_RE.test(par[0]) && typeof par[1] === 'string') out[par[0]] = par[1];
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

/** Caminho que o servidor grava na pasta da peça (`<peça>/<arquivo>`), nunca um que suba de pasta. */
const CAMINHO_RE = /^[\w-]{1,80}\/(?!\.)[\w.-]{1,120}$/;

/** O fundo limpo e os elementos guardados: só os dois juntos e no formato. */
function elementosValidos(fundo: unknown, lista: unknown): Pick<ArteDoSlide, 'fundo_limpo' | 'elementos'> {
  if (typeof fundo !== 'string' || !CAMINHO_RE.test(fundo) || !Array.isArray(lista)) return {};
  const elementos = lista.slice(0, ELEMENTOS_MAX).map(elementoValido).filter((e): e is ElementoDaArte => e !== null);
  return elementos.length ? { fundo_limpo: fundo, elementos } : {};
}

// ── Os elementos da arte em camadas (24/11/2026, Lote 62) ────────────────────
// O Samuel viu a arte com os textos editáveis e perguntou pelos ícones, cartões e
// grafismos: nas peças das outras IAs eles são camadas. A leitura da arte (a mesma
// chamada que confere que o letreiro sumiu) devolve também os elementos; uma imagem a
// mais tira esses elementos da arte (o fundo limpo) e cada um vira uma camada de
// imagem recortada da arte, no mesmo lugar, por cima do fundo limpo. Sem o fundo
// limpo, o slide fica como a arte com os textos em camadas.

/** O campo `elementos` da leitura da arte (edit-slide/arte-sem-texto.ts, esquemaDaLeituraDaArte). */
export const ELEMENTOS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['tipo', 'x', 'y', 'l', 'a', 'por_cima_do_texto'],
    properties: {
      tipo: { type: 'string', enum: [...TIPOS_DE_ELEMENTO] },
      x: { type: 'number' },
      y: { type: 'number' },
      l: { type: 'number' },
      a: { type: 'number' },
      por_cima_do_texto: { type: 'boolean' },
    },
  },
} as const;

/** A linha das instruções da leitura da arte que pede os elementos (pura). */
export const INSTRUCAO_DOS_ELEMENTOS =
  `- elementos: até ${ELEMENTOS_MAX} elementos visuais da imagem que não são texto nem o fundo, do maior para o menor: tipo (icone; cartao para cartão, caixa ou balão; foto para foto, pessoa ou objeto; forma; logo para logotipo ou símbolo de marca; seta; barra; grafico; ilustracao); x e y (o canto de cima à esquerda) e l e a (a largura e a altura), em porcentagem da largura e da altura da imagem, justas no elemento com a sombra dele; por_cima_do_texto (true só quando o elemento cobre letras de um texto escrito na imagem). Não descreva o que o elemento mostra. Fundo, degradê, textura, ruído e elemento menor que 2% da imagem não contam. Nenhum elemento: lista vazia.`;

/** Elemento menor que isto (em % do lado) é textura, não camada; maior que isto (área, %²) é o fundo. */
const ELEMENTO_LADO_MIN = 2;
const ELEMENTO_AREA_MAX = 85 * 85;
/** Quanto da área de um elemento dentro de outro maior faz dele parte do maior (o ícone dentro do cartão). */
const DENTRO_MIN = 0.5;
/** Quantos itens da resposta a leitura olha (o resto é lixo ou textura). */
const LIDOS_DE_ELEMENTO_MAX = 40;

/** Um elemento no formato, com a caixa cortada no slide (lixo, NaN, sem tamanho ou do tamanho do slide: null). */
function elementoValido(v: unknown): ElementoDaArte | null {
  const e = v as (Partial<ElementoDaArte> & { por_cima_do_texto?: unknown }) | null | undefined;
  if (!e || typeof e !== 'object' || !(TIPOS_DE_ELEMENTO as readonly string[]).includes(e.tipo as string)) return null;
  if (!numero(e.x) || !numero(e.y) || !numero(e.l) || !numero(e.a)) return null;
  const x = Math.min(100, Math.max(0, e.x));
  const y = Math.min(100, Math.max(0, e.y));
  const l = Math.min(100 - x, Math.max(0, e.l));
  const a = Math.min(100 - y, Math.max(0, e.a));
  if (l < ELEMENTO_LADO_MIN || a < ELEMENTO_LADO_MIN || l * a > ELEMENTO_AREA_MAX) return null;
  return { tipo: e.tipo as TipoDeElemento, x: arred(x), y: arred(y), l: arred(l), a: arred(a), frente: e.frente === true || e.por_cima_do_texto === true };
}

type CaixaPct = Pick<ElementoDaArte, 'x' | 'y' | 'l' | 'a'>;

/** A área em comum de duas caixas (em %²). */
function emComum(p: CaixaPct, q: CaixaPct): number {
  const l = Math.min(p.x + p.l, q.x + q.l) - Math.max(p.x, q.x);
  const a = Math.min(p.y + p.a, q.y + q.a) - Math.max(p.y, q.y);
  return l > 0 && a > 0 ? l * a : 0;
}

/** Quanto duas caixas coincidem (interseção ÷ união, 0 a 1). */
function coincide(p: CaixaPct, q: CaixaPct): number {
  const inter = emComum(p, q);
  return inter ? inter / (p.l * p.a + q.l * q.a - inter) : 0;
}

/**
 * Os elementos da resposta da leitura (pura): no formato, sem textura nem fundo, do
 * maior para o menor (o maior fica atrás). O que está quase todo dentro de um maior
 * (metade da área ou mais: o ícone dentro do cartão) não vira camada própria: ele está
 * no recorte do maior e anda com ele (separado, deixaria uma cópia no cartão). Até
 * ELEMENTOS_MAX.
 */
export function lerElementosLidos(resposta: unknown): ElementoDaArte[] {
  const lista = (resposta as { elementos?: unknown } | null | undefined)?.elementos;
  if (!Array.isArray(lista)) return [];
  const validos = lista.slice(0, LIDOS_DE_ELEMENTO_MAX).map(elementoValido).filter((e): e is ElementoDaArte => e !== null)
    .sort((p, q) => q.l * q.a - p.l * p.a);
  const ficam: ElementoDaArte[] = [];
  for (const e of validos) {
    if (ficam.some((m) => emComum(e, m) >= DENTRO_MIN * e.l * e.a)) continue;
    ficam.push(e);
    if (ficam.length >= ELEMENTOS_MAX) break;
  }
  return ficam;
}

/**
 * O que sobrou no fundo limpo (pura): null quando ele passou (a leitura dele não tem
 * letreiro e nenhum dos elementos tirados ainda está lá: um elemento lido no fundo que
 * coincide em 30% ou mais com um deles); senão, o porquê curto. Elemento que não foi
 * pedido para sair e continua no fundo não reprova.
 */
export function sobraNoFundo(
  leitura: Pick<Leitura, 'textos'> | null | undefined,
  noFundo: readonly ElementoDaArte[],
  tirados: readonly ElementoDaArte[],
): string | null {
  if (!letreiroLimpo(leitura)) return 'o fundo limpo saiu com texto';
  const ficaram = tirados.filter((e) => noFundo.some((f) => coincide(f, e) >= 0.3)).length;
  return ficaram ? `${ficaram} de ${tirados.length} elemento(s) ainda no fundo limpo` : null;
}

const NOME_DO_TIPO: Record<TipoDeElemento, string> = {
  icone: 'o ícone', cartao: 'o cartão', foto: 'a foto', forma: 'a forma', logo: 'o logotipo',
  seta: 'a seta', barra: 'a barra', grafico: 'o gráfico', ilustracao: 'a ilustração',
};

/** Onde o elemento está, pelo centro dele, em terços do slide (pura). */
export function ondeEsta(e: CaixaPct): string {
  const cx = e.x + e.l / 2;
  const cy = e.y + e.a / 2;
  const v = cy < 100 / 3 ? 'no alto' : cy > 200 / 3 ? 'embaixo' : 'no meio';
  const h = cx < 100 / 3 ? 'à esquerda' : cx > 200 / 3 ? 'à direita' : 'ao centro';
  return v === 'no meio' && h === 'ao centro' ? 'no centro' : `${v} ${h}`;
}

/**
 * O pedido do fundo limpo (pura): a arte (sem textos) sem os elementos que viram
 * camada, cada um pelo tipo, tamanho e lugar; o resto fica (elemento que a leitura não
 * achou continua no fundo, não some). Prosa corrida, sem cabeçalho e sem palavra entre
 * aspas (a regra do Lote 52).
 */
export function pedidoDoFundoLimpo(elementos: readonly ElementoDaArte[]): string {
  const itens = elementos.map((e) => `${NOME_DO_TIPO[e.tipo]}${e.l * e.a >= 15 * 15 ? ' grande' : ''} ${ondeEsta(e)}`);
  return [
    'A Imagem 1 é a arte de um slide, sem textos. Devolva esta mesma imagem sem alguns elementos.',
    `Saem da imagem, cada um inteiro, com a sombra e com o que estiver dentro ou por cima dele: ${itens.join('; ')}.`,
    'No lugar de cada um continua o fundo que está em volta: a mesma cor, o mesmo degradê e a mesma textura, sem contorno, sombra ou marca de onde ele estava.',
    'Todo o resto fica igual, no mesmo lugar, tamanho e cor, no mesmo enquadramento. Não acrescente nada: nenhuma letra e nenhum elemento novo.',
  ].join(' ');
}

/**
 * O que a cadeia ainda faz do fundo limpo deste slide (pura)? A arte vale e saiu sem o
 * fundo limpo, com elementos lidos, por algo que passa ('pendente', 'sem_tempo' ou
 * 'falhou'), tentada menos de ARTE_VEZES_MAX vezes e com imagem no teto
 * (IMAGENS_DO_FUNDO_MAX). Arte antiga (sem os elementos lidos) nunca entra.
 */
export function elementosAFazer(registro: unknown, slide: SlideDaPlanta | null | undefined): boolean {
  if (!arteValeParaOSlide(registro, slide)) return false;
  const atual = (registro as SlideInteiro).atual as ImagemComArte;
  if (atual.arte?.fundo_limpo || !Array.isArray(atual.elementos) || !atual.elementos.length) return false;
  const estado = atual.elementos_estado;
  if (estado !== 'pendente' && estado !== 'sem_tempo' && estado !== 'falhou') return false;
  const vezes = numero(atual.elementos_vezes) ? atual.elementos_vezes : 0;
  const imagens = numero(atual.elementos_imagens) ? atual.elementos_imagens : 0;
  if (vezes < ARTE_VEZES_MAX && imagens < IMAGENS_DO_FUNDO_MAX) return true;
  // a IA se esgotou: falta a reserva sem IA (as caixas dos elementos pintadas na arte)
  return (numero(atual.elementos_reserva_vezes) ? atual.elementos_reserva_vezes : 0) < RESERVA_VEZES_MAX;
}

/**
 * As caixas de texto que a reserva sem IA pinta na imagem do slide (pura): a caixa lida
 * de cada texto preenchido do slide. null quando algum texto preenchido não tem caixa lida
 * (pintar só parte deixaria o texto na arte e de novo por cima, em camadas) ou o slide não
 * cabe no desenho da arte.
 */
export function caixasDaReservaDaArte(
  slide: SlideDaPlanta | null | undefined, textos: Record<string, CaixaDoTexto> | null | undefined,
): CaixaDoTexto[] | null {
  if (!slide || !textos || !arteCabe(slide, textos)) return null;
  const caixas: CaixaDoTexto[] = [];
  for (const [id, texto] of Object.entries(slide.blocks ?? {})) {
    if (typeof texto !== 'string' || !texto.trim()) continue;
    const c = caixaValida(textos[id]);
    if (!c) return null;
    caixas.push(c);
  }
  return caixas.length ? caixas : null;
}

/** O desfecho de uma tentativa do fundo limpo: o arquivo, ou o estado e o porquê. */
export type DesfechoDosElementos = ({ fundo_limpo: string } | { estado: 'sem_tempo' | 'falhou'; detalhe: string }) & {
  /** imagens da cota gastas nesta tentativa */
  gastas?: number;
  /** a reserva sem IA foi tentada nesta vez (com o fundo limpo: ele é dela) */
  reserva?: boolean;
};

/**
 * O registro com o desfecho do fundo limpo (pura): o arquivo entra na arte e os
 * elementos ficam 'feitos', ou o estado e o porquê; `elementos_vezes` soma uma. Só
 * entra se a imagem e a arte atuais ainda são as de quando ele foi pedido (null).
 */
export function comDesfechoDosElementos(
  registro: unknown, pathDaImagem: string, pathDaArte: string, desfecho: DesfechoDosElementos,
): SlideInteiro | null {
  const r = registro as Partial<SlideInteiro> | null | undefined;
  if (!r || typeof r !== 'object' || r.versao !== VERSAO_INTEIRO || r.metodo !== 'imagem') return null;
  const atual = r.atual as ImagemComArte | undefined;
  if (!atual || typeof atual !== 'object' || atual.path !== pathDaImagem || atual.arte?.path !== pathDaArte) return null;
  if (!Array.isArray(atual.elementos) || !atual.elementos.length) return null;
  const { elementos_detalhe: _d, elementos_reservada_em: _r, ...resto } = atual;
  // a tentativa que gerou já contou a vez e as imagens na reserva (`comImagemReservada`)
  const vezes = (numero(atual.elementos_vezes) ? atual.elementos_vezes : 0) + (gastou(desfecho) ? 0 : 1);
  const imagens = numero(atual.elementos_imagens) ? atual.elementos_imagens : 0;
  // a reserva sem IA conta à parte (RESERVA_VEZES_MAX)
  const reservas = (numero(atual.elementos_reserva_vezes) ? atual.elementos_reserva_vezes : 0) + (desfecho.reserva ? 1 : 0);
  const comReservas = reservas ? { elementos_reserva_vezes: reservas } : {};
  const novo: ImagemComArte = 'fundo_limpo' in desfecho
    ? {
      ...resto, arte: { ...atual.arte!, fundo_limpo: desfecho.fundo_limpo }, elementos_estado: 'feitos', elementos_vezes: vezes, elementos_imagens: imagens,
      ...comReservas, ...(desfecho.reserva ? { elementos_origem: 'reserva' as const } : {}),
    }
    : {
      ...resto, elementos_estado: desfecho.estado, elementos_detalhe: desfecho.detalhe.replace(/\s+/g, ' ').trim().slice(0, 200),
      elementos_vezes: vezes, elementos_imagens: imagens, ...comReservas,
    };
  return { ...(r as SlideInteiro), atual: novo };
}

/** Folga do recorte de cada elemento, em % do lado do slide: pega a sombra e o contorno, e some aos poucos no fundo. */
export const FOLGA_DO_ELEMENTO = 1.5;

/**
 * O nome de cada elemento nas camadas (pura): muda com o fundo limpo, para o ajuste à
 * mão feito nos elementos de uma arte não pular para os de outra (refazer o slide).
 */
export function idDoElemento(fundoLimpo: string, k: number): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < fundoLimpo.length; i++) h = Math.imul(h ^ fundoLimpo.charCodeAt(i), 0x01000193) >>> 0;
  return `el${h.toString(36).slice(0, 6)}-${k + 1}`;
}

/** A imagem das camadas é o recorte de um elemento da arte (`lugar-<idDoElemento>`)? */
export const ehRecorteDaArte = (nome: string) => /^lugar-el[0-9a-z]{1,6}-\d{1,2}$/.test(nome);

/**
 * Os arquivos das imagens dos elementos (pura): id → caminho, para a tela assinar como
 * os lugares de imagem da planta. Cada elemento mostra um recorte da arte.
 */
export function lugaresDaArte(arte: Pick<ArteDoSlide, 'path' | 'fundo_limpo' | 'elementos'> | null | undefined): Record<string, string> {
  if (!arte?.fundo_limpo || !arte.elementos?.length) return {};
  const fundo = arte.fundo_limpo;
  return Object.fromEntries(arte.elementos.map((_e, k) => [idDoElemento(fundo, k), arte.path]));
}

/**
 * A camada de um elemento (pura): a moldura na caixa dele, com a folga, e dentro dela a
 * arte inteira no tamanho e no lugar do fundo (1080×1350, object-fit cover, como a arte
 * de fundo era desenhada): o recorte é a própria arte vista pela moldura, sem arquivo
 * novo, e o export copia o mesmo desenho. A folga some aos poucos (máscara em degradê,
 * uma por eixo), para a borda do recorte não marcar o fundo limpo; na borda do slide, não.
 */
function camadaDoElemento(e: ElementoDaArte, nome: string, z: number): string {
  const W = LARGURA_DA_ARTE;
  const H = ALTURA_DA_ARTE;
  const x0 = Math.max(0, e.x - FOLGA_DO_ELEMENTO);
  const y0 = Math.max(0, e.y - FOLGA_DO_ELEMENTO);
  const x1 = Math.min(100, e.x + e.l + FOLGA_DO_ELEMENTO);
  const y1 = Math.min(100, e.y + e.a + FOLGA_DO_ELEMENTO);
  const left = arred((x0 / 100) * W);
  const top = arred((y0 / 100) * H);
  const width = arred((x1 / 100) * W - left);
  const height = arred((y1 / 100) * H - top);
  const some = (lado: string, antes: number, depois: number) => {
    const g = `linear-gradient(${lado},transparent 0,#000 ${arred(antes)}px,#000 calc(100% - ${arred(depois)}px),transparent 100%)`;
    return antes > 0 || depois > 0 ? `;-webkit-mask-image:${g};mask-image:${g}` : '';
  };
  const mascaraX = some('to right', ((e.x - x0) / 100) * W, ((x1 - e.x - e.l) / 100) * W);
  const mascaraY = some('to bottom', ((e.y - y0) / 100) * H, ((y1 - e.y - e.a) / 100) * H);
  return `<div style="position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;overflow:hidden;z-index:${z}${mascaraX}">` +
    `<div style="position:absolute;left:0;top:0;width:100%;height:100%;overflow:hidden${mascaraY}">` +
    `<img data-img="lugar-${nome}" style="position:absolute;left:${arred(-left)}px;top:${arred(-top)}px;width:${W}px;height:${H}px;max-width:none;object-fit:cover"></div></div>`;
}

// ── A caixa de cada texto na imagem gerada (24/11/2026, Lote 60) ─────────────
// No teste do Lote 60 o texto em camadas caiu na caixa da planta do post original e
// o subtítulo, maior, desceu por cima da janela de chat da arte. A conferência do
// texto da imagem inteira (a transcrição) passou a devolver, na mesma chamada, a
// caixa de cada texto do letreiro; ela vai junto da arte e as camadas seguem a
// imagem que a pessoa viu.

const ALINHAMENTOS = ['esquerda', 'centro', 'direita'] as const;
const LIDAS_MAX = 60;

/** O campo `caixas` do esquema da transcrição (edit-slide/slide-inteiro.ts, TRANSCRICAO_SCHEMA). */
export const CAIXAS_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    additionalProperties: false,
    required: ['texto', 'x', 'y', 'l', 'a', 'linhas', 'alinhamento', 'cor'],
    properties: {
      texto: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      l: { type: 'number' },
      a: { type: 'number' },
      linhas: { type: 'integer' },
      alinhamento: { type: 'string', enum: [...ALINHAMENTOS] },
      cor: { type: 'string' },
    },
  },
} as const;

/** A linha das instruções da transcrição que pede as caixas (pura). */
export const INSTRUCAO_DAS_CAIXAS =
  '- caixas: para cada item do letreiro, na mesma ordem, onde ele está escrito na imagem: texto (o mesmo do letreiro), x e y (o canto de cima à esquerda) e l e a (a largura e a altura), em porcentagem da largura e da altura da imagem (de 0 a 100), justas nas letras de todas as linhas dele; linhas (quantas linhas ele ocupa); alinhamento (esquerda, centro ou direita); cor (a cor das letras em hexadecimal, como #1a1a1a).';

/** Uma caixa no formato (lixo, fora do slide ou sem tamanho: null). Os números são cortados em 0 a 100. */
function caixaValida(v: unknown): CaixaDoTexto | null {
  const c = v as Partial<CaixaDoTexto> | null | undefined;
  if (!c || typeof c !== 'object') return null;
  if (!numero(c.x) || !numero(c.y) || !numero(c.l) || !numero(c.a)) return null;
  const x = Math.min(100, Math.max(0, c.x));
  const y = Math.min(100, Math.max(0, c.y));
  const l = Math.min(100 - x, Math.max(0, c.l));
  const a = Math.min(100 - y, Math.max(0, c.a));
  if (l < 1 || a < 0.5) return null;
  const linhas = numero(c.linhas) ? Math.min(12, Math.max(1, Math.round(c.linhas))) : 1;
  const alinhamento = (ALINHAMENTOS as readonly string[]).includes(c.alinhamento as string) ? c.alinhamento : undefined;
  const cor = typeof c.cor === 'string' && COR_RE.test(c.cor) ? c.cor : undefined;
  return { x, y, l, a, linhas, ...(alinhamento ? { alinhamento } : {}), ...(cor ? { cor } : {}) };
}

/** As caixas da resposta da transcrição (pura). Fora do formato: lista vazia (a planta vale). */
export function lerCaixasLidas(resposta: unknown): CaixaLida[] {
  const lista = (resposta as { caixas?: unknown } | null | undefined)?.caixas;
  if (!Array.isArray(lista)) return [];
  const out: CaixaLida[] = [];
  for (const item of lista.slice(0, LIDAS_MAX)) {
    const texto = (item as { texto?: unknown } | null)?.texto;
    const caixa = caixaValida(item);
    if (typeof texto === 'string' && texto.trim() && caixa) out.push({ texto: texto.slice(0, 600), ...caixa });
  }
  return out;
}

const normalizar = (t: string) =>
  t.replace(/\*\*/g, '').replace(/\[\[|\]\]/g, '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Quanto dois textos se parecem (0 a 1): iguais, um dentro do outro ou as palavras em comum. */
function parecidos(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const pa = new Set(a.split(' '));
  const pb = new Set(b.split(' '));
  const comum = [...pa].filter((p) => pb.has(p)).length;
  const jaccard = comum / new Set([...pa, ...pb]).size;
  const dentro = a.includes(b) || b.includes(a) ? Math.min(a.length, b.length) / Math.max(a.length, b.length) : 0;
  return Math.max(jaccard, dentro);
}

/** Parecido mínimo para a caixa lida ser a de um texto do slide. */
export const PARECIDO_MIN = 0.6;

/**
 * A caixa de cada texto do slide na imagem (pura): cada texto fica com a caixa lida
 * mais parecida (cada caixa serve a um texto só, os pares mais parecidos primeiro).
 * Texto sem caixa parecida fica de fora (a planta vale para ele).
 */
export function caixasDosTextos(textos: readonly { id: string; texto: string }[], lidas: readonly CaixaLida[]): Record<string, CaixaDoTexto> {
  const pares: { id: string; k: number; nota: number }[] = [];
  for (const t of textos) {
    const nt = normalizar(t.texto);
    lidas.forEach((c, k) => {
      const nota = parecidos(nt, normalizar(c.texto));
      if (nota >= PARECIDO_MIN) pares.push({ id: t.id, k, nota });
    });
  }
  pares.sort((p, q) => q.nota - p.nota);
  const out: Record<string, CaixaDoTexto> = {};
  const usadas = new Set<number>();
  for (const p of pares) {
    if (out[p.id] || usadas.has(p.k) || !ID_RE.test(p.id)) continue;
    usadas.add(p.k);
    const { texto: _texto, ...caixa } = lidas[p.k];
    out[p.id] = caixa;
  }
  return out;
}

/**
 * O slide é desenhado em camadas sobre a arte (pura)? Há arte no registro, o
 * slide cabe nela e a foto e o logotipo pedidos são os de quando ela saiu. O
 * texto pode ter mudado (à mão ou pelo campo): ele vem por cima.
 */
export function arteValeParaOSlide(registro: unknown, slide: SlideDaPlanta | null | undefined): boolean {
  const arte = arteDoRegistro(registro);
  return Boolean(arte && arteCabe(slide, arte.textos) && arte.assinatura === assinaturaDaArte(slide));
}

// ── A imagem é reservada antes de gerar (revisão dos Lotes 60/61, R2) ─────────
// O gasto só era gravado no desfecho: o processo que caía entre gerar e gravar (ou a
// gravação que falhava) deixava o slide 'pendente' com 0 gastas, e a passada do fim
// gastava de novo, além do teto que a tela mostrou. Agora cada imagem da arte e do
// fundo limpo é contada no registro, com trava, antes de ser gerada; o desfecho não
// soma de novo.

/**
 * O registro com uma imagem reservada antes de gerar (pura): `arte_imagens` (ou
 * `elementos_imagens`) soma uma e, na primeira imagem da tentativa, `arte_vezes` (ou
 * `elementos_vezes`) também. Só na imagem atual de quando foi pedida, ainda sem a arte
 * (ou, no fundo limpo, com a mesma arte e sem o fundo), e com imagem no teto
 * (IMAGENS_DA_ARTE_MAX, IMAGENS_DO_FUNDO_MAX): senão null, e nada é gerado.
 */
export function comImagemReservada(
  registro: unknown, pathDaImagem: string, campo: 'arte' | 'elementos',
  opcoes: { primeira: boolean; pathDaArte?: string; agora?: string },
): SlideInteiro | null {
  const em = opcoes.agora ?? new Date().toISOString();
  const r = registro as Partial<SlideInteiro> | null | undefined;
  if (!r || typeof r !== 'object' || r.versao !== VERSAO_INTEIRO || r.metodo !== 'imagem') return null;
  const atual = r.atual as ImagemComArte | undefined;
  if (!atual || typeof atual !== 'object' || atual.path !== pathDaImagem) return null;
  const conta = (v: unknown) => (numero(v) ? v : 0);
  if (campo === 'arte') {
    if (atual.arte || conta(atual.arte_imagens) >= IMAGENS_DA_ARTE_MAX) return null;
    const novo: ImagemComArte = {
      ...atual, arte_imagens: conta(atual.arte_imagens) + 1, ...(opcoes.primeira ? { arte_vezes: conta(atual.arte_vezes) + 1 } : {}),
      arte_reservada_em: em,
    };
    return { ...(r as SlideInteiro), atual: novo };
  }
  if (!atual.arte || atual.arte.path !== opcoes.pathDaArte || atual.arte.fundo_limpo) return null;
  if (conta(atual.elementos_imagens) >= IMAGENS_DO_FUNDO_MAX) return null;
  const novo: ImagemComArte = {
    ...atual, elementos_imagens: conta(atual.elementos_imagens) + 1,
    ...(opcoes.primeira ? { elementos_vezes: conta(atual.elementos_vezes) + 1 } : {}),
    elementos_reservada_em: em,
  };
  return { ...(r as SlideInteiro), atual: novo };
}

/** Até quanto tempo a arte (ou o fundo limpo) pode estar saindo num processo (o limite é de 400 s). */
export const ARTE_EM_CURSO_MS = 7 * 60_000;

/**
 * A arte (ou o fundo limpo) deste slide está saindo agora (pura, R3)? A imagem do slide
 * acabou de entrar com a arte 'pendente' (o mesmo processo faz a arte), a arte acabou
 * de sair com os elementos 'pendentes' (o mesmo processo faz o fundo limpo), ou uma
 * imagem foi reservada há pouco e o desfecho ainda não veio. Até ARTE_EM_CURSO_MS: depois
 * disso o processo já caiu, e a tela pode pedir de novo (`arte_do_slide`).
 */
export function arteEmCurso(registro: unknown, agora: number = Date.now()): boolean {
  const r = registro as Partial<SlideInteiro> | null | undefined;
  if (!r || typeof r !== 'object' || r.versao !== VERSAO_INTEIRO || r.metodo !== 'imagem') return false;
  const atual = r.atual as ImagemComArte | undefined;
  if (!atual || typeof atual !== 'object' || !atual.arte_estado) return false;
  const recente = (iso: unknown) => {
    const t = typeof iso === 'string' ? Date.parse(iso) : Number.NaN;
    return Number.isFinite(t) && Math.abs(agora - t) < ARTE_EM_CURSO_MS;
  };
  if (!atual.arte) return (atual.arte_estado === 'pendente' && recente(atual.gerado_em)) || recente(atual.arte_reservada_em);
  if (atual.arte.fundo_limpo || !Array.isArray(atual.elementos) || !atual.elementos.length) return false;
  return (atual.elementos_estado === 'pendente' && recente(atual.arte.gerado_em)) || recente(atual.elementos_reservada_em);
}

/** A tentativa gerou imagem (e então a reserva já contou a vez e as imagens). */
const gastou = (desfecho: { gastas?: number }) => numero(desfecho.gastas) && desfecho.gastas > 0;

/** O desfecho de uma tentativa da arte: a arte, ou o estado e o porquê. */
export type DesfechoDaArte = (
  /** `elementos`: os que a leitura da arte achou (vazio: 'nenhum'; sem o campo, a arte não leu elementos) */
  | { arte: ArteDoSlide; elementos?: ElementoDaArte[] }
  | { estado: Exclude<EstadoDaArte, 'feita' | 'pendente'>; detalhe: string }
) & {
  /** imagens da cota gastas nesta tentativa (já reservadas: `comImagemReservada`) */
  gastas?: number;
  /** a reserva sem IA foi tentada nesta vez (com a arte: ela é dela, `arte.origem`) */
  reserva?: boolean;
};

/**
 * A imagem recém-criada, com a leitura dos textos (a caixa de cada um, `caixasDosTextos`)
 * e a arte 'pendente' (pura). É o que os três caminhos gravam; a arte vem depois.
 */
export function comLeituraDaImagem(imagem: ImagemInteira, slide: SlideDaPlanta, caixas?: readonly CaixaLida[]): ImagemComArte {
  const textos = caixasDosTextos(textosDoSlide(slide as never), caixas ?? []);
  return { ...imagem, arte_estado: 'pendente', ...(Object.keys(textos).length ? { textos } : {}) };
}

/**
 * O registro com o desfecho da arte posto na imagem atual (pura): a arte e 'feita', ou
 * o estado e o detalhe; `arte_vezes` soma uma. Só entra se o registro ainda tem ESSA
 * imagem como atual (outra mudança, o desfazer ou uma reserva no meio: null).
 */
export function comDesfechoDaArte(registro: unknown, pathDaImagem: string, desfecho: DesfechoDaArte): SlideInteiro | null {
  const r = registro as Partial<SlideInteiro> | null | undefined;
  if (!r || typeof r !== 'object' || r.versao !== VERSAO_INTEIRO || r.metodo !== 'imagem') return null;
  if (!r.atual || typeof r.atual !== 'object' || r.atual.path !== pathDaImagem) return null;
  const {
    arte_detalhe: _d, arte_reservada_em: _r, elementos: _e, elementos_estado: _ee, elementos_detalhe: _ed, elementos_vezes: _ev,
    elementos_imagens: _ei, elementos_reservada_em: _er, ...atual
  } = r.atual as ImagemComArte;
  // a tentativa que gerou já contou a vez e as imagens na reserva (`comImagemReservada`)
  const vezes = (numero(atual.arte_vezes) ? atual.arte_vezes : 0) + (gastou(desfecho) ? 0 : 1);
  const imagens = numero(atual.arte_imagens) ? atual.arte_imagens : 0;
  // a reserva sem IA conta à parte (RESERVA_VEZES_MAX); ela não gasta imagem
  const reservas = (numero(atual.arte_reserva_vezes) ? atual.arte_reserva_vezes : 0) + (desfecho.reserva ? 1 : 0);
  const comReservas = reservas ? { arte_reserva_vezes: reservas } : {};
  // os elementos lidos na arte vão com a imagem (atual.elementos); a arte em si não os guarda
  const elementos = 'arte' in desfecho && Array.isArray(desfecho.elementos)
    ? desfecho.elementos.slice(0, ELEMENTOS_MAX).map(elementoValido).filter((e): e is ElementoDaArte => e !== null)
    : null;
  const novo: ImagemComArte = 'arte' in desfecho
    ? {
      ...atual, arte: semElementos(desfecho.arte), arte_estado: 'feita', arte_vezes: vezes, arte_imagens: imagens, ...comReservas,
      ...(elementos ? { elementos_estado: elementos.length ? 'pendente' : 'nenhum', ...(elementos.length ? { elementos } : {}) } : {}),
    }
    : {
      ...atual, arte_estado: desfecho.estado, arte_detalhe: desfecho.detalhe.replace(/\s+/g, ' ').trim().slice(0, 200),
      arte_vezes: vezes, arte_imagens: imagens, ...comReservas,
    };
  return { ...(r as SlideInteiro), atual: novo };
}

/** A arte como fica gravada: os elementos vão na imagem (`atual.elementos`), não nela. */
const semElementos = ({ elementos: _e, ...arte }: ArteDoSlide): ArteDoSlide => arte;

// ── O Desfazer volta a imagem de quando o slide foi empilhado (revisão dos Lotes 60/61, R1) ──
// Com a arte, o texto pode mudar à mão sem imagem nova; a assinatura do slide
// restaurado (com o texto) deixava de achar a imagem dele, e o Desfazer devolvia o
// texto e deixava a imagem nova. A pilha guarda o arquivo da imagem atual
// (`inteiro_antes`) e o Desfazer a promove por ele; a assinatura fica de reserva
// (pilha de antes deste campo).

/** O campo do slide empilhado com o arquivo da imagem que ele mostrava. */
export const IMAGEM_ANTES = 'inteiro_antes';

/** O slide empilhado no Desfazer com o arquivo da imagem atual do registro (sem imagem: como veio). */
export function comImagemGuardada<T extends object>(unidade: T, registro: unknown): T {
  const r = registro as Partial<SlideInteiro> | null | undefined;
  const path = r && typeof r === 'object' && r.versao === VERSAO_INTEIRO && r.metodo === 'imagem' &&
      typeof r.atual?.path === 'string' && r.atual.path
    ? r.atual.path
    : null;
  return path ? { ...unidade, [IMAGEM_ANTES]: path } : unidade;
}

/** O slide do Desfazer sem o campo, e o arquivo guardado (null: pilha de antes, sem ele). */
export function semImagemGuardada<T extends object>(unidade: T): { unidade: T; caminho: string | null } {
  const bruto = unidade as Record<string, unknown>;
  if (!(IMAGEM_ANTES in bruto)) return { unidade, caminho: null };
  const { [IMAGEM_ANTES]: caminho, ...resto } = bruto;
  return { unidade: resto as T, caminho: typeof caminho === 'string' && caminho ? caminho : null };
}

/**
 * O registro depois do Desfazer pelo arquivo guardado na pilha (pura): a imagem com
 * esse arquivo, entre as `anteriores`, vira a atual (com a arte e os elementos dela), e
 * as mais novas saem, como em `comDesfazer`. Já é a atual (a mudança não trouxe imagem
 * nova) ou não está mais no histórico: null, e nada muda.
 */
export function comDesfazerNaImagem(registro: unknown, caminho: string): SlideInteiro | null {
  const r = registro as Partial<SlideInteiro> | null | undefined;
  if (!r || typeof r !== 'object' || r.versao !== VERSAO_INTEIRO || !caminho) return null;
  if (r.atual?.path === caminho) return null;
  const anteriores = Array.isArray(r.anteriores)
    ? r.anteriores.filter((i) => i && typeof i === 'object' && typeof i.path === 'string' && typeof i.assinatura === 'string')
    : [];
  const k = anteriores.findIndex((i) => i.path === caminho);
  if (k < 0) return null;
  const resto = anteriores.slice(k + 1, k + 1 + HISTORICO_MAX);
  return { versao: VERSAO_INTEIRO, metodo: 'imagem', atual: anteriores[k], ...(resto.length ? { anteriores: resto } : {}) };
}

/**
 * A cadeia ainda faz a arte deste slide (pura)? A imagem dele vale, foi criada com a
 * arte (tem `arte_estado`), a arte não saiu por algo que passa ('pendente', 'sem_tempo'
 * ou 'falhou'), foi tentada menos de ARTE_VEZES_MAX vezes e ainda há imagem no teto
 * (`arte_imagens` < IMAGENS_DA_ARTE_MAX: o custo visto antes do Gerar não muda).
 * Imagem antiga (sem o estado) nunca entra.
 */
export function arteAFazer(registro: unknown, slide: SlideDaPlanta | null | undefined): boolean {
  const r = registro as Partial<SlideInteiro> | null | undefined;
  if (!r || !inteiroValeParaOSlide(r, slide)) return false;
  const atual = r.atual as ImagemComArte;
  if (atual.arte) return false;
  const estado = atual.arte_estado;
  const vezes = numero(atual.arte_vezes) ? atual.arte_vezes : 0;
  const imagens = numero(atual.arte_imagens) ? atual.arte_imagens : 0;
  const passa = estado === 'pendente' || estado === 'sem_tempo' || estado === 'falhou';
  if (passa && vezes < ARTE_VEZES_MAX && imagens < IMAGENS_DA_ARTE_MAX) return true;
  // a IA se esgotou (ou sobrou letreiro nas imagens dela): falta a reserva sem IA, que
  // pinta as caixas lidas dos textos na própria imagem do slide (24/11/2026)
  return (passa || estado === 'texto_sobrou') &&
    (numero(atual.arte_reserva_vezes) ? atual.arte_reserva_vezes : 0) < RESERVA_VEZES_MAX &&
    caixasDaReservaDaArte(slide, atual.textos) !== null;
}

/**
 * A IA de Imagem ainda tenta a arte desta imagem (pura)? Fora disso (vezes ou imagens no
 * teto), só a reserva sem IA. `vezes` e `imagens`: as já gastas antes desta tentativa.
 */
export function iaTentaAArte(vezes: number, imagens: number): boolean {
  return vezes < ARTE_VEZES_MAX && imagens < IMAGENS_DA_ARTE_MAX;
}

const ALINHAMENTO: Record<string, string> = { esquerda: 'left', centro: 'center', direita: 'right' };
const arred = (v: number) => Math.round(v * 10) / 10;

// ── O texto cabe na caixa (24/11/2026, Lote 60) ──────────────────────────────

/** A entrelinha do desenho quando a planta não mede (a mesma do renderizador da planta). */
export const ENTRELINHA_PADRAO = 1.15;
/** Largura média de uma letra, em em, na conta do encaixe (minúscula; caixa alta é mais larga). */
const LETRA_MEDIA = 0.54;
const LETRA_MAIUSCULA = 0.68;
/** Altura das letras de uma linha (do topo à perna), em em, na caixa "justa nas letras" da leitura. */
const GLIFO = 0.95;
const GLIFO_MAIUSCULO = 0.75;
/** Folga na largura da caixa lida: a fonte da peça não é a da imagem. */
const FOLGA_DA_LARGURA = 1.04;
/** Espaço mínimo entre duas caixas de texto, em px do desenho. */
const VAO = 6;
/** Letra mínima do encaixe, em px do desenho (1080 de largura). */
export const LETRA_MIN = 12;

const semMarcas = (t: string) => t.replace(/\*\*/g, '').replace(/\[\[|\]\]/g, '');

/** As linhas do texto numa caixa desta largura, com esta letra (pura; conta pela largura média da letra). */
export function quebrasDoTexto(texto: string, largura: number, tamanho: number, opcoes: { caixaAlta?: boolean; peso?: number } = {}): string[] {
  const letra = (opcoes.caixaAlta ? LETRA_MAIUSCULA : LETRA_MEDIA) * ((opcoes.peso ?? 700) >= 700 ? 1.05 : 1) * tamanho;
  const linhas: string[] = [];
  for (const paragrafo of semMarcas(texto).split('\n')) {
    let atual = '';
    for (const palavra of paragrafo.split(/\s+/).filter(Boolean)) {
      const junto = atual ? `${atual} ${palavra}` : palavra;
      if (atual && junto.length * letra > largura) {
        linhas.push(atual);
        atual = palavra;
      } else atual = junto;
    }
    linhas.push(atual);
  }
  return linhas;
}

/**
 * O tamanho da letra para o texto caber na caixa (pura): o maior que deixa todas as
 * linhas dentro da largura e a pilha de linhas (linhas × letra × entrelinha) dentro da
 * altura. Com `linhas` (as da imagem), a letra não passa da que dá esse número de
 * linhas na altura; sem ele, a letra é a maior que couber. `maximo`: a letra da planta.
 * Devolve o tamanho (px) e as quebras estimadas.
 */
export function letraQueCabe(p: {
  texto: string;
  largura: number;
  altura: number;
  linhas?: number;
  entrelinha?: number;
  caixaAlta?: boolean;
  peso?: number;
  maximo?: number;
}): { tamanho: number; quebras: string[] } {
  const e = p.entrelinha ?? ENTRELINHA_PADRAO;
  const opcoes = { caixaAlta: p.caixaAlta, peso: p.peso };
  const letra = (p.caixaAlta ? LETRA_MAIUSCULA : LETRA_MEDIA) * ((p.peso ?? 700) >= 700 ? 1.05 : 1);
  const teto = Math.min(p.maximo ?? Infinity, p.altura / ((p.linhas && p.linhas > 0 ? p.linhas : 1) * e));
  let tamanho = Math.max(LETRA_MIN, teto);
  let quebras = quebrasDoTexto(p.texto, p.largura, tamanho, opcoes);
  for (let passo = 0; passo < 120 && tamanho > LETRA_MIN; passo++) {
    const cabeNaLargura = quebras.every((l) => l.length * letra * tamanho <= p.largura + 0.5);
    if (cabeNaLargura && quebras.length * e * tamanho <= p.altura + 0.5) break;
    tamanho = Math.max(LETRA_MIN, tamanho * 0.97);
    quebras = quebrasDoTexto(p.texto, p.largura, tamanho, opcoes);
  }
  return { tamanho: arred(tamanho), quebras };
}

/** A família do bloco: a do texto para o papel "texto", a da manchete para os outros (como a planta desenha). */
function familiaDoBloco(b: PlanBlock, fontes: { titulo?: string; texto?: string } | undefined): string | null {
  const qual = b.fonte ? (b.fonte === 'texto' ? 'texto' : 'titulo') : b.papel === 'texto' ? 'texto' : 'titulo';
  const nome = fontes?.[qual]?.trim();
  return nome && FONTE_RE.test(nome) ? nome : null;
}

/** Um texto no desenho da arte: a caixa em px do desenho e de onde ela veio. */
interface Lugar {
  b: PlanBlock;
  texto: string;
  left: number;
  top: number;
  width: number;
  height: number;
  linhas?: number;
  alinhamento: string;
  cor?: string;
  lida: boolean;
}

/** A caixa do texto: a lida na imagem (em caixas de linha, com a folga da fonte) ou, sem ela, a da planta. */
function lugarDe(b: PlanBlock, texto: string, lida: CaixaDoTexto | undefined, e: number): Lugar {
  const W = LARGURA_DA_ARTE;
  const H = ALTURA_DA_ARTE;
  let l: Lugar;
  if (lida) {
    const linhas = lida.linhas;
    const alinhamento = lida.alinhamento ?? b.alinhamento ?? 'esquerda';
    // a leitura é justa nas letras; a camada tem caixas de linha (entrelinha): a mesma letra
    const justa = (lida.a / 100) * H;
    const altura = (justa * linhas * e) / ((linhas - 1) * e + (b.caixa_alta ? GLIFO_MAIUSCULO : GLIFO));
    const w0 = (lida.l / 100) * W;
    const largura = Math.min(W, w0 * FOLGA_DA_LARGURA);
    const x0 = (lida.x / 100) * W;
    l = {
      b, texto, linhas, alinhamento, lida: true,
      left: alinhamento === 'centro' ? x0 - (largura - w0) / 2 : alinhamento === 'direita' ? x0 - (largura - w0) : x0,
      top: (lida.y / 100) * H - (altura - justa) / 2,
      width: largura,
      height: altura,
      ...(lida.cor ? { cor: lida.cor } : b.cor && COR_RE.test(b.cor) ? { cor: b.cor } : {}),
    };
  } else {
    l = {
      b, texto, lida: false,
      left: (b.x / 100) * W,
      top: (b.y / 100) * H,
      width: (b.l / 100) * W,
      height: ((numero(b.a) && b.a > 0 ? b.a : 10) / 100) * H,
      ...(numero(b.linhas) && b.linhas > 0 ? { linhas: Math.round(b.linhas) } : {}),
      alinhamento: b.alinhamento ?? 'esquerda',
      ...(b.cor && COR_RE.test(b.cor) ? { cor: b.cor } : {}),
    };
  }
  // dentro do slide
  l.left = Math.max(0, l.left);
  l.top = Math.max(0, l.top);
  l.width = Math.max(1, Math.min(l.width, W - l.left));
  l.height = Math.max(1, Math.min(l.height, H - l.top));
  return l;
}

/**
 * Nenhuma caixa de texto por cima de outra (pura, muda as caixas): de cima para baixo,
 * a caixa de cima termina antes da de baixo começar; duas na mesma altura dividem a
 * largura. A letra é calculada depois, na caixa que sobrou.
 */
export function semSobreposicao<T extends { left: number; top: number; width: number; height: number }>(caixas: T[]): T[] {
  const ordem = [...caixas].sort((a, b) => a.top - b.top || a.left - b.left);
  for (let i = 0; i < ordem.length; i++) {
    for (let j = i + 1; j < ordem.length; j++) {
      const a = ordem[i];
      const b = ordem[j];
      const juntasNaLargura = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left) > 0;
      const juntasNaAltura = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top) > 0;
      if (!juntasNaLargura || !juntasNaAltura) continue;
      if (b.top - a.top >= 0.3 * a.height) {
        a.height = Math.max(1, b.top - VAO - a.top);
      } else {
        // na mesma altura: a da esquerda termina antes da outra
        const [esq, dir] = a.left <= b.left ? [a, b] : [b, a];
        esq.width = Math.max(1, dir.left - VAO - esq.left);
      }
    }
  }
  return caixas;
}

/**
 * O lugar de um texto, em px do desenho (1080×1350), vazio (a tela põe o texto), com a
 * letra que cabe nele. `original`: o texto do lugar quando a imagem foi criada; a letra é
 * a dele, e o texto de agora (escrito à mão depois) só diminui na tela se não couber
 * (`caberNaCaixa`): o mesmo tamanho que a pessoa via enquanto escrevia, na prévia e no
 * export (teste do Lote 64: "Alçadas sem dono" cresceu de ~15 para ~19 px ao salvar).
 */
function letraDoLugar(l: Lugar, e: number, original?: string): number {
  const { b } = l;
  const plantaPx = ((numero(b.tamanho) && b.tamanho > 0 ? b.tamanho : b.papel === 'manchete' ? 8 : 4) / 100) * LARGURA_DA_ARTE;
  if (!l.texto.trim()) return arred(plantaPx);
  const peso = numero(b.peso) ? Math.round(b.peso) : 700;
  return letraQueCabe({
    texto: original?.trim() ? original : l.texto, largura: l.width, altura: l.height, linhas: l.linhas, entrelinha: e, caixaAlta: b.caixa_alta, peso,
    // sem a leitura, a letra não passa da do original
    ...(l.lida ? {} : { maximo: plantaPx }),
  }).tamanho;
}

/**
 * O lugar de um texto no HTML (letra já decidida: `letraDoLugar` e, nos irmãos, a menor
 * do grupo). `grupo`: a tela diminui os irmãos juntos (data-grupo, caberNaCaixa).
 */
function lugarDoTexto(
  l: Lugar, camada: number, fontes: { titulo?: string; texto?: string } | undefined, e: number, tamanho: number, grupo?: string,
): string {
  const { b } = l;
  const peso = numero(b.peso) ? Math.round(b.peso) : 700;
  const familia = familiaDoBloco(b, fontes);
  const estilo = [
    'position:absolute',
    `left:${arred(l.left)}px`,
    `top:${arred(l.top)}px`,
    `width:${arred(l.width)}px`,
    `height:${arred(l.height)}px`,
    `z-index:${camada}`,
    'margin:0',
    familia ? `font-family:'${familia}', sans-serif` : 'font-family:sans-serif',
    `font-size:${tamanho}px`,
    `font-weight:${peso}`,
    `line-height:${e}`,
    `text-align:${ALINHAMENTO[l.alinhamento] ?? 'left'}`,
    `color:${l.cor ?? '#111111'}`,
    ...(b.caixa_alta ? ['text-transform:uppercase'] : []),
    ...(numero(b.espacamento) && b.espacamento ? [`letter-spacing:${arred(b.espacamento * 100) / 100}em`] : []),
  ].join(';');
  const destaque = b.destaque && COR_RE.test(b.destaque) ? ` data-destaque="${b.destaque}"` : '';
  // data-caixa: a tela diminui a letra até o texto caber na caixa (src/lib/camadas.ts, caberNaCaixa)
  const doGrupo = grupo && /^g\d{1,3}$/.test(grupo) ? ` data-grupo="${grupo}"` : '';
  return `<div data-bloco="${b.id}" data-caixa="1"${destaque}${doGrupo} style="${estilo}"></div>`;
}

// ── Textos irmãos com a mesma letra (revisão do Lote 65, peça 90eb111f) ──────
// Cada caixa ganhava a letra que cabia nela sozinha: no mesmo cartão (ou na mesma linha
// ou coluna de uma grade), "Regras dispersas no time" saía grande e "Aprovações erradas"
// bem menor. Textos irmãos (altura de linha parecida na imagem, e alinhados numa coluna
// ou linha, ou dentro do mesmo elemento) passam a ter a mesma letra: a menor que cabe em
// todos. A cor e o peso seguem os de cada um (a leitura da imagem e a planta).

/** Uma caixa de texto em px do desenho, para achar os irmãos. */
export interface CaixaDeIrmao {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  /** linhas que o texto ocupa na imagem */
  linhas: number;
}

/** Altura de linha parecida: a maior até 30% maior que a menor. */
const LINHA_PARECIDA = 1.3;
/** Alinhados numa coluna (borda esquerda, centro ou borda direita) ou numa linha (topo ou centro), em px do desenho. */
const ALINHADO_X = 0.02 * LARGURA_DA_ARTE;
const ALINHADO_Y = 0.015 * ALTURA_DA_ARTE;

/**
 * Os grupos de textos irmãos (pura): a altura de uma linha parecida (LINHA_PARECIDA) e,
 * além disso, alinhados numa coluna ou numa linha, ou com o centro dentro do mesmo
 * elemento (o cartão). Irmão de irmão é irmão. Só grupos de 2 ou mais, na ordem de entrada.
 */
export function gruposDeIrmaos(
  caixas: readonly CaixaDeIrmao[],
  elementos: readonly { left: number; top: number; width: number; height: number }[] = [],
): string[][] {
  const pai = caixas.map((_c, k) => k);
  const raiz = (k: number): number => (pai[k] === k ? k : (pai[k] = raiz(pai[k])));
  const linha = (c: CaixaDeIrmao) => c.height / Math.max(1, c.linhas);
  const perto = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
  const dentro = (c: CaixaDeIrmao, e: { left: number; top: number; width: number; height: number }) => {
    const cx = c.left + c.width / 2;
    const cy = c.top + c.height / 2;
    return cx > e.left && cx < e.left + e.width && cy > e.top && cy < e.top + e.height;
  };
  for (let i = 0; i < caixas.length; i++) {
    for (let j = i + 1; j < caixas.length; j++) {
      const a = caixas[i];
      const b = caixas[j];
      const la = linha(a);
      const lb = linha(b);
      if (Math.max(la, lb) > LINHA_PARECIDA * Math.min(la, lb)) continue;
      const coluna = perto(a.left, b.left, ALINHADO_X) || perto(a.left + a.width / 2, b.left + b.width / 2, ALINHADO_X) ||
        perto(a.left + a.width, b.left + b.width, ALINHADO_X);
      const fila = perto(a.top, b.top, ALINHADO_Y) || perto(a.top + a.height / 2, b.top + b.height / 2, ALINHADO_Y);
      const cartao = elementos.some((e) => dentro(a, e) && dentro(b, e));
      if (coluna || fila || cartao) pai[raiz(j)] = raiz(i);
    }
  }
  const grupos = new Map<number, string[]>();
  caixas.forEach((c, k) => {
    const r = raiz(k);
    grupos.set(r, [...(grupos.get(r) ?? []), c.id]);
  });
  return [...grupos.values()].filter((g) => g.length > 1);
}

/** A entrelinha do bloco: a medida na planta ou a do renderizador. */
const entrelinhaDe = (b: PlanBlock) =>
  numero(b.entrelinha) && b.entrelinha > 0.5 && b.entrelinha < 3 ? arred(b.entrelinha * 100) / 100 : ENTRELINHA_PADRAO;

/**
 * O desenho em camadas do slide sobre a arte (pura, sem IA): a raiz 1080×1350, a
 * arte como imagem "fundo" cobrindo o slide e, por cima, um lugar para cada bloco de
 * texto da planta. A caixa de cada texto é a que a leitura achou na imagem
 * (`arte.textos`); sem ela, a da planta. Nenhuma caixa fica por cima de outra
 * (`semSobreposicao`) e a letra é a que faz o texto caber na caixa (`letraQueCabe`;
 * a tela ainda confere no desenho de verdade). É o formato que a tela já desenha,
 * ajusta à mão e exporta (src/lib/camadas.ts): ela preenche o texto e troca "fundo"
 * pelo arquivo da arte. Com o fundo limpo (Lote 62), "fundo" é ele e cada elemento da
 * arte é uma camada de imagem (`lugar-<idDoElemento>`, o recorte da arte: `lugaresDaArte`).
 */
export function camadasDaArte(
  slide: SlideDaPlanta,
  arte: Pick<ArteDoSlide, 'gerado_em'> & Partial<Pick<ArteDoSlide, 'textos' | 'fundo_limpo' | 'elementos' | 'originais'>>,
): CamadasDoSlide {
  const plan = slide.reference?.plan;
  const fontes = slide.reference?.fontes;
  const fundo = plan?.fundo && COR_RE.test(plan.fundo) ? `;background:${plan.fundo}` : '';
  const blocos = (plan?.blocos ?? []).filter((b) => ehTexto(b.papel) && ID_RE.test(b.id) && numero(b.x) && numero(b.y) && numero(b.l));
  const daPlanta = new Set(blocos.map((b) => b.id));
  // texto que a planta não tem (item de gráfico ou de lista): um bloco de texto na caixa lida
  const deFora: PlanBlock[] = Object.entries(slide.blocks ?? {})
    .filter(([id, texto]) => !daPlanta.has(id) && ID_RE.test(id) && typeof texto === 'string' && texto.trim() && arte.textos?.[id])
    .map(([id]) => {
      const c = arte.textos![id];
      return { id, papel: 'texto', x: c.x, y: c.y, l: c.l, a: c.a, peso: 600 } as PlanBlock;
    });
  const lugares = [...blocos, ...deFora].map((b) => {
    const texto = typeof slide.blocks?.[b.id] === 'string' ? slide.blocks[b.id] : '';
    return lugarDe(b, texto, texto.trim() ? arte.textos?.[b.id] : undefined, entrelinhaDe(b));
  });
  // só os textos que aparecem disputam lugar
  semSobreposicao(lugares.filter((l) => l.texto.trim()));
  // com o fundo limpo (ele é o "fundo"), cada elemento vira uma camada de imagem: atrás
  // dos textos (camada 1, o maior primeiro: o cartão atrás do que está em cima dele) ou,
  // o que a leitura viu cobrindo um texto, na frente de todos
  const fundoLimpo = arte.fundo_limpo;
  const elementos = fundoLimpo && CAMINHO_RE.test(fundoLimpo)
    ? (arte.elementos ?? []).slice(0, ELEMENTOS_MAX).map(elementoValido).filter((e): e is ElementoDaArte => e !== null)
    : [];
  const frente = 2 + lugares.length;
  // a letra de cada texto e, nos irmãos (o mesmo cartão, a mesma linha ou coluna), a menor do grupo
  const letras = lugares.map((l) => letraDoLugar(l, entrelinhaDe(l.b), arte.originais?.[l.b.id]));
  const grupoDe = new Map<number, string>();
  const lidos = lugares.map((l, k) => ({ l, k })).filter(({ l }) => l.lida && l.texto.trim());
  const emPx = (e: ElementoDaArte) => ({
    left: (e.x / 100) * LARGURA_DA_ARTE, top: (e.y / 100) * ALTURA_DA_ARTE, width: (e.l / 100) * LARGURA_DA_ARTE, height: (e.a / 100) * ALTURA_DA_ARTE,
  });
  gruposDeIrmaos(
    lidos.map(({ l, k }) => ({ id: String(k), left: l.left, top: l.top, width: l.width, height: l.height, linhas: l.linhas ?? 1 })),
    elementos.map(emPx),
  ).forEach((g, n) => {
    const menor = Math.min(...g.map((k) => letras[Number(k)]));
    for (const k of g) {
      letras[Number(k)] = menor;
      grupoDe.set(Number(k), `g${n + 1}`);
    }
  });
  const html = [
    `<div data-slide="" style="position:relative;overflow:hidden;width:${LARGURA_DA_ARTE}px;height:${ALTURA_DA_ARTE}px${fundo}">`,
    '<img data-img="fundo" style="position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover;z-index:0">',
    ...elementos.map((e, k) => camadaDoElemento(e, idDoElemento(fundoLimpo!, k), e.frente ? frente + k : 1)),
    ...lugares.map((l, k) => lugarDoTexto(l, k + 2, fontes, entrelinhaDe(l.b), letras[k], grupoDe.get(k))),
    '</div>',
  ].join('');
  const familias = [fontes?.titulo, fontes?.texto].map((f) => f?.trim() ?? '').filter((f) => FONTE_RE.test(f));
  return {
    versao: VERSAO_CAMADAS,
    html,
    fontes: [...new Set(familias)].slice(0, 3),
    largura: LARGURA_DA_ARTE,
    altura: ALTURA_DA_ARTE,
    provider: 'arte',
    model: '',
    gerado_em: arte.gerado_em,
  };
}

/**
 * O pedido de tirar os textos da imagem do slide (pura, para testar). Edita a
 * própria imagem (Imagem 1), em prosa corrida, sem cabeçalho e sem citar
 * nenhuma palavra do slide (a regra do Lote 52: palavra citada vira texto a
 * desenhar). `reforco`: a nova tentativa, quando a primeira deixou letreiro.
 */
export function pedidoDeTirarTextos({ logo = 'generico', reforco = false }: { logo?: ModoDoLogo; reforco?: boolean } = {}): string {
  const doLogo = logo === 'marca'
    ? 'o logotipo da marca, inteiro, com as letras dele'
    : 'o logotipo ou símbolo que já está nela';
  return [
    'A Imagem 1 é um slide pronto. Devolva esta mesma imagem sem os textos do slide.',
    'Cada título, frase, número, rótulo, botão e paginação escritos por cima da imagem como parte do design some, e no lugar de cada letra fica o que está atrás dela: a cor, a textura, a forma ou a parte da foto que continua ali.',
    `Todo o resto fica igual, no mesmo lugar, tamanho e cor: o fundo, as fotos, as pessoas, os objetos, as formas, as faixas, os cartões, as caixas e os botões, agora vazios, os ícones, os grafismos e ${doLogo}.`,
    'O que está escrito dentro da cena da foto, como numa placa ou numa tela, faz parte da foto e fica como está.',
    'Não acrescente nada: nenhuma letra, palavra ou número novo e nenhum elemento que não estava na imagem.',
    ...(reforco ? ['Na versão anterior ainda sobraram letras do slide: agora nenhuma sobra.'] : []),
  ].join(' ');
}

/** A arte passou: a leitura não achou nenhum texto do slide (texto da cena não conta; símbolo sem letra nem número também não). */
export function letreiroLimpo(leitura: Pick<Leitura, 'textos'> | null | undefined): boolean {
  if (!leitura || !Array.isArray(leitura.textos)) return false;
  return !leitura.textos.some((t) => typeof t === 'string' && /[\p{L}\p{N}]/u.test(t));
}
