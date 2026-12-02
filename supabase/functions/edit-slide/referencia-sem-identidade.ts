// edit-slide/referencia-sem-identidade.ts — a referência da geração do slide inteiro
// com a FOTO desfocada (24/11/2026).
//
// Medição real na homologação depois do Lote 52 (Gemini 3 Pro Image): a primeira
// imagem de todo slide com foto repetia pessoa ou objeto do post original, e a
// foto de grupo e o produto em destaque não passaram em 3 imagens. O gerador recebia
// o slide original nítido como Imagem 1 e copiava rostos, produtos e letreiros
// ("DELL", "BANGKOK, THAILAND"), mesmo com o pedido dizendo que tudo é outro.
//
// Aqui a Imagem 1 da geração passa a ser o original com a região de cada imagem do
// post original (blocos "foto" e "imagem" da planta, `PAPEIS_DE_IMAGEM`) desfocada: a
// imagem é reduzida a uma grade de cores (`celulaDoDesfoque`: CELULAS_NO_LADO_MAIOR no
// lado maior da foto, com célula de no mínimo CELULA_DO_SLIDE do slide) e ampliada de
// novo, suave. Rostos,
// logotipos e letras somem; ficam as massas, as cores, a luz, o enquadramento, a
// profundidade e as silhuetas. Os textos e ornamentos da planta POR CIMA da foto (depois
// dela na lista, que é a ordem das camadas) voltam nítidos: o gerador precisa ver onde
// fica cada texto e com que letra. Não voltam: o texto atrás da figura
// (`na_frente_do_texto`, a cabeça passa na frente do título), as formas (faixa de
// degradê ou cartão por cima da foto trariam a foto de volta) e o bloco que cobre mais
// de NITIDO_MAX_DA_FOTO da foto. Planta sem caixa de foto que sirva: a imagem inteira.
//
// A conferência da cópia continua comparando com o ORIGINAL NÍTIDO. Só a geração a
// partir do original (criação, nova geração e o refazer) usa esta referência; a
// edição pela imagem de agora, a limpeza do logotipo e a correção do texto não.
// Qualquer falha (formato, biblioteca que não carregou, imagem grande) devolve null
// e a geração segue com o original nítido, como antes. Desligar: REFERENCIA_SEM_IDENTIDADE.
//
// A biblioteca é a mesma do recorte em 4:5 (`recortarImagem`, _shared/reference-images.ts):
// imagescript 1.3.0, pelo mesmo endereço literal (o empacotador das edges só leva o
// que enxerga), carregada só quando usada. Diferente de lá, a promessa que falha não
// fica guardada (achado E4 da revisão de 23/11): a próxima rodada tenta de novo.

import { imageSize, MAX_PIXELS, toBase64 } from '../_shared/reference-images.ts';
import { TEXT_ROLES, type PlanBlock } from '../_shared/reference-plan.ts';

export type Imagem = { media_type: string; data: string };

/** Liga a referência com a foto desfocada na geração a partir do original (só em slide com foto). */
export const REFERENCIA_SEM_IDENTIDADE = true;
/**
 * Quantas células a grade tem no lado maior da foto (no máximo: a célula nunca fica
 * menor que CELULA_DO_SLIDE). Com 24, numa foto de grupo que ocupa o slide, cada célula
 * tem ~56 pontos: o rosto vira uma mancha e o corpo, duas ou três (as silhuetas e
 * quantas pessoas ficam). Num retrato de perto, o rosto fica com ~10 células.
 */
export const CELULAS_NO_LADO_MAIOR = 24;
/**
 * Menor célula, em parte do lado maior do SLIDE (Lote 54, 24/11/2026). Com 24 células
 * por caixa, um recorte de produto de ~20% do slide (~230 pontos) ficava com células de
 * ~10 pontos: quase nítido, e o croissant, o roll de canela e as bebidas do original
 * voltaram como a mesma foto nas 3 imagens. Com 4% (54 pontos num slide de 1350), esse
 * recorte fica com 3 a 5 células por lado (só a massa de cor e o lugar), e a foto do
 * slide inteiro segue com 24 células (56 pontos), como na foto de grupo que passou.
 */
