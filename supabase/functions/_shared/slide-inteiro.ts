// _shared/slide-inteiro.ts — o "slide inteiro" de uma peça de modelo de
// referência (16/11/2026, docs/slide-inteiro-plano.md, seção B): o slide criado
// numa imagem só pelo gerador de imagem, a partir do slide ORIGINAL do modelo,
// em vez de montado em HTML (planta ou desenho em camadas).
//
// Onde fica: adapted_content.inteiros[índice], um mapa separado dos slides (como
// adapted_content.camadas). O lote de fotos regrava o array `slides` inteiro e
// apagaria um campo posto dentro do slide. A gravação é um patch de topo
// (merge_piece_adapted_content), sem migration.
//
// A imagem só vale enquanto a assinatura bate (`assinaturaDoInteiro`): texto
// editado deixa a imagem velha sozinho, e a tela nunca mostra imagem com texto
// antigo. Peça antiga não tem `inteiros`: tudo como antes. O PNG de publicação
// continua em slide_renders. A edição pelo campo "O que mudar neste slide" troca a
// imagem só quando a nova passa nas conferências (`edicao_falhou` quando não), e o
// Desfazer promove a imagem de antes (`comDesfazer`).
//
// Puro (sem rede e sem Deno): a tela (src/lib/inteiro.ts) importa direto.
// Testado em slide-inteiro_test.ts.

import { semMarcas } from './reference-plan.ts';
import { textosDoSlide } from './slide-camadas.ts';
import type { TweetCardSlide } from './types.ts';

/** Versão do formato guardado. A tela só mostra a versão que conhece. */
export const VERSAO_INTEIRO = 1;
/** Imagens anteriores guardadas por slide (para o desfazer). */
export const HISTORICO_MAX = 5;

/** De onde vem o logotipo do slide novo: o logo guardado da marca ou um símbolo genérico. */
export type ModoDoLogo = 'marca' | 'generico';

/**
 * Uma imagem da rodada (24/11/2026), para medir por SQL quantas imagens cada slide
 * gastou e por que a rodada seguiu ou parou (`inteiros->'<k>'->'reserva'->'rodada'`,
 * `->'atual'->'rodada'` ou `->'edicao_falhou'->'rodada'`).
 */
export interface ImagemDaRodada {
  /** de onde saiu: a primeira ('original'), a nova geração com o reforço ('correcao'), a limpeza do logotipo ou a correção do texto */
  passada: 'original' | 'correcao' | 'limpeza' | 'texto';
  /**
   * a cópia contra o original: 'ok'; o que repetiu ('pessoa', 'objeto', 'logo',
   * juntos por '+'); 'nao_conferida'; ou 'fora' (fora de 4:5, sem conferência). A
   * correção do texto herda a da imagem que ela editou.
   */
  copia: string;
  texto: ResultadoDoTexto;
  /** por que uma conferência não rodou ('erro', 'prazo', 'vazia', 'fora_do_formato', 'sem_original') */
  falha?: { copia?: string; texto?: string };
  /** o que divergiu no texto (o resumo curto), quando divergiu */
  detalhe?: string;
  /** aviso: o texto legível da cena (não reprova) */
  cena?: string[];
}

/** O que a rodada gastou: imagens pedidas ao gerador (1 da cota cada, inclusive a que falhou) e o que saiu de cada uma. */
export interface MedidaDaRodada {
  imagens: number;
  rodada?: ImagemDaRodada[];
}

export interface ImagemInteira {
  /** renders/<peça>/inteiro-<índice>-<ts>.<png|jpg|webp> (nunca sobrescreve) */
  path: string;
  /** assinaturaDoInteiro do slide quando a imagem foi pedida */
  assinatura: string;
  largura: number;
  altura: number;
  provider: string;
  model: string;
  /** quantas imagens saíram até esta: a primeira, a nova tentativa e a limpeza do logotipo */
  tentativas: 1 | 2 | 3;
  /** a referência foi o slide original do modelo ou a imagem atual do slide */
  origem: 'original' | 'atual';
  /** `cena`: aviso, sem reprovar, do texto legível dentro da foto (placa, tela, crachá), quando houve */
  conferencia: { copia: 'ok' | 'nao_conferida'; texto: 'ok' | 'nao_conferido'; cena?: string[] };
  gerado_em: string;
  /** o que saiu de cada imagem da rodada que terminou nesta (`tentativas` é quantas) */
  rodada?: ImagemDaRodada[];
}

