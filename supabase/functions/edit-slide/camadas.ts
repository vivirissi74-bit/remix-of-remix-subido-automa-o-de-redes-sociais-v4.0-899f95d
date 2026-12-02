// edit-slide/camadas.ts — o desenho em camadas dos slides de uma peça de modelo
// de referência (15/11/2026, _shared/slide-camadas.ts). Mora dentro do
// edit-slide porque a plataforma não deixa criar edge function nova.
//
// POST edit-slide { action: 'camadas', piece_id, indices?: number[] }
//   → 202 { status: 'iniciado' | 'na_fila', total } · 200 { status: 'nada' }
//   Para cada slide com planta, a IA de texto de Ajustes › IA olha o slide
//   original do modelo e devolve o slide em HTML (lugares de texto e de imagem).
//   O resultado vai para adapted_content.camadas[índice] e o andamento para
//   adapted_content.camadas_job (a tela acompanha pelo Realtime). Slide que
//   falha fica sem camadas: a tela desenha a planta nele.
//   409 busy: a peça inteira está sendo criada como imagem (slide-inteiro.ts, lote 3).
//   409 busy: já há desenho da peça inteira em andamento. Pedido de um slide
//   (edição, desfazer) com desenho em andamento vira pendência e é feito no fim.
//   `pedido` (com um índice só): a mudança que a pessoa pediu na edição do slide;
//   a IA parte do desenho atual e aplica só o que o pedido muda.
// Quem chama: a saga, logo depois de criar a peça (conector interno), o botão
// "Desenhar de novo" da tela e a própria edição de slide (direto, sem HTTP).

import { jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { chat, LlmError } from '../_shared/llm.ts';
import { CONECTOR_USUARIO, usuarioDoConector } from '../_shared/conector-interno.ts';
import { recusaPecaAprovada, temPapel, MSG_SEM_PAPEL } from '../_shared/papel.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import type { TweetCardSlide } from '../_shared/types.ts';
import { inteiroRodando } from '../_shared/slide-inteiro-job.ts';
import { imagemDeFundoDasCamadas } from '../_shared/ajuste-manual.ts';
import {
  assinaturaDoSlide,
  CAMADAS_SCHEMA,
  camadasSystem,
  ajusteDepoisDoDesenhoDaTela,
  ajusteSemImagens,
  comGrafismosNovos,
  fotoUmaVez,
  grafismosNovos,
  mudancasDaPlanta,
  plantaParaCamadas,
  semImagensExcluidas,
  camadasUser,
  comFeito,
  comNovosAlvos,
  fontesLimpas,
  imagensDoSlide,
  semAtrasSemFigura,
  textosDoSlide,
  TENTATIVAS_DO_DESENHO,
  validarCamadas,
  VERSAO_CAMADAS,
  type CamadasDoSlide,
  type CamadasJob,
} from '../_shared/slide-camadas.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const LARGURA = 1080;
/** O carrossel é desenhado, publicado e exportado em 4:5: o desenho sai nessa medida. */
const ALTURA = 1350;
const CONCORRENCIA = 3;
/** Um desenho em andamento mais velho que isto é considerado morto. */
const JOB_VELHO_MS = 10 * 60_000;

type Service = ReturnType<typeof createServiceClient>;

interface Peca {
  id: string;
  reference_model_id: string | null;
  adapted_content: {
    slides?: TweetCardSlide[];
    camadas?: Record<string, CamadasDoSlide>;
    camadas_job?: CamadasJob;
    /** pedidos que chegaram com o desenho em andamento: índice → pedido ('' = do original) */
    camadas_pendentes?: Record<string, string>;
    /** pilha do Desfazer: o último nível é o slide de antes da edição (editar-slide.ts) */
    edicoes?: Record<string, TweetCardSlide[]>;
  } | null;
}


/** Slide que o desenho em camadas atende: tem planta e não usa as cores e fontes da marca. */
const desenhavel = (slide: TweetCardSlide | undefined) => Boolean(slide?.reference?.plan) && slide?.reference?.usar_marca !== true;

export function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function tipoDaImagem(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp';
  return null;
}

/**
 * Onde estão as imagens dos slides originais do modelo (bucket `renders`). O
 * slide da peça e o do modelo têm o mesmo índice. Exportada para o teste do
 * slide inteiro (slide-inteiro.ts) ler o original do mesmo jeito.
 */
export async function caminhosDoModelo(service: Service, modeloId: string): Promise<string[]> {
  const { data: modelo } = await service.from('reference_models').select('slide_paths').eq('id', modeloId).maybeSingle();
  return ((modelo as { slide_paths?: string[] } | null)?.slide_paths ?? []) as string[];
}

/** Os bytes de um slide original do modelo; null quando não há caminho ou o arquivo sumiu. */
export async function baixarOriginal(service: Service, path: string | undefined): Promise<Uint8Array | null> {
  const { data: blob } = path ? await service.storage.from('renders').download(path) : { data: null };
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

async function desenharUm(
  service: Service,
  slide: TweetCardSlide,
  original: Uint8Array,
  edicao?: { htmlAtual: string; pedido: string; antes?: TweetCardSlide; excluidasAMao?: number; ajustadoAMao?: boolean },
): Promise<CamadasDoSlide | null> {
  const tipo = tipoDaImagem(original);
  if (!tipo) return null;
  const textos = textosDoSlide(slide);
  const imagens = imagensDoSlide(slide);
  const altura = ALTURA;
  const ids = textos.map((t) => t.id);
  const nomes = imagens.map((i) => i.nome);
  // edição (23/11/2026): o pedido manda sobre o original; o redesenho leva a planta
  // nova, o que mudou nela e os grafismos novos (a tela só mostra o que está nas camadas)
  const daEdicao = edicao
    ? {
        htmlAtual: edicao.htmlAtual,
        pedido: edicao.pedido,
        plantaNova: plantaParaCamadas(slide, LARGURA, altura),
        mudancas: mudancasDaPlanta(edicao.antes, slide, LARGURA, altura),
        excluidasAMao: edicao.excluidasAMao,
        ajustadoAMao: edicao.ajustadoAMao,
      }
    : undefined;
  const novos = edicao ? grafismosNovos(edicao.antes, slide) : [];
  let erros: string[] | undefined;
  for (let tentativa = 0; tentativa < TENTATIVAS_DO_DESENHO; tentativa++) {
    const out = await chat({
      role_hint: 'generator',
      schema: CAMADAS_SCHEMA,
      max_tokens: 12000,
      messages: [
        { role: 'system', content: camadasSystem({ edicao: Boolean(daEdicao) }) },
        { role: 'user', content: camadasUser({ largura: LARGURA, altura, textos, imagens, erros, ...(daEdicao ?? {}) }) },
      ],
      images: [
        {
          type: 'text',
          text: daEdicao
            ? 'Slide ORIGINAL do modelo (só referência de estilo para o que o pedido NÃO muda; o pedido vale mais que ele):'
            : 'Slide ORIGINAL (o desenho a recriar):',
        },
        { type: 'image', media_type: tipo, data: base64(original) },
      ],
    });
    const parsed = (out.parsed ?? {}) as { html?: unknown; fontes?: unknown };
    const desenho = semAtrasSemFigura(typeof parsed.html === 'string' ? parsed.html : '', slide);
    const comNovos = novos.length ? comGrafismosNovos(desenho, novos, LARGURA, altura) : desenho;
    // na edição a foto entra uma vez, onde a planta diz (o modelo não repete ela em quadros)
    const html = daEdicao ? fotoUmaVez(comNovos, slide, LARGURA, altura) : comNovos;
    const conferido = validarCamadas(html, ids, nomes);
    if (conferido.ok) {
      return {
        versao: VERSAO_CAMADAS,
        html: conferido.html,
        fontes: fontesLimpas(parsed.fontes),
        largura: LARGURA,
        altura,
        provider: out.provider,
        model: out.model,
        gerado_em: new Date().toISOString(),
      };
    }
    erros = conferido.erros.slice(0, 12);
    console.warn('[slide-camadas] recusado, tentativa', tentativa + 1, erros.join(' | '));
  }
  void service;
  return null;
}

/**
 * O desenho que a tela mandou (a prévia com o ajuste à mão dentro), se passa na mesma
 * conferência do desenho da IA: lista fechada de tags e atributos, um lugar para cada
 * texto, imagens só da lista. Senão, null (o pedido segue do desenho guardado).
 */
export function desenhoDaTela(html: string, slide: TweetCardSlide | undefined): string | null {
  if (!slide || !html.trim()) return null;
  // propriedade própria de CSS (--x: …) levaria texto livre ao pedido da IA
  if (/--[\w-]+\s*:/.test(html)) return null;
  const v = validarCamadas(html, textosDoSlide(slide).map((t) => t.id), imagensDoSlide(slide).map((i) => i.nome));
  if (!v.ok) {
    console.info('[slide-camadas] desenho da tela recusado:', v.erros.slice(0, 4).join(' | '));
    return null;
  }
  return v.html;
}

async function processar(
  service: Service, peca: Peca, indices: number[], slidePaths: string[], pedido?: string,
  /** a prévia com o ajuste à mão dentro: o redesenho do pedido parte dela */
  daTela?: string,
) {
  let slides = peca.adapted_content?.slides ?? [];
  // os alvos que estavam na fila de redesenho (trabalho anterior caiu antes deles) entram com o
  // pedido deles e saem da fila na primeira gravação: senão seriam desenhados duas vezes
  const naFila = (peca.adapted_content?.camadas_pendentes ?? {}) as Record<string, string>;
  const daFila = indices.filter((k) => String(k) in naFila);
  let tirarDaFila: number[] | null = daFila.length ? daFila : null;
  let pedidos: Record<number, string | undefined> = Object.fromEntries(
    indices.map((k) => [k, pedido ?? (naFila[String(k)] || undefined)]),
  );
  /** slides cujo redesenho partiu da prévia com o ajuste à mão dentro */
  const cozidos = new Set<number>();
  // a prévia vale só para o pedido deste slide (as rodadas de pendência partem do guardado)
  let daTelaAgora = indices.length === 1 ? daTela : undefined;
  // `job` é trocado (não mexido) pelos ajudantes puros; a fila grava sempre o de agora
  let job: CamadasJob = {
    status: 'running', total: indices.length, done: 0, started_at: new Date().toISOString(), falhas: [],
    alvos: [...indices], feitos: [],
  };
  // gravação em fila: um slide de cada vez, lendo as camadas de agora (a edição pode ter tirado uma)
  let fila: Promise<unknown> = Promise.resolve();
  // o slide como estava quando o desenho começou: se mudar no meio (edição,
  // desfazer), o resultado é velho e o slide volta para a fila
  const assinaturas = new Map<number, string>(indices.map((k) => [k, assinaturaDoSlide(slides[k])]));
  // o desenho de cada slide quando este começou: se outro tomou o lugar no meio (o Desfazer
  // devolveu o de antes), o resultado daqui é velho e não grava nem volta para a fila
  const desenhoDoInicio = (c: Peca['adapted_content'], k: number) => {
    const d = c?.camadas?.[String(k)] as (CamadasDoSlide & { restaurado_em?: string }) | undefined;
    return d ? `${d.gerado_em}|${d.restaurado_em ?? ''}` : null;
  };
  const inicio = new Map<number, string | null>(indices.map((k) => [k, desenhoDoInicio(peca.adapted_content, k)]));
  const gravar = (index: number | null, camadas: CamadasDoSlide | null) => {
    fila = fila
      .then(async () => {
        const { data } = await service.from('content_pieces').select('adapted_content').eq('id', peca.id).maybeSingle();
        const fresco = (data as { adapted_content?: Peca['adapted_content'] } | null)?.adapted_content ?? null;
        const mapa = { ...(fresco?.camadas ?? {}) } as Record<string, CamadasDoSlide>;
        // carimbo de atividade: o trabalho que segue andando (rodadas de pendência num
        // carrossel grande) não é dado como parado pelo started_at antigo
        job.atualizado_em = new Date().toISOString();
        const patch: Record<string, unknown> = { camadas: mapa, camadas_job: job };
        if (index === null && tirarDaFila) {
          const resto = { ...(fresco?.camadas_pendentes ?? {}) } as Record<string, string>;
          for (const k of tirarDaFila) delete resto[String(k)];
          patch.camadas_pendentes = resto;
          tirarDaFila = null;
        }
        if (index !== null && inicio.has(index) && desenhoDoInicio(fresco, index) !== inicio.get(index)) {
          console.info('[slide-camadas] slide', index, 'trocou de desenho no meio; resultado descartado');
          // o slide já tem um desenho mais novo (o Desfazer devolveu o de antes): não falta
          job = comFeito(job, index);
          patch.camadas_job = job;
        } else if (index !== null) {
          const mudou = assinaturas.has(index) && assinaturaDoSlide(fresco?.slides?.[index]) !== assinaturas.get(index);
          if (mudou) {
            // o slide mudou no meio: refaz depois. Pendência que já chegou (outra edição
            // ou o desfazer) fica como está; senão, o pedido desta rodada não se perde
            const fila = { ...(fresco?.camadas_pendentes ?? {}) };
            if (!(String(index) in fila)) fila[String(index)] = pedidos[index] ?? '';
            patch.camadas_pendentes = fila;
          } else if (camadas) {
            mapa[String(index)] = camadas;
            job = comFeito(job, index);
            patch.camadas_job = job;
            // redesenho com pedido: os nomes das imagens e dos grafismos seguem a ordem do
            // desenho, que é outro agora; o ajuste à mão deles sai (o dos textos fica)
            const slideFresco = fresco?.slides?.[index] as { ajustes?: { manual?: unknown } } | undefined;
            if (pedidos[index] && slideFresco?.ajustes?.manual) {
              // partiu da prévia: o ajuste à mão inteiro já está no desenho novo
              const manual = cozidos.has(index)
                ? ajusteDepoisDoDesenhoDaTela(slideFresco.ajustes.manual)
                : ajusteSemImagens(slideFresco.ajustes.manual);
              const ajustes = { ...slideFresco.ajustes } as Record<string, unknown>;
              if (manual) ajustes.manual = manual;
              else delete ajustes.manual;
              const novo = { ...slideFresco } as Record<string, unknown>;
              if (Object.keys(ajustes).length) novo.ajustes = ajustes;
              else delete novo.ajustes;
              const lista = [...(fresco?.slides ?? [])];
              lista[index] = novo as unknown as TweetCardSlide;
              patch.slides = lista;
            }
          } else delete mapa[String(index)];
        }
        const { error } = await service.rpc('merge_piece_adapted_content', { _piece_id: peca.id, _patch: patch });
        if (error) console.warn('[slide-camadas] gravação falhou:', error.message);
      })
      // uma gravação que falha não trava as próximas
      .catch((err) => console.warn('[slide-camadas] gravação falhou:', err instanceof Error ? err.message : err));
    return fila;
  };
  await gravar(null, null);
  let parar: string | null = null;
  let i = 0;
  const trabalhador = async () => {
    while (i < indices.length && !parar) {
      const index = indices[i++];
      let camadas: CamadasDoSlide | null = null;
      try {
        const original = await baixarOriginal(service, slidePaths[index]);
        const atual = peca.adapted_content?.camadas?.[String(index)]?.html;
        const p = pedidos[index];
        const pilha = peca.adapted_content?.edicoes?.[String(index)];
        const antes = Array.isArray(pilha) && pilha.length ? pilha[pilha.length - 1] : undefined;
        // o que a pessoa excluiu à mão sai do desenho que a IA vê (senão ela traz de volta)
        const manual = (slides[index] as { ajustes?: { manual?: { ocultos?: string[] } } } | undefined)?.ajustes?.manual;
        // decisão do Samuel (24/11, "MANTER"): com o desenho da tela, o pedido parte do slide
        // como a pessoa deixou à mão; sem ele, do guardado sem as imagens que ela excluiu
        const cozido = Boolean(daTelaAgora) && Boolean(p);
        const visto = cozido
          // o que a pessoa excluiu à mão já saiu da prévia; a IA é avisada para não trazer de volta
          ? { html: daTelaAgora!, tiradas: (manual?.ocultos ?? []).filter((o) => o.startsWith('img:') || o.startsWith('g:')).length }
          : atual
            ? semImagensExcluidas(atual, manual?.ocultos, imagemDeFundoDasCamadas(atual, LARGURA, ALTURA))
            : null;
        if (cozido) cozidos.add(index);
        else cozidos.delete(index);
        const edicao = p && visto
          ? { htmlAtual: visto.html, pedido: p, antes, excluidasAMao: visto.tiradas, ajustadoAMao: cozido }
          : undefined;
        if (original) camadas = await desenharUm(service, slides[index], original, edicao);
      } catch (err) {
        console.warn('[slide-camadas] slide', index, err instanceof Error ? err.message : err);
        // IA que não lê imagem: nenhum slide vai dar; para e diz por quê
        if (err instanceof LlmError && err.code === 'invalid_config') parar = err.message;
      }
      job.done++;
      if (!camadas) job.falhas = [...(job.falhas ?? []), index];
      await gravar(index, camadas);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, indices.length) }, trabalhador));
  daTelaAgora = undefined;
  // pedidos que chegaram durante o desenho (edição ou desfazer de um slide): um de cada vez
  for (let rodada = 0; rodada < 5 && !parar; rodada++) {
    await fila;
    const { data } = await service.from('content_pieces').select('adapted_content').eq('id', peca.id).maybeSingle();
    const fresco = (data as { adapted_content?: Peca['adapted_content'] } | null)?.adapted_content ?? null;
    const pendentes = fresco?.camadas_pendentes ?? {};
    const novos = Object.keys(pendentes).map(Number).filter((k) => Number.isInteger(k) && desenhavel(fresco?.slides?.[k]));
    for (const k of novos) {
      assinaturas.set(k, assinaturaDoSlide(fresco?.slides?.[k]));
      inicio.set(k, desenhoDoInicio(fresco, k));
    }
    if (novos.length) {
      job = comNovosAlvos(job, novos);
      job.total += novos.length;
      job.atualizado_em = new Date().toISOString();
    }
    // a fila sai na MESMA escrita em que os slides dela viram alvos: se a função cair
    // no meio desta rodada, "Desenhar de novo" ainda sabe que eles faltam
    await service.rpc('merge_piece_adapted_content', {
      _piece_id: peca.id,
      _patch: { camadas_pendentes: {}, ...(novos.length ? { camadas_job: job } : {}) },
    });
    if (!novos.length) break;
    peca = { ...peca, adapted_content: fresco };
    slides = fresco?.slides ?? slides;
    pedidos = Object.fromEntries(novos.map((k) => [k, pendentes[String(k)] || undefined]));
    indices.splice(0, indices.length, ...novos);
    i = 0;
    await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, novos.length) }, trabalhador));
  }
  job.status = parar ? 'error' : 'done';
  job.ended_at = new Date().toISOString();
  if (parar) job.erro = parar;
  await gravar(null, null);
}

