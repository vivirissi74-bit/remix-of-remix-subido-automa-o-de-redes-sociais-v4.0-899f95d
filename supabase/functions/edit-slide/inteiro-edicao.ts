// edit-slide/inteiro-edicao.ts — o campo "O que mudar neste slide" num slide de
// modelo que tem registro do slide inteiro (16/11/2026, "um botão só", decisão do
// Samuel). O index.ts decide a rota (`rotaDaEdicao`) e chama daqui; a geração, as
// conferências e a gravação com trava são as de ./slide-inteiro.ts.
//
// "Slide com registro": carrossel, slide com planta e blocos, e
// adapted_content.inteiros[índice] na versão conhecida. "Imagem que vale":
// `inteiroValeParaOSlide`. Peça sem registro: o caminho de antes, sem mudança.
//
// Pedido de refazer (`refazerDoPedido`): a frase de refazer SEM foto anexada. Com foto
// anexada, o pedido segue como edição normal (a foto não é jogada fora).
//
// - 'imagem' (modelo capaz, com imagem que vale): a IA de texto devolve o patch da
//   planta, aplicado SÓ em memória (o pedido de refazer não chama a IA de texto).
//   O slide é marcado (inteiro_avulsos[k], `edicao: true`), a resposta sai na hora
//   e a imagem nova sai em segundo plano: da imagem ATUAL do slide com o pedido
//   (base 'atual') ou, no pedido de refazer, do slide ORIGINAL (base 'original').
//   A Imagem 2 da base 'atual' é só a foto de fora que o PATCH escolheu
//   (`fotoDaImagem2`: a anexada ou a da marca como a foto do slide, ou a anexada como
//   base da foto nova); patch sem foto de fora vai sem Imagem 2, e foto escolhida
//   que não abre é 422 foto_indisponivel antes de gastar imagem.
//   Passou: slide, Desfazer (`edicoes`), imagem nova e pendência de número novo
//   numa escrita só, e só se o slide é o mesmo de quando o pedido chegou. Não
//   passou, falhou, cota ou o slide mudou: nada muda no slide e o registro ganha
//   `edicao_falhou` (`comEdicaoFalha`). No fim, a marca sai.
// - 'recriar' (modelo capaz, sem imagem que vale): o caminho de antes grava o patch.
//   Só quando a mudança foi SÓ DE TEXTO (`soTextoMudou`: sem foto nova, sem foto de
//   fora, sem foto de base e com a planta igual), em segundo plano, com a mesma
//   marca, o slide é criado como imagem a partir do ORIGINAL com os textos de agora
//   (`criarUmSlideDoOriginal`: imagem nova ou reserva com o motivo); a imagem do
//   original apagaria a foto ou o desenho que o pedido mudou. Nos outros casos, a
//   resposta é a do caminho de antes (gerar_foto, conferir, confere…), a marca sai e
//   nenhuma imagem é criada. O pedido de refazer não grava nada e cria do original.
// Resposta com imagem saindo: 200 { inteiro_gerando: true, gerar_foto: false, conferir: [],
// provider, model, resumo? } (provider/model = a IA de Imagem de Ajustes › IA).

import { errorResponse, jsonResponse } from '../_shared/cors.ts';
import { createServiceClient } from '../_shared/supabase.ts';
import { recusaPecaAprovada } from '../_shared/papel.ts';
import {
  comUnidade, empilhar, numerosNovos, plantaDa, prefixoDaPendencia, unidadesDaPeca,
  type Historico, type PecaEditavel, type ResultadoDaPlanta, type UnidadeEditavel,
} from '../_shared/editar-slide.ts';
import { LlmError, type ProviderConfig } from '../_shared/llm.ts';
import { baixarArquivo } from '../_shared/arquivos.ts';
import { safeRelativePath, sniffImageType } from '../_shared/reference-slot.ts';
import { textosDoSlide } from '../_shared/slide-camadas.ts';
import {
  assinaturaDoInteiro, comEdicaoFalha, comImagemNova, inteiroValeParaOSlide, pedidoDeRefazer, slideAtendido, temRegistroDeInteiro,
  type MedidaDaRodada, type SlideInteiro,
} from '../_shared/slide-inteiro.ts';
import { tidyPlan, type PlanSlide } from '../_shared/reference-plan.ts';
import type { ChannelType, TweetCardSlide } from '../_shared/types.ts';
import { baixarOriginal, base64, caminhosDoModelo, tipoDaImagem } from './camadas.ts';
import { temImagemDoOriginal } from './referencia-sem-identidade.ts';
import { arteDepois } from './arte-sem-texto.ts';
import { IAS_QUE_CRIAM_O_SLIDE } from '../_shared/slide-inteiro-capaz.ts';
import { comAjusteNoSlide } from '../_shared/ajuste-manual.ts';
import { arteValeParaOSlide, comImagemGuardada, comLeituraDaImagem } from '../_shared/slide-arte.ts';
import {
  assuntoDoBrief, criarUmSlideDoOriginal, desfechoDaRodada, DETALHE_DA_COTA, DETALHE_DA_RESERVA, emSegundoPlano, ENCERRADAS, EXTENSAO,
  gastoDoErro, gerarConferindo, gravarComTrava, guardarRecusada, imagemInteiraNova, logoDaMarca, mapaDe, MarcaPerdida, marcarAvulso,
  MSG_ORIGINAL_ILEGIVEL, MSG_SEM_ORIGINAL, nomesDaMarca, renovarAvulso, SEM_GASTO, soltarAvulso, TAMANHO_DO_SLIDE,
  type AnexoDaEdicao, type Desfecho, type Imagem, type Rodada, type UsoDoAnexo,
} from './slide-inteiro.ts';