export type MotivoDaReserva = 'modelo' | 'geracao' | 'recusa' | 'copia' | 'texto' | 'proporcao' | 'cota';

export interface SlideInteiro {
  versao: typeof VERSAO_INTEIRO;
  /** 'imagem' = o slide é a imagem; 'camadas' = segue com o desenho de antes (planta ou camadas; reserva) */
  metodo: 'imagem' | 'camadas';
  atual?: ImagemInteira;
  /** as imagens de antes, a mais recente primeiro, até HISTORICO_MAX */
  anteriores?: ImagemInteira[];
  /** `imagens` e `rodada` (24/11/2026): o que a rodada que parou ali gastou e por quê (`MedidaDaRodada`) */
  reserva?: { motivo: MotivoDaReserva; detalhe: string; em: string } & Partial<MedidaDaRodada>;
  /**
   * A última mudança pedida em "O que mudar neste slide" não entrou e o slide
   * continua como estava: o porquê (minúsculo, sem ponto final; a tela monta a
   * frase) e quando. `comImagemNova`, `comReserva` e `comDesfazer` não carregam o
   * campo: ele some na próxima imagem, reserva ou desfazer.
   */
  edicao_falhou?: { detalhe: string; em: string } & Partial<MedidaDaRodada>;
}

/** O que a assinatura e o pedido leem do slide: os textos e a planta. */
export type SlideDaPlanta = Pick<TweetCardSlide, 'blocks' | 'reference'>;

/** O slide original tem foto ou ilustração (bloco foto na planta). */
export function temFotoNaPlanta(slide: SlideDaPlanta | null | undefined): boolean {
  return Boolean(slide?.reference?.plan?.blocos?.some((b) => b.papel === 'foto'));
}

/**
 * O logotipo que o slide pede: o da marca quando a peça usa "cores e fontes da
 * minha marca", senão o símbolo genérico. Sem logo guardado, o servidor cai no
 * símbolo genérico, mas a assinatura segue o que o slide pede.
 */
export function logoPedido(slide: SlideDaPlanta | null | undefined): ModoDoLogo {
  return slide?.reference?.usar_marca === true ? 'marca' : 'generico';
}

/**
 * Do que a imagem do slide depende: os textos (id e texto, na ordem da planta),
 * se o slide tem foto e o logotipo pedido. Diferente de `assinaturaDoSlide` (do
 * desenho em camadas), que não inclui o texto: aqui o texto está na imagem.
 */
export function assinaturaDoInteiro(slide: SlideDaPlanta | null | undefined): string {
  if (!slide) return '';
  const textos = textosDoSlide(slide as TweetCardSlide).map((t) => [t.id, t.texto]);
  return JSON.stringify([textos, temFotoNaPlanta(slide), logoPedido(slide)]);
}

function ehImagem(valor: unknown): valor is ImagemInteira {
  const v = valor as Partial<ImagemInteira> | null;
  return Boolean(v && typeof v === 'object' && typeof v.path === 'string' && v.path && typeof v.assinatura === 'string');
}

/**
 * O registro do slide depois de uma imagem nova: ela vira a atual, a de antes
 * vai para o começo de `anteriores` (até HISTORICO_MAX) e a reserva sai.
 * `anterior` é o que estava guardado (pode ser lixo ou nada).
 */
export function comImagemNova(anterior: unknown, imagem: ImagemInteira): SlideInteiro {
  const velho = (anterior && typeof anterior === 'object' ? anterior : {}) as Partial<SlideInteiro>;
  const historico = [
    ...(ehImagem(velho.atual) ? [velho.atual] : []),
    ...(Array.isArray(velho.anteriores) ? velho.anteriores.filter(ehImagem) : []),
  ].filter((i) => i.path !== imagem.path).slice(0, HISTORICO_MAX);
  return {
    versao: VERSAO_INTEIRO,
    metodo: 'imagem',
    atual: imagem,
    ...(historico.length ? { anteriores: historico } : {}),
  };
}

