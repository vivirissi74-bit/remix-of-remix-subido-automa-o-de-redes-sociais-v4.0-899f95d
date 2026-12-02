// _shared/reference-fit.ts — quanto texto cabe num bloco da planta de um modelo
// de referência, pela LARGURA. Puro (sem rede e sem Deno): o servidor usa para
// dizer a quem escreve quantas letras cabem, e o desenho da peça
// (src/components/carousel-slide-render.tsx) usa a mesma conta de abertura
// lateral. Testado no vitest em src/lib/reference-fit.test.ts.
//
// Por que existe (14/11/2026): o limite de letras de um bloco era só o tamanho
// do texto do original + 15% (charLimit), sem olhar a largura. Num bloco que no
// original ocupava UMA linha ("Para quem atende no Instagram"), o texto novo
// respeitava o limite e mesmo assim quebrava em duas: a caixa medida é justa na
// tinta, e 15% a mais de letras não cabem nela. Aqui o limite desse bloco passa
// a ser o que a linha leva, contando o lado livre para onde o desenho abre a
// caixa.

import { TEXT_ROLES, type PlanBlock, type PlanGraphic, type PlanSlide } from './reference-plan.ts';

interface Caixa {
  x: number;
  y: number;
  l: number;
  a: number;
}

const temCaixa = (g: PlanGraphic): g is PlanGraphic & Caixa =>
  typeof g.x === 'number' && typeof g.y === 'number' && typeof g.l === 'number' && typeof g.a === 'number';

/**
 * Quanto a caixa de um bloco medido pode abrir para os lados sem encostar em
 * outro bloco nem na margem. A caixa medida é justa na tinta do original; a
 * fonte da peça pode ser um pouco mais larga, e sem folga a última palavra da
 * linha caía para a linha de baixo.
 */
export function folgaLateral(block: PlanBlock, blocos: PlanBlock[]): { esquerda: number; direita: number } {
  const fim = block.x + block.l;
  const margem = Math.max(3, Math.min(8, block.x, 100 - fim));
  let min = margem;
  let max = 100 - margem;
  for (const outro of blocos) {
    if (outro.id === block.id) continue;
    const vertical = Math.min(block.y + block.a, outro.y + outro.a) - Math.max(block.y, outro.y);
    if (vertical <= 0) continue;
    const envolve = outro.x <= block.x + 0.5 && outro.x + outro.l >= fim - 0.5;
    if (envolve) {
      // painel de cor em volta do texto: não passa da borda dele; foto de fundo não limita
      if (outro.papel === 'forma' || outro.fundo) {
        min = Math.max(min, outro.x + 1);
        max = Math.min(max, outro.x + outro.l - 1);
      }
      continue;
    }
    if (outro.x >= fim - 0.5) max = Math.min(max, outro.x - 1.5);
    else if (outro.x + outro.l <= block.x + 0.5) min = Math.max(min, outro.x + outro.l + 1.5);
  }
  return { esquerda: Math.max(0, block.x - min), direita: Math.max(0, max - fim) };
}

/**
 * O que limita a abertura lateral da caixa de um texto além dos blocos da
 * planta: painéis desenhados como grafismo (o cartão com contorno em volta da
 * lista) e ícones desenhados. Voltam no formato de bloco, para a mesma conta servir:
 * painel vira "forma" (o texto de dentro não passa da borda dele) e ícone vira
 * "ornamento" (o texto não abre por cima dele).
 */
export function limitesDosGrafismos(grafismos: PlanGraphic[]): PlanBlock[] {
  return grafismos
    .filter((g) => g.tipo === 'retangulo' || g.tipo === 'elipse' || g.tipo === 'icone')
    .filter(temCaixa)
    .map((g, i) => ({
      id: `grafismo-${i}`,
      papel: g.tipo === 'icone' ? ('ornamento' as const) : ('forma' as const),
      x: g.x,
      y: g.y,
      l: g.l,
      a: g.a,
    }));
}

/**
 * A caixa do texto já entra na caixa de uma imagem ao lado (a leitura mediu as
 * duas sobrepostas)? Então ela não abre mais para esse lado: antes a manchete
 * ganhava mais 6% de largura por cima da foto.
 */
