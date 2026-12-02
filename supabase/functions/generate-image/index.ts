// generate-image — imagem IA de uma peça (ou de um brief avulso) no bucket `renders`.
// Contrato: docs/07-contratos-backend.md §3.5 e §6 ("divisão de responsabilidade no render").
//
// Deploy config: verify_jwt = true
//   (supabase/config.toml → [functions.generate-image] verify_jwt = true;
//    deploy via Lovable MCP — 07-contratos-backend.md §9)
//
// POST { piece_id }                                → 200 { path, signed_url }
// POST { image_brief }                             → 200 { path, signed_url }   (brief avulso)
// POST { piece_id, scope: 'slides', slide_indexes? } → 200 { started: true, total }
//
// scope 'slides' (carrossel): direção de arte em UMA chamada LLM (style bible +
// brief por slide, consistência visual do deck) e geração das fotos em BACKGROUND
// (EdgeRuntime.waitUntil) — progresso em adapted_content.slide_images_job e paths
// em adapted_content.slides[i].image_path, acompanhados via Realtime (UPDATE em
// content_pieces). Cada imagem consome 1 unidade do rate limit generate-image.
// slide_indexes regenera só os slides pedidos (reusa o brief salvo no slide).
// Slide com `image_base_path` (edit-slide, foto "a_partir_de", 13/11/2026): a
// foto nova é criada A PARTIR da foto de base, que segue como referência ao
// modelo de imagem, e o brief diz o que muda. Modelo que não parte de foto (Grok
// Imagine, dall-e): o slide falha com o aviso de qual modelo usar e a foto que
// estava fica; nunca sai uma foto qualquer no lugar.
// `reforco: true` (opcional, 14/11/2026; só vale para slide com `image_base_path`):
// segunda tentativa pedida pela tela quando a conferência da foto (edit-slide,
// `conferir_foto`) disse que a primeira manteve a composição da base. O pedido ao
// modelo manda recompor a cena, mantendo só o sujeito e o estilo.
// Peça de modelo de referência: a foto é pedida quadrada e a caixa do slide corta
// pelo centro; o pedido diz qual faixa da imagem aparece (faixaVisivel). Com foto
// de base, o modelo incluso devolve a PROPORÇÃO DA BASE (medido em 14/11/2026:
// base paisagem → foto 1344×768 numa capa 4:5): a base segue ao modelo já cortada
// na forma da caixa da foto, como a tela corta (cover, centrado), e o pedido diz
// que a imagem aparece inteira. Proporção da saída fora do esperado vai para o log.
// Sem slide_indexes: carrossel gera SÓ a capa (o miolo é render do design system
// e descartaria a foto); stories/post geram todas as unidades, que exibem foto.
// scope 'slides' (fotos e arte de fundo) → 409 invalid_state enquanto a peça inteira
// é criada como imagem (edit-slide, ação slide_inteiro, lote 3 de
// docs/slide-inteiro-plano.md): foto e slide inteiro nunca para o mesmo slide.
//
// REGRA INEGOCIÁVEL (07 §6): o tweet-card é render CLIENT-SIDE determinístico
// (React + tokens do brand kit → PNG, upload direto do frontend, path em
// content_pieces.render_path). Esta função gera EXCLUSIVAMENTE imagens de IA
// (insumo do card) — nunca desenha card e NUNCA escreve em render_path.
// Com piece_id (single), o path é mesclado em adapted_content.image_path.
//
// Prompt = brief (+ style bible no batch) + brand_kit.negative_constraints[] +
// direção visual do adapter (aspect ratio do canal). O provider vem do papel
// 'image' do resolveProvider; a direção de arte usa o papel 'generator'.

import {
  COVER_ART_SCHEMA,
  artPhotoDirection,
  artUsesPhoto,
  buildCoverPrompt,
  normalizeArt,
  type CarouselArt,
  type CoverArt,
} from '../_shared/carousel-art.ts';
import { handlePreflight, jsonResponse, errorResponse } from '../_shared/cors.ts';
import { createServiceClient, getUser } from '../_shared/supabase.ts';
import { enforceRateLimit } from '../_shared/rate-limit.ts';
import {
  chat, FundoRecusadoError, MSG_IMAGEM_RECUSADA, generateImage, generateImageWith, imagemAceitaReferencia, imagemObedeceAoTamanho, imagemTemFundoTransparente, LlmError,
  resolveProvider, semApiPaga, TamanhoRecusadoError, visionJson, type ImageParams, type ImageReference, type ImageResult,
} from '../_shared/llm.ts';
import { baixarArquivo } from '../_shared/arquivos.ts';
import {
  caixaDaFoto, caminhoDaBase, corteParaACaixa, erroDoLoteDeFotos, familiaDeImagem, larguraPorAltura, linhaDoEnquadramento, msgSemReferencia, naProporcao,
  saidaIncertaComBase, saidaSegueABase,
  promptDaFotoBase, proporcaoDaCaixa, proporcaoDoTamanho, proporcaoEsperada, tamanhoDoDestino,
} from '../_shared/foto-base.ts';
import { INCLUSO_TEXTO } from '../_shared/modelos-inclusos.ts';
import { sniffImageType } from '../_shared/reference-slot.ts';
import {
  ANCHOR_SCHEMA, anchorInstructions, anchorRequest, calloutOf, parseAnchor, photoToSlide, reanchor, restoreDecorativeArrows,
} from '../_shared/reference-anchor.ts';
import { cutoutPhotoPrompt, plantPhotoPrompt } from '../_shared/reference-carousel.ts';
import { semMarcas } from '../_shared/reference-plan.ts';
import {
  BACKGROUND_CHECK_SCHEMA,
  backgroundCheckInstructions,
  backgroundPrompt,
  backgroundTargets,
  hasStrips,
  parseBackgroundCheck,
  PHOTO_CHECK_SCHEMA,
  parsePhotoCheck,
  photoCheckInstructions,
  photoCheckRequest,
  photoRetryHint,
} from '../_shared/reference-photo-check.ts';
import {
  checkBars, fotoLeve, imageSize, orientacaoExif, recortarImagem, recortePronto, toBase64, webpSize,
} from '../_shared/reference-images.ts';
import { getAdapter } from '../_shared/adapters/base.ts';
import { aspectoDaFoto, LOTE_PARADO_MINUTOS, type AspectoDaFoto } from '../_shared/fotos-automaticas.ts';
import type { AspectRatio } from '../_shared/render-spec.ts';
import type {
  BrandKitContent,
  ChannelType,
  CoreContent,
  SlideImageComposition,
  SlideImagesJob,
  StoryFrame,
  TweetCardSlide,
} from '../_shared/types.ts';
// deploy: 3adc0bb — capa como peça de arte (cover_art + gemini-3-pro-image)

declare const EdgeRuntime: { waitUntil(promise: Promise<unknown>): void } | undefined;

const RENDERS_BUCKET = 'renders';
/** Validade da signed URL devolvida ao frontend. */
const SIGNED_URL_TTL_SECONDS = 3600;
const MAX_BRIEF_CHARS = 4000;
/** Imagens geradas em paralelo no batch (gateway aguenta; DB write é serializado). */
const BATCH_CONCURRENCY = 2;
/** Foto recusada por limite de uso do provedor: quantas vezes esperar e por quanto tempo. */
const RATE_WAITS = 2;
const RATE_WAIT_MS = 25_000;
/** Teto de esperas no lote inteiro: um lote todo recusado não fica minutos pendurado. */
const RATE_WAITS_BATCH = 4;
const RATE_WAIT_UNTIL_MS = 180_000;
/** Um batch `running` mais velho que isto é considerado morto (pode reiniciar). */
// o mesmo prazo da tela e da retomada do lote parado (fotos-automaticas.ts)
const BATCH_STALE_MINUTES = LOTE_PARADO_MINUTOS;

/** Quem gera a imagem: a IA de Imagem do papel, ou a já resolvida para o lote. */
type GerarImagem = (params: ImageParams) => Promise<ImageResult>;

/** Tamanhos aceitos pela família gpt-image, por aspect ratio do canal. */
const SIZE_BY_ASPECT: Record<AspectoDaFoto, string> = {
  '1:1': '1024x1024',
  '4:5': '1024x1536',
  '9:16': '1024x1536',
  '16:9': '1536x1024',
  '4:3': '1536x1024',
};

interface GenerateImageRequest {
  piece_id?: unknown;
  image_brief?: unknown;
  scope?: unknown;
  slide_indexes?: unknown;
  composition?: unknown;
  /** peça de modelo sem nenhum slide de foto: gera só a arte de fundo */
  background_only?: unknown;
  /** segunda tentativa de foto criada a partir de outra: recompor a cena (só slide com image_base_path) */
  reforco?: unknown;
}

interface PieceRow {
  id: string;
  channel_type: ChannelType;
  core_content: CoreContent | null;
  adapted_content: Record<string, unknown> | null;
}

import { CONECTOR_USUARIO, usuarioDoConector } from '../_shared/conector-interno.ts';
import { MSG_SEM_PAPEL, recusaPecaAprovada, temPapel } from '../_shared/papel.ts';
import { inteiroRodando } from '../_shared/slide-inteiro-job.ts';