/** As imagens guardadas no registro, a atual primeiro (lixo fica de fora). */
function historicoDe(anterior: unknown): ImagemInteira[] {
  const velho = (anterior && typeof anterior === 'object' ? anterior : {}) as Partial<SlideInteiro>;
  return [
    ...(ehImagem(velho.atual) ? [velho.atual] : []),
    ...(Array.isArray(velho.anteriores) ? velho.anteriores.filter(ehImagem) : []),
  ].slice(0, HISTORICO_MAX);
}

/**
 * A imagem guardada vale para o slide de agora? Versão conhecida, método imagem,
 * com arquivo, slide de modelo e a mesma assinatura. É a regra da tela
 * (`inteiroServe`, sem a proporção) e a do servidor antes de gravar uma reserva.
 */
export function inteiroValeParaOSlide(registro: unknown, slide: SlideDaPlanta | null | undefined): boolean {
  const r = registro as Partial<SlideInteiro> | null | undefined;
  if (!slide || !r || typeof r !== 'object' || r.versao !== VERSAO_INTEIRO || r.metodo !== 'imagem') return false;
  if (!ehImagem(r.atual)) return false;
  if (!slide.reference?.plan || !slide.blocks) return false;
  return r.atual.assinatura === assinaturaDoInteiro(slide);
}

/** Slide que o slide inteiro atende: veio de um modelo (planta) e tem os blocos de texto. */
export function slideAtendido(slide: SlideDaPlanta | null | undefined): boolean {
  return Boolean(slide?.reference?.plan && slide.blocks);
}

/**
 * Os slides que a criação da peça inteira faz (lote 3, pura): os slides de modelo
 * (`slideAtendido`) sem imagem que vale para o texto de agora (o que já virou
 * imagem não gasta de novo; o que seguiu com o desenho de antes entra), pela
 * posição na lista, que é a chave de `inteiros`. `pedidos`: só esses índices.
 */
export function alvosDoInteiro(
  slides: readonly (SlideDaPlanta | null | undefined)[] | null | undefined,
  inteiros: unknown,
  pedidos?: readonly number[],
): number[] {
  if (!Array.isArray(slides)) return [];
  const mapa = inteiros && typeof inteiros === 'object' && !Array.isArray(inteiros) ? (inteiros as Record<string, unknown>) : {};
  const so = pedidos ? new Set(pedidos) : null;
  const alvos: number[] = [];
  slides.forEach((slide, k) => {
    if (so && !so.has(k)) return;
    if (slideAtendido(slide) && !inteiroValeParaOSlide(mapa[String(k)], slide)) alvos.push(k);
  });
  return alvos;
}

/**
 * O registro do slide que segue com o desenho de antes (lote 2, "reserva"): a
 * imagem que estava como atual vai para o começo de `anteriores` (o desfazer do
 * lote 5 depende dela) e a reserva diz por quê. A imagem reprovada nunca entra.
 */
export function comReserva(anterior: unknown, reserva: NonNullable<SlideInteiro['reserva']>): SlideInteiro {
  const historico = historicoDe(anterior);
  return {
    versao: VERSAO_INTEIRO,
    metodo: 'camadas',
    ...(historico.length ? { anteriores: historico } : {}),
    reserva,
  };
}

// ── Edição do slide que é imagem (16/11/2026, "um botão só") ─────────────────
// O campo "O que mudar neste slide" edita o slide de modelo que tem registro em
// `inteiros`: a imagem nova sai em segundo plano (edit-slide/inteiro-edicao.ts) e
// só entra se passar nas conferências; senão o slide fica como estava e o
// registro ganha `edicao_falhou`.

/** O slide tem registro do slide inteiro: objeto com `versao === VERSAO_INTEIRO` (lixo e peça antiga: false). */
export function temRegistroDeInteiro(registro: unknown): boolean {
  return Boolean(
    registro && typeof registro === 'object' && !Array.isArray(registro) &&
      (registro as { versao?: unknown }).versao === VERSAO_INTEIRO,
  );
}