type Service = ReturnType<typeof createServiceClient>;

// ── Puras (testadas em inteiro-edicao_test.ts) ───────────────────────────────

export type RotaDaEdicao = 'hoje' | 'recusa_modelo' | 'imagem' | 'recriar';

/**
 * Por onde vai o pedido de edição de um slide (pura):
 * - sem registro do slide inteiro: 'hoje' (o caminho de antes);
 * - com registro e a IA de imagem que não cria: 'recusa_modelo' se o slide é uma
 *   imagem que vale (400), senão 'hoje';
 * - com registro e a IA capaz: 'imagem' (edita a imagem) ou 'recriar' (o slide
 *   segue com o desenho de antes: grava o patch e cria do original).
 * `refazer` não muda a rota: decide só se a IA de texto é chamada e a base.
 */
export function rotaDaEdicao(p: { temRegistro: boolean; imagemVale: boolean; capaz: boolean; refazer: boolean }): RotaDaEdicao {
  if (!p.temRegistro) return 'hoje';
  if (!p.capaz) return p.imagemVale ? 'recusa_modelo' : 'hoje';
  return p.imagemVale ? 'imagem' : 'recriar';
}

/** O slide pedido, o registro dele e o que a rota lê (pura). Só carrossel tem registro. */
export function estadoDoInteiro(canal: string, adapted: Record<string, unknown>, index: number): {
  slide: TweetCardSlide | null;
  registro: unknown;
  temRegistro: boolean;
  imagemVale: boolean;
} {
  const slides = canal === 'instagram_carousel' && Array.isArray(adapted.slides) ? adapted.slides as TweetCardSlide[] : [];
  const slide = slides.find((s) => s && typeof s === 'object' && s.index === index) ?? null;
  const registro = mapaDe(adapted.inteiros)[String(index)];
  const temRegistro = Boolean(slide && slideAtendido(slide) && temRegistroDeInteiro(registro));
  // o slide em camadas sobre a arte (_shared/slide-arte.ts) muda pela imagem, como o slide que é imagem
  return { slide, registro, temRegistro, imagemVale: temRegistro && (inteiroValeParaOSlide(registro, slide) || arteValeParaOSlide(registro, slide)) };
}

/**
 * O pedido é de refazer o slide (pura): a frase de refazer (`pedidoDeRefazer`) e
 * nenhuma foto anexada. Com foto anexada, o pedido segue como edição normal: o
 * refazer não chama a IA de texto e jogaria a foto fora.
 */
export function refazerDoPedido(instrucao: string, fotosAnexadas: number): boolean {
  return fotosAnexadas === 0 && pedidoDeRefazer(instrucao);
}

/** O que o caminho de antes aplicou no slide ('recriar'): o que `soTextoMudou` lê. */
export interface MudancaNaPlanta {
  /** a entrega pediu foto nova (a tela chama generate-image) */
  gerar_foto: boolean;
  /** a foto da marca ou a anexada entrou como a foto do slide */
  fotoDeFora?: { origem: 'marca' | 'anexo'; numero: number };
  /** foto nova a partir de outra: 0 = a foto do slide; 1, 2… = a imagem do pedido */
  fotoBase?: { numero: number };
  /** o desenho em camadas precisa ser refeito (a planta ou os blocos com texto mudaram) */
  refazer_camadas?: boolean;
  /** a planta do slide antes e depois do pedido */
  plantaAntes: unknown;
  plantaDepois: unknown;
}

/**
 * A mudança que a entrega gravou (pura): o que a entrega diz (foto nova, desenho em
 * camadas) e o que a aplicação do mesmo patch, com as mesmas opções, escolheu
 * (foto de fora, foto de base, a planta nova). `aplicarDesenhoNaPlanta` é pura:
 * repetida, dá o que foi gravado.
 */