async function atender(req: Request): Promise<Response> {
  const preflight = handlePreflight(req);
  if (preflight) return preflight;

  if (req.method !== 'POST') {
    return errorResponse(405, 'invalid_input', 'Use POST.');
  }

  try {
    const conector = await usuarioDoConector(req, createServiceClient());
    const user = conector ? { id: conector } : await getUser(req);
    if (!user) {
      return errorResponse(401, 'unauthorized', 'Sessão inválida ou ausente.');
    }
    // conta sem papel na instância não gera imagem (o conector já responde por um admin)
    if (!conector && !(await temPapel(createServiceClient(), user.id))) {
      return errorResponse(403, 'forbidden', MSG_SEM_PAPEL);
    }

    let body: GenerateImageRequest;
    try {
      body = (await req.json()) as GenerateImageRequest;
    } catch (_err) {
      return errorResponse(400, 'invalid_input', 'Body JSON inválido.');
    }

    const pieceId = typeof body.piece_id === 'string' ? body.piece_id.trim() : '';
    const rawBrief = typeof body.image_brief === 'string' ? body.image_brief.trim() : '';

    // ── Batch de fotos por slide (carrossel) ────────────────────────────────
    if (body.scope === 'slides') {
      if (!pieceId) {
        return errorResponse(400, 'invalid_input', "scope 'slides' exige piece_id.");
      }
      if (
        body.composition !== undefined &&
        body.composition !== 'background' &&
        body.composition !== 'inline'
      ) {
        return errorResponse(400, 'invalid_input', "composition deve ser 'background' ou 'inline'.");
      }
      const composition = (body.composition ?? 'background') as SlideImageComposition;
      if (body.background_only === true) return await startBackgroundOnly(user.id, pieceId);
      return await startSlidesBatch(user.id, pieceId, body.slide_indexes, composition, body.reforco === true);
    }

    // ── Caminho single (inalterado): 1 imagem por chamada ───────────────────
    // Cota por usuário: esta operação gasta crédito de IA (migration 202607300013).
    const limited = await enforceRateLimit(user.id, 'generate-image');
    if (limited) return limited;

    // Exatamente um dos dois campos (07 §3.5).
    if (pieceId && rawBrief) {
      return errorResponse(
        400,
        'invalid_input',
        'Envie piece_id OU image_brief — nunca os dois.',
      );
    }
    if (!pieceId && !rawBrief) {
      return errorResponse(400, 'invalid_input', 'Envie piece_id ou image_brief.');
    }
    if (rawBrief.length > MAX_BRIEF_CHARS) {
      return errorResponse(
        400,
        'invalid_input',
        `image_brief acima do limite de ${MAX_BRIEF_CHARS} caracteres.`,
      );
    }

    const service = createServiceClient();

    // ── Resolve o brief e o aspect ratio ────────────────────────────────────
    let brief = rawBrief;
    let piece: PieceRow | null = null;
    let aspect: AspectRatio = '1:1';

    if (pieceId) {
      const loaded = await loadPiece(service, pieceId, user.id);
      if (loaded instanceof Response) return loaded;
      piece = loaded;

      const pieceBrief = piece.core_content?.image_brief;
      if (typeof pieceBrief !== 'string' || pieceBrief.trim().length === 0) {
        return errorResponse(
          400,
          'invalid_input',
          'Esta peça não tem image_brief no core_content — o formato não pede imagem de IA.',
        );
      }
      brief = pieceBrief.trim();
      aspect = resolveAspect(piece.channel_type);
    }

    const negativeConstraints = await loadNegativeConstraints(service);
    // a referência de estilo saiu do produto em 03/11 (commit 23fc194); esta chamada ficou
    // para trás e quebrava a imagem avulsa com "loadReferenceDirection is not defined"
    const prompt = buildPrompt(brief, null, negativeConstraints, aspect);

    // ── Geração ─────────────────────────────────────────────────────────────
    const image = await generateImage({ prompt, size: SIZE_BY_ASPECT[aspect] });
    const bytes = decodeBase64(image.b64);
    if (bytes.length === 0) {
      return errorResponse(502, 'provider_error', 'O modelo de imagem retornou um payload vazio.');
    }

    // ── Upload no bucket privado `renders` (service role) ───────────────────
    // Path: {piece_id}/ai-image-{ts}.png — a política renders_insert_authenticated
    // exige que a primeira pasta seja um piece_id existente; o service role
    // bypassa RLS, por isso o prefixo 'briefs/' (brief avulso) é legal aqui e
    // não seria por upload direto do client.
    const path = `${pieceId || 'briefs'}/ai-image-${Date.now()}.png`;
    const uploadError = await uploadPng(service, path, bytes);
    if (uploadError) {
      console.error('[generate-image] falha no upload:', uploadError);
      return errorResponse(500, 'internal_error', 'Falha ao gravar a imagem no bucket renders.');
    }

    const { data: signed, error: signError } = await service.storage
      .from(RENDERS_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signError || !signed?.signedUrl) {
      console.error('[generate-image] falha ao assinar a URL:', signError?.message);
      return errorResponse(500, 'internal_error', 'Imagem gravada, mas falhou ao gerar a signed URL.');
    }

    // ── Merge do path na peça (nunca em render_path — ver cabeçalho) ────────
    // Patch SÓ da chave image_path: snapshot do adapted_content inteiro
    // perderia escritas concorrentes (batch de fotos, export do frontend).
    if (piece) {
      const mergeError = await mergeAdapted(service, piece.id, { image_path: path });
      if (mergeError) {
        // A imagem está no bucket, mas a peça não aponta para ela: responder 200
        // mostrava a imagem na hora e ela sumia ao recarregar.
        console.error('[generate-image] falha ao gravar image_path na peça:', mergeError);
        return errorResponse(500, 'internal_error', 'A imagem foi gerada, mas não deu para salvar na peça. Tente de novo.');
      }
    }

    console.info(
      `[generate-image] ${image.provider}/${image.model} → ${path} (${bytes.length} bytes)`,
    );
    return jsonResponse({ path, signed_url: signed.signedUrl });
  } catch (err) {
    if (err instanceof LlmError) {
      // 402 credits_exhausted · 429 rate_limited · 502 provider_error · 500 invalid_config · 422 image_refused
      return errorResponse(err.status, err.code, err.message);
    }
    console.error('[generate-image] erro inesperado:', err);
    return errorResponse(500, 'internal_error', 'Falha inesperada ao gerar a imagem.');
  }
}

// pelo conector, a imagem nunca sai de chave de API
Deno.serve((req: Request) => (req.headers.has(CONECTOR_USUARIO) ? semApiPaga(() => atender(req)) : atender(req)));

// ── Batch de fotos por slide (carrossel) ─────────────────────────────────────

/**
 * Valida o pedido, roda a direção de arte (1 chamada LLM) e dispara a geração
 * das fotos em background. Resposta imediata; progresso via Realtime.
 */