const MOTIVOS_DA_RESERVA: ReadonlySet<string> = new Set(['modelo', 'geracao', 'recusa', 'copia', 'texto', 'proporcao', 'cota']);

/** A medida da rodada guardada (lixo fica de fora). */
export function medidaDe(valor: unknown): Partial<MedidaDaRodada> {
  const v = valor as Partial<MedidaDaRodada> | null | undefined;
  if (!v || typeof v !== 'object') return {};
  const imagens = Number.isInteger(v.imagens) && (v.imagens as number) >= 0 ? v.imagens : undefined;
  const rodada = Array.isArray(v.rodada) ? v.rodada.filter((i) => i && typeof i === 'object' && !Array.isArray(i)) : undefined;
  return { ...(imagens !== undefined ? { imagens } : {}), ...(rodada?.length ? { rodada } : {}) };
}

function reservaDe(valor: unknown): SlideInteiro['reserva'] | undefined {
  const r = valor as Partial<NonNullable<SlideInteiro['reserva']>> | null | undefined;
  if (!r || typeof r !== 'object' || !MOTIVOS_DA_RESERVA.has(r.motivo as string)) return undefined;
  if (typeof r.detalhe !== 'string' || typeof r.em !== 'string') return undefined;
  return { motivo: r.motivo as MotivoDaReserva, detalhe: r.detalhe, em: r.em, ...medidaDe(r) };
}

/**
 * O registro depois de uma mudança que não entrou (pura): tudo o que estava fica
 * (método, imagem atual, anteriores, reserva) e entra `edicao_falhou`. O slide
 * continua com a imagem (ou o desenho) de antes. Lixo vira registro em 'camadas'
 * só com a falha.
 */
export function comEdicaoFalha(anterior: unknown, falha: { detalhe: string; em: string } & Partial<MedidaDaRodada>): SlideInteiro {
  const velho = (anterior && typeof anterior === 'object' && !Array.isArray(anterior) ? anterior : {}) as Partial<SlideInteiro>;
  const atual = ehImagem(velho.atual) ? velho.atual : undefined;
  const anteriores = Array.isArray(velho.anteriores) ? velho.anteriores.filter(ehImagem).slice(0, HISTORICO_MAX) : [];
  const reserva = reservaDe(velho.reserva);
  return {
    versao: VERSAO_INTEIRO,
    metodo: velho.metodo === 'imagem' && atual ? 'imagem' : 'camadas',
    ...(atual ? { atual } : {}),
    ...(anteriores.length ? { anteriores } : {}),
    ...(reserva ? { reserva } : {}),
    edicao_falhou: { detalhe: falha.detalhe.replace(/\s+/g, ' ').trim(), em: falha.em, ...medidaDe(falha) },
  };
}

/**
 * O registro depois do Desfazer do slide (pura). Entre as `anteriores` (a mais
 * recente primeiro), a primeira imagem com a assinatura do slide restaurado vira
 * a `atual` (método 'imagem'), sem gerar nem gastar. A `atual` de agora sai do
 * registro (o arquivo fica no armazenamento), e as `anteriores` mais novas que a
 * promovida também. Nenhuma com essa assinatura em `anteriores` (inclusive quando
 * a `atual` já tem a assinatura restaurada) ou registro que não é desta versão:
 * null, e nada muda.
 */
export function comDesfazer(registro: unknown, assinaturaRestaurada: string): SlideInteiro | null {
  if (!temRegistroDeInteiro(registro)) return null;
  const r = registro as Partial<SlideInteiro>;
  const anteriores = Array.isArray(r.anteriores) ? r.anteriores.filter(ehImagem) : [];
  const k = anteriores.findIndex((i) => i.assinatura === assinaturaRestaurada);
  if (k < 0) return null;
  const resto = anteriores.slice(k + 1, k + 1 + HISTORICO_MAX);
  return {
    versao: VERSAO_INTEIRO,
    metodo: 'imagem',
    atual: anteriores[k],
    ...(resto.length ? { anteriores: resto } : {}),
  };
}

