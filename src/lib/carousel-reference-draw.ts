// ---------------------------------------------------------------------------
// Correções de desenho da peça de modelo de referência (lógica pura, testada).
//
// Tudo aqui só vale para peça de `reference.versao` 4 ou mais (decisão de
// 14/11/2026): peça de versão 2 ou 3, inclusive a aprovada, é desenhada como
// sempre foi. O componente (`carousel-slide-render.tsx`) confere a versão antes
// de chamar qualquer função daqui.
//
// Cada função responde a um defeito visto numa peça real (carrossel "Guia
// prático numerado com teaser", instância de teste):
//   · pontuação descolada da palavra ("silêncio ." em vez de "silêncio.");
//   · selo de número cortado ("01" virava "0") ou com letras empilhadas;
//   · sinal em dobro ("=" desenhado antes de um texto que já começa com "=");
//   · fundo de texto quase da cor do painel de trás, aparecendo como faixa;
//   · caixa de texto que abria para o lado por cima do painel ou da foto.
//
// Aqui só entra o que é desenho puro. O que muda a PLANTA (alinhamento dos
// itens irmãos, texto que sai de baixo do ícone, seta de arraste) é feito uma
// vez, na criação da planta de versão 4 (`untanglePlan`, no servidor): no
// desenho, desfaria a edição que a pessoa pediu no slide.
// ---------------------------------------------------------------------------

import {
  semMarcas,
  type PlanBlock,
  type PlanGraphic,
} from "../../supabase/functions/_shared/reference-plan";
import {
  ladosComImagem,
  limitesDosGrafismos,
} from "../../supabase/functions/_shared/reference-fit";

/** A partir desta versão da planta na peça, o desenho usa as correções deste arquivo. */
export const VERSAO_DESENHO_CORRIGIDO = 4;

export function desenhoCorrigido(versao: number | undefined | null): boolean {
  return (versao ?? 1) >= VERSAO_DESENHO_CORRIGIDO;
}

// ---------------------------------------------------------------------------
// Texto com estilo por trecho, com a pontuação separada.
// ---------------------------------------------------------------------------

export interface Trecho {
  texto: string;
  /** dentro de **negrito** */
  negrito: boolean;
  /** dentro de [[destaque]] */
  cor: boolean;
  /**
   * Pontuação colada na palavra anterior (", . ; : ! ? …"). Vai num trecho só
   * dela para o desenho poder aproximá-la da palavra quando a fonte a afasta.
   */
  pontuacao: boolean;
}

const PONTUACAO = /([,.;:!?…]+)/;
/** Começo do que vem depois de um sinal que está no meio de uma palavra, número ou endereço. */
const NO_MEIO = /^[\p{L}\p{N}@/_-]/u;

/**
 * "**a [[b]] c**." → trechos com o estilo de cada um (marca dentro de marca
 * soma os estilos), e a pontuação que encosta numa palavra num trecho próprio.
 * Juntando o `texto` de todos, sai o texto sem as marcas, na mesma ordem.
 */
export function trechosRicos(text: string): Trecho[] {
  const brutos: Omit<Trecho, "pontuacao">[] = [];
  const ler = (parte: string, negrito: boolean, cor: boolean) => {
    let resto = parte;
    while (resto) {
      const m = /\*\*([\s\S]+?)\*\*|\[\[([\s\S]+?)\]\]/.exec(resto);
      if (!m) {
        brutos.push({ texto: resto, negrito, cor });
        return;
      }
      if (m.index > 0) brutos.push({ texto: resto.slice(0, m.index), negrito, cor });
      if (m[1] !== undefined) ler(m[1], true, cor);
      else ler(m[2], negrito, true);
      resto = resto.slice(m.index + m[0].length);
    }
  };
  ler(text, false, false);

  const saida: Trecho[] = [];
  let anterior = "";
  brutos.forEach((bruto, i) => {
    const partes = bruto.texto.split(PONTUACAO);
    partes.forEach((parte, j) => {
      if (!parte) return;
      // O que vem logo depois (neste trecho ou no próximo). Sinal no MEIO de uma
      // palavra não é pontuação de frase: "3,5", "site.com.br", "a@b.com",
      // "https://…", "10:30". Esses ficam como a fonte desenha.
      const seguinte = partes.slice(j + 1).join("") || brutos[i + 1]?.texto || "";
      const ehPontuacao =
        j % 2 === 1 && anterior !== "" && !/\s/.test(anterior) && !NO_MEIO.test(seguinte);
      saida.push({ ...bruto, texto: parte, pontuacao: ehPontuacao });
      anterior = parte.slice(-1);
    });
  });
  return saida;
}

