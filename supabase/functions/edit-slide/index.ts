// edit-slide: muda uma unidade da peça por prompt, sem refazer as outras.
//
// POST { piece_id, index, instruction, anexo?: { base64 }, slide_png?, imagens?, confirmar? }
//      → 200 { gerar_foto, conferir, provider, model, resumo?, aviso?, viu? }
//        Quem escreve é a IA de Texto de Ajustes › IA (role 'generator', padrão Gemini
//        incluso), na hora. É o caminho da tela, para qualquer usuário com papel.
//        O pedido muda o slide inteiro (decisão de 12/11/2026, _shared/slide-design.ts):
//        - slide de modelo de referência (`slide.reference`): a IA devolve um patch na
//          planta (texto, caixa, letra, cor, fonte, camada, blocos e grafismos novos,
//          ícone desenhado em vetor, foto), conferido antes de gravar;
//        - layout editorial: texto, foto, gráfico, alinhamento e tamanho da manchete e
//          uma camada de ícones, setas e linhas nas margens.
//        A foto pode ser nova (gerar_foto: a tela chama generate-image), uma das fotos
//        da identidade visual da marca ou a anexada (`anexo`, PNG/JPEG/WebP até 4 MB),
//        copiadas aqui para o bucket `renders`. `resumo` diz o que mudou; `aviso` vem
//        quando parte do pedido ficou de fora (o resto foi aplicado).
//        A IA ENXERGA (13/11/2026, opcional; sem os campos o pedido é o de antes):
//        - `slide_png`: o slide como está na tela (base64, data URI ou { base64 };
//          PNG ou JPEG, até 1,5 MB e 1568 px no lado maior);
//        - `imagens`: até 3 imagens do pedido (cada uma base64, data URI ou
//          { base64 }; PNG/JPEG/WebP, até 1,5 MB e 1568 px), no lugar do `anexo`.
//        Com eles a IA de texto recebe o slide, o slide original do modelo de
//        referência (quando a peça veio de um) e as imagens do pedido, cada uma com
//        o rótulo dela, e ganha a foto "a_partir_de": foto nova criada a partir da
//        foto atual do slide ou de uma imagem do pedido. O slide guarda o brief da
//        mudança e a foto de base (`image_base_path`); a tela chama generate-image
//        como em qualquer `gerar_foto`. Modelo de imagem que não parte de foto: a
//        foto fica como está e `aviso` diz qual modelo usar (ou 422 fora_do_alcance
//        se o pedido era só isso). `viu` diz o que a IA recebeu. `confere: true` na
//        resposta diz que esta função tem a ação `conferir`: a tela só a chama com
//        ele (função antiga + tela nova aplicaria o pedido duas vezes).
//        `confere_foto: true` (14/11/2026) vem quando o pedido criou uma foto
//        "a_partir_de": diz que esta função tem a ação `conferir_foto` e que a tela
//        deve conferir a foto nova quando ela terminar.
//   400 invalid_input / 413 too_large: imagem que não abre ou passa dos limites.
//   400 invalid_config: a IA de texto escolhida não lê imagem.
//   SLIDE QUE É IMAGEM (16/11/2026, "um botão só", ./inteiro-edicao.ts): slide de carrossel de
//   modelo com registro em adapted_content.inteiros[index]. O mesmo pedido, outra rota:
//        - IA de imagem de Ajustes › IA que não cria e o slide é uma imagem que vale: 400
//          invalid_config (sem a imagem que vale, o caminho de cima);
//        - pedido de refazer (`refazerDoPedido`): a frase de refazer SEM foto anexada (com foto,
//          é edição normal); não chama a IA de texto;
//        - com imagem que vale: o patch é aplicado só em memória e a imagem nova sai em segundo
//          plano, da imagem ATUAL com o pedido (ou do ORIGINAL, no refazer); a Imagem 2 é só a
//          foto de fora que o patch escolheu (anexada ou da marca; foto que não abre: 422
//          foto_indisponivel antes de gastar imagem); só entra se passar nas conferências,
//          senão inteiros[index].edicao_falhou e o slide fica como estava;
//        - sem imagem que vale: o caminho de cima grava o patch (o refazer não grava). Só se a
//          mudança foi só de texto, o slide é criado como imagem a partir do ORIGINAL em segundo
//          plano (imagem ou reserva); se mexeu na foto ou no desenho, a resposta é a do caminho
//          de cima (gerar_foto, conferir, confere…) e nenhuma imagem é criada.
//        → 200 { inteiro_gerando: true, gerar_foto: false, conferir: [], provider, model, resumo? }
//          (provider/model = a IA de Imagem) quando a imagem sai. O slide fica marcado em
//          inteiro_avulsos[index] enquanto ela sai.
// POST { piece_id, index, instruction, pedir_ao_claude: true, confirmar? }
//      → 200 { status: 'pedido', acordou: false }: o pedido fica na peça e o Claude
//        da assinatura atende pelo conector (slide_pedidos/slide_entregar). A tela não
//        usa mais este caminho (12/11/2026); ele fica para o conector e pedidos antigos.
// POST { piece_id, index, action: 'conferir', instruction, antes_png, depois_png, foto_pendente?, confirmar? }
//      → 200 { atendido, corrigiu, falta, resumo?, conferir?, provider, model }
//        Conferência antes/depois (13/11/2026): depois de aplicar o pedido, a tela manda
//        o slide de antes e o de depois (mesmos limites do `slide_png`). A IA de texto
//        olha os dois (e o slide original do modelo, se houver) e diz se o pedido foi
//        atendido. Se não foi e há correção válida, o servidor aplica UMA correção, sem
//        criar nível novo no Desfazer (ele volta ao slide de antes do pedido) e sem mexer
//        na foto. `falta` é a frase para a pessoa ("" se atendido). `foto_pendente`: a
//        foto nova ainda está sendo criada e não entra na conferência. Só vale logo
//        depois de uma edição deste slide (histórico com nível e peça mudada há até
//        10 min; senão 409 invalid_state). Conta em cota própria (`conferir-slide`),
//        não na da edição. A tela trata qualquer erro daqui
//        como "sem conferência": o resultado aplicado fica.
// POST { piece_id, index, action: 'conferir_foto', instruction, depois_png, confirmar? }
//      → 200 { atendido, falta, sem_conferencia?, provider?, model? }
//        Conferência da foto nova (14/11/2026): a foto "a_partir_de" terminou e a tela
//        manda o slide com ela (`depois_png`, mesmos limites do `slide_png`). A IA de
//        texto vê o slide e, quando dá para abrir, a foto de referência usada para
//        criar a nova (`image_base_path`: a foto que o slide tinha ou uma imagem do
//        pedido), e responde só se o que a pessoa pediu SOBRE A FOTO foi atendido.
//        `falta` é a frase para a pessoa ("" se atendido). NÃO altera a peça.
//        Mesmas guardas e a mesma cota (`conferir-slide`) da ação `conferir`. Slide
//        sem `image_path` ou sem `image_base_path` (não houve foto a partir de outra),
//        IA que falha ou resposta que não dá para ler: 200 com `sem_conferencia: true`
//        (atendido: true, falta: ""), e a tela fica sem conferência da foto. Não
//        atendido: a tela pede a foto mais uma vez a generate-image com `reforco: true`.
// POST { piece_id, index, action: 'cancelar_pedido' }  → 200 { ok: true }
// POST { piece_id, index, action: 'desfazer' }         → 200 { ok: true }
//   No slide que é imagem, a imagem do slide restaurado volta na mesma escrita (`comDesfazer`).
//   409 needs_confirm: peça fora de revisão; a tela confirma e reenvia.
//   403 forbidden: peça aprovada ou publicada com quem não é admin; pedir_ao_claude
//       com quem não é admin; conta sem papel na instância.
//   409 busy: fotos gerando, desenho em camadas, a peça inteira sendo criada como imagem,
//       este slide recebendo uma mudança em segundo plano (edição e desfazer), ou a peça
//       mudou no meio do caminho.
//   422 invalid_edit: o pedido não cabe nas regras; a mensagem diz o porquê.
//   422 fora_do_alcance: nada do pedido cabe no slide (ex.: mover bloco no layout
//       editorial); a mensagem diz o que dá para fazer.
//   422 foto_indisponivel: a foto da marca ou a anexada não pôde ser usada.
//
// LEGENDA (decisão do Samuel, 12/11/2026: um campo por coisa na página da peça):
// POST { piece_id, legenda: { texto }, confirmar? }
//      → 200 { legenda }: grava a legenda escrita pela pessoa (só palavra e chamada
//        que a marca proíbe barram, 422 invalid_edit com o trecho).
// POST { piece_id, legenda: { instrucao? }, confirmar? }
//      → 200 { legenda, resumo?, conferir, provider, model }: a IA de Texto reescreve
//        a legenda seguindo a instrução (opcional), no limite do canal
//        (o limite da rede, 2200) e nas regras do app;
//        uma nova tentativa com o motivo. Número novo vira pendência "Legenda: confira".
//        Pedido de legenda mais curta (ou "até N caracteres"): o tamanho é conferido
//        aqui; se a nova tentativa também não cumprir, 422 invalid_edit e a legenda não muda
//        (passou por pouco do N citado: corta no fim de frase, se levar até 15% do texto).
// POST { piece_id, legenda: { desfazer: true }, confirmar? } → 200 { legenda }
//   A legenda anterior fica em adapted_content.edicoes_legenda (até 5).
//   Mesmas regras de papel, status e confirmação da edição do slide.
//
// A foto nova sai por generate-image (scope 'slides'), chamada pela tela depois daqui,
// com o brief que esta função grava no slide.