async function startSlidesBatch(
  userId: string,
  pieceId: string,
  rawIndexes: unknown,
  composition: SlideImageComposition,
  /** segunda tentativa de foto criada a partir de outra (só muda o pedido de slide com image_base_path) */
  reforco = false,
): Promise<Response> {
  const service = createServiceClient();
  const loaded = await loadPiece(service, pieceId, userId);
  if (loaded instanceof Response) return loaded;
  const piece = loaded;
  const ocupada = recusaComSlidesInteiros(piece);
  if (ocupada) return ocupada;

  const target = slideTargetsFor(piece);
  if (!target) {
    return errorResponse(
      400,
      'invalid_input',
      "scope 'slides' só se aplica a canais de card: instagram_carousel, instagram_stories e instagram_post.",
    );
  }
  // `photo_slot: 'none'` significa SEM FOTOGRAFIA NO MIOLO — não "sem capa".
  // A distinção passou a existir quando a capa virou peça de arte com
  // tipografia própria: um design system gráfico continua querendo capa, ela é
  // que não é uma foto. Então em vez de recusar o lote inteiro, o alvo encolhe
  // para a capa; só quando o pedido é exclusivamente de miolo é que sobra 409.
  const brandArt = await loadBrandArt(service);
  const soCapa = target.key === 'slides' && !artUsesPhoto(brandArt);

  const adapted = (piece.adapted_content ?? {}) as { slide_images_job?: SlideImagesJob };
  const slides = target.units;
  if (slides.length === 0) {
    return errorResponse(409, 'invalid_state', 'Esta peça não tem unidades adaptadas para fotos.');
  }

  // slide_indexes: subconjunto explícito (retry pontual) ou todos os slides.
  let targets: number[];
  if (rawIndexes !== undefined) {
    if (
      !Array.isArray(rawIndexes) ||
      rawIndexes.some((i) => typeof i !== 'number' || !Number.isInteger(i)) ||
      rawIndexes.length === 0
    ) {
      return errorResponse(400, 'invalid_input', 'slide_indexes deve ser uma lista de inteiros.');
    }
    const valid = new Set(slides.map((s) => s.index));
    const bad = (rawIndexes as number[]).filter((i) => !valid.has(i));
    if (bad.length > 0) {
      return errorResponse(400, 'invalid_input', `Slides inexistentes: ${bad.join(', ')}.`);
    }
    targets = [...new Set(rawIndexes as number[])].sort((a, b) => a - b);
  } else if (target.key === 'slides') {
    // CARROSSEL: só a CAPA por padrão.
    //
    // O render do carrossel usa a foto exclusivamente no slide 0
    // (`useCoverPhoto = isCover && Boolean(imageUrl)`); o miolo é fundo sólido
    // do design system, por regra da casa. Gerar foto para os slides 2..N era
    // pagar arte que a tela descarta — medido: 10 geradas, 1 exibida.
    // Miolo só ganha foto quando o usuário promove um slide (slide_indexes) —
    // ou quando o carrossel editorial já nasceu com a foto pedida no slide
    // (`visual: 'photo'` + `photo_promoted`), que é o que a tela vai exibir.
    targets = slides
      .filter((s, i) => i === 0 || (s as { photo_promoted?: boolean }).photo_promoted === true)
      .map((s) => s.index);
  } else {
    // Stories e post exibem a foto de TODAS as unidades — o lote inteiro vale.
    targets = slides.map((s) => s.index).sort((a, b) => a - b);
  }

  // Design system gráfico: a capa continua (ela é arte, não foto), o miolo não.
  if (soCapa) {
    const capa = slides[0]?.index;
    const restou = capa === undefined ? [] : targets.filter((i) => i === capa);
    if (restou.length === 0) {
      return errorResponse(
        409,
        'system_without_photo',
        'O design system da marca não usa fotografia no miolo do carrossel — só a capa leva arte. Mude o lugar da foto em Marca > Brand kit para liberar os demais slides.',
      );
    }
    targets = restou;
  }

  // Mudou o alvo de composição? Briefs e style bible do batch anterior foram
  // dirigidos para o OUTRO modo (fundo limpo × cena detalhada) — descarta para
  // a direção de arte rodar de novo no alvo certo.
  const previousComposition = adapted.slide_images_job?.composition ?? 'background';
  if (previousComposition !== composition) {
    // Peça de modelo de referência: o pedido da foto vem da planta (estilo do
    // modelo, onde fica o detalhe, onde fica o texto) e não depende do modo de
    // composição. Apagar aqui fazia a direção de arte reescrevê-lo para o layout
    // editorial ("enquadramento horizontal" numa foto vertical), e a foto saía
    // com faixa de texto inventado (visto em 10/11/2026).
    for (const slide of slides) {
      // foto criada a partir de outra: o brief é a mudança que a pessoa pediu, não sai
      if (!(slide as TweetCardSlide).reference && !(slide as TweetCardSlide).image_base_path) delete slide.image_brief;
    }
  }

  // ── Claim ATÔMICO do batch, ANTES de qualquer trabalho caro ───────────────
  // claim_slide_images_batch (migration 15) é um update condicional: só passa
  // se não há batch `running` fresco. Check-then-act em memória teria janela
  // de segundos (a direção de arte é uma chamada LLM) — duas abas gerariam
  // tudo em dobro.
  const job: SlideImagesJob = {
    status: 'running',
    total: targets.length,
    done: 0,
    alvos: targets,
    feitos: [],
    composition,
    style_bible: previousComposition === composition
      ? (adapted.slide_images_job?.style_bible ?? '')
      : '',
    started_at: new Date().toISOString(),
  };
  const { data: claimed, error: claimError } = await service.rpc('claim_slide_images_batch', {
    _piece_id: piece.id,
    _job: job,
    _stale_minutes: BATCH_STALE_MINUTES,
  });
  if (claimError) {
    return errorResponse(500, 'internal_error', `Falha ao iniciar o batch: ${claimError.message}`);
  }
  if (claimed !== true) {
    return errorResponse(
      409,
      'invalid_state',
      'Já existe uma geração de fotos em andamento para esta peça.',
    );
  }

  // Deste ponto em diante o claim é nosso: qualquer falha precisa soltá-lo
  // (status 'error') para não travar a peça por BATCH_STALE_MINUTES.
  const releaseClaim = async (message: string): Promise<void> => {
    job.status = 'error';
    job.ended_at = new Date().toISOString();
    job.error = message;
    await mergeAdapted(service, piece.id, { slide_images_job: job });
  };

  try {
    const brandVisual = await loadBrandVisual(service, brandArt);

    // ── Direção de arte: garante brief por slide + style bible comum ────────
    // Reusa briefs já salvos nos slides (retry não redireciona a arte); só
    // chama o LLM quando algum slide alvo está sem brief.
    const missing = targets.filter((i) => {
      const s = slides.find((x) => x.index === i);
      return !s?.image_brief?.trim();
    });
    // ...MAS a capa tem contrato próprio (`cover_art`), que não existia antes.
    // MEDIDO: numa peça que já rodara um lote, os briefs e a style bible já
    // estavam salvos, a direção de arte era pulada e a capa caía calada no
    // caminho antigo — a arte com tipografia simplesmente nunca acontecia na
    // maioria das peças. Faltando a direção da capa, o LLM roda de novo.
    const capaIndex = slides[0]?.index;
    const capaNoAlvo = capaIndex !== undefined && targets.includes(capaIndex);
    const semDirecaoDaCapa = capaNoAlvo && !job.cover_art?.headline;
    // Peça de modelo de referência: o brief já vem da planta e a direção de arte
    // do editorial não é usada no pedido da foto. Sem brief faltando, não há o
    // que dirigir (e é uma chamada de IA a menos).
    const todosNaPlanta = targets.every((i) =>
      Boolean((slides.find((x) => x.index === i) as TweetCardSlide | undefined)?.reference),
    );
    // Foto criada a partir de outra (`image_base_path`): o pedido ao modelo é o
    // promptDaFotoBase, que não usa a style bible nem a direção da capa. Com o
    // brief já no slide, dirigir a arte era uma chamada à IA de Texto sem uso.
    const todosComBase = targets.every((i) =>
      Boolean((slides.find((x) => x.index === i) as TweetCardSlide | undefined)?.image_base_path),
    );
    if (missing.length > 0 || (!todosNaPlanta && !todosComBase && (!job.style_bible || semDirecaoDaCapa))) {
      const direction = await directArt(
        piece, slides, brandVisual, composition, brandArt.layout === 'editorial' ? '16:9' : target.aspect,
      );
      job.style_bible = direction.style_bible;
      // guardada no job: um retry pontual não pode redirigir a capa
      if (direction.cover_art.headline) job.cover_art = direction.cover_art;
      for (const b of direction.briefs) {
        const slide = slides.find((s) => s.index === b.index);
        if (slide && !slide.image_brief?.trim()) slide.image_brief = b.brief;
      }
    }

    const stillMissing = targets.filter(
      (i) => !slides.find((s) => s.index === i)?.image_brief?.trim(),
    );
    if (stillMissing.length > 0) {
      await releaseClaim(`Direção de arte não cobriu os slides ${stillMissing.join(', ')}.`);
      return errorResponse(
        502,
        'provider_error',
        `A direção de arte não cobriu os slides ${stillMissing.join(', ')} — tente de novo.`,
      );
    }

    // Briefs + style bible persistidos (patch só das NOSSAS chaves).
    const startError = await mergeAdapted(service, piece.id, targetPatch(target, job));
    if (startError) {
      await releaseClaim(`Falha ao persistir a direção de arte: ${startError}`);
      return errorResponse(500, 'internal_error', `Falha ao iniciar o batch: ${startError}`);
    }
  } catch (err) {
    const message = err instanceof LlmError ? err.message : 'Falha na direção de arte.';
    await releaseClaim(message);
    if (err instanceof LlmError) return errorResponse(err.status, err.code, err.message);
    throw err;
  }

  const task = runSlidesBatch(
    service,
    userId,
    piece.id,
    target,
    job,
    targets,
    brandArt,
    reforco,
  ).catch(
    async (err) => {
      console.error(`[generate-image] batch da peça ${piece.id} falhou:`, err);
      await releaseClaim('Falha inesperada no batch de fotos.').catch(() => {});
    },
  );
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime) {
    EdgeRuntime.waitUntil(task);
  } else {
    void task;
  }

  return jsonResponse({ started: true, total: targets.length, piece_id: piece.id });
}

/**
 * Peça de modelo de referência sem nenhum slide de foto: o lote de fotos não
 * roda, então a arte de fundo é gerada sozinha (visto em 11/11/2026: a peça só
 * de texto saía na cor lisa). Responde na hora; a tela recebe pelo Realtime.
 */
async function startBackgroundOnly(userId: string, pieceId: string): Promise<Response> {
  const service = createServiceClient();
  const loaded = await loadPiece(service, pieceId, userId);
  if (loaded instanceof Response) return loaded;
  const ocupada = recusaComSlidesInteiros(loaded);
  if (ocupada) return ocupada;
  const target = slideTargetsFor(loaded);
  if (!target || target.key !== 'slides' || !backgroundTargets(target.units as TweetCardSlide[])) {
    return jsonResponse({ started: false, total: 0, piece_id: pieceId });
  }
  const task = gerarFundo(service, userId, pieceId, target.units as TweetCardSlide[])
    .then(async () => {
      const error = await mergeAdapted(service, pieceId, { slides: target.units });
      if (error) console.error(`[generate-image] ${pieceId}: falha ao gravar a arte de fundo:`, error);
    })
    .catch((err) =>
      console.warn(`[generate-image] ${pieceId}: arte de fundo não saiu:`, err instanceof Error ? err.message : String(err)));
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime) EdgeRuntime.waitUntil(task);
  else void task;
  return jsonResponse({ started: true, total: 0, piece_id: pieceId });
}

/** Teto da foto de base que segue ao modelo de imagem. */
const BASE_MAX_BYTES = 8 * 1024 * 1024;

/**
 * A foto de base de um slide (`image_base_path`), para o modelo de imagem criar a
 * nova a partir dela. Só vale caminho da pasta da própria peça. null = não deu.
 */