export function ladosComImagem(block: PlanBlock, blocos: PlanBlock[]): { esquerda: boolean; direita: boolean } {
  const fim = block.x + block.l;
  const lados = { esquerda: false, direita: false };
  for (const outro of blocos) {
    if (outro.id === block.id) continue;
    if (!['foto', 'grafico', 'imagem'].includes(outro.papel)) continue;
    const vertical = Math.min(block.y + block.a, outro.y + outro.a) - Math.max(block.y, outro.y);
    if (vertical <= 0) continue;
    const fimDoOutro = outro.x + outro.l;
    // imagem de fundo (envolve o texto) não é vizinha
    if (outro.x <= block.x + 0.5 && fimDoOutro >= fim - 0.5) continue;
    if (outro.x > block.x + block.l / 2 && outro.x < fim) lados.direita = true;
    if (fimDoOutro < block.x + block.l / 2 && fimDoOutro > block.x) lados.esquerda = true;
  }
  return lados;
}

const ehTexto = (block: Pick<PlanBlock, 'papel'>) => (TEXT_ROLES as readonly string[]).includes(block.papel);

/**
 * Bloco de texto que no original ocupava UMA linha, com a tipografia medida e
 * sem ser lista. É nele que o limite de letras vem da largura: o desenho o
 * mantém numa linha (abre a caixa para o lado livre) e só depois quebra.
 * Selo e etiqueta (bloco com fundo próprio que não é parágrafo) ficam de fora:
 * o desenho abre a caixa deles e encolhe a letra até caber, e o limite guardado
 * continua valendo.
 */
export function ehLinhaUnica(block: PlanBlock): boolean {
  if (!ehTexto(block) || !block.medida || block.linhas !== 1 || block.marcador) return false;
  return !(block.fundo && block.papel !== 'texto');
}

/**
 * Quanto (em % da largura do slide) a caixa de um bloco de uma linha abre na
 * peça desenhada: a mesma conta do desenho de versão 4 (carousel-slide-render).
 * Bloco com fundo próprio não abre. Alinhado à esquerda abre para a direita; à
 * direita, para a esquerda; centrado, igual para os dois lados. O sinal de
 * conta que o desenho deixa de mostrar (o texto vizinho já o traz) conta aqui
 * como vizinho: quem escreve ainda não escreveu, e a conta fica do lado seguro
 * (menos abertura).
 */
export function aberturaDaLinha(block: PlanBlock, slide: Pick<PlanSlide, 'blocos' | 'grafismos'>): number {
  if (block.fundo) return 0;
  const livre = folgaLateral(block, [...slide.blocos, ...limitesDosGrafismos(slide.grafismos ?? [])]);
  const imagem = ladosComImagem(block, slide.blocos);
  if (imagem.esquerda) livre.esquerda = 0;
  if (imagem.direita) livre.direita = 0;
  const alinhamento = block.alinhamento ?? 'esquerda';
  if (alinhamento === 'centro') return Math.min(livre.esquerda, livre.direita, 50) * 2;
  return Math.min(alinhamento === 'direita' ? livre.esquerda : livre.direita, 100);
}

/** A folga de `charLimit` (reference-plan.ts): o limite guardado é o texto lido × 1,15, para cima de 5 em 5. */
const FOLGA_DO_LIMITE = 1.15;
const PASSO_DO_LIMITE = 5;
/**
 * Parte do GANHO da abertura que vira letras: a fonte da peça não é a do post.
 * O fator age só no ganho; as letras do original sempre cabem (cabiam no post).
 */
export const FATOR_DA_LARGURA = 0.97;
/** Com as fontes da marca a diferença de largura pode ser maior. */
export const FATOR_DA_LARGURA_COM_MARCA = 0.9;
/** Na EDIÇÃO de slide, quanto o texto de um bloco de uma linha pode passar do limite antes de ser recusado. */
export const ESTOURO_DA_LINHA = 1.1;
/** O alvo pedido a quem escreve num bloco de uma linha: 90% do teto, para sobrar folga antes da quebra. */
export const ALVO_DA_LINHA = 0.9;