import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import {
  aplicarDesenhoNaPlanta, camadasGerando, comFotoDeBase, comUnidade, desempilhar, entregarDesenhoNaPlanta, entregarEdicao, formatoDoCanal,
  fotosGerando, INSTRUCAO_MAX, mudouODesenho, semDesenhoGuardado, lerConferencia, pecaSegueMarca, pedidoDaPeca, plantaDa, prefixoDaPendencia,
  receitaDaConferencia, receitaDaEdicao, regrasDaEntrega, receitaDaEdicaoComDesenho, receitaDoDesenho, ROTULO_DO_ANTES, ROTULO_DO_DEPOIS,
  teseDaPeca, unidadesDaPeca, vozDaMarca,
  type EdicaoDoModelo, type FotoDeFora, type Historico, type PecaEditavel, type PedidoDeSlide, type UnidadeEditavel,
} from '../_shared/editar-slide.ts';
import { gateIssues, RULES } from '../_shared/editorial-carousel.ts';
import {
  alvoDeTamanho, comLegenda, conteudoDaPeca, cortarNoLimite, cortarNoTamanhoPedido, desempilharLegenda, empilharLegenda, LEGENDA_INSTRUCAO_MAX, limiteDaLegenda,
  limparLegenda, mensagemDoProblema, numerosNovosNaLegenda, pendenciasDaLegenda, pilhaDaLegenda, problemasDaLegenda,
  problemaDeTamanho, proibidasDaMarca, receitaDaLegenda, type RespostaDaLegenda,
} from '../_shared/editar-legenda.ts';
import type { PatchDaPlanta } from '../_shared/slide-design.ts';
import { baixarArquivo } from '../_shared/arquivos.ts';
import {
  caminhoDaBase, IMAGEM_PARA_IA_MAX_BYTES, ladoGrandeDemais, lerConferenciaDaFoto, msgSemReferencia, partesDaVisao,
  receitaDaConferenciaDaFoto, ROTULO_DA_FOTO_DE_BASE, ROTULO_DA_FOTO_NOVA, ROTULO_DO_ORIGINAL,
  type ImagemParaIa, type ParteDeVisao, type Visao,
} from '../_shared/foto-base.ts';
import { imageSize, webpSize } from '../_shared/reference-images.ts';
import { MODEL_FOLDER, type PlanSlide } from '../_shared/reference-plan.ts';
import { safeRelativePath, slotExtension, sniffImageType, SLOT_UPLOAD_MAX_BYTES, type SlotImageType } from '../_shared/reference-slot.ts';
import { chat, imagemAceitaReferencia, LlmError, resolveProvider } from '../_shared/llm.ts';
import { ehRecusa, lerImagemDaFotoNova, lerImagensDaConferencia, lerImagensDoPedido, type Imagem } from './imagens.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import { atenderCamadas, iniciarCamadas } from './camadas.ts';
import { ajusteDeImagemOuGrafismo } from '../_shared/slide-camadas.ts';
import { atenderRetomarFotos } from './retomar-fotos.ts';
import { atenderArteDoSlide, atenderSlideInteiro } from './slide-inteiro.ts';
import {
  editarComoImagem, estadoDoInteiro, fotoDaImagem2, MSG_MODELO_NAO_MUDA_IMAGEM, mudancaDaEntrega, recriarComoImagem, refazerDoPedido, rotaDaEdicao,
  type Candidato, type FotoDaImagem2,
} from './inteiro-edicao.ts';
import type { AnexoDaEdicao } from './slide-inteiro.ts';
import { avulsoEmCurso, inteiroRodando } from '../_shared/slide-inteiro-job.ts';
import { assinaturaDoInteiro, comDesfazer, inteiroValeParaOSlide } from '../_shared/slide-inteiro.ts';
import { arteValeParaOSlide, comDesfazerNaImagem, semImagemGuardada } from '../_shared/slide-arte.ts';
import { slideInteiroCapaz } from '../_shared/slide-inteiro-capaz.ts';
import type { TweetCardSlide } from '../_shared/types.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { claudeEditando, patchDaVersaoDaPessoa, patchParaUsar } from '../_shared/versoes-da-peca.ts';
import { confirmarDados } from '../_shared/verificar-na-peca.ts';
import { oQueDoAjuste, SLIDES_POR_ENVIO_MAX } from '../_shared/ajuste-manual.ts';
import { aplicarAjusteNaPeca } from '../_shared/aplicar-ajuste.ts';
import { ehAdmin, MSG_SEM_PAPEL, recusaPecaAprovada, temPapel } from '../_shared/papel.ts';

type Service = ReturnType<typeof createServiceClient>;
type Peca = PecaEditavel;

const ENCERRADAS = ['rejected', 'archived'];

const COLUNAS_DA_PECA = 'id, status, channel_type, adapted_content, core_content, updated_at, job_id, reference_model_id';

/** A peça como a edição lê (relida pelo slide que é imagem depois de marcar o slide). */
async function lerPecaEditavel(service: Service, id: string): Promise<Peca | null> {
  const { data } = await service.from('content_pieces').select(COLUNAS_DA_PECA).eq('id', id).maybeSingle();
  return data as Peca | null;
}

/** updated_at no filtro: duas abas editando não sobrescrevem uma à outra. */
async function salvar(service: Service, peca: Peca, campos: Record<string, unknown>): Promise<Response | null> {
  const { data, error } = await service.from('content_pieces').update(campos)
    .eq('id', peca.id).eq('updated_at', peca.updated_at).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) return errorResponse(409, 'busy', 'A peça mudou agora há pouco. Tente de novo.');
  return null;
}

async function desfazer(service: Service, peca: Peca, index: number): Promise<Response> {
  const historico = (peca.adapted_content.edicoes ?? {}) as Historico;
  const { historico: resto, anterior: guardado } = desempilhar(historico, index);
  if (!guardado) return errorResponse(409, 'invalid_state', 'Não há edição para desfazer neste slide.');
  // o desenho em camadas daquele momento volta junto (o ajuste à mão do slide só vale nele),
  // e o arquivo da imagem que o slide mostrava (R1; pilha de antes não tem)
  const { unidade: semDesenho, desenho } = semDesenhoGuardado(guardado);
  const { unidade: anterior, caminho: imagemAntes } = semImagemGuardada(semDesenho);
  const pendencia = prefixoDaPendencia(index);
  const adapted: Record<string, unknown> = { ...comUnidade(peca.adapted_content, peca.channel_type, anterior), edicoes: resto };
  if (desenho) {
    // `restaurado_em`: o redesenho que estava rodando vê que o desenho foi trocado e não grava por cima
    const devolvido = { ...(desenho as Record<string, unknown>), restaurado_em: new Date().toISOString() };
    adapted.camadas = { ...((peca.adapted_content.camadas as Record<string, unknown> | undefined) ?? {}), [String(index)]: devolvido };
    // pedido de redesenho deste slide que ficou na fila não vale mais: o desenho voltou
    const fila = peca.adapted_content.camadas_pendentes as Record<string, string> | undefined;
    if (fila && String(index) in fila) {
      const { [String(index)]: _fora, ...resto } = fila;
      adapted.camadas_pendentes = resto;
    }
  }
  // slide com registro do slide inteiro: a imagem do slide restaurado volta, na mesma
  // escrita, sem gerar nem gastar (`comDesfazer`; sem ela nas anteriores, nada muda)
  const { temRegistro, registro } = estadoDoInteiro(peca.channel_type, peca.adapted_content, index);
  let imagemVale = false;
  if (temRegistro) {
    const restaurado = anterior as unknown as TweetCardSlide;
    // pelo arquivo guardado na pilha; sem ele, pela assinatura do slide restaurado
    const promovido = imagemAntes ? comDesfazerNaImagem(registro, imagemAntes) : comDesfazer(registro, assinaturaDoInteiro(restaurado));
    if (promovido) adapted.inteiros = { ...(peca.adapted_content.inteiros as Record<string, unknown>), [String(index)]: promovido };
    imagemVale = inteiroValeParaOSlide(promovido ?? registro, restaurado) || arteValeParaOSlide(promovido ?? registro, restaurado);
  }
  const barrou = await salvar(service, peca, {
    adapted_content: adapted,
    core_content: {
      ...peca.core_content,
      verify_flags: (peca.core_content.verify_flags ?? []).filter((f) => !f.startsWith(pendencia)),
    },
  });
  const atual = (peca.adapted_content as { slides?: { index: number }[] }).slides?.find((s) => s.index === index);
  // o slide voltou a um desenho diferente: o desenho em camadas é refeito do original (não
  // quando ele voltou a ser a imagem de antes)
  if (!barrou && !imagemVale && !desenho && mudouODesenho(peca.adapted_content, index, atual, anterior)) {
    await refazerCamadas(service, peca.id, index);
  }
  return barrou ?? jsonResponse({ ok: true });
}

/**
 * Pede de novo o desenho em camadas de um slide (./camadas.ts, no mesmo processo). Com `pedido`, a
 * IA ajusta o desenho atual à mudança da pessoa. Falha não derruba a edição: o
 * slide fica desenhado pela planta até o desenho novo chegar.
 */
async function refazerCamadas(
  service: Service, pecaId: string, index: number, pedido?: string, desenhoNaTela?: string, desenhoDe?: string,
): Promise<{ iniciado: boolean; daTela: boolean }> {
  try {
    const r = await iniciarCamadas(service as never, pecaId, { indices: [index], pedido, desenhoNaTela, desenhoDe });
    if (r.status >= 400) console.warn('[edit-slide] desenho em camadas não foi pedido:', r.status);
    // 202 = começou ou entrou na fila; a tela só espera o desenho novo quando ele vem mesmo
    const corpo = r.status === 202 ? ((await r.json().catch(() => ({}))) as { da_tela?: boolean }) : {};
    return { iniciado: r.status === 202, daTela: corpo.da_tela === true };
  } catch (err) {
    console.warn('[edit-slide] desenho em camadas não foi pedido:', err instanceof Error ? err.message : err);
    return { iniciado: false, daTela: false };
  }
}

async function cancelarPedido(service: Service, peca: Peca): Promise<Response> {
  const adapted = { ...peca.adapted_content };
  delete adapted.pedido_claude;
  const barrou = await salvar(service, peca, { adapted_content: adapted });
  return barrou ?? jsonResponse({ ok: true });
}

/** Slide de peça feita de um modelo de referência: o texto vive nos blocos da planta. */
function temPlanta(peca: Peca, index: number): boolean {
  const slides = (peca.adapted_content as { slides?: { index: number; reference?: unknown }[] } | null)?.slides;
  return Array.isArray(slides) && Boolean(slides.find((slide) => slide.index === index)?.reference);
}

const SEM_EDICAO_NA_PLANTA =
  'Esta peça foi feita com um modelo de referência: o slide muda direto aqui na tela, em “O que mudar neste slide”.';

/** Grava o pedido na peça; o Claude da pessoa lê e entrega pelo conector. */
async function pedirAoClaude(service: Service, peca: Peca, index: number, instrucao: string): Promise<Response> {
  if (temPlanta(peca, index)) return errorResponse(422, 'unsupported', SEM_EDICAO_NA_PLANTA);
  if (!receitaDaEdicao(peca.channel_type, peca.adapted_content, index, instrucao, teseDaPeca(peca))) {
    return errorResponse(404, 'not_found', 'Este slide não existe mais.');
  }
  const aberto = pedidoDaPeca(peca.adapted_content);
  if (aberto && !aberto.erro && aberto.index !== index) {
    return errorResponse(409, 'busy', `Já há um pedido aberto no slide ${aberto.index + 1}. Espere ele terminar ou cancele.`);
  }
  const pedido: PedidoDeSlide = { index, instrucao, pedido_em: new Date().toISOString() };
  const barrou = await salvar(service, peca, { adapted_content: { ...peca.adapted_content, pedido_claude: pedido } });
  if (barrou) return barrou;
  return jsonResponse({ status: 'pedido', acordou: false });
}