export const CELULA_DO_SLIDE = 0.04;
/** Menor célula, em pontos (imagem minúscula ainda perde o detalhe). */
const CELULA_MIN = 4;
/** Folga em volta da caixa da foto, em % do slide: a caixa medida pela IA erra a borda por pouco. */
export const FOLGA_DA_FOTO = 1;
/** Folga em volta da caixa de um texto que volta nítido, em % do slide. */
export const FOLGA_DO_TEXTO = 0.5;
/** A foto que cobre esta parte do slide (ou mais) é "o slide inteiro" para o pedido. */
export const PARTE_DA_FOTO_INTEIRA = 0.85;
/** Qualidade do JPEG da referência. */
const QUALIDADE = 85;

/**
 * Os papéis da planta que são imagem do post original (lista fechada em
 * reference-plan.ts): "foto" (foto, ilustração, print, recorte de pessoa, animal ou
 * produto) e "imagem" (lugar de imagem: ícone, mascote, ilustração ou recorte de produto
 * do original). Medição do Lote 53 (24/11/2026): o slide de produtos do carrossel
 * promocional tinha oito blocos "imagem" e nenhum "foto"; sem desfoque nem reforço, os
 * muffins, o croissant e as bebidas do original voltaram idênticos. Ficam de fora:
 * "assinatura" (logo, nome ou @, com tratamento próprio no pedido), "grafico" (gráfico de
 * dados), "forma" e "ornamento" (desenho do slide). O `fundo` da planta é sempre uma cor e
 * a foto de fundo é lida como bloco "foto" do slide inteiro.
 */
export const PAPEIS_DE_IMAGEM: ReadonlySet<string> = new Set<string>(['foto', 'imagem']);

/**
 * O slide do modelo tem imagem do post original (pura)? É o "tem foto" da geração do
 * slide inteiro (o pedido, o reforço e a referência desfocada). Diferente de
 * `temFotoNaPlanta` (_shared/slide-inteiro.ts), que entra na assinatura da imagem
 * guardada e fica como está: mudar ela invalidaria as imagens já gravadas.
 */
export function temImagemDoOriginal(planta: { blocos?: readonly Pick<PlanBlock, 'papel'>[] } | null | undefined): boolean {
  return Array.isArray(planta?.blocos) && planta.blocos.some((b) => Boolean(b) && PAPEIS_DE_IMAGEM.has(b.papel));
}

/**
 * Os blocos da planta que voltam nítidos por cima da foto: texto e ornamento. Nunca a
 * assinatura de quem publicou nem a forma (revisão de 24/11: a faixa de degradê ou o
 * cartão por cima da foto trariam a foto de volta, nítida).
 */
const NITIDOS: ReadonlySet<string> = new Set<string>([...TEXT_ROLES, 'ornamento']);
const TEXTOS: ReadonlySet<string> = new Set<string>(TEXT_ROLES);
/** O bloco que cobre mais que esta parte da foto fica desfocado (o título enorme traria a foto junto). */
export const NITIDO_MAX_DA_FOTO = 0.3;

export type BlocoDaReferencia = Pick<PlanBlock, 'papel' | 'x' | 'y' | 'l' | 'a' | 'na_frente_do_texto'>;