/**
 * Quanto (em em) a pontuação chega para perto da palavra anterior.
 *
 * Medido na Plus Jakarta Sans 800: a vírgula tem 0,11 em de espaço vazio à
 * esquerda e o ponto 0,13, enquanto o espaço entre palavras tem 0,18. Com o
 * espaçamento apertado da manchete, "silêncio." se lia "silêncio .". Só mexe
 * quando o vazio à esquerda passa de 45% do espaço entre palavras (Inter,
 * Helvetica e a maioria das fontes ficam bem abaixo disso e não mudam); aí o
 * vazio cai para 15% do espaço.
 *
 * @param vazio   espaço vazio à esquerda do sinal ÷ tamanho da letra
 * @param espaco  largura do espaço entre palavras ÷ tamanho da letra
 */
export function puxaoDaPontuacao(vazio: number, espaco: number): number {
  if (!Number.isFinite(vazio) || !Number.isFinite(espaco) || espaco <= 0) return 0;
  if (vazio <= espaco * 0.45) return 0;
  return Math.round((vazio - espaco * 0.15) * 1000) / 1000;
}

// ---------------------------------------------------------------------------
// Selo: bloco curto com fundo (o "01" do passo, "Caso").
// ---------------------------------------------------------------------------

/** Até quantas letras o texto novo ainda é tratado como selo de uma linha. */
const SELO_MAX = 8;

/**
 * Selo: etiqueta de uma linha com fundo e texto curto. O texto fica inteiro
 * numa linha e a letra encolhe até caber na caixa (largura e altura); nunca
 * quebra no meio da palavra nem é cortado. Vale também para botão curto
 * ("Saiba +"). Antes de a letra passar de 60% do tamanho medido, a caixa abre
 * para o lado livre (`folgaDoSelo`).
 */
export function ehSelo(block: PlanBlock, texto: string): boolean {
  if (!block.fundo || block.papel === "texto" || block.marcador) return false;
  if ((block.linhas ?? 1) > 1) return false;
  const limpo = semMarcas(texto).trim();
  return limpo.length > 0 && limpo.length <= SELO_MAX && !limpo.includes("\n");
}

interface Caixa {
  x: number;
  y: number;
  l: number;
  a: number;
}

const temCaixa = (g: PlanGraphic): g is PlanGraphic & Caixa =>
  typeof g.x === "number" &&
  typeof g.y === "number" &&
  typeof g.l === "number" &&
  typeof g.a === "number";

/**
 * Quanto (em % do slide) a caixa de um selo pode crescer na largura, conforme o
 * lado em que ela está ancorada: à esquerda cresce para a direita, à direita
 * para a esquerda, e no centro cresce igual para os dois lados.
 */
export function folgaDoSelo(
  ancora: "esquerda" | "centro" | "direita",
  livre: { esquerda: number; direita: number },
): number {
  const folga =
    ancora === "esquerda"
      ? livre.direita
      : ancora === "direita"
        ? livre.esquerda
        : Math.min(livre.esquerda, livre.direita) * 2;
  return Math.max(0, Math.round(folga * 10) / 10);
}

// ---------------------------------------------------------------------------
// Sinal em dobro: ornamento "=" ou "+" antes de um texto que já começa com ele.
// ---------------------------------------------------------------------------