// ── Fotos de fora: da identidade visual da marca ou anexada ao pedido ────────

const RENDERS = 'renders';
const BRAND_BUCKET = 'brand-assets';
/** Foto da marca pode ser maior que a anexada pela tela, mas tem teto. */
const FOTO_DA_MARCA_MAX_BYTES = 8 * 1024 * 1024;

interface Anexo {
  bytes: Uint8Array;
  tipo: SlotImageType;
}

/** A foto anexada pela tela: até 4 MB, tipo conferido pelos bytes. null = sem anexo. */
function lerAnexo(raw: unknown): Anexo | null | Response {
  if (raw === undefined || raw === null) return null;
  const data = (raw as { base64?: unknown }).base64;
  if (typeof data !== 'string' || !data) return errorResponse(400, 'invalid_input', 'Anexe uma foto PNG, JPEG ou WebP.');
  if (data.length > SLOT_UPLOAD_MAX_BYTES * 1.4) return errorResponse(413, 'too_large', 'Foto grande demais. Anexe uma de até 4 MB.');
  let bytes: Uint8Array;
  try {
    bytes = Uint8Array.from(atob(data.replace(/^data:[^,]+,/, '').replace(/\s+/g, '')), (c) => c.charCodeAt(0));
  } catch {
    return errorResponse(400, 'invalid_input', 'Não deu para abrir essa foto. Anexe um PNG, JPEG ou WebP.');
  }
  if (bytes.byteLength > SLOT_UPLOAD_MAX_BYTES) return errorResponse(413, 'too_large', 'Foto grande demais. Anexe uma de até 4 MB.');
  const tipo = sniffImageType(bytes);
  if (!tipo) return errorResponse(400, 'invalid_input', 'Esse arquivo não é uma foto PNG, JPEG ou WebP. Anexe outro.');
  return { bytes, tipo };
}

/** As fotos da identidade visual da marca: não são mais lidas (F2, app neutro). */
function fotosDaMarca(_service: Service): Promise<string[]> {
  return Promise.resolve([]);
}

/** Copia a foto escolhida para a pasta da peça em `renders` e devolve o caminho. */
function trazerFotoDeFora(service: Service, peca: Peca, index: number, marca: string[], fotos: Anexo[]): FotoDeFora {
  return async (origem, numero) => {
    // a imagem do pedido pelo número dela (pedido antigo, com um anexo só: a 1)
    let arquivo: Anexo | null = fotos[Math.max(1, numero) - 1] ?? null;
    if (origem === 'marca') {
      const caminho = marca[numero - 1];
      if (!caminho) throw new Error('Essa foto da marca não existe mais. Confira em Marca › Identidade visual.');
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await (await baixarArquivo(service, BRAND_BUCKET, caminho)).arrayBuffer());
      } catch {
        throw new Error('Essa foto da marca não foi encontrada. Confira em Marca › Identidade visual ou anexe a foto.');
      }
      const tipo = bytes.byteLength <= FOTO_DA_MARCA_MAX_BYTES ? sniffImageType(bytes) : null;
      if (!tipo) throw new Error('Essa foto da marca não abre aqui. Use uma em PNG, JPEG ou WebP de até 8 MB.');
      arquivo = { bytes, tipo };
    }
    if (!arquivo) throw new Error('Anexe a foto antes de pedir para usá-la.');
    const caminho = `${peca.id}/slide-${index}-${Date.now()}.${slotExtension(arquivo.tipo)}`;
    const { error } = await service.storage.from(RENDERS).upload(caminho, arquivo.bytes, { contentType: arquivo.tipo, upsert: false });
    if (error) throw new Error('Não deu para guardar a foto. Tente de novo.');
    return caminho;
  };
}

interface Contexto {
  marca: string[];
  /** as imagens do pedido, na ordem (pedido antigo: o anexo, se veio) */
  fotos: Anexo[];
  /** o que a tela mandou para a IA ver; null = pedido de antes, sem imagens para a IA */
  visao: { slide: Imagem | null; imagens: Imagem[] } | null;
  /** slide de modelo: o desenho da prévia com o ajuste à mão dentro (camadas.ts confere) */
  desenhoNaTela?: string;
  /** de qual desenho guardado a prévia saiu (`gerado_em|restaurado_em`) */
  desenhoDe?: string;
}

/** O modelo de imagem escolhido cria a partir de foto? Só importa quando a IA pode pedir isso. */
async function semReferencia(ctx: Contexto): Promise<string | false> {
  if (!ctx.visao) return false;
  const cfg = await resolveProvider('image');
  // a frase já sai certa para o modelo que está escolhido
  return imagemAceitaReferencia(cfg) ? false : msgSemReferencia(cfg);
}

const paraIa = (imagem: Imagem | null): ImagemParaIa | null => (imagem ? { media_type: imagem.tipo, data: imagem.b64 } : null);

/** As imagens e os rótulos que seguem com o pedido à IA de texto, e o que a receita diz delas. */
function visaoDoPedido(ctx: Contexto, original: ImagemParaIa | null): { visao?: Visao; images?: ReturnType<typeof partesDaVisao> } {
  if (!ctx.visao) return {};
  const images = partesDaVisao({ slide: paraIa(ctx.visao.slide), original, imagens: ctx.visao.imagens.map((i) => paraIa(i)!) });
  return {
    visao: { slide: Boolean(ctx.visao.slide), original: Boolean(original), imagens: ctx.visao.imagens.length },
    ...(images.length ? { images } : {}),
  };
}

function base64De(bytes: Uint8Array): string {
  let texto = '';
  for (let i = 0; i < bytes.length; i += 0x8000) texto += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(texto);
}

/**
 * O slide ORIGINAL do modelo de referência (a imagem guardada do post), para a
 * IA ver o layout de onde o slide saiu. O slide da peça e o do modelo têm o mesmo
 * índice (buildReferenceSlides); se o modelo foi relido e o papel do slide não
 * bate mais, ou a imagem não existe, a IA segue sem ela. Nunca derruba a edição.
 */