export function mudancaDaEntrega(
  antes: UnidadeEditavel,
  aplicado: Pick<ResultadoDaPlanta, 'unidade' | 'fotoDeFora' | 'fotoBase'>,
  entrega: { gerar_foto: boolean; refazer_camadas?: boolean },
): MudancaNaPlanta {
  return {
    gerar_foto: entrega.gerar_foto,
    ...(aplicado.fotoDeFora ? { fotoDeFora: aplicado.fotoDeFora } : {}),
    ...(aplicado.fotoBase ? { fotoBase: aplicado.fotoBase } : {}),
    ...(entrega.refazer_camadas ? { refazer_camadas: true } : {}),
    plantaAntes: plantaDa(antes),
    plantaDepois: aplicado.unidade ? plantaDa(aplicado.unidade) : null,
  };
}

/** A planta na forma arrumada (a mesma que a aplicação do patch compara), para comparar. null = não é planta. */
function plantaArrumada(planta: unknown): string | null {
  if (!planta || typeof planta !== 'object' || !Array.isArray((planta as { blocos?: unknown }).blocos)) return null;
  try {
    return JSON.stringify(tidyPlan(planta as PlanSlide));
  } catch {
    return null;
  }
}

/**
 * A mudança gravada pelo caminho de antes foi SÓ DE TEXTO (pura)? Só então a
 * imagem pode sair do ORIGINAL com os textos de agora sem apagar o que o pedido
 * mudou: sem foto nova, sem foto de fora (marca ou anexo), sem foto de base, sem
 * pedido de refazer o desenho em camadas e com a planta igual. Na dúvida (planta
 * que não dá para ler), não é só texto.
 */
export function soTextoMudou(m: MudancaNaPlanta): boolean {
  if (m.gerar_foto || m.fotoDeFora || m.fotoBase || m.refazer_camadas) return false;
  const antes = plantaArrumada(m.plantaAntes);
  return antes !== null && antes === plantaArrumada(m.plantaDepois);
}

/** A foto que vai como Imagem 2 na edição da imagem: de onde ela vem e o uso dela. */
export interface FotoDaImagem2 {
  origem: 'marca' | 'anexo';
  /** a foto da marca ou a imagem do pedido, contando de 1 */
  numero: number;
  uso: UsoDoAnexo;
}

/**
 * A Imagem 2 da edição da imagem, pela escolha do PATCH (pura): a foto da marca
 * ou a anexada que entrou como a foto do slide (`fotoDeFora`), ou a imagem do
 * pedido que é a base da foto nova (`fotoBase` com número > 0). A foto do próprio
 * slide como base (0) já está na Imagem 1; patch sem foto de fora: null (sem
 * Imagem 2, mesmo que a pessoa tenha anexado uma imagem só de referência). O
 * número da imagem do pedido segue a regra de `trazerFotoDeFora` (pedido antigo,
 * com um anexo só: a 1).
 */
export function fotoDaImagem2(escolha: Pick<MudancaNaPlanta, 'fotoDeFora' | 'fotoBase'>): FotoDaImagem2 | null {
  const fora = escolha.fotoDeFora;
  if (fora) return { origem: fora.origem, numero: fora.origem === 'anexo' ? Math.max(1, fora.numero) : fora.numero, uso: fora.origem };
  const base = escolha.fotoBase;
  if (base && base.numero > 0) return { origem: 'anexo', numero: base.numero, uso: 'base' };
  return null;
}

export const MSG_MODELO_NAO_MUDA_IMAGEM =
  `Este slide é uma imagem, e a IA de imagem escolhida não muda imagem. Próximo: escolha em Ajustes › IA ${IAS_QUE_CRIAM_O_SLIDE}.`;
export const MSG_IMAGEM_ATUAL_SUMIU =
  'A imagem deste slide não abriu. Próximo: escreva “refazer” em “O que mudar neste slide” para criar o slide de novo.';
const MSG_SLIDE_MUDOU = 'A peça mudou agora há pouco. Tente de novo.';

/**
 * Os detalhes que a edição grava em `edicao_falhou` além dos da reserva (minúsculos,
 * sem ponto final: a tela monta "A mudança não entrou: <detalhe>. ...").
 */
export const DETALHE_DA_EDICAO = {
  falhou: 'a IA de Imagem falhou ao criar a imagem nova',
  slide_mudou: 'o slide mudou enquanto a imagem nova saía',
  sem_guardar: 'a imagem nova saiu, mas não deu para guardar',
  peca_mudou: 'a peça saiu da revisão enquanto a imagem nova saía',
  contador: 'não deu para conferir o limite de imagens agora',
} as const;

/**
 * O detalhe da mudança que não entrou, pelo desfecho da rodada (pura). null =
 * grava. Reserva: o motivo dela; recusa: o porquê que o desfecho traz (a passada
 * seguinte barrada pela cota ou com falha, ou a conferência que não rodou e a causa).
 */