/**
 * Começa (ou põe na fila) o desenho em camadas de uma peça. Já autenticado por
 * quem chama. Devolve a resposta HTTP pronta.
 */
export async function iniciarCamadas(
  service: Service,
  pieceId: string,
  opts: { indices?: number[]; pedido?: string; usuario?: string | null; desenhoNaTela?: string; desenhoDe?: string } = {},
): Promise<Response> {
  const { data } = await service.from('content_pieces').select('id, status, reference_model_id, adapted_content').eq('id', pieceId).maybeSingle();
  const peca = data as (Peca & { status: string }) | null;
  if (!peca) return errorResponse(404, 'not_found', 'Peça não encontrada.');
  // peça aprovada ou publicada só muda com admin (a mesma regra da edição de slide)
  if (opts.usuario) {
    const recusa = await recusaPecaAprovada(service, opts.usuario, peca.status);
    if (recusa) return errorResponse(403, 'forbidden', recusa);
  }
  if (!peca.reference_model_id) return errorResponse(400, 'invalid_input', 'A peça não veio de um modelo.');
  const slides = peca.adapted_content?.slides ?? [];
  const pedidos = Array.isArray(opts.indices)
    ? opts.indices.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < slides.length)
    : slides.map((_, k) => k);
  const indices = [...new Set(pedidos)].filter((k) => desenhavel(slides[k]));
  if (!indices.length) return jsonResponse({ status: 'nada', total: 0 });
  // a peça inteira sendo criada como imagem (slide-inteiro.ts, lote 3): o desenho espera ela
  // terminar; no fim, a própria cadeia pede o desenho dos slides que ficaram sem imagem
  if (inteiroRodando((peca.adapted_content as { inteiro_job?: unknown } | null)?.inteiro_job)) {
    return errorResponse(409, 'busy', 'Os slides estão sendo criados como imagem. Espere terminar para desenhar de novo.');
  }
  // pedido da edição de um slide: só com um slide, e curto
  const pedido = typeof opts.pedido === 'string' && indices.length === 1 ? opts.pedido.trim().slice(0, 1500) : '';
  const job = peca.adapted_content?.camadas_job;
  if (job?.status === 'running' && Date.now() - Date.parse(job.atualizado_em ?? job.started_at) < JOB_VELHO_MS) {
    // desenho em andamento: o pedido de um slide entra na fila e é feito no fim dele
    if (!Array.isArray(opts.indices)) return errorResponse(409, 'busy', 'O desenho destes slides já está em andamento.');
    const fila = { ...(peca.adapted_content?.camadas_pendentes ?? {}) };
    for (const k of indices) fila[String(k)] = pedido;
    await service.rpc('merge_piece_adapted_content', { _piece_id: peca.id, _patch: { camadas_pendentes: fila } });
    return jsonResponse({ status: 'na_fila', total: indices.length }, 202);
  }
  const slidePaths = await caminhosDoModelo(service, peca.reference_model_id);
  if (!slidePaths.length) return errorResponse(409, 'invalid_state', 'O modelo não tem mais as imagens dos slides.');
  // o desenho da prévia com o ajuste à mão (só num pedido de um slide, e só se passa na conferência)
  // e só se a prévia saiu do desenho guardado de agora (outra aba ou um desenho que chegou
  // depois não deixam um pedido partir de um desenho velho)
  const guardado = peca.adapted_content?.camadas?.[String(indices[0])] as (CamadasDoSlide & { restaurado_em?: string }) | undefined;
  const deAgora = guardado ? `${guardado.gerado_em}|${guardado.restaurado_em ?? ''}` : null;
  const daTela = pedido && opts.desenhoNaTela && opts.desenhoDe === deAgora
    ? desenhoDaTela(opts.desenhoNaTela, peca.adapted_content?.slides?.[indices[0]])
    : null;
  const trabalho = processar(service, peca, indices, slidePaths, pedido || undefined, daTela ?? undefined).catch((err) => console.error('[camadas]', err));
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(trabalho);
  else await trabalho;
  // da_tela: o redesenho parte da prévia com o ajuste à mão (a edição diz se algo se perde)
  return jsonResponse({ status: 'iniciado', total: indices.length, da_tela: Boolean(daTela) }, 202);
}

/**
 * A ação `camadas` do edit-slide, vinda de fora: a saga (conector interno) ou o
 * botão "Desenhar de novo" (conta com papel, na cota da edição de slide).
 */
export async function atenderCamadas(req: Request, body: Record<string, unknown>): Promise<Response> {
  const service = createServiceClient();
  const conector = req.headers.has(CONECTOR_USUARIO) ? await usuarioDoConector(req, service) : null;
  let usuario: string | null = null;
  if (!conector) {
    const user = await getUser(req);
    if (!user) return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    usuario = user.id;
    if (!(await temPapel(service, user.id))) return errorResponse(403, 'forbidden', MSG_SEM_PAPEL);
    const cheio = await enforceRateLimit(user.id, 'edit-slide');
    if (cheio) return cheio;
  }
  const id = typeof body.piece_id === 'string' ? body.piece_id : '';
  if (!/^[0-9a-f-]{36}$/.test(id)) return errorResponse(400, 'invalid_input', 'Peça inválida.');
  return await iniciarCamadas(service, id, {
    indices: Array.isArray(body.indices) ? (body.indices as unknown[]).map(Number) : undefined,
    pedido: typeof body.pedido === 'string' ? body.pedido : undefined,
    usuario,
  });
}