/** Palavras de cortesia e o nome do alvo ("este slide", "a imagem"), que não mudam o que é pedido. */
const RECHEIO_DO_PEDIDO = [
  /\b(por favor|por gentileza|pfv|pf|favor)\b/g,
  /\b(voce|vc)?\s*(pode|poderia|consegue|conseguiria)\b/g,
  /\b(eu )?(quero|queria|gostaria de|preciso de|preciso)\b/g,
  /\b(me (de|da|mande|manda|mostre|mostra))\b/g,
  /\b((n?(o|a|este|esse|esta|essa|deste|desse|desta|dessa|do|da)) )?(slide|imagem|arte)\b/g,
  /\b(tudo|isso|isto)\b/g,
];

/** Os pedidos que são só "refazer", depois de tirar o recheio (o texto inteiro bate). */
const SO_REFAZER = [
  /^(refazer|refaca|refaz|refacam|refaca ai|refazendo)( (de novo|novamente|outra vez|do zero))?$/,
  /^(recriar|recrie|recria|regerar|regere|regera|refazer)( (de novo|novamente|outra vez|do zero))?$/,
  /^(fazer|faca|faz|criar|crie|cria|gerar|gere|gera|montar|monte|monta) (de novo|novamente|outra vez|do zero)$/,
  // "gere uma nova imagem" chega aqui como "gere uma nova" (o alvo já saiu)
  /^((fazer|faca|faz|criar|crie|cria|gerar|gere|gera) )?(uma )?(outra|nova)( (versao|opcao))?$/,
  /^(do zero|de novo|recomecar|recomece|recomeca|comecar de novo|comece de novo)$/,
  /^(tentar|tente|tenta) (de novo|novamente|outra vez)$/,
];
/** Até quantas palavras o pedido de refazer tem, depois de tirar o recheio. */
const PALAVRAS_DO_REFAZER_MAX = 4;

/**
 * O pedido é só "refazer" o slide (pura)? "Refazer", "refaça este slide",
 * "faça de novo", "crie de novo", "gere de novo", "gerar outra versão", "do
 * zero", "recomeçar"... Normaliza acento, caixa e pontuação, tira cortesia e o
 * nome do alvo ("por favor", "este slide", "a imagem") e só aceita o que sobra
 * curto e inteiro num desses padrões: "troque o título por X de novo" não é.
 * Com ele, a IA de texto não é chamada e a imagem sai do slide original.
 */