async function slideOriginal(service: Service, peca: Peca, index: number, plano: PlanSlide | undefined): Promise<ImagemParaIa | null> {
  try {
    const id = peca.reference_model_id ?? (peca.adapted_content.reference_model as { id?: string } | undefined)?.id;
    if (!id || !plano) return null;
    const { data } = await service.from('reference_models').select('status, slide_paths, visual_model').eq('id', id).maybeSingle();
    const modelo = data as { status?: string; slide_paths?: string[]; visual_model?: { slides?: PlanSlide[] } | null } | null;
    const caminho = safeRelativePath(modelo?.slide_paths?.[index]);
    if (!modelo || modelo.status !== 'ready' || !caminho || !caminho.startsWith(`${MODEL_FOLDER}/${id}/`)) return null;
    if (modelo.visual_model?.slides?.[index]?.papel !== plano.papel) return null;
    const bytes = new Uint8Array(await (await baixarArquivo(service, RENDERS, caminho)).arrayBuffer());
    const tipo = sniffImageType(bytes);
    // guardado em JPEG de até 1080 px; fora disso não segue
    if (tipo !== 'image/jpeg' && tipo !== 'image/png') return null;
    if (bytes.byteLength > IMAGEM_PARA_IA_MAX_BYTES || ladoGrandeDemais(imageSize(bytes))) return null;
    return { media_type: tipo, data: base64De(bytes) };
  } catch (err) {
    console.info('[edit-slide] slide original do modelo não seguiu:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

const statusDaEntrega = (code: string) => (code === 'not_found' ? 404 : code === 'busy' ? 409 : 422);

/** As opções da entrega do patch na planta (a mesma para gravar e para aplicar em memória). */
interface OpcoesDoDesenho {
  seguirMarca: boolean;
  fotosDaMarca: number;
  anexo: boolean;
  imagens: number;
  semReferencia: string | false;
  fotoDeFora: FotoDeFora;
  tolerante?: boolean;
}

/** O pedido à IA de texto para um slide de modelo de referência: a receita, a chamada e as opções da entrega. */
async function pedidoDoDesenho(service: Service, peca: Peca, index: number, instrucao: string, ctx: Contexto) {
  const unidades = unidadesDaPeca(peca.adapted_content, peca.channel_type);
  const unidade = unidades.find((u) => u.index === index);
  if (!unidade) return errorResponse(404, 'not_found', 'Este slide não existe mais.');
  // a peça foi criada com ou sem a voz da marca: a edição segue a mesma escolha
  const seguirMarca = await pecaSegueMarca(service, peca);
  // com as imagens da tela, a IA vê também o slide original do modelo
  const original = ctx.visao ? await slideOriginal(service, peca, index, plantaDa(unidade) ?? undefined) : null;
  const { visao, images } = visaoDoPedido(ctx, original);
  const receita = receitaDoDesenho({
    unidade,
    vizinhas: unidades.filter((u) => u.index !== index),
    instrucao,
    tese: teseDaPeca(peca),
    voz: seguirMarca ? await vozDaMarca(service) : '',
    fotosDaMarca: ctx.marca,
    anexo: ctx.fotos.length > 0,
    ...(visao ? { visao } : {}),
  });
  if (!receita) return errorResponse(404, 'not_found', 'Este slide não existe mais.');
  const pedir = (correcao?: string) => chat({
    role_hint: 'generator',
    messages: [
      { role: 'system', content: receita.instrucoes },
      { role: 'user', content: correcao ? `${receita.pedido}\n\nA RESPOSTA ANTERIOR FOI RECUSADA:\n${correcao}\nResponda de novo, corrigindo isso.` : receita.pedido },
    ],
    schema: receita.schema,
    ...(images ? { images } : {}),
  });
  const opcoes: OpcoesDoDesenho = {
    seguirMarca, fotosDaMarca: ctx.marca.length, anexo: ctx.fotos.length > 0, imagens: ctx.fotos.length,
    semReferencia: await semReferencia(ctx),
    fotoDeFora: trazerFotoDeFora(service, peca, index, ctx.marca, ctx.fotos),
  };
  return { unidade, pedir, opcoes, visao };
}

/**
 * Slide de modelo de referência: a IA devolve um patch na planta (slide-design.ts).
 * Patch que quebra o desenho ou o limite de letras: uma nova tentativa com o
 * motivo; na segunda, o texto que passa até 30% do limite é cortado. Grava
 * (entregarDesenhoNaPlanta) e refaz o desenho em camadas quando a mudança mexeu nele.
 * `mudanca` diz o que entrou (foto, foto de fora, planta), para a rota 'recriar' do
 * slide que é imagem decidir se a imagem pode sair do original (`soTextoMudou`): a
 * aplicação do patch é pura, e repeti-la com o patch e as opções que entraram dá o
 * mesmo resultado que foi gravado.
 */
async function desenharNaPlanta(service: Service, peca: Peca, index: number, instrucao: string, ctx: Contexto) {
  const feito = await pedidoDoDesenho(service, peca, index, instrucao, ctx);
  if (feito instanceof Response) return feito;
  const { unidade, pedir, opcoes, visao } = feito;
  let resposta = await pedir();
  let patch = resposta.parsed as PatchDaPlanta | undefined;
  if (!patch) return errorResponse(502, 'provider_error', 'A IA não devolveu a edição. Tente de novo.');
  // o patch e as opções da entrega que vale (a da nova tentativa é tolerante)
  let usado: PatchDaPlanta = patch;
  let usadas: OpcoesDoDesenho = opcoes;
  let entrega = await entregarDesenhoNaPlanta(service, peca, index, patch, usadas);
  if (!entrega.ok && entrega.code === 'invalid_edit') {
    console.info('[edit-slide] patch recusado, nova tentativa:', entrega.message);
    resposta = await pedir(entrega.message);
    patch = resposta.parsed as PatchDaPlanta | undefined;
    if (patch) {
      usado = patch;
      usadas = { ...opcoes, tolerante: true };
      entrega = await entregarDesenhoNaPlanta(service, peca, index, usado, usadas);
    }
  }
  if (!entrega.ok) return errorResponse(statusDaEntrega(entrega.code), entrega.code, entrega.message);
  const pedido = entrega.refazer_camadas
    ? await refazerCamadas(service, peca.id, index, instrucao, ctx.desenhoNaTela, ctx.desenhoDe)
    : { iniciado: false, daTela: false };
  const redesenho = pedido.iniciado;
  // o slide tinha ajuste à mão de imagem ou grafismo e o redesenho não partiu da prévia:
  // esse ajuste sai, e a tela diz isso (o Desfazer volta tudo)
  const ajustePerdido = redesenho && !pedido.daTela &&
    ajusteDeImagemOuGrafismo((unidade as { ajustes?: { manual?: unknown } }).ajustes?.manual);
  const mudanca = mudancaDaEntrega(unidade, aplicarDesenhoNaPlanta(unidade, usado, usadas), entrega);
  return { entrega, provider: resposta.provider, model: resposta.model, visao, mudanca, redesenho, ajustePerdido };
}

type Desenhado = Exclude<Awaited<ReturnType<typeof desenharNaPlanta>>, Response>;

/** A resposta do caminho de antes para o slide de modelo (a tela pede a foto nova e a conferência por ela). */
function respostaDaPlanta(r: Desenhado): Response {
  const { entrega, visao } = r;
  return jsonResponse({
    gerar_foto: entrega.gerar_foto, conferir: entrega.conferir, provider: r.provider, model: r.model,
    ...(r.redesenho ? { redesenho: true } : {}),
    ...(r.ajustePerdido ? { ajuste_perdido: true } : {}),
    ...(entrega.resumo ? { resumo: entrega.resumo } : {}),
    ...(entrega.aviso ? { aviso: entrega.aviso } : {}),
    ...(visao ? { viu: visao } : {}),
    confere: true,
    ...(entrega.foto_a_partir_de ? { confere_foto: true } : {}),
  });
}

async function editarNaPlanta(service: Service, peca: Peca, index: number, instrucao: string, ctx: Contexto): Promise<Response> {
  const r = await desenharNaPlanta(service, peca, index, instrucao, ctx);
  return r instanceof Response ? r : respostaDaPlanta(r);
}

type ResultadoNaMemoria =
  | { unidade: UnidadeEditavel; resumo?: string; foto?: FotoDaImagem2 & { caminho: string } }
  | { code: 'invalid_edit' | 'foto_indisponivel'; message: string };

/**
 * O patch aplicado SÓ EM MEMÓRIA (o slide que é imagem, ./inteiro-edicao.ts): a
 * mesma aplicação, a mesma regra da marca e as mesmas fotos de fora de
 * entregarDesenhoNaPlanta, sem gravar. Patch que não muda nada (ou só fora do
 * alcance) não é erro: o slide fica como está e o pedido vai inteiro para a IA de
 * Imagem (pedido só visual). `foto` = a foto de fora que o patch escolheu
 * (`fotoDaImagem2`) e o caminho dela em `renders`: ela é a Imagem 2 da edição.
 */
async function aplicarNaMemoria(
  service: Service, atual: UnidadeEditavel, patch: PatchDaPlanta,
  opcoes: OpcoesDoDesenho,
): Promise<ResultadoNaMemoria> {
  const r = aplicarDesenhoNaPlanta(atual, patch, opcoes);
  if (r.erro || !r.unidade) return { code: 'invalid_edit', message: r.erro ?? 'Não deu para aplicar este pedido.' };
  if (!r.mudou) return { unidade: atual, ...(r.resumo ? { resumo: r.resumo } : {}) };
  const { guardrails, lexico } = await regrasDaEntrega(service, opcoes.seguirMarca !== false);
  if (guardrails && r.unidade.text) {
    const problemas = gateIssues([{ text: r.unidade.text }], RULES.carousel, guardrails, lexico);
    if (problemas.length) return { code: 'invalid_edit', message: `O texto ficou fora da regra: ${problemas[0].issue}.` };
  }
  let unidade = r.unidade;
  let caminhoDeFora: string | undefined;
  try {
    if (r.fotoDeFora) {
      caminhoDeFora = await opcoes.fotoDeFora(r.fotoDeFora.origem, r.fotoDeFora.numero);
      unidade = { ...unidade, image_path: caminhoDeFora };
    }
    if (r.fotoBase) {
      const numero = r.fotoBase.numero;
      const caminho = numero === 0 ? atual.image_path : await opcoes.fotoDeFora('anexo', numero);
      if (!caminho) return { code: 'foto_indisponivel', message: 'Este slide não tem foto para servir de base.' };
      if (numero > 0) caminhoDeFora = caminho;
      unidade = comFotoDeBase(unidade, caminho, numero);
    }
  } catch (err) {
    return { code: 'foto_indisponivel', message: err instanceof Error ? err.message : 'Não deu para usar esta foto.' };
  }
  const escolha = fotoDaImagem2(r);
  return {
    unidade,
    ...(r.resumo ? { resumo: r.resumo } : {}),
    ...(escolha && caminhoDeFora ? { foto: { ...escolha, caminho: caminhoDeFora } } : {}),
  };
}

const MSG_FOTO_NAO_ABRE = 'Essa foto não abriu aqui. Anexe a foto de novo, em PNG, JPEG ou WebP.';
const MSG_FOTO_DA_MARCA_NAO_ABRE = 'Essa foto da marca não abre aqui. Use uma em PNG, JPEG ou WebP de até 8 MB.';

/**
 * Os bytes da foto que o patch escolheu, prontos para a IA de Imagem (a Imagem 2
 * da edição): a imagem do pedido pelo número dela (a mesma regra de
 * `trazerFotoDeFora`); a foto da marca pelo arquivo que acabou de ser copiado para
 * a pasta da peça em `renders` (só caminho seguro e dessa pasta). Não abriu: 422
 * foto_indisponivel, antes de gastar imagem.
 */
async function abrirFotoDaImagem2(
  service: Service, peca: Peca, ctx: Contexto, foto: FotoDaImagem2 & { caminho: string },
): Promise<AnexoDaEdicao | Response> {
  if (foto.origem === 'anexo') {
    const anexo = ctx.fotos[Math.max(1, foto.numero) - 1];
    if (!anexo) return errorResponse(422, 'foto_indisponivel', MSG_FOTO_NAO_ABRE);
    return { imagem: { media_type: anexo.tipo, data: base64De(anexo.bytes) }, uso: foto.uso };
  }
  const caminho = safeRelativePath(foto.caminho);
  if (!caminho || !caminho.startsWith(`${peca.id}/`)) return errorResponse(422, 'foto_indisponivel', MSG_FOTO_DA_MARCA_NAO_ABRE);
  try {
    const bytes = new Uint8Array(await (await baixarArquivo(service, RENDERS, caminho)).arrayBuffer());
    const tipo = bytes.byteLength <= FOTO_DA_MARCA_MAX_BYTES ? sniffImageType(bytes) : null;
    if (!tipo) return errorResponse(422, 'foto_indisponivel', MSG_FOTO_DA_MARCA_NAO_ABRE);
    return { imagem: { media_type: tipo, data: base64De(bytes) }, uso: foto.uso };
  } catch (err) {
    console.warn(`[edit-slide] edição do slide inteiro ${peca.id}: a foto da marca não abriu:`, err instanceof Error ? err.message : String(err));
    return errorResponse(422, 'foto_indisponivel', MSG_FOTO_DA_MARCA_NAO_ABRE);
  }
}

/**
 * O slide como fica depois do pedido, em memória (a IA de texto devolve o patch; uma
 * nova tentativa em invalid_edit), com a foto de fora que o patch escolheu já aberta
 * (a Imagem 2; patch sem foto de fora vai sem ela).
 */
async function candidatoNaPlanta(service: Service, peca: Peca, index: number, instrucao: string, ctx: Contexto): Promise<Candidato | Response> {
  const feito = await pedidoDoDesenho(service, peca, index, instrucao, ctx);
  if (feito instanceof Response) return feito;
  const { unidade, pedir, opcoes } = feito;
  let resposta = await pedir();
  let patch = resposta.parsed as PatchDaPlanta | undefined;
  if (!patch) return errorResponse(502, 'provider_error', 'A IA não devolveu a edição. Tente de novo.');
  let r = await aplicarNaMemoria(service, unidade, patch, opcoes);
  if ('code' in r && r.code === 'invalid_edit') {
    console.info('[edit-slide] patch recusado (slide que é imagem), nova tentativa:', r.message);
    resposta = await pedir(r.message);
    patch = resposta.parsed as PatchDaPlanta | undefined;
    if (patch) r = await aplicarNaMemoria(service, unidade, patch, { ...opcoes, tolerante: true });
  }
  if ('code' in r) return errorResponse(422, r.code, r.message);
  const anexo = r.foto ? await abrirFotoDaImagem2(service, peca, ctx, r.foto) : null;
  if (anexo instanceof Response) return anexo;
  return { unidade: r.unidade, ...(r.resumo ? { resumo: r.resumo } : {}), anexo };
}

async function editar(service: Service, peca: Peca, index: number, instrucao: string, ctx: Contexto): Promise<Response> {
  if (temPlanta(peca, index)) return await editarNaPlanta(service, peca, index, instrucao, ctx);
  const seguirMarca = await pecaSegueMarca(service, peca);
  const { visao, images } = visaoDoPedido(ctx, null);
  const receita = receitaDaEdicaoComDesenho({
    canal: peca.channel_type,
    adapted: peca.adapted_content,
    index,
    instrucao,
    tese: teseDaPeca(peca),
    voz: seguirMarca ? await vozDaMarca(service) : '',
    fotosDaMarca: ctx.marca,
    anexo: ctx.fotos.length > 0,
    ...(visao ? { visao } : {}),
  });
  if (!receita) return errorResponse(404, 'not_found', 'Este slide não existe mais.');
  const pedir = (correcao?: string) => chat({
    role_hint: 'generator',
    messages: [
      { role: 'system', content: receita.instrucoes },
      { role: 'user', content: correcao ? `${receita.pedido}\n\nA RESPOSTA ANTERIOR FOI RECUSADA:\n${correcao}\nResponda de novo, corrigindo isso.` : receita.pedido },
    ],
    schema: receita.schema,
    ...(images ? { images } : {}),
  });
  const opcoes = {
    seguirMarca, desenho: true, fotosDaMarca: ctx.marca.length, anexo: ctx.fotos.length > 0, imagens: ctx.fotos.length,
    semReferencia: await semReferencia(ctx),
    fotoDeFora: trazerFotoDeFora(service, peca, index, ctx.marca, ctx.fotos),
  };
  let resposta = await pedir();
  let edicao = resposta.parsed as EdicaoDoModelo | undefined;
  if (!edicao) return errorResponse(502, 'provider_error', 'A IA não devolveu a edição. Tente de novo.');

  let entrega = await entregarEdicao(service, peca, index, edicao, opcoes);
  if (!entrega.ok && entrega.code === 'invalid_edit') {
    // a IA errou a forma (gráfico vazio, texto longo, elemento em cima do texto): ela corrige uma vez
    resposta = await pedir(entrega.message);
    edicao = resposta.parsed as EdicaoDoModelo | undefined;
    if (edicao) entrega = await entregarEdicao(service, peca, index, edicao, opcoes);
  }
  if (!entrega.ok) return errorResponse(statusDaEntrega(entrega.code), entrega.code, entrega.message);
  return jsonResponse({
    gerar_foto: entrega.gerar_foto, conferir: entrega.conferir, provider: resposta.provider, model: resposta.model,
    ...(entrega.resumo ? { resumo: entrega.resumo } : {}),
    ...(entrega.aviso ? { aviso: entrega.aviso } : {}),
    ...(visao ? { viu: visao } : {}),
    confere: true,
    ...(entrega.foto_a_partir_de ? { confere_foto: true } : {}),
  });
}

// ── Conferência antes/depois ─────────────────────────────────────────────────

const CONFERENCIA_ATE_MS = 10 * 60_000;

/** O slide foi editado agora há pouco? (histórico com nível e peça mudada há até 10 min) */
function edicaoRecente(peca: Peca, index: number, agora = Date.now()): boolean {
  const pilha = ((peca.adapted_content.edicoes ?? {}) as Historico)[String(index)];
  const mudou = Date.parse(peca.updated_at);
  return Boolean(pilha?.length) && Number.isFinite(mudou) && agora - mudou <= CONFERENCIA_ATE_MS;
}

/**
 * A IA de texto compara o slide de antes com o de depois e diz se o pedido foi
 * atendido. Não atendido e com correção válida: aplica UMA correção, sem nível
 * novo no Desfazer. Correção que não vale (ou que não muda nada) não é repetida:
 * a resposta volta com o que ficou faltando.
 */
async function conferir(
  service: Service, peca: Peca, index: number, instrucao: string,
  imagens: { antes: Imagem; depois: Imagem }, fotoPendente: boolean,
): Promise<Response> {
  const unidades = unidadesDaPeca(peca.adapted_content, peca.channel_type);
  const unidade = unidades.find((u) => u.index === index);
  if (!unidade) return errorResponse(404, 'not_found', 'Este slide não existe mais.');
  const naPlanta = temPlanta(peca, index);
  const seguirMarca = await pecaSegueMarca(service, peca);
  const voz = seguirMarca ? await vozDaMarca(service) : '';
  const tese = teseDaPeca(peca);
  const base = naPlanta
    ? receitaDoDesenho({ unidade, vizinhas: unidades.filter((u) => u.index !== index), instrucao, tese, voz, fotosDaMarca: [], anexo: false, semFoto: true })
    : receitaDaEdicaoComDesenho({ canal: peca.channel_type, adapted: peca.adapted_content, index, instrucao, tese, voz, fotosDaMarca: [], anexo: false, semFoto: true });
  if (!base) return errorResponse(404, 'not_found', 'Este slide não existe mais.');
  const original = naPlanta ? await slideOriginal(service, peca, index, plantaDa(unidade) ?? undefined) : null;
  const receita = receitaDaConferencia(base, { editorial: !naPlanta, fotoPendente, original: Boolean(original) });
  const images: ParteDeVisao[] = [
    { type: 'text', text: ROTULO_DO_ANTES },
    { type: 'image', media_type: imagens.antes.tipo, data: imagens.antes.b64 },
    { type: 'text', text: ROTULO_DO_DEPOIS },
    { type: 'image', media_type: imagens.depois.tipo, data: imagens.depois.b64 },
    ...(original ? [{ type: 'text' as const, text: ROTULO_DO_ORIGINAL }, { type: 'image' as const, ...original }] : []),
  ];
  const resposta = await chat({
    role_hint: 'generator',
    messages: [
      { role: 'system', content: receita.instrucoes },
      { role: 'user', content: receita.pedido },
    ],
    schema: receita.schema,
    images,
  });
  const lida = lerConferencia<PatchDaPlanta | EdicaoDoModelo>(resposta.parsed);
  const quem = { provider: resposta.provider, model: resposta.model };
  if (lida.atendido) return jsonResponse({ atendido: true, corrigiu: false, falta: '', ...quem });
  if (!lida.correcao) return jsonResponse({ atendido: false, corrigiu: false, falta: lida.falta, ...quem });

  // a correção não troca foto: qualquer ação de foto que venha vira "manter"
  const correcao = { ...lida.correcao, foto: 'manter' as const };
  const entrega = naPlanta
    ? await entregarDesenhoNaPlanta(service, peca, index, correcao as PatchDaPlanta, { seguirMarca, tolerante: true, semHistorico: true })
    : await entregarEdicao(service, peca, index, correcao as EdicaoDoModelo, { seguirMarca, desenho: true, semHistorico: true });
  if (!entrega.ok) {
    console.info('[edit-slide] correção da conferência não entrou:', entrega.message);
    return jsonResponse({ atendido: false, corrigiu: false, falta: lida.falta, ...quem });
  }
  const redesenho = 'refazer_camadas' in entrega && entrega.refazer_camadas
    ? (await refazerCamadas(service, peca.id, index, instrucao)).iniciado
    : false;
  return jsonResponse({
    atendido: false, corrigiu: true, falta: lida.falta, conferir: entrega.conferir, ...quem,
    // a correção pediu o desenho de novo: a tela espera ele chegar antes de dizer pronto
    ...(redesenho ? { redesenho: true } : {}),
    ...(entrega.resumo ? { resumo: entrega.resumo } : {}),
  });
}

// ── Conferência da foto nova ─────────────────────────────────────────────────

/**
 * A foto de base do slide (`image_base_path`), para a IA comparar com a nova. Só
 * caminho da pasta da própria peça, e só imagem que cabe nos limites da IA de
 * texto. Não abriu: a conferência segue sem ela.
 */
async function fotoDeBase(service: Service, peca: Peca, caminho: unknown): Promise<ImagemParaIa | null> {
  const seguro = caminhoDaBase(peca.id, caminho);
  if (!seguro) return null;
  try {
    const bytes = new Uint8Array(await (await baixarArquivo(service, RENDERS, seguro)).arrayBuffer());
    const tipo = sniffImageType(bytes);
    if (!tipo || bytes.byteLength > IMAGEM_PARA_IA_MAX_BYTES) return null;
    if (ladoGrandeDemais(tipo === 'image/webp' ? webpSize(bytes) : imageSize(bytes))) return null;
    return { media_type: tipo, data: base64De(bytes) };
  } catch (err) {
    console.info('[edit-slide] foto de base não seguiu para a conferência:', err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * A IA de texto olha o slide com a foto nova (e a foto de base, se abrir) e diz
 * se o que a pessoa pediu SOBRE A FOTO foi atendido. Não altera a peça. IA que
 * falha ou resposta ilegível: `sem_conferencia` (a tela não gasta outra foto).
 */
async function conferirFoto(
  service: Service, peca: Peca, userId: string, index: number, instrucao: string, depois: Imagem,
): Promise<Response> {
  const unidade = unidadesDaPeca(peca.adapted_content, peca.channel_type).find((u) => u.index === index);
  if (!unidade) return errorResponse(404, 'not_found', 'Este slide não existe mais.');
  const semConferencia = () => jsonResponse({ atendido: true, falta: '', sem_conferencia: true });
  // só há o que conferir quando o slide tem uma foto criada a partir de outra;
  // fora disso a IA não é chamada (nem a cota é gasta)
  if (!unidade.image_path || !unidade.image_base_path) return semConferencia();
  const cheio = await enforceRateLimit(userId, 'conferir-slide');
  if (cheio) return cheio;
  const base = await fotoDeBase(service, peca, unidade.image_base_path);
  const receita = receitaDaConferenciaDaFoto({ instrucao, brief: unidade.image_brief, base: Boolean(base) });
  const images: ParteDeVisao[] = [
    { type: 'text', text: ROTULO_DA_FOTO_NOVA },
    { type: 'image', media_type: depois.tipo, data: depois.b64 },
    ...(base ? [{ type: 'text' as const, text: ROTULO_DA_FOTO_DE_BASE }, { type: 'image' as const, ...base }] : []),
  ];
  let resposta: Awaited<ReturnType<typeof chat>>;
  try {
    resposta = await chat({
      role_hint: 'generator',
      messages: [
        { role: 'system', content: receita.instrucoes },
        { role: 'user', content: receita.pedido },
      ],
      schema: receita.schema,
      images,
    });
  } catch (err) {
    console.info('[edit-slide] conferência da foto não rodou:', err instanceof Error ? err.message : String(err));
    return semConferencia();
  }
  const lida = lerConferenciaDaFoto(resposta.parsed);
  if (!lida) return semConferencia();
  return jsonResponse({ ...lida, provider: resposta.provider, model: resposta.model });
}

// ── Legenda: escrita pela pessoa, reescrita pela IA ou desfeita ─────────────

/** F5: o limite da legenda é o da rede, constante (sem ler channels.config). */
function limiteDoCanal(_service: Service, _canal: string): Promise<number> {
  return Promise.resolve(limiteDaLegenda());
}

/** Grava a legenda nova, empilha a anterior e acerta a pendência de número novo. */
async function gravarLegenda(service: Service, peca: Peca, legenda: string, novos: string[]): Promise<Response | null> {
  const atual = peca.adapted_content.caption as string;
  return await salvar(service, peca, {
    adapted_content: comLegenda(peca.adapted_content, legenda, empilharLegenda(pilhaDaLegenda(peca.adapted_content), atual)),
    core_content: { ...peca.core_content, verify_flags: pendenciasDaLegenda(peca.core_content.verify_flags, novos) },
  });
}

async function legendaDaPessoa(service: Service, peca: Peca, bruto: string): Promise<Response> {
  const texto = limparLegenda(bruto);
  const seguirMarca = await pecaSegueMarca(service, peca);
  const [{ guardrails }, limite] = await Promise.all([regrasDaEntrega(service, seguirMarca), limiteDoCanal(service, peca.channel_type)]);
  const [problema] = problemasDaLegenda({ texto, limite, canal: peca.channel_type, guardrails, quem: 'pessoa' });
  if (problema) return errorResponse(422, 'invalid_edit', mensagemDoProblema(problema, limite));
  if (texto === peca.adapted_content.caption) return jsonResponse({ legenda: texto });
  // texto escrito pela pessoa: ela respondeu pelos números, a pendência antiga sai
  const barrou = await gravarLegenda(service, peca, texto, []);
  return barrou ?? jsonResponse({ legenda: texto });
}

async function desfazerLegenda(service: Service, peca: Peca): Promise<Response> {
  const { pilha, anterior } = desempilharLegenda(pilhaDaLegenda(peca.adapted_content));
  if (anterior === null) return errorResponse(409, 'invalid_state', 'Não há mudança na legenda para desfazer.');
  const barrou = await salvar(service, peca, {
    adapted_content: comLegenda(peca.adapted_content, anterior, pilha),
    core_content: { ...peca.core_content, verify_flags: pendenciasDaLegenda(peca.core_content.verify_flags, []) },
  });
  return barrou ?? jsonResponse({ legenda: anterior });
}

async function melhorarLegenda(service: Service, peca: Peca, instrucao: string): Promise<Response> {
  const atual = peca.adapted_content.caption as string;
  const canal = peca.channel_type;
  const seguirMarca = await pecaSegueMarca(service, peca);
  const [{ guardrails, lexico }, limite, voz] = await Promise.all([
    regrasDaEntrega(service, seguirMarca, instrucao),
    limiteDoCanal(service, canal),
    seguirMarca ? vozDaMarca(service) : Promise.resolve(''),
  ]);
  const conteudo = conteudoDaPeca(peca.adapted_content);
  const tese = teseDaPeca(peca);
  // "mais curta" ou "até N caracteres": o pedido leva o tamanho atual e o alvo, e a
  // contagem é conferida aqui depois (a IA já devolveu legenda maior como sucesso)
  const tamanhoAtual = limparLegenda(atual).length;
  const alvo = alvoDeTamanho(instrucao, tamanhoAtual, limite);
  const receita = receitaDaLegenda({
    canal, legenda: atual, instrucao, conteudo, tese, voz, seguirMarca, limite,
    proibidas: proibidasDaMarca(guardrails, canal), alvo,
  });
  const pedir = (correcao?: string) => chat({
    role_hint: 'generator',
    messages: [
      { role: 'system', content: receita.instrucoes },
      { role: 'user', content: correcao ? `${receita.pedido}\n\nA RESPOSTA ANTERIOR FOI RECUSADA:\n${correcao}\nResponda de novo, corrigindo isso.` : receita.pedido },
    ],
    schema: receita.schema,
  });
  const conferir = (texto: string) => {
    if (texto === limparLegenda(atual)) return ['A legenda nova saiu igual à atual. Mude o que o pedido diz.'];
    return problemasDaLegenda({ texto, limite, canal, guardrails, lexico, quem: 'ia' }).map((p) => mensagemDoProblema(p, limite));
  };

  let resposta = await pedir();
  let saida = resposta.parsed as RespostaDaLegenda | undefined;
  let legenda = limparLegenda(saida?.legenda ?? '');
  const tamanho = (texto: string) => (texto ? problemaDeTamanho(texto.length, tamanhoAtual, alvo) : null);
  let problemas = conferir(legenda);
  let foraDoTamanho = tamanho(legenda);
  if (problemas.length || foraDoTamanho) {
    const correcoes = [...(foraDoTamanho ? [foraDoTamanho.correcao] : []), ...problemas];
    console.info('[edit-slide] legenda recusada, nova tentativa:', correcoes[0]);
    resposta = await pedir(correcoes.join('\n'));
    saida = resposta.parsed as RespostaDaLegenda | undefined;
    legenda = limparLegenda(saida?.legenda ?? '');
    // passou só do limite: corta no fim de frase em vez de recusar
    const cortada = cortarNoLimite(legenda, limite);
    problemas = conferir(cortada);
    legenda = cortada;
    foraDoTamanho = tamanho(legenda);
    // passou por pouco do tamanho citado ("até 400" e saiu 420): corta no fim de frase,
    // se o corte levar no máximo 15% do texto; senão a legenda não é aplicada
    if (!problemas.length && foraDoTamanho && alvo?.citado && legenda.length > alvo.max) {
      const noTamanho = cortarNoTamanhoPedido(legenda, alvo.max);
      if (noTamanho) {
        console.info(`[edit-slide] legenda cortada no fim de frase para o tamanho pedido: ${legenda.length} → ${noTamanho.length} (alvo ${alvo.max})`);
        legenda = noTamanho;
        problemas = conferir(legenda);
        foraDoTamanho = tamanho(legenda);
      }
    }
  }
  if (!saida || !legenda) return errorResponse(502, 'provider_error', 'A IA não devolveu a legenda. Tente de novo.');
  if (problemas.length) return errorResponse(422, 'invalid_edit', problemas[0]);
  // pediu mais curta (ou um tamanho) e a nova tentativa também não cumpriu: a legenda não muda
  if (foraDoTamanho) {
    console.info(`[edit-slide] legenda fora do tamanho pedido depois da nova tentativa: ${legenda.length} caracteres (atual ${tamanhoAtual}, alvo ${alvo?.max})`);
    return errorResponse(422, 'invalid_edit', foraDoTamanho.tela);
  }

  const novos = numerosNovosNaLegenda(legenda, [atual, conteudo, tese, instrucao, JSON.stringify(peca.core_content)].join('\n'));
  const barrou = await gravarLegenda(service, peca, legenda, novos);
  if (barrou) return barrou;
  const resumo = (saida.resumo ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  return jsonResponse({
    legenda, conferir: novos, provider: resposta.provider, model: resposta.model,
    ...(resumo ? { resumo } : {}),
  });
}

/** Ações da legenda; a checagem de papel, status e confirmação já passou. */
async function acaoDaLegenda(service: Service, peca: Peca, userId: string, corpo: Record<string, unknown>): Promise<Response> {
  if (typeof peca.adapted_content.caption !== 'string') {
    return errorResponse(400, 'invalid_input', 'Esta peça não tem legenda.');
  }
  if (corpo.desfazer === true) return await desfazerLegenda(service, peca);
  if (typeof corpo.texto === 'string') return await legendaDaPessoa(service, peca, corpo.texto);
  const instrucao = typeof corpo.instrucao === 'string' ? corpo.instrucao.trim() : '';
  if (instrucao.length > LEGENDA_INSTRUCAO_MAX) return errorResponse(400, 'invalid_input', 'Pedido longo demais.');
  if (!(peca.adapted_content.caption as string).trim()) {
    return errorResponse(400, 'invalid_input', 'Escreva a legenda antes de pedir para melhorar.');
  }
  const limitado = await enforceRateLimit(userId, 'regenerate-piece');
  if (limitado) return limitado;
  return await melhorarLegenda(service, peca, instrucao);
}

/**
 * "Usar a versão N" (versões da peça editada pelo Claude, _shared/versoes-da-peca.ts):
 * guarda a peça de agora na versão em uso e põe a escolhida na peça. Sem custo.
 * Mesma regra de papel da edição: peça aprovada só com admin.
 * POST { action: 'versao', piece_id, versao_id } → 200 { ok: true, versao_em_uso }
 */
async function atenderVersao(req: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await getUser(req);
  if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
  const id = typeof body.piece_id === 'string' ? body.piece_id : '';
  const versaoId = typeof body.versao_id === 'string' ? body.versao_id : '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return errorResponse(400, 'invalid_input', 'Peça inválida.');
  if (!versaoId || versaoId.length > 64) return errorResponse(400, 'invalid_input', 'Versão inválida.');
  const service = createServiceClient();
  if (!(await temPapel(service, user.id))) return errorResponse(403, 'forbidden', MSG_SEM_PAPEL);
  const peca = await lerPecaEditavel(service, id);
  if (!peca) return errorResponse(404, 'not_found', 'Peça não encontrada.');
  const recusa = await recusaPecaAprovada(service, user.id, peca.status);
  if (recusa) return errorResponse(403, 'forbidden', recusa);
  if (peca.status === 'published' || ENCERRADAS.includes(peca.status)) {
    return errorResponse(409, 'invalid_state', 'Peça publicada, rejeitada ou arquivada não troca de versão.');
  }
  const { data: envios } = await service.from('published_posts').select('id')
    .eq('piece_id', id).in('status', ['scheduled', 'pending', 'publishing']).limit(1);
  if (envios?.length) return errorResponse(409, 'invalid_state', 'Esta peça está agendada ou sendo publicada: a versão em uso não muda.');
  const a = peca.adapted_content as Record<string, unknown>;
  // a mudança de um slide em curso (o campo do slide) também: a imagem nova cairia na outra versão
  if (fotosGerando(a.slide_images_job) || camadasGerando(a.camadas_job) || inteiroRodando(a.inteiro_job) || avulsoEmCurso(a.inteiro_avulsos)) {
    return errorResponse(409, 'busy', 'Espere a peça terminar de gerar para trocar de versão.');
  }
  const patch = patchParaUsar(a, versaoId);
  if (!patch) return errorResponse(409, 'invalid_state', 'Esta versão já está em uso ou não existe mais.');
  const novo: Record<string, unknown> = { ...a };
  for (const [chave, valor] of Object.entries(patch)) {
    if (valor === null) delete novo[chave];
    else novo[chave] = valor;
  }
  const barrou = await salvar(service, peca, { adapted_content: novo });
  return barrou ?? jsonResponse({ ok: true, versao_em_uso: versaoId });
}

/**
 * Ajuste à mão do slide (docs/prototipos/editar-slide-manual.html, _shared/ajuste-manual.ts):
 * grava em `ajustes.manual` de cada slide enviado onde ficam o fundo e os textos
 * e cria a versão "Com as suas mudanças", em uso (a de antes fica na lista). Sem
 * IA e sem custo. Só em rascunho; mesma regra de papel do resto do edit-slide.
 * POST { action: 'ajuste_manual', piece_id, visto, ajustes: { "<índice>": AjusteManual | null },
 *        textos?: { "<índice>": { "<id do texto>": "texto" } } }
 *   Textos escritos no próprio slide: nas camadas, o texto de cada data-bloco; no
 *   editorial, titulo (na capa, a manchete) e corpo, nos limites do formato (422 com
 *   a frase e o slide). A lista de palavras da marca não vale (decisão do Samuel de
 *   22/11/2026: ficam só as regras do produto). Slide que é imagem inteira não muda
 *   texto por aqui.
 *   `visto` é o updated_at da peça que a tela tinha ao abrir o ajuste: mudou no meio
 *   (outra aba, outra pessoa), 409 e nada é gravado por cima.
 *   → 200 { ok: true, versao_em_uso, numero, versao_antes } (versao_antes: a que guarda a
 *   peça de antes do ajuste, para o Desfazer)
 */
async function atenderAjusteManual(req: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await getUser(req);
  if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
  const id = typeof body.piece_id === 'string' ? body.piece_id : '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return errorResponse(400, 'invalid_input', 'Peça inválida.');
  const objeto = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
  const ajustesBrutos = objeto(body.ajustes);
  const textosBrutos = objeto(body.textos);
  const chaves = [...new Set([...Object.keys(ajustesBrutos), ...Object.keys(textosBrutos)])];
  if (!chaves.length || chaves.length > SLIDES_POR_ENVIO_MAX) return errorResponse(400, 'invalid_input', 'Nada para salvar.');
  const service = createServiceClient();
  if (!(await temPapel(service, user.id))) return errorResponse(403, 'forbidden', MSG_SEM_PAPEL);
  const peca = await lerPecaEditavel(service, id);
  if (!peca) return errorResponse(404, 'not_found', 'Peça não encontrada.');
  if (!formatoDoCanal(peca.channel_type)) return errorResponse(400, 'invalid_input', 'Este formato não tem slides para ajustar.');
  if (peca.status !== 'draft') {
    return errorResponse(409, 'invalid_state', 'O ajuste à mão vale para peça em rascunho.');
  }
  if (typeof body.visto === 'string' && body.visto !== peca.updated_at) {
    return errorResponse(409, 'busy', 'A peça mudou enquanto você ajustava. Cancele e abra o ajuste de novo.');
  }
  const a = peca.adapted_content as Record<string, unknown>;
  if (claudeEditando(a)) return errorResponse(409, 'busy', 'O seu Claude está editando esta peça: espere ele entregar.');
  if (fotosGerando(a.slide_images_job) || camadasGerando(a.camadas_job) || inteiroRodando(a.inteiro_job) || avulsoEmCurso(a.inteiro_avulsos)) {
    return errorResponse(409, 'busy', 'Espere a peça terminar de gerar para salvar o ajuste.');
  }
  // o mesmo laço que o conector usa em peca_editar (_shared/aplicar-ajuste.ts)
  const r = aplicarAjusteNaPeca(peca.channel_type, a, ajustesBrutos, textosBrutos);
  if (!r.ok) return errorResponse(r.erro.status, r.erro.code, r.erro.message);
  let novo = r.adapted;
  const { posicoes, unidade } = r;
  // versaoAntes: a versão que estava em uso (ou a que nasceu para guardar a peça de antes);
  // não é a vizinha na lista, que depois de "Usar a versão N" é outra
  const { patch: registro, versaoAntes } = patchDaVersaoDaPessoa(a, oQueDoAjuste(posicoes, unidade));
  novo = { ...novo, ...registro };
  const barrou = await salvar(service, peca, { adapted_content: novo });
  if (barrou) return barrou;
  const posicao = registro.versoes.findIndex((v) => v.id === registro.versao_em_uso);
  return jsonResponse({ ok: true, versao_em_uso: registro.versao_em_uso, numero: posicao + 1, versao_antes: versaoAntes });
}

/**
 * "Confirmei os dados" (IA2, revisão de 23/11/2026): cada "[VERIFICAR: X]" vira "X"
 * no texto, no fio, na legenda, nos slides e quadros e no gancho e na ideia da
 * base (_shared/verificar-na-peca.ts); o marcador sem o dado fica (só
 * reescrevendo). Sem IA e sem custo. Só administrador, em revisão ou aprovada
 * (o publicar só sai de peça aprovada e recusa a peça com o marcador: sem a
 * aprovada, a recusa não teria saída), sem envio aberto. Cria a versão "Com as
 * suas mudanças" ("Dados confirmados"), em uso; a de antes fica na lista.
 * POST { action: 'confirmar_dados', piece_id, visto }
 *   `visto`: o updated_at que a tela tinha ao abrir a confirmação (mudou: 409, nada gravado).
 *   → 200 { ok: true, versao_em_uso, numero, versao_antes, trocados }
 * POST { action: 'confirmar_dados', piece_id, desfazer: true } → volta a versão e a base de antes
 */
async function atenderConfirmarDados(req: Request, body: Record<string, unknown>): Promise<Response> {
  const user = await getUser(req);
  if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
  const id = typeof body.piece_id === 'string' ? body.piece_id : '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return errorResponse(400, 'invalid_input', 'Peça inválida.');
  const service = createServiceClient();
  if (!(await ehAdmin(service, user.id))) {
    return errorResponse(403, 'forbidden', 'Só um administrador confirma os dados da peça.');
  }
  const peca = await lerPecaEditavel(service, id);
  if (!peca) return errorResponse(404, 'not_found', 'Peça não encontrada.');
  if (peca.status !== 'draft' && peca.status !== 'approved') {
    return errorResponse(409, 'invalid_state', 'Peça publicada, rejeitada ou arquivada não muda os dados.');
  }
  if (typeof body.visto === 'string' && body.visto !== peca.updated_at) {
    return errorResponse(409, 'busy', 'A peça mudou agora há pouco. Confira os trechos de novo e confirme.');
  }
  const { data: envios } = await service.from('published_posts').select('id')
    .eq('piece_id', id).in('status', ['scheduled', 'pending', 'publishing']).limit(1);
  if (envios?.length) return errorResponse(409, 'invalid_state', 'Esta peça está agendada ou sendo publicada: os dados não mudam agora.');
  const a = peca.adapted_content as Record<string, unknown>;
  if (claudeEditando(a)) return errorResponse(409, 'busy', 'O seu Claude está editando esta peça: espere ele entregar.');
  if (fotosGerando(a.slide_images_job) || camadasGerando(a.camadas_job) || inteiroRodando(a.inteiro_job) || avulsoEmCurso(a.inteiro_avulsos)) {
    return errorResponse(409, 'busy', 'Espere a peça terminar de gerar para confirmar os dados.');
  }
  if (body.desfazer === true) return await desfazerConfirmacao(service, peca);
  const r = confirmarDados(a, peca.core_content);
  if (!r.trocados) return errorResponse(409, 'invalid_state', 'Não há dado marcado com [VERIFICAR] para confirmar.');
  const { patch: registro, versaoAntes } = patchDaVersaoDaPessoa(a, 'Dados confirmados');
  // o Desfazer volta a versão de antes E a base (gancho, ideia e pendências), que a versão não guarda
  const desfazer = { versao: registro.versao_em_uso, versao_antes: versaoAntes, core_antes: peca.core_content, em: new Date().toISOString() };
  const barrou = await salvar(service, peca, {
    adapted_content: { ...r.adapted, ...registro, dados_confirmados: desfazer },
    core_content: r.core,
  });
  if (barrou) return barrou;
  const posicao = registro.versoes.findIndex((v) => v.id === registro.versao_em_uso);
  return jsonResponse({
    ok: true, versao_em_uso: registro.versao_em_uso, numero: posicao + 1, versao_antes: versaoAntes, trocados: r.trocados,
  });
}

/**
 * O Desfazer do "Confirmei os dados": volta a versão de antes (a mesma troca do
 * "Usar a versão N") e a base da peça como estava (`dados_confirmados.core_antes`,
 * guardado pela confirmação). Só enquanto a versão da confirmação está em uso.
 */
async function desfazerConfirmacao(service: Service, peca: Peca): Promise<Response> {
  const a = peca.adapted_content as Record<string, unknown>;
  const registro = a.dados_confirmados as { versao?: unknown; versao_antes?: unknown; core_antes?: unknown } | undefined;
  if (!registro || typeof registro.versao !== 'string' || typeof registro.versao_antes !== 'string' || a.versao_em_uso !== registro.versao) {
    return errorResponse(409, 'invalid_state', 'Não dá mais para desfazer: a peça mudou depois. Use a lista de versões.');
  }
  const patch = patchParaUsar(a, registro.versao_antes);
  if (!patch) return errorResponse(409, 'invalid_state', 'A versão de antes não existe mais. Use a lista de versões.');
  const novo: Record<string, unknown> = { ...a };
  for (const [chave, valor] of Object.entries(patch)) {
    if (valor === null) delete novo[chave];
    else novo[chave] = valor;
  }
  delete novo.dados_confirmados;
  const core = registro.core_antes && typeof registro.core_antes === 'object' ? registro.core_antes : peca.core_content;
  const barrou = await salvar(service, peca, { adapted_content: novo, core_content: core });
  return barrou ?? jsonResponse({ ok: true, versao_em_uso: registro.versao_antes });
}

Deno.serve(async (req: Request) => {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;
  if (req.method !== 'POST') return errorResponse(405, 'invalid_input', 'Use POST.');

  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    // desenho em camadas (saga pelo conector interno, botão "Desenhar de novo"): autenticação própria
    if (body.action === 'camadas') return await atenderCamadas(req, body);
    // lote de fotos que parou no meio: a tela retoma as que faltam pela IA inclusa
    if (body.action === 'retomar_fotos') return await atenderRetomarFotos(req, body);
    // o slide inteiro numa imagem (./slide-inteiro.ts): a peça inteira em cadeia (a saga pelo
    // conector interno e a tela), `retomar` e o `passo` interno. Sem `index` nem `indices`
    if (body.action === 'slide_inteiro') return await atenderSlideInteiro(req, body);
    // a arte (ou o fundo limpo) que ficou faltando fora da cadeia: a tela pede com a peça aberta (R3)
    if (body.action === 'arte_do_slide') return await atenderArteDoSlide(req, body);
    // versões da peça (edição pelo Claude da pessoa): "Usar a versão N", sem índice
    if (body.action === 'versao') return await atenderVersao(req, body);
    // ajuste à mão do fundo e dos textos (sem IA), salvo como versão nova
    if (body.action === 'ajuste_manual') return await atenderAjusteManual(req, body);
    // "Confirmei os dados": tira o [VERIFICAR] e deixa o dado (sem IA), salvo como versão nova
    if (body.action === 'confirmar_dados') return await atenderConfirmarDados(req, body);

    const user = await getUser(req);
    if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');

    const id = typeof body.piece_id === 'string' ? body.piece_id : '';
    const legenda = body.legenda && typeof body.legenda === 'object' ? body.legenda as Record<string, unknown> : null;
    const index = Number(body.index);
    if (!/^[0-9a-f-]{36}$/.test(id)) return errorResponse(400, 'invalid_input', 'Peça inválida.');
    if (!legenda && (!Number.isInteger(index) || index < 0)) {
      return errorResponse(400, 'invalid_input', 'Slide inválido.');
    }
    const service = createServiceClient();
    // conta sem papel na instância não edita nem gasta IA
    if (!(await temPapel(service, user.id))) return errorResponse(403, 'forbidden', MSG_SEM_PAPEL);
    const peca = await lerPecaEditavel(service, id);
    if (!peca) return errorResponse(404, 'not_found', 'Peça não encontrada.');
    if (!legenda && !formatoDoCanal(peca.channel_type)) {
      return errorResponse(400, 'invalid_input', 'Este formato ainda não edita por slide.');
    }
    // Peça aprovada ou publicada só muda com admin. A gravação daqui usa a chave de
    // serviço e passa por fora do gatilho content_pieces_guarda_papel: a regra é
    // repetida aqui, antes de qualquer gasto e de qualquer escrita.
    const recusa = await recusaPecaAprovada(service, user.id, peca.status);
    if (recusa) return errorResponse(403, 'forbidden', recusa);
    if (legenda) {
      if (ENCERRADAS.includes(peca.status)) {
        return errorResponse(409, 'invalid_state', 'Peça rejeitada ou arquivada não muda a legenda.');
      }
      if (peca.status !== 'draft' && body.confirmar !== true) {
        return errorResponse(409, 'needs_confirm', 'Esta peça já saiu da revisão. Confirme a mudança na legenda.');
      }
      return await acaoDaLegenda(service, peca, user.id, legenda);
    }
    if (body.action === 'cancelar_pedido') {
      // a fila é a do Claude do administrador: como no pedir_ao_claude, só administrador cancela
      if (!(await ehAdmin(service, user.id))) {
        return errorResponse(403, 'forbidden', 'Só administradores cancelam pedidos ao Claude da assinatura.');
      }
      return await cancelarPedido(service, peca);
    }
    if (fotosGerando(peca.adapted_content.slide_images_job)) {
      return errorResponse(409, 'busy', 'Espere as fotos terminarem de gerar.');
    }
    if (camadasGerando((peca.adapted_content as { camadas_job?: unknown }).camadas_job)) {
      return errorResponse(409, 'busy', 'Espere os slides terminarem de ser desenhados no estilo do modelo.');
    }
    // a peça inteira sendo criada como imagem (lote 3): a imagem sairia com o texto de antes
    if (inteiroRodando((peca.adapted_content as { inteiro_job?: unknown }).inteiro_job)) {
      return errorResponse(409, 'busy', 'Espere os slides terminarem de ser criados como imagem.');
    }
    // este slide recebendo uma mudança em segundo plano (a imagem nova saindo): edição e desfazer esperam
    if (avulsoEmCurso((peca.adapted_content as { inteiro_avulsos?: unknown }).inteiro_avulsos, index)) {
      return errorResponse(409, 'busy', 'Este slide já está recebendo uma mudança. Espere terminar.');
    }
    if (ENCERRADAS.includes(peca.status)) {
      return errorResponse(409, 'invalid_state', 'Peça rejeitada ou arquivada não edita. Para mudar, crie uma peça nova no Criar.');
    }
    if (peca.status !== 'draft' && body.confirmar !== true) {
      return errorResponse(409, 'needs_confirm', 'Esta peça já saiu da revisão. Confirme a edição.');
    }

    if (body.action === 'desfazer') return await desfazer(service, peca, index);

    const instrucao = typeof body.instruction === 'string' ? body.instruction.trim() : '';
    if (!instrucao) return errorResponse(400, 'invalid_input', 'Diga o que mudar neste slide.');
    if (instrucao.length > INSTRUCAO_MAX) return errorResponse(400, 'invalid_input', 'Pedido longo demais.');
    if (body.action === 'conferir') {
      // só logo depois de uma edição deste slide: sozinha, viraria edição com cota à parte
      if (!edicaoRecente(peca, index)) {
        return errorResponse(409, 'invalid_state', 'Não há edição recente deste slide para conferir.');
      }
      const duas = lerImagensDaConferencia(body);
      if (ehRecusa(duas)) return errorResponse(duas.status, duas.code, duas.message);
      // cota própria: a conferência vem depois de uma edição que já contou na cota dela
      const cheio = await enforceRateLimit(user.id, 'conferir-slide');
      if (cheio) return cheio;
      return await conferir(service, peca, index, instrucao, duas, body.foto_pendente === true);
    }
    if (body.action === 'conferir_foto') {
      // as mesmas guardas da conferência: só logo depois de uma edição deste slide
      // (a foto nova acabou de gravar a peça), com a cota da conferência
      if (!edicaoRecente(peca, index)) {
        return errorResponse(409, 'invalid_state', 'Não há edição recente deste slide para conferir.');
      }
      const depois = lerImagemDaFotoNova(body);
      if (ehRecusa(depois)) return errorResponse(depois.status, depois.code, depois.message);
      // a cota da conferência (`conferir-slide`) é consumida lá dentro, só se a IA for chamada
      return await conferirFoto(service, peca, user.id, index, instrucao, depois);
    }
    const limitado = await enforceRateLimit(user.id, 'regenerate-piece');
    if (limitado) return limitado;
    // slide_png e imagens (a IA enxerga); sem eles, o anexo segue pelo caminho de antes
    const vistas = lerImagensDoPedido(body);
    if (ehRecusa(vistas)) return errorResponse(vistas.status, vistas.code, vistas.message);
    const anexo = vistas.visao ? null : lerAnexo(body.anexo);
    if (anexo instanceof Response) return anexo;
    if (body.pedir_ao_claude === true) {
      // o Claude que atende a fila é o do administrador: só administrador enfileira
      if (!(await ehAdmin(service, user.id))) {
        return errorResponse(403, 'forbidden', 'Só administradores pedem ao Claude da assinatura.');
      }
      return await pedirAoClaude(service, peca, index, instrucao);
    }
    const ctx: Contexto = {
      marca: await fotosDaMarca(service),
      fotos: vistas.visao ? vistas.imagens : anexo ? [anexo] : [],
      visao: vistas.visao ? { slide: vistas.slide, imagens: vistas.imagens } : null,
      ...(typeof body.desenho_na_tela === 'string' && body.desenho_na_tela.length <= 24_000
        ? { desenhoNaTela: body.desenho_na_tela, desenhoDe: typeof body.desenho_de === 'string' ? body.desenho_de.slice(0, 80) : '' }
        : {}),
    };
    // slide de modelo com registro do slide inteiro ("um botão só", 16/11/2026; ./inteiro-edicao.ts)
    const estado = estadoDoInteiro(peca.channel_type, peca.adapted_content, index);
    if (estado.temRegistro) {
      const modelo = await resolveProvider('image');
      // com foto anexada, "refazer" segue como edição normal (o refazer jogaria a foto fora)
      const refazer = refazerDoPedido(instrucao, ctx.fotos.length);
      const rota = rotaDaEdicao({
        temRegistro: true, imagemVale: estado.imagemVale, capaz: slideInteiroCapaz(modelo) && imagemAceitaReferencia(modelo), refazer,
      });
      if (rota === 'recusa_modelo') return errorResponse(400, 'invalid_config', MSG_MODELO_NAO_MUDA_IMAGEM);
      const lerPeca = () => lerPecaEditavel(service, peca.id);
      const comum = { service, userId: user.id, pecaId: peca.id, index, refazer, modelo, status: peca.status, lerPeca };
      if (rota === 'imagem') {
        // a Imagem 2 é só a foto de fora que o patch escolheu (vem com o candidato)
        return await editarComoImagem({
          ...comum,
          instrucao,
          candidato: (atual) => candidatoNaPlanta(service, atual, index, instrucao, ctx),
        });
      }
      if (rota === 'recriar') {
        return await recriarComoImagem({
          ...comum,
          // o caminho de antes grava; a resposta dele vale quando a mudança não foi só de texto
          aplicar: async (atual) => {
            const r = await desenharNaPlanta(service, atual, index, instrucao, ctx);
            return r instanceof Response ? r : { resumo: r.entrega.resumo, resposta: respostaDaPlanta(r), mudanca: r.mudanca };
          },
        });
      }
    }
    return await editar(service, peca, index, instrucao, ctx);
  } catch (err) {
    console.error('[edit-slide] falhou:', err instanceof Error ? (err.stack ?? err.message) : String(err));
    if (err instanceof LlmError) return errorResponse(err.status, err.code, err.message);
    return errorResponse(500, 'internal', 'Não deu para editar. Tente de novo.');
  }
});