/**
 * Quantas letras o texto do original tinha neste bloco. A planta nova guarda
 * (`letras`). A antiga só tem o limite, que é ceil5(letras × 1,15): as letras
 * reais estão no intervalo ((limite − 5) ÷ 1,15, limite ÷ 1,15]. Vale o MEIO do
 * intervalo, para baixo (limite 30 → 23). O extremo de cima (26) era otimista:
 * medido na tela em 14/11/2026, num bloco de limite 30 um texto de 27 letras
 * coube numa linha e um de 29 quebrou em duas.
 */
export function letrasDoOriginal(block: Pick<PlanBlock, 'letras' | 'max_caracteres'>): number {
  if (block.letras && block.letras > 0) return block.letras;
  const max = block.max_caracteres ?? 0;
  if (max <= 0) return 0;
  const meio = (Math.max(0, max - PASSO_DO_LIMITE) + max) / 2 / FOLGA_DO_LIMITE;
  return Math.max(1, Math.floor(meio));
}

/**
 * O limite de letras de um bloco de UMA linha, pela largura: as letras do
 * original, mais o que a abertura lateral ganha (letras × abertura ÷ largura ×
 * fator). A largura medida é a da tinta do original; a abertura é o lado livre
 * para onde o desenho abre a caixa. Nunca passa do limite guardado. O texto do
 * original sempre cabe no próprio teto. null = o bloco não é de uma linha (vale
 * o limite guardado).
 */
export function limitePorLargura(
  block: PlanBlock,
  slide: Pick<PlanSlide, 'blocos' | 'grafismos'>,
  opcoes: { marca?: boolean } = {},
): number | null {
  if (!ehLinhaUnica(block)) return null;
  const max = block.max_caracteres ?? 0;
  const letras = letrasDoOriginal(block);
  if (max <= 0 || letras <= 0 || !(block.l > 0)) return null;
  const fator = opcoes.marca ? FATOR_DA_LARGURA_COM_MARCA : FATOR_DA_LARGURA;
  // +1e-9: a conta redonda não perde uma letra por erro de ponto flutuante
  const ganho = Math.floor(((letras * aberturaDaLinha(block, slide)) / block.l) * fator + 1e-9);
  return Math.min(max, letras + Math.max(0, ganho));
}

/** O alvo pedido a quem escreve num bloco de uma linha de teto `teto`: as letras do original ou 90% do teto, o menor. */
export function alvoDaLinha(block: Pick<PlanBlock, 'letras' | 'max_caracteres'>, teto: number): number {
  return Math.max(1, Math.min(letrasDoOriginal(block), Math.floor(teto * ALVO_DA_LINHA)));
}

/**
 * A planta com o limite por largura aplicado: em cada bloco de uma linha,
 * `max_caracteres` vira o teto e `letras` fica gravado (na planta antiga, a
 * aproximação), para a conta dar o mesmo resultado se for refeita. Os outros
 * blocos ficam como estão. Não mexe no modelo guardado: é a cópia que a peça
 * nova leva e a que quem escreve vê.
 */
export function comLimitePorLargura<T extends Pick<PlanSlide, 'blocos' | 'grafismos'>>(slide: T, opcoes: { marca?: boolean } = {}): T {
  let mudou = false;
  const blocos = slide.blocos.map((block) => {
    const teto = limitePorLargura(block, slide, opcoes);
    if (teto === null) return block;
    const letras = letrasDoOriginal(block);
    if (teto === block.max_caracteres && letras === block.letras) return block;
    mudou = true;
    return { ...block, letras, max_caracteres: teto };
  });
  return mudou ? { ...slide, blocos } : slide;
}

/** Na edição: quanto o texto de um bloco pode passar do limite (10% no de uma linha, `padrao` nos outros). */
export const estouroDoBloco = (block: PlanBlock, padrao: number): number =>
  ehLinhaUnica(block) ? Math.min(padrao, ESTOURO_DA_LINHA) : padrao;