// Só sinal de conta e seta. O traço ("-", "−", "—") fica de fora: texto que
// começa com travessão ("— disse ela") não repete um ícone de traço deitado.
const SINAIS: Array<[string, string]> = [
  ["=", "=═＝〓"],
  ["+", "+＋➕✚"],
  ["x", "×✕✖"],
  ["/", "÷"],
  [">", "→➔➜➝➞⟶➡"],
];

/** O sinal que um símbolo representa ("═" → "="), ou null se não é sinal. */
export function sinalDe(simbolo: string | undefined | null): string | null {
  const s = (simbolo ?? "").trim();
  if (!s) return null;
  const primeiro = [...s][0];
  for (const [sinal, formas] of SINAIS) if (formas.includes(primeiro)) return sinal;
  return null;
}

/**
 * O sinal que um ícone de traços retos desenha: uma barra em pé cruzando uma
 * deitada é "+", duas deitadas é "=". Outro desenho (inclusive o traço só): null.
 */
export function sinalDoIcone(d: string | undefined | null): string | null {
  const limpo = (d ?? "").replace(/,/g, " ").replace(/\s+/g, " ").trim();
  if (!limpo || /[^MHVmhv0-9.\- ]/.test(limpo)) return null;
  const tracos = limpo.match(/[Mm][^Mm]*/g) ?? [];
  let deitados = 0;
  let empe = 0;
  for (const traco of tracos) {
    const comandos = traco.match(/[HVhv]/g) ?? [];
    if (comandos.length !== 1) return null;
    if (comandos[0].toUpperCase() === "H") deitados += 1;
    else empe += 1;
  }
  if (deitados === 1 && empe === 1) return "+";
  if (deitados === 2 && empe === 0) return "=";
  return null;
}

/** Distância máxima (em % do slide) entre o sinal e o texto que ele antecede. */
const VIZINHO_MAX = 8;

/**
 * O sinal desenhado (ornamento ou ícone) repete o que o texto vizinho à direita
 * já traz no começo? A leitura às vezes devolve o "=" duas vezes: como ornamento
 * entre as caixas e dentro do texto da caixa seguinte ("= proposta certa").
 */
export function sinalRepetido(
  caixa: Caixa,
  sinal: string | null,
  blocos: PlanBlock[],
  textos: Record<string, string>,
): boolean {
  if (!sinal) return false;
  const fim = caixa.x + caixa.l;
  let vizinho: PlanBlock | null = null;
  for (const b of blocos) {
    if (!["manchete", "texto", "numero", "rotulo", "botao"].includes(b.papel)) continue;
    const vertical = Math.min(caixa.y + caixa.a, b.y + b.a) - Math.max(caixa.y, b.y);
    if (vertical <= 0) continue;
    // começa do meio do sinal em diante, perto dele
    if (b.x < caixa.x + caixa.l / 2 - 0.5 || b.x - fim > VIZINHO_MAX) continue;
    if (!vizinho || b.x < vizinho.x) vizinho = b;
  }
  if (!vizinho) return false;
  const comeco = semMarcas(textos[vizinho.id] ?? "").trimStart();
  return sinalDe(comeco.slice(0, 2)) === sinal;
}

// ---------------------------------------------------------------------------
// Fundo de texto quase da cor do painel que o envolve.
// ---------------------------------------------------------------------------

function canais(hex: string | undefined): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Diferença máxima por canal (0 a 255) para duas cores contarem como a mesma. */
const MESMA_COR = 6;

export function coresQuaseIguais(a: string | undefined, b: string | undefined): boolean {
  const ca = canais(a);
  const cb = canais(b);
  if (!ca || !cb) return false;
  return ca.every((v, i) => Math.abs(v - cb[i]) <= MESMA_COR);
}