async function baixarBase(
  service: ReturnType<typeof createServiceClient>,
  pieceId: string,
  caminho: unknown,
): Promise<ImageReference | null> {
  const seguro = caminhoDaBase(pieceId, caminho);
  if (!seguro) return null;
  try {
    const bytes = new Uint8Array(await (await baixarArquivo(service, RENDERS_BUCKET, seguro)).arrayBuffer());
    const tipo = sniffImageType(bytes);
    if (!tipo || bytes.byteLength > BASE_MAX_BYTES) return null;
    return { media_type: tipo, data: toBase64(bytes) };
  } catch (err) {
    console.warn(`[generate-image] ${pieceId}: foto de base não abriu:`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

/**
 * A base na forma da caixa da foto do slide: o mesmo corte que a tela faz (cover,
 * centrado), para o modelo ver o que a pessoa vê. Só corta, nunca aumenta. Base
 * que não abre ou não corta segue inteira (`naCaixa: false`): a foto nunca cai
 * por causa disto.
 */
async function baseNaFormaDaCaixa(
  base: ImageReference,
  proporcao: number | null,
  pieceId: string,
  index: number,
): Promise<{ referencia: ImageReference; naCaixa: boolean }> {
  if (!proporcao) return { referencia: base, naCaixa: false };
  try {
    const bytes = decodeBase64(base.data);
    const tamanho = base.media_type === 'image/webp' ? webpSize(bytes) : imageSize(bytes);
    if (!tamanho) return { referencia: base, naCaixa: false };
    // JPEG que o visor gira ou espelha (EXIF): a largura e a altura do arquivo não são
    // as que a pessoa vê, e o corte sairia no lugar errado. Segue inteira.
    const orientacao = orientacaoExif(bytes);
    if (orientacao !== null && orientacao !== 1) {
      console.info(`[generate-image] ${pieceId}: base do slide ${index} tem orientação EXIF ${orientacao}; segue inteira`);
      return { referencia: base, naCaixa: false };
    }
    const corte = corteParaACaixa(tamanho, proporcao);
    // já está na proporção da caixa: segue como veio
    if (!corte) return { referencia: base, naCaixa: true };
    const cortada = await recortarImagem(bytes, corte);
    if (!cortada) {
      console.warn(`[generate-image] ${pieceId}: base do slide ${index} (${tamanho.width}×${tamanho.height}) não pôde ser cortada para a caixa; segue inteira`);
      return { referencia: base, naCaixa: false };
    }
    console.info(`[generate-image] ${pieceId}: base do slide ${index} cortada de ${tamanho.width}×${tamanho.height} para ${cortada.width}×${cortada.height} (caixa ${proporcao.toFixed(3)})`);
    return { referencia: { media_type: 'image/jpeg', data: toBase64(cortada.bytes) }, naCaixa: true };
  } catch (err) {
    console.warn(`[generate-image] ${pieceId}: corte da base do slide ${index} falhou:`, err instanceof Error ? err.message : String(err));
    return { referencia: base, naCaixa: false };
  }
}

/** Patch de topo em adapted_content via RPC (nunca snapshot — lost update). */
async function mergeAdapted(
  service: ReturnType<typeof createServiceClient>,
  pieceId: string,
  patch: Record<string, unknown>,
): Promise<string | null> {
  const { data, error } = await service.rpc('merge_piece_adapted_content', {
    _piece_id: pieceId,
    _patch: patch,
  });
  if (error) return error.message;
  if (data !== true) return 'peça não encontrada para o merge';
  return null;
}

/**
 * Gera as fotos dos slides alvo com concorrência limitada. Escritas no banco são
 * SERIALIZADAS (uma promise-chain) e sempre PATCHES de topo (slides +
 * slide_images_job via merge_piece_adapted_content) — nunca snapshot do
 * adapted_content inteiro, que perderia escritas concorrentes de outros
 * escritores (export do frontend em slide_renders, imagem única em image_path).
 * Cada imagem consome 1 unidade do rate limit.
 */
async function runSlidesBatch(
  service: ReturnType<typeof createServiceClient>,
  userId: string,
  pieceId: string,
  target: SlideTarget,
  job: SlideImagesJob,
  targets: number[],
  /** Arte da marca — decide a linguagem fotográfica. */
  art: CarouselArt,
  /** segunda tentativa da foto criada a partir de outra: o pedido manda recompor a cena */
  reforco = false,
): Promise<void> {
  const slides = target.units;
  const brandVisual = await loadBrandVisual(service, art);
  const failed: number[] = [];
  let fatal: string | null = null;
  // A IA de Imagem é resolvida UMA vez por lote: o tamanho, o pedido e todas as
  // chamadas (a foto, a nova tentativa da tarja e a da conferência) usam a mesma
  // configuração, mesmo que alguém troque a IA em Ajustes no meio do lote.
  let modeloDoLote: ReturnType<typeof resolveProvider> | null = null;
  // A OpenAI recusou o tamanho da caixa neste lote: os slides seguintes já pedem
  // no tamanho de antes, sem gastar uma chamada recusada cada um.
  let tamanhoRecusadoNoLote = false;
  // A OpenAI recusou o fundo transparente neste lote: os recortes seguintes já
  // pedem o sujeito sobre branco, e o servidor tira o fundo.
  let fundoRecusadoNoLote = false;
  // o primeiro motivo de falha: em frase para a tela e cru para o diagnóstico
  let motivo: string | null = null;
  let detalhe: string | null = null;
  // fotos que a IA de Imagem recusou (segurança, moderação): contadas à parte, para a
  // frase da recusa só valer quando o lote inteiro falhou por ela
  const recusados = new Set<number>();

  // Fila de escrita: cada persist envia o patch das chaves do batch, em ordem.
  let writeChain: Promise<void> = Promise.resolve();
  const persist = (): Promise<void> => {
    writeChain = writeChain.then(async () => {
      const error = await mergeAdapted(service, pieceId, targetPatch(target, job));
      if (error) console.error(`[generate-image] batch ${pieceId}: falha ao persistir:`, error);
    });
    return writeChain;
  };

  const queue = [...targets];
  // foto recusada por limite de uso do provedor: quantas vezes cada slide já esperou
  const esperas = new Map<number, number>();
  let esperasDoLote = 0;
  const inicioDoLote = Date.now();
  const worker = async (): Promise<void> => {
    while (queue.length > 0 && !fatal) {
      const index = queue.shift();
      if (index === undefined) return;
      const slide = slides.find((s) => s.index === index);
      const brief = slide?.image_brief?.trim();
      if (!slide || !brief) {
        failed.push(index);
        continue;
      }
      try {
        // Foto criada a partir de outra: a base é baixada antes de gastar cota.
        const comBase = Boolean((slide as TweetCardSlide).image_base_path);
        // Peça de modelo: a caixa da planta que mostra a foto (largura ÷ altura, no slide desenhado).
        // O recorte sem fundo aparece inteiro (contain): não entra nesta conta.
        const caixa = (slide as TweetCardSlide).reference && (slide as TweetCardSlide).photo_cutout !== true
          ? proporcaoDaCaixa(
              caixaDaFoto((slide as TweetCardSlide).reference?.plan?.blocos, (slide as TweetCardSlide).photo_slot),
              larguraPorAltura(target.aspect),
            )
          : null;
        let baseNaCaixa = false;
        // o Gemini 2.5 Flash Image pelo gateway ignora o tamanho pedido e devolve a proporção
        // da referência (medido); o GPT Image pela chave (geração e edição) devolve o tamanho
        // pedido; nos outros modelos do gateway (Gemini 3 Pro Image: base 4:5 → saída 2:3,
        // medido em 14/11/2026) a proporção da saída com base é incerta e o pedido não a afirma
        let saidaSegueAReferencia = false;
        let saidaIncerta = false;
        let referencias: ImageReference[] | undefined;
        const modelo = await (modeloDoLote ??= resolveProvider('image'));
        const gerar: GerarImagem = (params) => generateImageWith(modelo, params);
        // a redação do pedido segue o guia do provedor (foto-base.ts): GPT Image × Gemini × o resto
        const familia = familiaDeImagem(modelo);
        if (comBase) {
          if (!imagemAceitaReferencia(modelo)) {
            failed.push(index);
            motivo ??= msgSemReferencia(modelo);
            continue;
          }
          const base = await baixarBase(service, pieceId, (slide as TweetCardSlide).image_base_path);
          if (!base) {
            failed.push(index);
            motivo ??= 'A foto de base deste slide não foi encontrada. Peça a mudança de novo, com a foto no pedido.';
            continue;
          }
          // A base que é a foto que o slide tinha segue ao modelo como a pessoa a via no
          // slide: cortada na forma da caixa. Imagem que a pessoa pôs no pedido (sem a
          // marca) nunca foi vista cortada: cortar pelo centro poderia tirar o sujeito.
          const doSlide = (slide as TweetCardSlide).image_base_do_slide === true;
          const naForma = await baseNaFormaDaCaixa(base, doSlide ? caixa : null, pieceId, index);
          baseNaCaixa = naForma.naCaixa;
          saidaSegueAReferencia = saidaSegueABase(modelo);
          saidaIncerta = saidaIncertaComBase(modelo);
          referencias = [naForma.referencia];
        }
        // 1 unidade de cota POR IMAGEM (o teto subiu para 60/h na migration 15).
        const limited = await enforceRateLimit(userId, 'generate-image');
        if (limited) {
          fatal = 'Rate limit de imagens atingido no meio do batch — tente os slides restantes mais tarde.';
          failed.push(index, ...queue.splice(0));
          break;
        }
        // A CAPA é outra coisa: peça de arte fechada, com a manchete
        // tipografada pelo próprio modelo. O miolo segue brief de foto, sem
        // texto — modelo escrevendo em dez slides seguidos erra ortografia em
        // série, e o chassi já desenha o miolo melhor do que ele.
        const ehCapa = target.key === 'slides' && index === 0;
        // No layout EDITORIAL (o padrão da casa) a capa é FOTO pura: a
        // manchete, a assinatura e o "Arrasta pro lado" são desenhados pelo
        // chassi por cima (docs/carrossel-editorial.md). Capa tipografada
        // pelo modelo aqui saía com o texto dentro da imagem e faixas pretas
        // (o gateway ignora o tamanho pedido) — a "imagem cortada no meio".
        const capaComTipo =
          !comBase && ehCapa && Boolean(job.cover_art?.headline) && art.layout !== 'editorial';
        // O editorial exibe a foto numa caixa própria: gerar em outro formato é pedir corte.
        // Peça de modelo de referência: a caixa da foto é a do bloco da planta.
        // O gerador incluso devolve SEMPRE imagem quadrada (medido em 11/11/2026:
        // 1024×1024 nos 5 slides). Pedir "retrato vertical" fazia ele encaixar uma
        // cena dentro do quadrado e preencher o resto com tarja. Então a foto da
        // planta é pedida quadrada, no quadro inteiro, e a caixa do slide corta o
        // que sobra (object-fit: cover).
        const naPlanta = Boolean((slide as TweetCardSlide).reference);
        const aspecto: AspectoDaFoto = naPlanta
          ? '1:1'
          : art.layout === 'editorial' ? aspectoDaFoto(target.key, index) : target.aspect;
        // caixa de recorte da planta: o sujeito sobre branco, e o servidor tira o fundo
        const recorte = naPlanta && (slide as TweetCardSlide).photo_cutout === true;
        // GPT Image pela chave da OpenAI (14/11/2026): a foto é pedida no tamanho do
        // DESTINO, não quadrada para a tela cortar. Peça de modelo: a caixa da foto na
        // planta; nas outras, a proporção que o pedido já usa (4:5 saía 1024x1536, 2:3).
        // O recorte sem fundo segue quadrado: aparece inteiro (contain) e o pedido dele
        // fala em quadro quadrado.
        const tamanhoAntigo = SIZE_BY_ASPECT[aspecto];
        const tamanhoNovo = tamanhoDoDestino({
          obedeceAoTamanho: imagemObedeceAoTamanho(modelo) && !tamanhoRecusadoNoLote, naPlanta, recorte, proporcaoDaCaixa: caixa, aspecto,
        });
        // Recorte no GPT Image pela chave: fundo transparente pedido à API (PNG com canal
        // alfa) e o pedido fala em sujeito isolado sobre fundo transparente. Nos outros
        // modelos, ou se a OpenAI recusar, o sujeito vem sobre branco e o servidor tira o fundo.
        let fundoTransparente = recorte && imagemTemFundoTransparente(modelo) && !fundoRecusadoNoLote;
        // o pedido para um tamanho (largura ÷ altura); sem ele, o pedido de sempre (quadrado na peça de modelo)
        const montarPedido = (proporcaoPedida: number | null): string => {
          // o modelo é avisado de quanto da imagem o slide mostra: a imagem inteira (pedida
          // no tamanho da caixa, ou base na forma da caixa) ou a faixa central que a caixa corta
          const faixa = naPlanta && !recorte
            ? linhaDoEnquadramento({ proporcaoDaCaixa: caixa, comBase, baseNaCaixa, saidaSegueAReferencia, saidaIncerta, proporcaoPedida })
            : '';
          const semFaixa = comBase
            // a cena vem da foto de base; o brief é só a mudança pedida
            ? promptDaFotoBase(brief, brandVisual.negativeConstraints, { reforco, familia })
            : recorte
            ? cutoutPhotoPrompt(brief, brandVisual.negativeConstraints, { familia, transparente: fundoTransparente })
            : naPlanta
            // Peça de modelo: só o brief do slide. A direção de arte do editorial
            // (paleta em hex, lente, "metade inferior lisa") não vale para ela.
            ? plantPhotoPrompt(brief, brandVisual.negativeConstraints, { proporcao: proporcaoPedida, familia })
            : capaComTipo
            ? buildCoverPrompt({
                cover: job.cover_art!,
                art,
                paletteDesc: brandVisual.paletteDesc,
                negativeConstraints: brandVisual.negativeConstraints,
                typography: brandVisual.typography,
                aspect: target.aspect,
                brandName: brandVisual.brandName,
              })
            : buildPrompt(
                brief,
                job.style_bible || null,
                brandVisual.negativeConstraints,
                aspecto,
                job.composition ?? 'background',
                ehCapa,
                brandVisual.paletteDesc,
                brandVisual.systemPhotoDirection,
              );
          return faixa ? `${semFaixa}\n\n${faixa}` : semFaixa;
        };
        const comReferencias = referencias ? { referencias } : {};
        // os modelos sem fundo transparente ignoram o campo (como sempre)
        const extras = { ...(recorte ? { background: 'transparent' as const } : {}), ...comReferencias };
        let pedido = montarPedido(tamanhoNovo ? proporcaoDoTamanho(tamanhoNovo) : null);
        let tamanho = tamanhoNovo ?? tamanhoAntigo;
        let proporcaoPedida = tamanhoNovo ? proporcaoDoTamanho(tamanhoNovo) : null;
        let gerada: Awaited<ReturnType<typeof generateImage>>;
        try {
          // o pedido novo só é verdade no tamanho novo: recusado, não repete sem tamanho
          gerada = await gerar({ prompt: pedido, size: tamanho, ...(tamanhoNovo ? { tamanho_exato: true } : {}), ...extras });
        } catch (err) {
          if (err instanceof FundoRecusadoError && fundoTransparente) {
            // a OpenAI recusou o fundo transparente: volta ao sujeito sobre branco, sem o
            // campo, neste slide e nos próximos recortes do lote
            fundoRecusadoNoLote = true;
            fundoTransparente = false;
            console.warn(
              `[generate-image] ${pieceId}: slide ${index}: ${modelo.model} recusou o fundo transparente; refaz sobre branco, como antes:`,
              err.detail ?? err.message,
            );
            pedido = montarPedido(proporcaoPedida);
            gerada = await gerar({ prompt: pedido, size: tamanho, ...comReferencias });
          } else if (!(err instanceof TamanhoRecusadoError) || !tamanhoNovo) throw err;
          else {
            // a OpenAI recusou o tamanho da caixa: volta ao pedido e ao tamanho de antes,
            // neste slide e nos próximos do lote
            tamanhoRecusadoNoLote = true;
            console.warn(
              `[generate-image] ${pieceId}: slide ${index}: ${modelo.model} recusou o tamanho ${tamanhoNovo}; refaz em ${tamanhoAntigo}, como antes:`,
              err.detail ?? err.message,
            );
            pedido = montarPedido(null);
            tamanho = tamanhoAntigo;
            proporcaoPedida = null;
            gerada = await gerar({ prompt: pedido, size: tamanho, ...extras });
          }
        }
        const semTratar = decodeBase64(gerada.b64);
        if (semTratar.length === 0) throw new Error('payload de imagem vazio');
        // Peça de modelo de referência: a foto ocupa a caixa da planta, então tarja
        // (faixa lisa em cima e embaixo, ou dos lados) aparece inteira no slide.
        // recorte: o branco em volta é o fundo que vai sumir, não tarja
        const semTarja = naPlanta && !recorte
          ? await semTarjas(gerada.b64, semTratar, pedido, tamanho, pieceId, index, referencias, gerar)
          : { b64: gerada.b64, bytes: semTratar };
        // Peça de modelo: a IA confere se a foto mostra a cena pedida, sem texto
        // e sem defeito; não serve → refaz uma vez com o motivo. O recorte não passa
        // por ela: a nova tentativa sairia sem fundo transparente e com o branco cortado.
        // Foto a partir de outra também não passa: o brief é a mudança, não a cena, e
        // a nova tentativa sairia sem a foto de base.
        const image = naPlanta && !recorte && !comBase
          ? await conferirFoto(semTarja, brief, pedido, tamanho, pieceId, index, gerar)
          : semTarja;
        const bytes = image.bytes;
        // Para medir: a foto saiu na proporção que o pedido supôs? Com base na forma da
        // caixa e modelo que segue a referência, a da caixa; com o GPT Image pela chave,
        // a do tamanho pedido; senão, quadrada. Fora disso o slide corta de novo e as
        // posições pedidas não valem.
        if (naPlanta && !recorte && caixa) {
          const esperada = proporcaoEsperada({ proporcaoDaCaixa: caixa, comBase, baseNaCaixa, saidaSegueAReferencia, saidaIncerta, proporcaoPedida });
          const saida = imageSize(bytes);
          if (saida && esperada && !naProporcao(saida, esperada)) {
            console.warn(
              `[generate-image] ${pieceId}: foto do slide ${index} saiu ${saida.width}×${saida.height} (${(saida.width / saida.height).toFixed(3)}), ` +
                `esperada ${esperada.toFixed(3)} (pedido ${tamanho}), caixa ${caixa.toFixed(3)}${comBase ? ', com base' : ''}: o slide corta de novo`,
            );
          } else if (saida && !esperada) {
            console.info(
              `[generate-image] ${pieceId}: foto do slide ${index} saiu ${saida.width}×${saida.height} (${(saida.width / saida.height).toFixed(3)}), ` +
                `${saidaIncerta ? `proporção de saída não suposta para ${modelo.model}` : 'base inteira'}, caixa ${caixa.toFixed(3)}`,
            );
          }
        }

        // o slide guarda a foto leve (JPEG); o recorte, PNG transparente. A conferência
        // e o marcador usam a original
        // Recorte: o arquivo que já veio com transparência de verdade não passa pela
        // remoção de fundo (o canal alfa devolvido fica); sem ela, o servidor tira o branco.
        let leve: { bytes: Uint8Array; jpeg: boolean };
        if (recorte) {
          const pronto = await recortePronto(bytes);
          if (fundoTransparente && !pronto.nativa) {
            console.warn(`[generate-image] ${pieceId}: recorte do slide ${index} foi pedido com fundo transparente e veio sem transparência; o fundo foi tirado no servidor`);
          }
          leve = { bytes: pronto.bytes, jpeg: false };
        } else leve = await fotoLeve(bytes);
        const path = `${pieceId}/slide-${index}-${Date.now()}.${leve.jpeg ? 'jpg' : 'png'}`;
        const uploadError = await uploadPng(service, path, leve.bytes, leve.jpeg ? 'image/jpeg' : 'image/png');
        if (uploadError) throw new Error(uploadError);

        slide.image_path = path;
        // Peça de modelo de referência com linha de chamada: a IA olha a foto que
        // acabou de sair e a ponta do marcador vai para o detalhe de que o texto fala.
        await ancorarMarcador(slide as TweetCardSlide, bytes, image.b64, pieceId);
        // A marca vai no ARTEFATO, não no papel do slide: se o modelo recusar
        // ou a peça for antiga, ela fica false e o chassi desenha o texto como
        // sempre desenhou. Slide em branco nunca é o resultado.
        if (ehCapa) (slide as { cover_art_rendered?: boolean }).cover_art_rendered = capaComTipo;
        // Unidade fora da capa gerada sob demanda: marca a promoção para o render
        // exibi-lo. Sem a marca, a regra da casa mantém o miolo em fundo sólido
        // — e carrosséis antigos, que têm foto em todos, seguem como estão.
        if (target.key === 'card' || index !== 0) {
          (slide as TweetCardSlide).photo_promoted = true;
        }
        job.done += 1;
        // os slides que este lote já fez: a retomada do lote parado separa o que saiu do que faltou
        job.feitos = [...(job.feitos ?? []), index];
        await persist();
        console.info(`[generate-image] batch ${pieceId}: slide ${index} → ${path}`);
      } catch (err) {
        failed.push(index);
        const detail = err instanceof Error ? err.message : String(err);
        console.error(`[generate-image] batch ${pieceId}: slide ${index} falhou:`, detail);
        // Limite de uso do provedor (imagens por minuto): espera e tenta este slide
        // de novo, até duas vezes. Antes a foto falhava em 5 segundos e a pessoa
        // tinha que pedir de novo à mão (troca de foto, 13/11/2026).
        if (
          err instanceof LlmError &&
          err.code === 'rate_limited' &&
          !fatal &&
          (esperas.get(index) ?? 0) < RATE_WAITS &&
          esperasDoLote < RATE_WAITS_BATCH &&
          // o processo morre aos 400 s: depois de 3 min de lote não se espera mais
          Date.now() - inicioDoLote < RATE_WAIT_UNTIL_MS
        ) {
          esperas.set(index, (esperas.get(index) ?? 0) + 1);
          esperasDoLote += 1;
          await new Promise((resolve) => setTimeout(resolve, RATE_WAIT_MS));
          // enquanto esperava, outro slide pode ter abortado o lote (sem saldo): este
          // continua na lista dos que falharam, para o "Tentar de novo" contar com ele
          if (!fatal) {
            failed.splice(failed.lastIndexOf(index), 1);
            queue.push(index);
            continue;
          }
        }
        // Recusa do provedor (segurança, moderação): não é falha do serviço, não se
        // repete sozinha e não aborta o lote. O motivo do provedor fica só no log (nunca
        // no detalhe gravado na peça); a frase do lote sai em erroDoLoteDeFotos.
        if (err instanceof LlmError && err.code === 'image_refused') {
          console.warn(`[generate-image] batch ${pieceId}: slide ${index}: pedido recusado pela IA de Imagem:`, err.detail ?? 'sem motivo');
          recusados.add(index);
          continue;
        }
        detalhe ??= (err instanceof LlmError && err.detail ? `${detail} | ${err.detail}` : detail).slice(0, 400);
        if (err instanceof LlmError && err.code === 'rate_limited') {
          motivo ??= 'A IA de imagem está ocupada agora. Tente de novo em um minuto.';
        }
        if (err instanceof LlmError && (err.code === 'credits_exhausted' || err.code === 'invalid_config')) {
          // Sem créditos/config: os próximos slides falhariam igual — aborta o resto.
          fatal = err.message;
          failed.push(...queue.splice(0));
        }
      }
    }
  };

  // Peça de modelo de referência: a arte de fundo (textura, grade) é criada no
  // estilo do modelo, junto com as fotos. Falhou: os slides ficam na cor de fundo.
  const fundo = target.key === 'slides'
    ? gerarFundo(service, userId, pieceId, slides as TweetCardSlide[]).catch((err) =>
        console.warn(`[generate-image] ${pieceId}: arte de fundo não saiu:`, err instanceof Error ? err.message : String(err)))
    : Promise.resolve();

  await Promise.all([
    fundo,
    ...Array.from({ length: Math.min(BATCH_CONCURRENCY, targets.length) }, () => worker()),
  ]);

  job.status = failed.length === 0 ? 'done' : 'error';
  job.ended_at = new Date().toISOString();
  if (failed.length > 0) {
    job.failed_indexes = [...new Set(failed)].sort((a, b) => a - b);
    const erro = erroDoLoteDeFotos({
      falhas: job.failed_indexes.length,
      recusas: job.failed_indexes.filter((i) => recusados.has(i)).length,
      total: job.total,
      fatal,
      motivo,
      detalhe,
      fraseDaRecusa: MSG_IMAGEM_RECUSADA,
    });
    job.error = erro.error;
    if (erro.error_detail) job.error_detail = erro.error_detail;
    else delete job.error_detail;
  } else {
    delete job.failed_indexes;
    delete job.error;
    delete job.error_detail;
  }
  await persist();
}

/** Schema do structured output da direção de arte. */
const ART_DIRECTION_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  properties: {
    style_bible: {
      type: 'string',
      description:
        'Direção de arte comum a TODOS os slides: estilo (foto/ilustração), paleta emocional, iluminação, composição, lente. 2-4 frases.',
    },
    briefs: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          index: { type: 'integer', description: 'index do slide (0-based)' },
          brief: {
            type: 'string',
            description: 'Cena visual concreta que ilustra o texto do slide. 1-2 frases, sem texto na imagem.',
          },
        },
        required: ['index', 'brief'],
      },
    },
    cover_art: COVER_ART_SCHEMA,
  },
  required: ['style_bible', 'briefs', 'cover_art'],
} as const;