export function detalheDoDesfecho(desfecho: Desfecho): string | null {
  return desfecho.tipo === 'gravar' ? null : desfecho.detalhe;
}

/** A resposta dos dois caminhos com imagem (a tela não pede foto nem conferência por print). */
export function respostaDoInteiro(modelo: Pick<ProviderConfig, 'driver' | 'model'>, resumo?: string): Record<string, unknown> {
  return {
    inteiro_gerando: true, gerar_foto: false, conferir: [], provider: modelo.driver, model: modelo.model,
    ...(resumo ? { resumo } : {}),
  };
}

/** As pendências de número novo do slide, na regra da edição de hoje (pura): a do slide é trocada pelos números novos. */
export function pendenciasDoSlide(flags: unknown, index: number, novos: readonly string[]): string[] {
  const pendencia = prefixoDaPendencia(index);
  const lista = Array.isArray(flags) ? flags.filter((f): f is string => typeof f === 'string' && !f.startsWith(pendencia)) : [];
  return novos.length ? [...lista, `${pendencia} ${novos.join(', ')}`] : lista;
}

// ── A marca do slide enquanto a mudança dura ────────────────────────────────

/**
 * Marca o slide (inteiro_avulsos[k], `edicao: true`), roda a parte de agora e,
 * se ela devolver `depois`, deixa esse trabalho em segundo plano e tira a marca
 * só no fim dele; senão tira a marca já. 409 busy com a cadeia andando ou o slide
 * já recebendo uma mudança. `renovar` (passe antes de cada imagem) renova a
 * marca, que vence em AVULSO_VALIDO_MS; a marca solta no fim é a renovada.
 */
async function comMarcaDeEdicao(
  service: Service, pecaId: string, userId: string, index: number,
  agora: (renovar: () => Promise<void>) => Promise<{ resposta: Response; depois?: () => Promise<void> }>,
): Promise<Response> {
  const marcada = await marcarAvulso(service, pecaId, userId, index, { edicao: true });
  if (marcada instanceof Response) return marcada;
  let desde = marcada;
  // a imagem do registro na primeira renovação: marca sumida depois só volta se ela não mudou
  let path: string | null | undefined;
  const renovar = async () => {
    const r = await renovarAvulso(service, pecaId, index, desde, {
      // a marca que volta guarda o começo e a imagem de antes (a da primeira renovação)
      por: userId, edicao: true, inicio: marcada, ...(path !== undefined ? { path, antes: path } : {}),
    });
    desde = r.desde;
    if (path === undefined) path = r.path;
  };
  const soltar = () => soltarAvulso(service, pecaId, index, desde);
  let emCurso = false;
  try {
    const { resposta, depois } = await agora(renovar);
    if (depois) {
      emSegundoPlano(depois().finally(soltar));
      emCurso = true;
    }
    return resposta;
  } finally {
    if (!emCurso) await soltar();
  }
}

// ── 'imagem': a imagem do slide muda pelo pedido ───────────────────────────────

/** O slide como fica depois do pedido (em memória), o resumo da IA de texto e a Imagem 2. */
export interface Candidato {
  unidade: UnidadeEditavel;
  resumo?: string;
  /** a foto de fora que o patch escolheu, já aberta (`fotoDaImagem2`); sem ela, sem Imagem 2 */
  anexo?: AnexoDaEdicao | null;
}

/**
 * A imagem de agora do slide, do bucket `renders`, pelo caminho do registro: só
 * caminho seguro e da pasta da própria peça. null = não abriu.
 */