const envolve = (fora: Caixa, dentro: Caixa, folga = 0.5) =>
  fora.x <= dentro.x + folga &&
  fora.y <= dentro.y + folga &&
  fora.x + fora.l >= dentro.x + dentro.l - folga &&
  fora.y + fora.a >= dentro.y + dentro.a - folga;

/**
 * O fundo do bloco de texto é praticamente a cor do painel que o envolve
 * (#fdfefd sobre #fefffe)? Então não é uma caixa de destaque: é o próprio
 * painel, medido de novo em volta do texto. Desenhado, vira uma faixa.
 */
export function fundoDoPainel(
  block: PlanBlock,
  blocos: PlanBlock[],
  grafismos: PlanGraphic[],
): boolean {
  if (!block.fundo) return false;
  const paineis: Array<Caixa & { cor?: string }> = [
    ...blocos
      .filter((b) => b.id !== block.id && b.papel === "forma" && b.fundo)
      .map((b) => ({ x: b.x, y: b.y, l: b.l, a: b.a, cor: b.fundo })),
    ...grafismos
      .filter((g) => (g.tipo === "retangulo" || g.tipo === "elipse") && g.preenchimento)
      .filter(temCaixa)
      .map((g) => ({ x: g.x, y: g.y, l: g.l, a: g.a, cor: g.preenchimento })),
  ];
  return paineis.some((p) => envolve(p, block) && coresQuaseIguais(p.cor, block.fundo));
}

// ---------------------------------------------------------------------------
// Até onde a caixa de um texto pode abrir para os lados.
// ---------------------------------------------------------------------------

// `limitesDosGrafismos` e `ladosComImagem` moram em _shared/reference-fit.ts: o
// servidor faz a mesma conta para dizer a quem escreve quantas letras cabem numa
// linha. Continuam saindo daqui para o desenho e os testes.
export { ladosComImagem, limitesDosGrafismos };

/** O cartão preenchido que contém a foto: o bloco (com id) ou um grafismo (sem id). */
export interface CartaoDaFoto {
  id?: string;
  fundo: string;
}

/**
 * A foto mora dentro de um cartão preenchido (forma com fundo, ou retângulo ou
 * elipse preenchidos desenhados como grafismo)? Então ela é pintada logo por
 * cima dele: na ordem antiga (foto por baixo de tudo) o cartão cobria a foto
 * inteira e o lugar dela ficava vazio. Volta o cartão (o último da planta que a
 * contém; bloco antes de grafismo) ou null. Foto de fundo, do tamanho do cartão
 * ou só encostada nele, continua por baixo, e a forma segue de véu sobre ela.
 */
export function cartaoDaFoto(
  foto: PlanBlock,
  blocos: PlanBlock[],
  grafismos: PlanGraphic[] = [],
): CartaoDaFoto | null {
  const folga = 1.5;
  const contem = (c: { x: number; y: number; l: number; a: number }) =>
    foto.x >= c.x - folga &&
    foto.y >= c.y - folga &&
    foto.x + foto.l <= c.x + c.l + folga &&
    foto.y + foto.a <= c.y + c.a + folga &&
    // do mesmo tamanho do cartão não é "dentro": é a foto de fundo dele
    foto.l * foto.a <= c.l * c.a * 0.8;
  const bloco = blocos
    .filter((b) => b.id !== foto.id && b.papel === "forma" && Boolean(b.fundo))
    .filter(contem)
    .pop();
  if (bloco?.fundo) return { id: bloco.id, fundo: bloco.fundo };
  const grafismo = grafismos
    .filter((g) => (g.tipo === "retangulo" || g.tipo === "elipse") && Boolean(g.preenchimento))
    .filter(temCaixa)
    .filter(contem)
    .pop();
  return grafismo?.preenchimento ? { fundo: grafismo.preenchimento } : null;
}

export function fotoDentroDeCartao(
  foto: PlanBlock,
  blocos: PlanBlock[],
  grafismos: PlanGraphic[] = [],
): boolean {
  return cartaoDaFoto(foto, blocos, grafismos) !== null;
}