export function pedidoDeRefazer(instrucao: string): boolean {
  if (typeof instrucao !== 'string') return false;
  let t = instrucao.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ');
  for (const recheio of RECHEIO_DO_PEDIDO) t = t.replace(recheio, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  if (!t || t.split(' ').length > PALAVRAS_DO_REFAZER_MAX) return false;
  return SO_REFAZER.some((padrao) => padrao.test(t));
}

// ── Conferência de texto (lote 2, docs/slide-inteiro-plano.md, seção G) ──────
// A IA de visão TRANSCREVE os textos da imagem nova sem receber o texto
// esperado (assim ela não "lê" o que deveria estar escrito); o código compara.
// Teste de 16/11/2026 no remix: num slide com 3 pessoas, "Daniel Vieira / Vendas
// na prática", que a peça tem uma vez, saiu escrito 3 vezes, uma em cada pessoa.

/** O resultado da conferência de texto de uma imagem. */
export type ResultadoDoTexto = 'ok' | 'divergente' | 'nao_conferido';

/** Um texto que a imagem tem que mostrar, com o nome do lugar dele (função ou papel do bloco). */
export interface TextoEsperado {
  texto: string;
  rotulo: string;
}

/** O que a IA de visão leu na imagem (o esquema da transcrição). */
export interface Leitura {
  /** o letreiro: cada texto do slide (composto por cima da imagem), um item por lugar onde aparece */
  textos: string[];
  /**
   * texto legível de dentro da cena da foto ou da ilustração (placa, tela, crachá),
   * um item por lugar (24/11/2026). Não reprova: vira aviso (`ComparacaoDeTexto.cena`).
   * Só um texto da peça inteiro escrito na cena conta como repetição.
   */
  cena?: string[];
  /** a IA de visão viu texto repetido; só informativo: quem decide a repetição é a conta dos itens lidos */
  repetido: boolean;
  sobreposto: boolean;
  cortado: boolean;
  motivo: string;
}

/** O que divergiu, já limpo para ir entre aspas num pedido (sem aspas duplas nem quebra de linha). */
export type Divergencia =
  | { tipo: 'faltou' | 'acento'; texto: string; rotulo: string }
  /** `esperadas` só quando a peça tem o texto mais de uma vez de propósito */
  | { tipo: 'repetido'; texto: string; rotulo: string; vezes: number; esperadas?: number }
  | { tipo: 'a_mais'; palavras: string[] }
  | { tipo: 'sobreposto' | 'cortado'; onde: string };

export interface ComparacaoDeTexto {
  resultado: 'ok' | 'divergente';
  divergencias: Divergencia[];
  /** o que divergiu, curto (até DETALHE_MAX), para a tela e o registro; '' quando ok */
  detalhe: string;
  /** aviso, sem reprovar: o texto legível da cena (até CENA_MAX itens, cada um citado curto); só quando houve */
  cena?: string[];
}

/** Texto com 4 letras ou mais conta como palavra a mais (o vazamento visto no Flash). */
const LETRAS_DA_PALAVRA = 4;
/** Texto curto ("1", "IA") aparece dentro de outros: a repetição só é contada a partir disto. */
const REPETICAO_MIN = 4;
/** Palavras a mais citadas no detalhe e na correção. */
const PALAVRAS_A_MAIS_MAX = 3;
const CITACAO_MAX = 40;
const ONDE_MAX = 200;
/** Itens do texto da cena guardados no aviso. */
export const CENA_MAX = 3;
export const DETALHE_MAX = 200;

/**
 * Texto de quem usa o produto (ou da IA de visão) pronto para ir entre aspas
 * num pedido: sem marcas de destaque, sem aspas duplas (fechariam a moldura de
 * dado) e sem quebra de linha (abriria uma linha nova no pedido, como se fosse
 * instrução).
 */
export function limpo(texto: string): string {
  return semMarcas(texto).replace(/["“”„‟″]/g, '').replace(/\s+/g, ' ').trim();
}

/**
 * O texto na forma de comparar: NFC, minúsculas, sem [[ ]] e **, aspas,
 * travessões e reticências unificados, os sinais de ordinal e de grau iguais
 * (1º = 1° = 1ª: a IA desenha e lê um pelo outro), espaços e quebras
 * colapsados. Acentos ficam (faltar acento é erro). Caixa não conta: o desenho
 * pode ser em maiúsculas.
 */
export function normalizarTexto(texto: string): string {
  return semMarcas(texto)
    .normalize('NFC')
    .toLowerCase()
    .replace(/[“”„‟″«»]/g, '"')
    .replace(/[‘’‚‛′`´]/g, "'")
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/…/g, '...')
    .replace(/[º°ª]/g, 'º')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Só letras e números, juntos: a quebra de linha, o hífen de separar sílaba e a pontuação não contam. */
function compacto(texto: string): string {
  return normalizarTexto(texto).replace(/[^\p{L}\p{N}]/gu, '');
}

function semAcento(texto: string): string {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
}

/** Quantas vezes `alvo` aparece em `onde`, sem sobrepor. */
function ocorrencias(onde: string, alvo: string): number {
  if (!alvo) return 0;
  let n = 0;
  for (let i = onde.indexOf(alvo); i >= 0; i = onde.indexOf(alvo, i + alvo.length)) n++;
  return n;
}

/**
 * Separador dos itens lidos na conta de repetição por item: `compacto` só deixa
 * letras e números, então ele não casa com nada e a emenda de dois itens não
 * cria ocorrência falsa.
 */
const SEPARADOR = '|';

function citado(texto: string, max = CITACAO_MAX): string {
  const t = limpo(texto);
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/**
 * Compara os textos esperados com o que a IA de visão leu (pura). Acusa:
 * 1. texto esperado que não aparece contíguo na leitura (letras e números, sem
 *    espaços nem pontuação; um bloco lido em duas linhas ainda vale); se aparece
 *    só sem acento, "saiu sem acento";
 * 2. repetição, contada sempre nos itens lidos separados (a emenda de dois itens
 *    não cria ocorrência) e contra as vezes que o texto está na peça (um texto
 *    que mora dentro de outro não conta), de dois jeitos:
 *    - o texto esperado inteiro;
 *    - cada item lido com 4 letras ou números ou mais, quando é texto da peça.
 *      Pega o bloco "nome\ncargo" lido linha a linha, em qualquer ordem;
 * 3. palavra lida com 4 letras ou mais que não está em nenhum texto esperado nem
 *    em `permitidos` (nome da marca, quando o logo é dela; o @ com as letras do
 *    nome também passa). Número e paginação ("1/8") não têm letras e não contam;
 * 4. texto que cobre outro ou fica cortado na borda, como a IA de visão viu.
 * O "repetido" da IA de visão sozinho não reprova: só a conta do item 2.
 * Só o letreiro (`lidos.textos`) reprova (24/11/2026): o texto da cena
 * (`lidos.cena`: placa, tela, crachá dentro da foto) volta como aviso em `cena`.
 * Palavra a mais, texto que faltou e acento contam só no letreiro, então texto
 * errado ou palavra do post original no letreiro continuam reprovando. A cena só
 * conta para a repetição do texto da peça INTEIRO, de duas palavras ou mais, com
 * o item da cena igual a ele (o nome e o cargo escritos de novo num crachá),
 * nunca de uma palavra solta dele (a faixa "VENDAS" do lugar) nem de um pedaço
 * (o rótulo "Dia 1" dentro da faixa "DIA 10").
 */
export function compararTextos(
  esperados: TextoEsperado[],
  lidos: Leitura,
  permitidos: string[] = [],
): ComparacaoDeTexto {
  const divergencias: Divergencia[] = [];
  const lido = lidos.textos.map(compacto).join('');
  const lidoSemAcento = semAcento(lido);
  const compactosEsperados = esperados.map((e) => compacto(e.texto));
  const esperadoSemAcento = semAcento(compactosEsperados.join(''));
  const esperadoSeparado = semAcento(compactosEsperados.join(SEPARADOR));
  const itens = lidos.textos.map((t) => ({ t, c: compacto(t) })).filter((i) => i.c);
  const lidoSeparado = semAcento(itens.map((i) => i.c).join(SEPARADOR));
  const daCena = (lidos.cena ?? []).map((t) => ({ t, c: compacto(t) })).filter((i) => i.c);
  // na cena, só o item igual ao texto esperado inteiro conta: o rótulo "Dia 1" não casa com a faixa "DIA 10"
  const cenaSemAcento = daCena.map((i) => semAcento(i.c));
  const repetidos: string[] = [];

  esperados.forEach((e, k) => {
    const alvo = compactosEsperados[k];
    if (!alvo) return;
    const texto = limpo(e.texto);
    const rotulo = limpo(e.rotulo) || 'texto';
    const alvoSemAcento = semAcento(alvo);
    if (!lido.includes(alvo)) {
      divergencias.push({ tipo: lidoSemAcento.includes(alvoSemAcento) ? 'acento' : 'faltou', texto, rotulo });
    }
    // o mesmo texto duas vezes na peça é contado uma vez só
    if (alvo.length < REPETICAO_MIN || repetidos.includes(alvoSemAcento)) return;
    const naPeca = ocorrencias(esperadoSeparado, alvoSemAcento);
    // a cena só conta para texto de duas palavras ou mais: a faixa "NETWORKING" do lugar não repete o rótulo "Networking"
    const duasPalavras = texto.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length >= 2;
    const naCena = duasPalavras ? cenaSemAcento.filter((c) => c === alvoSemAcento).length : 0;
    const vezes = ocorrencias(lidoSeparado, alvoSemAcento) + naCena;
    if (vezes > naPeca) {
      divergencias.push({ tipo: 'repetido', texto, rotulo, vezes, ...(naPeca > 1 ? { esperadas: naPeca } : {}) });
      repetidos.push(alvoSemAcento);
    }
  });

  // repetição por item lido: o mesmo item mais vezes do que a peça tem o texto
  const vistos = new Set<string>();
  for (const { t, c } of itens) {
    const item = semAcento(c);
    if (item.length < REPETICAO_MIN || vistos.has(item)) continue;
    vistos.add(item);
    // já contado no texto esperado que o contém (ou que ele contém)
    if (repetidos.some((r) => r.includes(item) || item.includes(r))) continue;
    // só texto da peça: palavra que a peça não tem é "palavra a mais", abaixo
    const k = compactosEsperados.findIndex((alvo) => semAcento(alvo).includes(item));
    if (k < 0) continue;
    const naPeca = ocorrencias(esperadoSeparado, item);
    const vezes = ocorrencias(lidoSeparado, item);
    if (vezes <= naPeca) continue;
    // a grafia vem da peça: o item lido só vale como está quando bate com acento
    const texto = compactosEsperados[k].includes(c) ? limpo(t) : limpo(esperados[k].texto);
    divergencias.push({
      tipo: 'repetido',
      texto,
      rotulo: limpo(esperados[k].rotulo) || 'texto',
      vezes,
      ...(naPeca > 1 ? { esperadas: naPeca } : {}),
    });
    repetidos.push(item);
  }

  const marcas = permitidos.map((p) => semAcento(compacto(p))).filter((p) => p.length >= 2);
  const aMais: string[] = [];
  for (const t of lidos.textos) {
    for (const pedaco of t.normalize('NFC').split(/\s+/)) {
      const c = semAcento(compacto(pedaco));
      if ((c.match(/\p{L}/gu)?.length ?? 0) < LETRAS_DA_PALAVRA) continue;
      // pedaço de palavra partida por hífen ou duas palavras grudadas também estão no texto esperado
      if (esperadoSemAcento.includes(c)) continue;
      const arroba = pedaco.trim().startsWith('@');
      if (marcas.some((m) => m.includes(c) || (arroba && m.length >= LETRAS_DA_PALAVRA && c.includes(m)))) continue;
      const palavra = citado(pedaco.replace(/^[^\p{L}\p{N}@]+|[^\p{L}\p{N}]+$/gu, ''));
      if (palavra && !aMais.includes(palavra)) aMais.push(palavra);
    }
  }
  if (aMais.length) divergencias.push({ tipo: 'a_mais', palavras: aMais.slice(0, PALAVRAS_A_MAIS_MAX) });

  const onde = citado(lidos.motivo ?? '', ONDE_MAX);
  if (lidos.sobreposto) divergencias.push({ tipo: 'sobreposto', onde });
  if (lidos.cortado) divergencias.push({ tipo: 'cortado', onde });

  const cena = [...new Set(daCena.map((i) => citado(i.t)).filter(Boolean))].slice(0, CENA_MAX);
  return {
    resultado: divergencias.length ? 'divergente' : 'ok',
    divergencias,
    detalhe: resumoDasDivergencias(divergencias),
    ...(cena.length ? { cena } : {}),
  };
}

/**
 * O que divergiu numa frase curta (até DETALHE_MAX), para a tela e o registro.
 * Sem dois-pontos: a tela põe o detalhe depois de um.
 */
export function resumoDasDivergencias(divergencias: Divergencia[]): string {
  const partes = divergencias.map((d) => {
    switch (d.tipo) {
      case 'faltou':
        return `faltou “${citado(d.texto)}”`;
      case 'acento':
        return `“${citado(d.texto)}” saiu sem acento`;
      case 'repetido':
        return `“${citado(d.texto)}” aparece ${d.vezes} vezes`;
      case 'a_mais':
        return `${d.palavras.length > 1 ? 'sobram as palavras' : 'sobra a palavra'} ${d.palavras.map((p) => `“${citado(p)}”`).join(', ')}`;
      case 'sobreposto':
        return 'um texto cobre outro';
      case 'cortado':
        return 'um texto ficou cortado na borda';
    }
  });
  const junto = partes.join('; ');
  return junto.length > DETALHE_MAX ? `${junto.slice(0, DETALHE_MAX - 1).trimEnd()}…` : junto;
}