async function imagemAtual(service: Service, pecaId: string, registro: unknown): Promise<Imagem | null> {
  const caminho = safeRelativePath((registro as Partial<SlideInteiro> | null)?.atual?.path);
  if (!caminho || !caminho.startsWith(`${pecaId}/`)) return null;
  try {
    const bytes = new Uint8Array(await (await baixarArquivo(service, 'renders', caminho)).arrayBuffer());
    const tipo = sniffImageType(bytes);
    return tipo ? { media_type: tipo, data: base64(bytes) } : null;
  } catch (err) {
    console.warn(`[edit-slide] edição do slide inteiro ${pecaId}: a imagem de agora não abriu:`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** O slide original do modelo (mesmo índice), pronto para a IA. */
async function originalDoModelo(service: Service, peca: PecaEditavel, index: number): Promise<Imagem | 'sem' | 'ilegivel'> {
  if (!peca.reference_model_id) return 'sem';
  const bytes = await baixarOriginal(service, (await caminhosDoModelo(service, peca.reference_model_id))[index]);
  if (!bytes) return 'sem';
  const tipo = tipoDaImagem(bytes);
  return tipo ? { media_type: tipo, data: base64(bytes) } : 'ilegivel';
}

/**
 * Caso 'imagem'. Guardas antes de gastar (o index.ts já conferiu peça, papel,
 * peça aprovada, encerrada, confirmação, cadeia andando e modelo capaz): a marca
 * do slide (409 se já há mudança em curso), o slide ainda com imagem que vale, a
 * imagem de agora que abre (base 'atual') ou o original (refazer). Depois, o
 * candidato (a IA de texto, em memória, com a foto de fora que o patch escolheu já
 * aberta: a que não abre volta 422 daqui, antes de gastar imagem; o refazer usa o
 * slide como está, sem Imagem 2) e a resposta na hora; a imagem nova sai em
 * segundo plano.
 */
export async function editarComoImagem(p: {
  service: Service;
  userId: string;
  pecaId: string;
  index: number;
  instrucao: string;
  refazer: boolean;
  modelo: ProviderConfig;
  /** o estado da peça que as guardas do index.ts conferiram (mudou depois da marca: 409) */
  status: string;
  lerPeca: () => Promise<PecaEditavel | null>;
  /** a IA de texto aplica o pedido na planta em memória e abre a foto que ele escolheu; só sem refazer */
  candidato: (peca: PecaEditavel) => Promise<Candidato | Response>;
}): Promise<Response> {
  const { service, userId, pecaId, index, modelo } = p;
  return await comMarcaDeEdicao(service, pecaId, userId, index, async (renovar) => {
    // relida depois da marca: a escrita da marca troca o updated_at
    const peca = await p.lerPeca();
    if (!peca) return { resposta: errorResponse(404, 'not_found', 'Peça não encontrada.') };
    const estado = estadoDoInteiro(peca.channel_type, peca.adapted_content, index);
    if (peca.status !== p.status || !estado.slide || !estado.imagemVale) return { resposta: errorResponse(409, 'busy', MSG_SLIDE_MUDOU) };
    const base: 'atual' | 'original' = p.refazer ? 'original' : 'atual';
    const atual = base === 'atual' ? await imagemAtual(service, pecaId, estado.registro) : null;
    if (base === 'atual' && !atual) return { resposta: errorResponse(409, 'invalid_state', MSG_IMAGEM_ATUAL_SUMIU) };
    const doModelo = await originalDoModelo(service, peca, index);
    // sem o original, o refazer não tem de onde partir; a edição segue com a cópia "não conferida"
    if (base === 'original' && typeof doModelo === 'string') {
      return { resposta: errorResponse(409, 'invalid_state', doModelo === 'sem' ? MSG_SEM_ORIGINAL : MSG_ORIGINAL_ILEGIVEL) };
    }
    const slideAntes = estado.slide as unknown as UnidadeEditavel;
    const candidato: Candidato | Response = p.refazer ? { unidade: slideAntes } : await p.candidato(peca);
    if (candidato instanceof Response) return { resposta: candidato };
    // número novo vira pendência como na edição de hoje; sem texto novo (refazer, pedido só
    // visual), as pendências do slide ficam como estão
    const unidades = unidadesDaPeca(peca.adapted_content, peca.channel_type);
    const novos = (candidato.unidade.text ?? '') === (slideAntes.text ?? '')
      ? null
      : numerosNovos(candidato.unidade.text ?? '', [JSON.stringify(peca.core_content), JSON.stringify(unidades)].join('\n'));
    const pedido: PedidoDaImagem = {
      service, userId, pecaId, index, modelo, base, renovar,
      candidato: candidato.unidade,
      atual,
      // só a foto de fora que o patch escolheu; a base 'original' (refazer) não leva Imagem 2
      anexo: base === 'atual' ? candidato.anexo ?? null : null,
      original: typeof doModelo === 'string' ? null : doModelo,
      pedido: p.instrucao,
      assinaturaAntes: assinaturaDoInteiro(estado.slide),
      pathAntes: (estado.registro as SlideInteiro).atual?.path ?? '',
      statusAntes: peca.status,
      novos,
    };
    console.info(`[edit-slide] edição do slide inteiro ${pecaId}/${index}: começou (base ${base}${pedido.anexo ? `, com anexo (${pedido.anexo.uso})` : ''}${typeof doModelo === 'string' ? ', sem o original' : ''})`);
    return { resposta: jsonResponse(respostaDoInteiro(modelo, candidato.resumo)), depois: () => gerarEdicao(pedido) };
  });
}

interface PedidoDaImagem {
  service: Service;
  userId: string;
  pecaId: string;
  index: number;
  modelo: ProviderConfig;
  base: 'atual' | 'original';
  /** renova a marca do slide (antes de cada imagem); lança MarcaPerdida se outra mudança o tomou */
  renovar: () => Promise<void>;
  /** o slide como fica (planta e textos) */
  candidato: UnidadeEditavel;
  atual: Imagem | null;
  /** a Imagem 2: a foto de fora que o patch escolheu (base 'atual') */
  anexo: AnexoDaEdicao | null;
  original: Imagem | null;
  pedido: string;
  /** o slide e a imagem de quando o pedido chegou: a gravação só entra se nada mudou */
  assinaturaAntes: string;
  pathAntes: string;
  statusAntes: string;
  /** os números novos do texto; null = o texto não mudou e as pendências do slide ficam */
  novos: string[] | null;
}

/** A imagem nova em segundo plano: gera, confere e grava (ou registra por que não entrou). Nunca lança. */
async function gerarEdicao(p: PedidoDaImagem): Promise<void> {
  const rotulo = `edição do slide inteiro ${p.pecaId}/${p.index}`;
  const falhar = (detalhe: string, gasto?: MedidaDaRodada, recusada?: string | null) =>
    registrarFalha(p.service, p.pecaId, p.index, detalhe, rotulo, gasto, recusada);
  try {
    const slide = p.candidato as unknown as TweetCardSlide;
    // peça que usa a marca: o logo dela já está na imagem e é permitido na conferência
    const marca = slide.reference?.usar_marca === true ? await logoDaMarca(p.service) : null;
    let rodada: Rodada | Response;
    try {
      rodada = await gerarConferindo({
        rotulo,
        userId: p.userId,
        modelo: p.modelo,
        size: TAMANHO_DO_SLIDE,
        textos: textosDoSlide(slide),
        assunto: assuntoDoBrief(slide.image_brief),
        // a imagem do original é bloco "foto" ou "imagem" (Lote 53: oito recortes "imagem" de produto)
        temFoto: temImagemDoOriginal(slide.reference?.plan),
        original: p.original,
        // o refazer (base 'original') gera do original com a foto desfocada; a edição usa a imagem de agora
        planta: slide.reference?.plan,
        ...(p.base === 'atual' && p.atual ? { edicao: { atual: p.atual, pedido: p.pedido, anexo: p.anexo } } : {}),
        marca,
        permitidos: marca ? await nomesDaMarca(p.service) : [],
        // a rodada com conferência passa dos 4 min da marca: renovada antes de cada imagem
        antesDeGerar: () => p.renovar(),
      });
    } catch (err) {
      if (err instanceof MarcaPerdida) return await falhar(DETALHE_DA_EDICAO.slide_mudou, gastoDoErro(err));
      if (err instanceof LlmError && err.code === 'image_refused') return await falhar(DETALHE_DA_RESERVA.recusa, gastoDoErro(err));
      console.warn(`[edit-slide] ${rotulo}: a geração falhou:`, err instanceof Error ? err.message : String(err));
      return await falhar(DETALHE_DA_EDICAO.falhou, gastoDoErro(err));
    }
    // a cota acabou antes da primeira imagem (503: o contador da cota fora do ar)
    if (rodada instanceof Response) return await falhar(rodada.status === 429 ? DETALHE_DA_COTA : DETALHE_DA_EDICAO.contador, SEM_GASTO);
    const { final, tentativas, imagemDaCopia, interrompida, medida: gasto } = rodada;
    const desfecho = desfechoDaRodada({
      formato: final.formato,
      copia: { copiou: final.conferencia.copiou, conferida: final.conferida, falha: final.falhaDaCopia },
      texto: final.texto,
      imagemDaCopia,
      deLeituraDivergente: final.deLeituraDivergente,
      interrompida,
    });
    const naoEntrou = detalheDoDesfecho(desfecho);
    if (naoEntrou) {
      console.info(`[edit-slide] ${rotulo}: não entrou depois de ${tentativas} imagem(ns): ${naoEntrou}`);
      // a última imagem reprovada fica guardada para conferir a conferência (Lote 54)
      return await falhar(naoEntrou, gasto, await guardarRecusada(p.service, p.pecaId, p.index, final.bytes, rotulo));
    }
    const { gerada, bytes, medida } = final;
    const mime = tipoDaImagem(bytes) ?? 'image/png';
    const path = `${p.pecaId}/inteiro-${p.index}-${Date.now()}.${EXTENSAO[mime] ?? 'png'}`;
    const { error } = await p.service.storage.from('renders').upload(path, bytes, { contentType: mime, upsert: false });
    if (error) {
      console.warn(`[edit-slide] ${rotulo}: upload falhou: ${error.message}`);
      return await falhar(DETALHE_DA_EDICAO.sem_guardar, gasto);
    }
    // com a caixa de cada texto na imagem e a arte 'pendente' (_shared/slide-arte.ts)
    const imagem = comLeituraDaImagem(imagemInteiraNova({
      path, slide, medida, gerada, tentativas, conferida: final.conferida,
      texto: final.texto.resultado === 'ok' ? 'ok' : 'nao_conferido', cena: final.texto.cena, rodada: gasto.rodada,
      origem: p.base,
    }), slide, final.texto.caixas);
    const gravou = await gravarEdicao(p, imagem);
    if (gravou !== 'ok') return await falhar(gravou, gasto);
    console.info(`[edit-slide] ${rotulo} → ${path} (${gerada.provider}/${gerada.model}, ${imagem.largura}x${imagem.altura}, base ${p.base}, ${tentativas} imagem(ns), cópia ${imagem.conferencia.copia}, texto ${imagem.conferencia.texto})`);
    // a arte sem os textos, com a marca do slide ainda posta (./arte-sem-texto.ts): com ela o slide abre em camadas
    await arteDepois({
      rotulo, service: p.service, userId: p.userId, modelo: p.modelo, pecaId: p.pecaId, index: p.index, slide, bytes,
      pathDaImagem: path, textos: imagem.textos, comLogoDaMarca: Boolean(marca), antesDeGerar: () => p.renovar(),
    });
  } catch (err) {
    console.error(`[edit-slide] ${rotulo}: falhou:`, err instanceof Error ? (err.stack ?? err.message) : String(err));
    await falhar(DETALHE_DA_EDICAO.falhou).catch(() => undefined);
  }
}

/**
 * O slide que entra com a imagem nova (revisão dos Lotes 60/61, R6): sem o ajuste à
 * mão (`ajustes.manual`). Ele foi feito sobre a imagem de antes: com a arte nova, as
 * caixas dos textos e os elementos são outros, e o texto deslocado cairia em outro
 * lugar. O slide de antes, com o ajuste, fica no Desfazer, que devolve os dois juntos.
 * Os outros ajustes do slide (alinhamento, manchete) ficam. Pura.
 */
export function slideDaImagemNova(candidato: UnidadeEditavel): UnidadeEditavel {
  const ajustes = (candidato as { ajustes?: { manual?: unknown } }).ajustes;
  if (!ajustes || typeof ajustes !== 'object' || !('manual' in ajustes)) return candidato;
  return comAjusteNoSlide(candidato as unknown as Record<string, unknown>, null) as unknown as UnidadeEditavel;
}

/**
 * Grava a mudança numa escrita só, com trava: o slide (o candidato), o Desfazer
 * (o slide de agora empilhado, sempre), a imagem nova e a pendência de número
 * novo. Só se a peça não mudou de estado e o slide é o mesmo de quando o pedido
 * chegou (assinatura e imagem atual). Devolve 'ok' ou o detalhe do porquê não.
 */
async function gravarEdicao(p: PedidoDaImagem, imagem: ReturnType<typeof imagemInteiraNova>): Promise<'ok' | string> {
  const k = String(p.index);
  const r = await gravarComTrava<'ok' | string>(p.service, p.pecaId, async (peca) => {
    if (peca.status !== p.statusAntes || ENCERRADAS.includes(peca.status) || await recusaPecaAprovada(p.service, p.userId, peca.status)) {
      return { parar: DETALHE_DA_EDICAO.peca_mudou };
    }
    const canal = peca.channel_type as ChannelType;
    const agora = unidadesDaPeca(peca.adapted_content, canal).find((u) => u.index === p.index);
    const mapa = mapaDe(peca.adapted_content.inteiros);
    const registro = mapa[k] as Partial<SlideInteiro> | undefined;
    if (!agora || assinaturaDoInteiro(agora as unknown as TweetCardSlide) !== p.assinaturaAntes || registro?.atual?.path !== p.pathAntes) {
      return { parar: DETALHE_DA_EDICAO.slide_mudou };
    }
    // o slide de agora vai para o Desfazer com o arquivo da imagem que ele mostra (R1):
    // o texto pode ter mudado à mão depois dela, e a assinatura não a acharia
    const empilhado = comImagemGuardada(agora, registro);
    mapa[k] = comImagemNova(mapa[k], imagem);
    const historico = (peca.adapted_content.edicoes ?? {}) as Historico;
    return {
      patch: {
        ...comUnidade(peca.adapted_content, canal, slideDaImagemNova(p.candidato)), edicoes: empilhar(historico, p.index, empilhado), inteiros: mapa,
      },
      ...(p.novos ? { core: { ...peca.core_content, verify_flags: pendenciasDoSlide(peca.core_content.verify_flags, p.index, p.novos) } } : {}),
      valor: 'ok',
    };
  });
  if ('erro' in r) {
    console.warn(`[edit-slide] edição do slide inteiro ${p.pecaId}/${p.index}: gravação falhou: ${r.erro}`);
    return DETALHE_DA_EDICAO.sem_guardar;
  }
  return r.valor;
}

/**
 * A mudança não entrou: o registro ganha `edicao_falhou` (com o que a rodada gastou
 * e o que saiu de cada imagem, quando houve rodada) e nada mais muda.
 */
/**
 * O registro com a falha da edição e, se houve, o caminho da última imagem reprovada
 * em `edicao_falhou.recusada_path` (Lote 54, pura). `comEdicaoFalha` (_shared) só guarda
 * os campos conhecidos; o caminho entra aqui para não mudar o arquivo que o mcp-server importa.
 */
export function comEdicaoFalhaERecusada(
  anterior: unknown, falha: { detalhe: string; em: string } & Partial<MedidaDaRodada>, recusada?: string | null,
): SlideInteiro {
  const registro = comEdicaoFalha(anterior, falha);
  return recusada && registro.edicao_falhou
    ? { ...registro, edicao_falhou: { ...registro.edicao_falhou, recusada_path: recusada } as SlideInteiro['edicao_falhou'] }
    : registro;
}

async function registrarFalha(
  service: Service, pecaId: string, index: number, detalhe: string, rotulo: string, gasto?: MedidaDaRodada,
  /** a última imagem reprovada da rodada, já guardada (`guardarRecusada`) */
  recusada?: string | null,
): Promise<void> {
  const k = String(index);
  const r = await gravarComTrava<boolean>(service, pecaId, (peca) => {
    const mapa = mapaDe(peca.adapted_content.inteiros);
    if (!temRegistroDeInteiro(mapa[k])) return { parar: false };
    mapa[k] = comEdicaoFalhaERecusada(mapa[k], { detalhe, em: new Date().toISOString(), ...(gasto ?? {}) }, recusada);
    return { patch: { inteiros: mapa }, valor: true };
  });
  if ('erro' in r) console.warn(`[edit-slide] ${rotulo}: a falha (${detalhe}) não gravou: ${r.erro}`);
  else console.info(`[edit-slide] ${rotulo}: a mudança não entrou (${detalhe})${r.gravou ? '' : '; sem registro para marcar'}`);
}

// ── 'recriar': o slide segue com o desenho de antes ───────────────────────────

/** O que o caminho de antes gravou no slide ('recriar'): a resposta dele e o que mudou. */
export interface AplicadoNaPlanta {
  resumo?: string;
  /** a resposta do caminho de antes (a de editarNaPlanta: gerar_foto, conferir, confere…) */
  resposta: Response;
  /** o que `soTextoMudou` lê */
  mudanca: MudancaNaPlanta;
}

/**
 * Caso 'recriar'. Com a marca do slide: o caminho de antes grava o patch. Só se a
 * mudança foi só de texto (`soTextoMudou`), em segundo plano, o slide é criado
 * como imagem a partir do ORIGINAL com os textos de agora (imagem nova ou
 * reserva); senão a resposta é a do caminho de antes, a marca sai e nenhuma
 * imagem é criada. O pedido de refazer não grava nada e cria do original.
 */
export async function recriarComoImagem(p: {
  service: Service;
  userId: string;
  pecaId: string;
  index: number;
  refazer: boolean;
  modelo: ProviderConfig;
  /** o estado da peça que as guardas do index.ts conferiram (mudou depois da marca: 409) */
  status: string;
  lerPeca: () => Promise<PecaEditavel | null>;
  /** o caminho de antes (grava o patch na planta); só sem refazer */
  aplicar: (peca: PecaEditavel) => Promise<AplicadoNaPlanta | Response>;
}): Promise<Response> {
  const { service, userId, pecaId, index, modelo } = p;
  return await comMarcaDeEdicao(service, pecaId, userId, index, async (renovar) => {
    let resumo: string | undefined;
    if (!p.refazer) {
      // relida depois da marca: a escrita da marca troca o updated_at
      const peca = await p.lerPeca();
      if (!peca) return { resposta: errorResponse(404, 'not_found', 'Peça não encontrada.') };
      if (peca.status !== p.status) return { resposta: errorResponse(409, 'busy', MSG_SLIDE_MUDOU) };
      const r = await p.aplicar(peca);
      if (r instanceof Response) return { resposta: r };
      // a imagem do original apagaria a foto ou o desenho que o pedido mudou: o slide fica
      // com o desenho, e a tela segue a resposta do caminho de antes (foto nova, conferência)
      if (!soTextoMudou(r.mudanca)) {
        console.info(`[edit-slide] slide_inteiro ${pecaId}/${index}: a edição mexeu na foto ou no desenho; o slide segue com o desenho, sem imagem nova`);
        return { resposta: r.resposta };
      }
      resumo = r.resumo;
    }
    console.info(`[edit-slide] slide_inteiro ${pecaId}/${index}: criação a partir do original depois da edição${p.refazer ? ' (refazer)' : ''}`);
    return {
      resposta: jsonResponse(respostaDoInteiro(modelo, resumo)),
      depois: () => criarUmSlideDoOriginal(service, userId, pecaId, index, modelo, () => renovar()),
    };
  });
}