/** Um retângulo em pontos da imagem. */
export interface Caixa {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Uma foto a desfocar e o que volta nítido por cima dela. */
export interface FotoDaReferencia {
  caixa: Caixa;
  nitidas: Caixa[];
}

/**
 * Como a referência ficou, para a frase do pedido: 'foto' (uma imagem), 'recortes'
 * (duas ou mais, cada uma desfocada) ou 'inteira' (a foto cobre o slide, ou a planta
 * não tinha caixa de imagem que servisse).
 */
export type FormaDoDesfoque = 'foto' | 'recortes' | 'inteira';

export interface RegioesDaReferencia {
  fotos: FotoDaReferencia[];
  forma: FormaDoDesfoque;
}

const numero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** A caixa em % do slide, com a folga, em pontos e dentro da imagem; null se não serve. */
function emPontos(b: BlocoDaReferencia, largura: number, altura: number, folga: number): Caixa | null {
  if (![b.x, b.y, b.l, b.a].every(numero) || !(b.l > 0) || !(b.a > 0)) return null;
  const x0 = Math.max(0, Math.floor(((b.x - folga) / 100) * largura));
  const y0 = Math.max(0, Math.floor(((b.y - folga) / 100) * altura));
  const x1 = Math.min(largura, Math.ceil(((b.x + b.l + folga) / 100) * largura));
  const y1 = Math.min(altura, Math.ceil(((b.y + b.a + folga) / 100) * altura));
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** A área em comum de duas caixas, em pontos². */
function emComum(a: Caixa, b: Caixa): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Onde desfocar e o que volta nítido (pura): as caixas dos blocos de imagem do
 * original (`PAPEIS_DE_IMAGEM`), cada uma com FOLGA_DA_FOTO, e, para cada uma, os textos e ornamentos que vêm DEPOIS dela na
 * lista (por cima), com FOLGA_DO_TEXTO, menos o texto atrás da figura
 * (`na_frente_do_texto`) e o bloco que cobre mais de NITIDO_MAX_DA_FOTO dela. Sem
 * caixa de foto que sirva, a imagem inteira, com os textos e ornamentos por cima.
 */
export function regioesDaReferencia(
  blocos: readonly BlocoDaReferencia[] | null | undefined,
  largura: number,
  altura: number,
): RegioesDaReferencia {
  const lista = Array.isArray(blocos) ? blocos.filter(Boolean) : [];
  const nitidasSobre = (caixa: Caixa, depoisDe: number, figuraNaFrente: boolean): Caixa[] =>
    lista
      .map((b, i) => ({ b, i }))
      .filter(({ b, i }) => i > depoisDe && NITIDOS.has(b.papel) && !(figuraNaFrente && TEXTOS.has(b.papel)))
      .map(({ b }) => emPontos(b, largura, altura, FOLGA_DO_TEXTO))
      // só o que cruza a caixa (fora dela nada é desfocado), e nunca o bloco que cobre boa parte dela
      .filter((c): c is Caixa => c !== null && emComum(c, caixa) > 0 && emComum(c, caixa) <= NITIDO_MAX_DA_FOTO * caixa.w * caixa.h);
  const fotos: FotoDaReferencia[] = [];
  lista.forEach((b, i) => {
    if (!PAPEIS_DE_IMAGEM.has(b.papel)) return;
    const caixa = emPontos(b, largura, altura, FOLGA_DA_FOTO);
    if (caixa) fotos.push({ caixa, nitidas: nitidasSobre(caixa, i, b.na_frente_do_texto === true) });
  });
  if (!fotos.length) {
    const tudo = { x: 0, y: 0, w: largura, h: altura };
    return { fotos: [{ caixa: tudo, nitidas: nitidasSobre(tudo, -1, false) }], forma: 'inteira' };
  }
  const inteira = fotos.some(({ caixa: c }) => c.w * c.h >= PARTE_DA_FOTO_INTEIRA * largura * altura);
  return { fotos, forma: inteira ? 'inteira' : fotos.length > 1 ? 'recortes' : 'foto' };
}

/**
 * O lado da célula da grade para uma caixa (pura): o mais grosso entre
 * CELULAS_NO_LADO_MAIOR no lado maior da caixa e CELULA_DO_SLIDE do lado maior do slide.
 */
export function celulaDoDesfoque(
  caixa: Pick<Caixa, 'w' | 'h'>,
  slide: { largura: number; altura: number },
  celulas = CELULAS_NO_LADO_MAIOR,
): number {
  const doSlide = Math.round(Math.max(slide.largura, slide.altura) * CELULA_DO_SLIDE);
  return Math.max(CELULA_MIN, Math.round(Math.max(caixa.w, caixa.h) / celulas), doSlide);
}

/** Os pontos que voltam nítidos de uma foto (null = nenhum). */
function mascaraDe(nitidas: readonly Caixa[], largura: number, altura: number): Uint8Array | null {
  if (!nitidas.length) return null;
  const mascara = new Uint8Array(largura * altura);
  for (const c of nitidas) {
    const x0 = Math.max(0, Math.floor(c.x)), x1 = Math.min(largura, Math.floor(c.x + c.w));
    const y0 = Math.max(0, Math.floor(c.y)), y1 = Math.min(altura, Math.floor(c.y + c.h));
    if (x1 > x0) for (let y = y0; y < y1; y++) mascara.fill(1, y * largura + x0, y * largura + x1);
  }
  return mascara;
}

/**
 * Desfoca as fotos no próprio bitmap RGBA (pura): cada caixa vira uma grade de
 * médias (`celulaDoDesfoque`) ampliada de volta com interpolação bilinear entre os
 * centros das células. Os pontos dentro das `nitidas` daquela foto ficam como
 * estavam; o alfa não muda.
 */
export function desfocarRegioes(
  px: Uint8ClampedArray | Uint8Array,
  largura: number,
  altura: number,
  regioes: Pick<RegioesDaReferencia, 'fotos'>,
  celulas = CELULAS_NO_LADO_MAIOR,
): void {
  if (!(largura > 0) || !(altura > 0) || px.length < largura * altura * 4) return;
  for (const { caixa, nitidas } of regioes.fotos) {
    const mascara = mascaraDe(nitidas, largura, altura);
    const x0 = Math.max(0, Math.floor(caixa.x));
    const y0 = Math.max(0, Math.floor(caixa.y));
    const x1 = Math.min(largura, Math.floor(caixa.x + caixa.w));
    const y1 = Math.min(altura, Math.floor(caixa.y + caixa.h));
    if (x1 <= x0 || y1 <= y0) continue;
    const celula = celulaDoDesfoque({ w: x1 - x0, h: y1 - y0 }, { largura, altura }, celulas);
    const gw = Math.ceil((x1 - x0) / celula);
    const gh = Math.ceil((y1 - y0) / celula);
    const soma = new Float64Array(gw * gh * 3);
    const conta = new Uint32Array(gw * gh);
    for (let y = y0; y < y1; y++) {
      const linha = Math.floor((y - y0) / celula) * gw;
      for (let x = x0; x < x1; x++) {
        const g = linha + Math.floor((x - x0) / celula);
        const i = (y * largura + x) * 4;
        soma[g * 3] += px[i];
        soma[g * 3 + 1] += px[i + 1];
        soma[g * 3 + 2] += px[i + 2];
        conta[g]++;
      }
    }
    for (let g = 0; g < gw * gh; g++) {
      const n = conta[g] || 1;
      soma[g * 3] /= n;
      soma[g * 3 + 1] /= n;
      soma[g * 3 + 2] /= n;
    }
    for (let y = y0; y < y1; y++) {
      // a posição do ponto na grade, medida entre os centros das células
      const fy = Math.min(Math.max((y - y0 + 0.5) / celula - 0.5, 0), gh - 1);
      const gy0 = Math.floor(fy);
      const gy1 = Math.min(gy0 + 1, gh - 1);
      const ty = fy - gy0;
      for (let x = x0; x < x1; x++) {
        const p = y * largura + x;
        if (mascara && mascara[p]) continue;
        const fx = Math.min(Math.max((x - x0 + 0.5) / celula - 0.5, 0), gw - 1);
        const gx0 = Math.floor(fx);
        const gx1 = Math.min(gx0 + 1, gw - 1);
        const tx = fx - gx0;
        const a = (gy0 * gw + gx0) * 3, b = (gy0 * gw + gx1) * 3, c = (gy1 * gw + gx0) * 3, d = (gy1 * gw + gx1) * 3;
        const i = p * 4;
        for (let k = 0; k < 3; k++) {
          const cima = soma[a + k] + (soma[b + k] - soma[a + k]) * tx;
          const baixo = soma[c + k] + (soma[d + k] - soma[c + k]) * tx;
          px[i + k] = Math.round(cima + (baixo - cima) * ty);
        }
      }
    }
  }
}

/** A imagem aberta: o que esta referência usa da imagescript. */
export interface ImagemAberta {
  width: number;
  height: number;
  bitmap: Uint8ClampedArray;
  encodeJPEG(quality?: number): Promise<Uint8Array>;
}
export type Abrir = (bytes: Uint8Array) => Promise<ImagemAberta>;

let decodificador: Promise<Abrir> | null = null;

/** A imagescript, carregada na primeira vez; a carga que falha não fica guardada. */
function abrirComImagescript(): Promise<Abrir> {
  if (!decodificador) {
    const carga: Promise<Abrir> = import('https://deno.land/x/imagescript@1.3.0/mod.ts').then(
      (mod) => (bytes: Uint8Array) => mod.decode(bytes) as unknown as Promise<ImagemAberta>,
    );
    decodificador = carga;
    carga.catch(() => {
      if (decodificador === carga) decodificador = null;
    });
  }
  return decodificador;
}

/** A referência pronta: o original com as imagens desfocadas e como ficou (`FormaDoDesfoque`). */
export interface ReferenciaDesfocada {
  imagem: Imagem;
  forma: FormaDoDesfoque;
}

/**
 * O original com a foto desfocada (`regioesDaReferencia` + `desfocarRegioes`), em
 * JPEG. null quando não deu: não é JPEG nem PNG (o WebP pediria outro decodificador),
 * passa do teto de pontos, a biblioteca não carregou ou a imagem não abriu. Nunca lança.
 * `abrir` existe para o teste (sem rede).
 */
export async function referenciaSemIdentidade(
  original: Imagem,
  blocos: readonly BlocoDaReferencia[] | null | undefined,
  abrir: () => Promise<Abrir> = abrirComImagescript,
): Promise<ReferenciaDesfocada | null> {
  const inicio = Date.now();
  try {
    const bytes = Uint8Array.from(atob(original.data.replace(/\s/g, '')), (c) => c.charCodeAt(0));
    const jpegOuPng = (bytes[0] === 0xff && bytes[1] === 0xd8) || (bytes[0] === 0x89 && bytes[1] === 0x50);
    const medida = jpegOuPng ? imageSize(bytes) : null;
    if (!medida || medida.width * medida.height > MAX_PIXELS) {
      console.warn('[edit-slide] referência sem identidade: o original não é JPEG ou PNG que dê para abrir; segue nítido');
      return null;
    }
    const imagem = await (await abrir())(bytes);
    if (!(imagem.width > 0) || !(imagem.height > 0)) return null;
    const regioes = regioesDaReferencia(blocos, imagem.width, imagem.height);
    desfocarRegioes(imagem.bitmap, imagem.width, imagem.height, regioes);
    const jpeg = await imagem.encodeJPEG(QUALIDADE);
    if (!jpeg.length) return null;
    const nitidos = regioes.fotos.reduce((n, f) => n + f.nitidas.length, 0);
    console.info(
      `[edit-slide] referência sem identidade: ${regioes.fotos.length} imagem(ns) desfocada(s) (${regioes.forma}), ` +
        `${nitidos} bloco(s) nítido(s) por cima, ${Date.now() - inicio} ms`,
    );
    return { imagem: { media_type: 'image/jpeg', data: toBase64(jpeg) }, forma: regioes.forma };
  } catch (err) {
    console.warn('[edit-slide] referência sem identidade não saiu; segue o original nítido:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Qual imagem foi a referência de cada imagem da rodada (para o registro). */
export type ReferenciaDaImagem = 'original' | 'original_desfocada' | 'atual' | 'gerada';

/** A referência de uma geração a partir do original: a imagem e o que ela é. */
export interface ReferenciaDaGeracao {
  imagem: Imagem;
  referencia: 'original' | 'original_desfocada';
  /** com as imagens desfocadas: uma foto, vários recortes ou o slide inteiro (muda a frase do pedido) */
  desfocada?: FormaDoDesfoque;
}

/**
 * A Imagem 1 da geração a partir do original: com foto e ligada, o original com a
 * foto desfocada; sem foto, desligada ou se a degradação falhou (null ou erro), o
 * original nítido, como antes. Nunca lança.
 */
export async function referenciaDaGeracao(p: {
  original: Imagem;
  temFoto: boolean;
  blocos: readonly BlocoDaReferencia[] | null | undefined;
  ligada?: boolean;
  degradar?: (original: Imagem, blocos: readonly BlocoDaReferencia[] | null | undefined) => Promise<ReferenciaDesfocada | null>;
}): Promise<ReferenciaDaGeracao> {
  const nitida: ReferenciaDaGeracao = { imagem: p.original, referencia: 'original' };
  if (!p.temFoto || !(p.ligada ?? REFERENCIA_SEM_IDENTIDADE)) return nitida;
  let feita: ReferenciaDesfocada | null = null;
  try {
    feita = await (p.degradar ?? referenciaSemIdentidade)(p.original, p.blocos);
  } catch {
    feita = null;
  }
  return feita ? { imagem: feita.imagem, referencia: 'original_desfocada', desfocada: feita.forma } : nitida;
}