interface ArtDirection {
  style_bible: string;
  briefs: Array<{ index: number; brief: string }>;
  cover_art: CoverArt;
}

/**
 * UMA chamada LLM (papel 'generator') que devolve a style bible do deck + um
 * brief visual por slide, DIRIGIDA pelo alvo de composição:
 * - 'background': a foto fica ATRÁS do texto → fundo LIMPO de marca (atmosfera,
 *   espaço negativo, baixo detalhe, paleta do brand kit) — detalhe demais polui
 *   a leitura.
 * - 'inline': a foto vive num bloco PRÓPRIO abaixo do texto → cena concreta e
 *   rica em detalhe funciona.
 * Sob demanda, fora da saga (06 §3 — nenhum modelo de imagem/direção no
 * caminho crítico da geração de texto).
 */
async function directArt(
  piece: PieceRow,
  slides: SlideUnit[],
  brandVisual: BrandVisual,
  composition: SlideImageComposition,
  aspect: AspectoDaFoto,
): Promise<ArtDirection> {
  const idea = piece.core_content?.idea ?? '';
  const hook = piece.core_content?.hook?.visual ?? '';
  const slideLines = slides
    .map((s) => {
      const role = s.role ? ` (${s.role})` : '';
      return `- slide ${s.index}${role}: ${s.text.replace(/\s+/g, ' ').slice(0, 220)}`;
    })
    .join('\n');

  const compositionRules =
    composition === 'background'
      ? 'As fotos são FUNDO full-bleed: o texto do card fica POR CIMA da imagem inteira. Cada ' +
        'brief descreve um fundo LIMPO e atmosférico: uma única cena com POUCOS elementos, ' +
        'grandes áreas suaves/desfocadas ou em sombra, muito espaço negativo, BAIXO nível de ' +
        'detalhe — nada que dispute atenção com o texto. Pense em textura, luz e atmosfera de ' +
        'marca, não em "ilustrar a frase".'
      : 'As fotos vivem num BLOCO PRÓPRIO abaixo do texto (não competem com a leitura): cada ' +
        'brief descreve UMA cena fotográfica concreta e rica que ILUSTRA o texto do slide, com ' +
        'UM sujeito principal e UMA ação.';

  const system =
    'Você é diretor de arte de conteúdo do Instagram (carrossel, stories e post). ' +
    compositionRules +
    ' Regras duras: cada brief é UMA ÚNICA cena contínua — nunca uma lista de dois ou três ' +
    'elementos (o modelo de imagem transforma listas em colagem de painéis, que é proibida); ' +
    (aspect === '16:9'
      ? 'composição HORIZONTAL, com o sujeito inteiro dentro do quadro e folga nas bordas; fotografia '
      : `composição VERTICAL (retrato ${aspect}), centro de interesse centralizado; fotografia `) +
    'cinematográfica autêntica com profundidade de campo — nada de banco de imagem corporativo ' +
    "genérico; nenhuma imagem contém texto, letra, número, logotipo ou marca d'água; TODOS os " +
    'slides seguem a MESMA direção de arte (mesma paleta, mesmo estilo, mesma luz) com cenas ' +
    'diferentes. Responda em português BR.\n\n' +
    // A CAPA é outro contrato: não é um brief de fundo, é uma peça de arte com
    // manchete tipografada pelo próprio modelo de imagem. Por isso ela sai num
    // campo separado e com regra própria.
    'A CAPA (`cover_art`) segue regra DIFERENTE dos briefs: ela é uma peça de arte fechada, ' +
    'com a manchete escrita NA imagem. Duas exigências: (1) se o conteúdo cita uma pessoa, ' +
    'empresa, produto ou lugar REAL, esse sujeito tem que estar na capa, NOMEADO — nada de ' +
    'metáfora genérica no lugar de quem o texto está falando; (2) a manchete é curta, de ' +
    'impacto, no máximo 8 palavras, em português correto e acentuado. Os briefs dos demais ' +
    'slides continuam SEM texto na imagem.' +
    (brandVisual.paletteDesc
      ? ` Paleta da marca (ancore a direção nela): ${brandVisual.paletteDesc}.`
      : '') +
    (brandVisual.negativeConstraints.length > 0
      ? ` Restrições visuais da marca (NUNCA violar): ${brandVisual.negativeConstraints.join('; ')}.`
      : '');
  const user =
    `Ideia da peça: ${idea}\n` +
    (hook ? `Gancho visual da capa: ${hook}\n` : '') +
    `Slides:\n${slideLines}\n\n` +
    'Crie: (a) a style bible do deck, (b) um brief visual por slide (todos os indexes ' +
    'listados, sem texto na imagem) e (c) a `cover_art` da capa — sujeito nomeado, manchete ' +
    'e direção.';

  const result = await chat({
    role_hint: 'generator',
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    schema: ART_DIRECTION_SCHEMA as unknown as Record<string, unknown>,
    max_tokens: 4000,
  });

  const parsed = result.parsed as Partial<ArtDirection> | undefined;
  const styleBible = typeof parsed?.style_bible === 'string' ? parsed.style_bible.trim() : '';
  const coverBruta = parsed?.cover_art;
  const coverArt: CoverArt = {
    subject: typeof coverBruta?.subject === 'string' ? coverBruta.subject.trim() : '',
    headline: typeof coverBruta?.headline === 'string' ? coverBruta.headline.trim() : '',
    art_direction:
      typeof coverBruta?.art_direction === 'string' ? coverBruta.art_direction.trim() : '',
  };
  const briefs = Array.isArray(parsed?.briefs)
    ? parsed.briefs.filter(
        (b): b is { index: number; brief: string } =>
          typeof b === 'object' && b !== null &&
          Number.isInteger((b as { index?: unknown }).index) &&
          typeof (b as { brief?: unknown }).brief === 'string' &&
          ((b as { brief: string }).brief.trim().length > 0),
      )
    : [];
  if (!styleBible || briefs.length === 0) {
    throw new LlmError('provider_error', 502, 'A direção de arte retornou um formato inválido.');
  }
  return { style_bible: styleBible, briefs, cover_art: coverArt };
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Unidade fotografável de uma peça: slide (carrossel), frame (stories) ou o
 * card único (post). Todos compartilham index/text/image_brief/image_path.
 */
type SlideUnit = (TweetCardSlide | StoryFrame) & { role?: string };

/** Acima disso (fração do quadro em tarja) cortar deixaria só uma tira da cena. */
const MAX_CROP = 0.35;

const SEM_TARJA =
  '\n\nATENÇÃO: a imagem anterior veio com TARJAS (faixas de cor lisa nas bordas). ' +
  'Gere a cena preenchendo 100% do quadro, de borda a borda: a fotografia encosta nas quatro ' +
  'bordas, sem nenhuma faixa preta, branca ou colorida em cima, embaixo ou dos lados.';

/**
 * Foto sem tarjas (letterbox.ts). Veio com tarja: gera de novo UMA vez, dizendo
 * o que houve; se a segunda também vier com tarja, corta as faixas da melhor das
 * duas. Nunca derruba a foto: qualquer falha aqui devolve a imagem como veio.
 */
async function semTarjas(
  b64: string,
  bytes: Uint8Array,
  prompt: string,
  size: (typeof SIZE_BY_ASPECT)[AspectoDaFoto],
  pieceId: string,
  index: number,
  /** foto criada a partir de outra: a nova tentativa leva a mesma base */
  referencias?: ImageReference[],
  /** a IA de Imagem já resolvida para o lote; sem ela, a do papel */
  gerar: GerarImagem = generateImage,
): Promise<{ b64: string; bytes: Uint8Array }> {
  try {
    const primeira = await checkBars(bytes);
    if (!primeira.cropped) return { b64, bytes };
    console.info(`[generate-image] ${pieceId}: slide ${index} veio com tarjas (${primeira.share})`, primeira.bars);
    let melhor = { b64, bytes, check: primeira };
    try {
      const outra = await gerar({ prompt: prompt + SEM_TARJA, size, ...(referencias ? { referencias } : {}) });
      const outraBytes = decodeBase64(outra.b64);
      if (outraBytes.length > 0) {
        const segunda = await checkBars(outraBytes);
        if (!segunda.cropped) return { b64: outra.b64, bytes: outraBytes };
        if (segunda.share < primeira.share) melhor = { b64: outra.b64, bytes: outraBytes, check: segunda };
      }
    } catch (err) {
      console.warn(`[generate-image] ${pieceId}: nova tentativa do slide ${index} falhou:`, err instanceof Error ? err.message : String(err));
    }
    // As duas com tarja (ou a segunda falhou): fica a de tarja menor. Tarja de
    // até 35% do quadro é cortada; acima disso o corte deixaria só uma tira da
    // cena, e a foto segue como veio (dá para refazer o slide na tela).
    if (melhor.check.cropped && melhor.check.share <= MAX_CROP) {
      console.info(`[generate-image] ${pieceId}: slide ${index} teve as tarjas cortadas (${melhor.check.share})`);
      return { b64: toBase64(melhor.check.cropped), bytes: melhor.check.cropped };
    }
    console.warn(`[generate-image] ${pieceId}: slide ${index} ficou com tarjas (${melhor.check.share})`);
    return { b64: melhor.b64, bytes: melhor.bytes };
  } catch (err) {
    console.warn(`[generate-image] ${pieceId}: conferência de tarjas do slide ${index} falhou:`, err instanceof Error ? err.message : String(err));
    return { b64, bytes };
  }
}

/**
 * Arte de fundo da peça de modelo de referência: UMA imagem por peça, criada no
 * estilo que a análise guardou (plan.arte_fundo), conferida (tarja; só textura)
 * e refeita uma vez se vier com algo a mais. Grava o caminho em cada slide que a
 * leva. Nada do post original é copiado.
 */
async function gerarFundo(
  service: ReturnType<typeof createServiceClient>,
  userId: string,
  pieceId: string,
  slides: TweetCardSlide[],
): Promise<void> {
  const alvo = backgroundTargets(slides);
  if (!alvo) return;
  if (await enforceRateLimit(userId, 'generate-image')) return;
  const size = SIZE_BY_ASPECT['4:5'];
  const prompt = backgroundPrompt(alvo.arte);
  // Com faixas de papel no topo e na base, a conferência de tarja as cortaria.
  const faixas = hasStrips(alvo.arte);
  const avaliar = async (b64: string, bytes: Uint8Array) => {
    try {
      const answer = await visionJson({
        model: ANCHOR_MODEL,
        system: backgroundCheckInstructions(faixas),
        parts: [{ type: 'image', media_type: bytes[0] === 0xff ? 'image/jpeg' : 'image/png', data: b64 }],
        schema: BACKGROUND_CHECK_SCHEMA as unknown as Record<string, unknown>,
        max_tokens: 600,
      });
      return parseBackgroundCheck(JSON.parse(answer.text));
    } catch {
      return { ok: true, motivo: '' };
    }
  };
  let escolhida: { b64: string; bytes: Uint8Array } | null = null;
  let motivo = '';
  for (let tentativa = 1; tentativa <= 2 && !escolhida; tentativa++) {
    const gerada = await generateImage({ prompt: motivo ? prompt + photoRetryHint(motivo) : prompt, size });
    const bytes = decodeBase64(gerada.b64);
    if (bytes.length === 0) continue;
    const tratada = faixas ? { b64: gerada.b64, bytes } : await semTarjas(gerada.b64, bytes, prompt, size, pieceId, -1);
    const veredito = await avaliar(tratada.b64, tratada.bytes);
    if (veredito.ok) escolhida = tratada;
    else {
      motivo = veredito.motivo;
      console.info(`[generate-image] ${pieceId}: arte de fundo recusada: ${motivo}`);
    }
  }
  if (!escolhida) {
    console.warn(`[generate-image] ${pieceId}: arte de fundo não aproveitada; slides ficam na cor de fundo`);
    return;
  }
  const path = `${pieceId}/fundo-${Date.now()}.png`;
  const uploadError = await uploadPng(service, path, escolhida.bytes);
  if (uploadError) throw new Error(uploadError);
  for (const slide of alvo.slides) slide.background_path = path;
  console.info(`[generate-image] ${pieceId}: arte de fundo em ${alvo.slides.length} slide(s) → ${path}`);
}

/** A IA olha a foto e diz se serve; null quando a conferência não rodou. */
async function avaliarFoto(b64: string, bytes: Uint8Array, brief: string) {
  const answer = await visionJson({
    model: ANCHOR_MODEL,
    system: photoCheckInstructions(),
    parts: [
      { type: 'text', text: photoCheckRequest(brief) },
      { type: 'image', media_type: bytes[0] === 0xff ? 'image/jpeg' : 'image/png', data: b64 },
    ],
    schema: PHOTO_CHECK_SCHEMA as unknown as Record<string, unknown>,
    max_tokens: 1000,
  });
  return parsePhotoCheck(JSON.parse(answer.text));
}

/**
 * Conferência da foto de peça de modelo (reference-photo-check.ts). Visto em
 * 11/11/2026: tema "Shih Tzu" com foto de Golden; cachorro recortado e colado.
 * Recusada, a foto é refeita UMA vez com o motivo (e passa de novo pela tarja);
 * a nova só entra se for aprovada. Nunca derruba a foto: falha aqui deixa a
 * primeira como veio.
 */
async function conferirFoto(
  image: { b64: string; bytes: Uint8Array },
  brief: string,
  prompt: string,
  size: (typeof SIZE_BY_ASPECT)[AspectoDaFoto],
  pieceId: string,
  index: number,
  /** a IA de Imagem já resolvida para o lote; sem ela, a do papel */
  gerar: GerarImagem = generateImage,
): Promise<{ b64: string; bytes: Uint8Array }> {
  try {
    const primeira = await avaliarFoto(image.b64, image.bytes, brief);
    if (primeira.ok) return image;
    console.info(`[generate-image] ${pieceId}: foto do slide ${index} recusada: ${primeira.motivo}`);
    const outra = await gerar({ prompt: prompt + photoRetryHint(primeira.motivo), size });
    const outraBytes = decodeBase64(outra.b64);
    if (outraBytes.length === 0) return image;
    const tratada = await semTarjas(outra.b64, outraBytes, prompt, size, pieceId, index, undefined, gerar);
    const segunda = await avaliarFoto(tratada.b64, tratada.bytes, brief);
    if (segunda.ok) return tratada;
    console.warn(`[generate-image] ${pieceId}: foto do slide ${index} segue recusada: ${segunda.motivo}`);
    return image;
  } catch (err) {
    console.warn(`[generate-image] ${pieceId}: conferência da foto do slide ${index} não rodou:`, err instanceof Error ? err.message : String(err));
    return image;
  }
}

/** Visão rápida e inclusa: uma pergunta curta por slide com marcador. */
const ANCHOR_MODEL = INCLUSO_TEXTO;

/**
 * Reposiciona a linha de chamada do slide pela foto NOVA (reference-anchor.ts).
 * Nunca derruba a foto: qualquer falha aqui deixa o marcador onde a planta do
 * modelo o pôs.
 */
async function ancorarMarcador(slide: TweetCardSlide, bytes: Uint8Array, b64: string, pieceId: string): Promise<void> {
  if (slide.reference) {
    // seta de botão esticada por uma versão antiga volta ao lugar antes de tudo
    const restored = restoreDecorativeArrows(slide.reference.plan);
    if (restored !== slide.reference.plan) slide.reference = { ...slide.reference, plan: restored };
  }
  const reference = slide.reference;
  if (!reference || !slide.blocks || !calloutOf(reference.plan)) return;
  const photo = reference.plan.blocos.find((block) => block.papel === 'foto');
  const size = imageSize(bytes);
  if (!photo || !size) return;
  try {
    const answer = await visionJson({
      model: ANCHOR_MODEL,
      system: anchorInstructions(),
      parts: [
        { type: 'text', text: anchorRequest(Object.values(slide.blocks).map(semMarcas)) },
        { type: 'image', media_type: bytes[0] === 0xff ? 'image/jpeg' : 'image/png', data: b64 },
      ],
      schema: ANCHOR_SCHEMA as unknown as Record<string, unknown>,
      max_tokens: 2000,
    });
    const found = parseAnchor(JSON.parse(answer.text));
    const target = found ? photoToSlide(photo, size, found) : null;
    if (!target) {
      console.info(`[generate-image] ${pieceId}: slide ${slide.index} sem ponto para o marcador`);
      return;
    }
    slide.reference = { ...reference, plan: reanchor(reference.plan, target) };
    console.info(`[generate-image] ${pieceId}: slide ${slide.index} marcador em ${target.x},${target.y}`);
  } catch (err) {
    console.warn(`[generate-image] ${pieceId}: marcador do slide ${slide.index} ficou na posição do modelo:`, err instanceof Error ? err.message : String(err));
  }
}

interface SlideTarget {
  /** Chave de adapted_content onde as unidades vivem (patch do merge). */
  key: 'slides' | 'frames' | 'card';
  units: SlideUnit[];
  aspect: AspectRatio;
}

/** Alvo do batch por canal — null para canais sem card fotografável. */
function slideTargetsFor(piece: PieceRow): SlideTarget | null {
  const adapted = (piece.adapted_content ?? {}) as {
    slides?: TweetCardSlide[];
    frames?: StoryFrame[];
    card?: TweetCardSlide;
  };
  switch (piece.channel_type) {
    case 'instagram_carousel':
      return {
        key: 'slides',
        units: Array.isArray(adapted.slides) ? adapted.slides : [],
        aspect: '4:5',
      };
    case 'instagram_stories':
      return {
        key: 'frames',
        units: Array.isArray(adapted.frames) ? adapted.frames : [],
        aspect: '9:16',
      };
    case 'instagram_post':
      return {
        key: 'card',
        units: adapted.card ? [adapted.card] : [],
        aspect: resolveAspect(piece.channel_type),
      };
    default:
      return null;
  }
}

/** Patch de topo do batch: unidades de volta na chave certa + o job. */
function targetPatch(target: SlideTarget, job: SlideImagesJob): Record<string, unknown> {
  return target.key === 'card'
    ? { card: target.units[0], slide_images_job: job }
    : { [target.key]: target.units, slide_images_job: job };
}

/**
 * Carrega a peça ou devolve a Response de erro pronta. Peça aprovada ou
 * publicada só muda com admin: esta função grava com a chave de serviço, que
 * passa por fora do gatilho content_pieces_guarda_papel, então a regra é
 * conferida aqui, antes de qualquer gasto com IA.
 */
/**
 * A peça inteira sendo criada como imagem (edit-slide, ação slide_inteiro, lote 3
 * de docs/slide-inteiro-plano.md): foto e slide inteiro nunca para o mesmo slide.
 * No fim, a própria cadeia pede as fotos dos slides que ficaram sem imagem.
 */
function recusaComSlidesInteiros(piece: PieceRow): Response | null {
  if (!inteiroRodando((piece.adapted_content as { inteiro_job?: unknown } | null)?.inteiro_job)) return null;
  return errorResponse(409, 'invalid_state', 'Os slides estão sendo criados como imagem. Espere terminar para gerar as fotos.');
}

async function loadPiece(
  service: ReturnType<typeof createServiceClient>,
  pieceId: string,
  userId: string,
): Promise<PieceRow | Response> {
  const { data, error } = await service
    .from('content_pieces')
    .select('id, status, channel_type, core_content, adapted_content')
    .eq('id', pieceId)
    .maybeSingle();
  if (error) {
    console.error('[generate-image] falha ao carregar a peça:', error.message);
    return errorResponse(500, 'internal_error', 'Falha ao carregar a peça.');
  }
  if (!data) {
    return errorResponse(404, 'not_found', 'Peça não encontrada.');
  }
  const recusa = await recusaPecaAprovada(service, userId, (data as { status?: string }).status);
  if (recusa) return errorResponse(403, 'forbidden', recusa);
  return data as PieceRow;
}

async function uploadPng(
  service: ReturnType<typeof createServiceClient>,
  path: string,
  bytes: Uint8Array,
  contentType = 'image/png',
): Promise<string | null> {
  const { error } = await service.storage
    .from(RENDERS_BUCKET)
    .upload(path, bytes, { contentType, upsert: false });
  return error ? error.message : null;
}

/** Aspect ratio do canal: default do adapter (channels.config é override de UI). */
function resolveAspect(channelType: ChannelType): AspectRatio {
  try {
    return getAdapter(channelType).aspect_ratio;
  } catch (_err) {
    return '1:1';
  }
}

interface BrandVisual {
  negativeConstraints: string[];
  /** Descrição textual da paleta ("primary #0B1B2B; accent #C9A227") para os prompts. */
  paletteDesc: string;
  /**
   * Direção FOTOGRÁFICA composta do design system da marca (brand_kit.art).
   * Sem ela a arte muda e a foto continua a mesma — a peça fica costurada.
   * Vazia quando a marca não usa foto no carrossel.
   */
  systemPhotoDirection: string;
  /** Famílias da marca — o modelo de imagem tipografa a capa "no estilo de". */
  typography: { heading: string; body: string };
  /** Nome da marca, para a assinatura discreta na capa. */
  brandName: string;
}

/**
 * App neutro (F2 de docs/plano-multicontas.md, 22/11/2026): a arte não lê mais a
 * identidade visual da marca (paleta, fontes, logo, nome, restrições visuais nem
 * `brand_kit.art`). Vale o desenho neutro do produto (`DEFAULT_ART`); com modelo de
 * referência, o visual é o do modelo. O vídeo não passa por aqui.
 */
async function loadBrandVisual(
  _service: ReturnType<typeof createServiceClient>,
  art?: CarouselArt | null,
): Promise<BrandVisual> {
  return {
    negativeConstraints: [],
    paletteDesc: '',
    systemPhotoDirection: artPhotoDirection(art ?? normalizeArt(undefined)),
    typography: { heading: '', body: '' },
    brandName: '',
  };
}

/** Vocabulário de arte: o padrão do produto (a marca não é lida; F2). */
async function loadBrandArt(
  _service: ReturnType<typeof createServiceClient>,
): Promise<CarouselArt> {
  return normalizeArt(undefined);
}

/** Compat: chamadas do caminho single só precisam das restrições. */
async function loadNegativeConstraints(
  service: ReturnType<typeof createServiceClient>,
): Promise<string[]> {
  return (await loadBrandVisual(service)).negativeConstraints;
}

/**
 * Prompt de imagem = enquadro + brief (+ style bible) + restrições da marca (07 §3.5).
 * O enquadro abre o prompt e as regras duras fecham: o modelo de imagem do
 * gateway (gemini via chat endpoint) IGNORA o parâmetro size — o formato
 * retrato precisa ser pedido no texto — e transforma briefs com lista de
 * elementos em colagem de painéis se não for proibido explicitamente.
 */
function buildPrompt(
  brief: string,
  styleBible: string | null,
  negativeConstraints: string[],
  aspect: AspectoDaFoto,
  composition: SlideImageComposition = 'inline',
  /** CAPA pede peça de impacto, não foto de apoio: é ela que para o scroll. */
  isCover = false,
  paleta = '',
  /** Direção fotográfica do sistema de carrossel em vigor. */
  systemDirection = '',
): string {
  const orientation =
    aspect === '1:1'
      ? 'Fotografia em enquadramento QUADRADO (1:1)'
      : aspect === '16:9' || aspect === '4:3'
        ? `Fotografia em formato HORIZONTAL ${aspect} (mais larga que alta)`
        : `Fotografia em formato RETRATO VERTICAL ${aspect} (mais alta que larga)`;
  const parts = [
    `${orientation}, UMA única cena contínua.`,
    brief,
  ];
  if (systemDirection) {
    // Antes da style bible de propósito: o sistema é a moldura em que a
    // direção do conjunto tem que caber, não o contrário.
    parts.push(`Linguagem fotográfica do sistema visual (obrigatória): ${systemDirection}`);
  }
  if (styleBible) {
    parts.push(`Direção de arte do conjunto (seguir à risca): ${styleBible}`);
  }
  if (isCover) {
    // A capa é a arte que segura o scroll — e o texto entra POR CIMA dela no
    // render, então ela precisa de zona calma, não de "foto bonita" genérica.
    parts.push(
      'USO: CAPA de carrossel — a primeira imagem, a que precisa parar o scroll. ' +
        'Composição de impacto, com um sujeito ou gesto visual forte e ' +
        'iluminação dramática; nada de foto de banco de imagens genérica. ' +
        'A metade INFERIOR fica calma (sombra, desfoque ou área lisa): o título ' +
        'da peça é escrito por cima dela.',
    );
    if (paleta) {
      parts.push(
        `Paleta da marca a respeitar na luz, no ambiente e nos objetos: ${paleta}. ` +
          'A cor entra pela cena — nunca como filtro chapado por cima.',
      );
    }
  }
  if (composition === 'background') {
    parts.push(
      'USO: fundo de card com texto POR CIMA da imagem inteira. Fundo LIMPO e atmosférico: ' +
        'poucos elementos, grandes áreas suaves, desfocadas ou em sombra, muito espaço ' +
        'negativo, baixo nível de detalhe — nada que dispute atenção com o texto sobreposto.',
    );
  }
  if (negativeConstraints.length > 0) {
    parts.push(`NUNCA inclua: ${negativeConstraints.join('; ')}.`);
  }
  parts.push(
    'REGRAS DURAS: uma única cena fotográfica contínua — NUNCA colagem, painéis, divisão em ' +
      'colunas, grade, moldura ou tela dividida. Sujeito principal centralizado e INTEIRO dentro do ' +
      'quadro, com cabeça e corpo visíveis e folga em todas as bordas. ' +
      "Sem texto, sem letras, sem números, sem marca d'água e sem logotipo na imagem — " +
      'o texto da peça é renderizado por cima, fora da imagem.',
  );
  return parts.join('\n\n');
}

/** base64 → bytes (o upload do storage aceita Uint8Array). */
function decodeBase64(b64: string): Uint8Array {
  const clean = b64.replace(/\s/g, '');
  if (clean.length === 0) return new Uint8Array(0);
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
