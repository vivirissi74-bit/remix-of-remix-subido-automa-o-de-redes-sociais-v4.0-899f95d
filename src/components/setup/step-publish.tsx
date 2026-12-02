import { useIsAdmin } from "@/hooks/use-is-admin";
import { ConexaoTrava } from "@/components/conexao-trava";
import { FotosParadasLinha } from "@/components/fotos-paradas";
import { useConexaoDaIa, useFocoAoConectar } from "@/hooks/use-conexao";
import { useRetomarFotosParadas } from "@/hooks/use-retomar-fotos";
import { useAppSetting, type AiProviders } from "@/hooks/use-app-settings";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ThumbsUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { CarouselSlideRender } from "@/components/carousel-slide-render";
import { usePreparePieceArts } from "@/components/piece-deck-export";
import { PublishBlock } from "@/components/publish-block";
import { TweetCardRender } from "@/components/tweet-card-render";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useBrandAutopilotState } from "@/hooks/use-brand-autopilot";
import { CHANNEL_TYPE_LABELS } from "@/hooks/use-channels";
import {
  type ContentPiece,
  type StoryFrame,
  type TweetCardSlide,
  getAdaptedFields,
  isSamplePiece,
  pieceRowExcerpt,
  pieceShape,
  useContentPieces,
  useGenerateSlideImages,
  usePieceRealtime,
  useUpdatePieceStatus,
} from "@/hooks/use-content-pieces";
import { useSignedUrl } from "@/hooks/use-storage";
import { useTweetCardBrand } from "@/hooks/use-tweet-card-brand";
import { contaDaPeca } from "@/lib/conta-da-peca";
import { DEFAULT_ART } from "@/lib/carousel-art";
import type { normalizeBrandKitContent } from "@/hooks/use-versioned-brand";
import { editorialPhotoIndexes } from "@/lib/carousel-editorial";
import {
  falhaDasFotos,
  faltouChaveDaIa,
  humanizeError,
  motivoDaRevisao,
} from "@/lib/humanize-error";
import { nomeDoModeloDeImagem } from "@/lib/modelo-de-imagem";
import { TWEET_CARD_DISPLAY_SIZES, type TweetCardAspect } from "@/lib/render-export";
import { toast } from "@/lib/toast";
import { preferidaPendente } from "@/components/setup/prefer-pending";
import { Spinner } from "@/components/ui/spinner";
import { CamadasStatus } from "@/components/camadas-status";
import { InteirosStatus } from "@/components/inteiros-status";
import { faseDosSlidesComoImagem, inteiroJobDaPeca, naoComecouDaPeca } from "@/lib/inteiro";
import { camadasEmAndamento } from "@/lib/camadas";
import { slidesSaemComoImagem } from "@/components/criar/gerar-gate";
import { useNow } from "@/hooks/use-context-stuck";

// ---------------------------------------------------------------------------
// Passo 7 · Publicar: a peça que acabou de nascer no passo 6 (ou, sem ela, a
// mais recente pronta para sair — aprovada primeiro, senão a que espera
// revisão) e resolve dentro do fluxo: aprovar e publicar pelo PublishBlock.
// O stepper continua ali para voltar e mudar qualquer passo; abrir a peça
// inteira na Biblioteca fica como saída secundária.
// ---------------------------------------------------------------------------

/**
 * Só peças DESTA leitura da marca. Ler a marca de novo arquiva persona, voz e
 * regras antigas, mas as peças que elas geraram (inclusive as do teste de tom)
 * continuam na Biblioteca — e apareciam aqui como se fossem da marca nova.
 */
function pickPublishablePiece(
  pieces: ContentPiece[],
  prefer: string[],
  since: string | null,
): ContentPiece | null {
  const sinceMs = since ? Date.parse(since) : Number.NaN;
  // amostras do teste de tom nunca são "a sua peça", mesmo aprovadas; nem peça de
  // Reel do fluxo antigo (vídeo se publica em Vídeos)
  const current = pieces.filter(
    (piece) =>
      !isSamplePiece(piece) &&
      piece.channel_type !== "instagram_reel" &&
      (Number.isNaN(sinceMs) || Date.parse(piece.created_at) >= sinceMs),
  );
  const mine = current.filter((piece) => prefer.includes(piece.id));
  const pool = mine.length ? mine : current;
  // o padrão da casa (carrossel) vem antes de qualquer outro formato do mesmo pedido
  const ordered = [...pool].sort(
    (a, b) =>
      Number(b.channel_type === "instagram_carousel") -
      Number(a.channel_type === "instagram_carousel"),
  );
  return (
    ordered.find((piece) => piece.status === "approved") ??
    ordered.find((piece) => piece.status === "draft") ??
    null
  );
}

/**
 * Publicar daqui gera e salva as artes sozinho, como na tela da peça: sem isso
 * o carrossel era recusado ("as artes ainda não foram geradas") e a pessoa
 * tinha que ir à Biblioteca para publicar.
 */
function PublishWithArts({ piece }: { piece: ContentPiece }) {
  const { prepareArts, exportArea } = usePreparePieceArts(piece);
  return (
    <>
      <PublishBlock piece={piece} prepareArts={prepareArts} />
      {exportArea}
    </>
  );
}

export function StepPublish({
  preferPieceIds = [],
  onCreate,
  aoMudarSlides,
}: {
  preferPieceIds?: string[];
  /** Sem peça desta marca: a única saída é criar (passo 6). */
  onCreate?: () => void;
  /** Os slides da peça mostrada começando ou sendo criados como imagem (o título do Criar acompanha). */
  aoMudarSlides?: (fase: "criando" | "comecando" | null) => void;
}) {
  const pieces = useContentPieces();
  const updateStatus = useUpdatePieceStatus();
  const autopilot = useBrandAutopilotState();
  // As peças desta geração ainda não chegaram na lista (ela é lida antes de a
  // peça nova entrar): espera em vez de mostrar outra peça por um instante.
  // Uma releitura só; se a peça não vier nela, segue a escolha de sempre.
  const pendente = preferidaPendente(pieces.data, preferPieceIds);
  const preferKey = preferPieceIds.join(",");
  const [relida, setRelida] = useState<string | null>(null);
  const { refetch, isFetching, isSuccess } = pieces;
  useEffect(() => {
    if (!pendente || !isSuccess || isFetching || relida === preferKey) return;
    setRelida(preferKey);
    void refetch();
  }, [pendente, isSuccess, isFetching, relida, preferKey, refetch]);
  const esperandoPreferida = pendente && (relida !== preferKey || isFetching);
  // enquanto espera, nenhuma peça: nem a prévia nem as fotos automáticas saem para outra
  const piece = esperandoPreferida
    ? null
    : pickPublishablePiece(pieces.data ?? [], preferPieceIds, autopilot.data?.started_at ?? null);

  // Carrossel editorial nasce só com texto; as fotos (capa + até 3 do miolo)
  // são pedidas aqui, sozinhas, assim que a peça aparece — a pessoa não tem
  // que saber que existe um botão na Biblioteca. Cada foto entra no slide
  // quando fica pronta (Realtime na peça).
  const generateSlides = useGenerateSlideImages();
  const { isAdmin, isLoading: roleLoading } = useIsAdmin();
  // o primeiro pedido do revisor que dá para mostrar à pessoa (sem termos do motor)
  const motivo =
    piece?.audit?.judge?.diagnosis?.map(motivoDaRevisao).find((m): m is string => Boolean(m)) ??
    null;
  const queryClient = useQueryClient();
  const art = DEFAULT_ART;
  const slides = useMemo(() => (piece ? (getAdaptedFields(piece).slides ?? []) : []), [piece]);
  const slideJob = piece ? getAdaptedFields(piece).slide_images_job : undefined;
  // lote que parou no meio (a função caiu): a tela retoma sozinha as fotos que faltam
  const fotosParadas = useRetomarFotosParadas(piece?.id, slideJob);
  const running = slideJob?.status === "running" && !fotosParadas.parado;
  // desenho em camadas da peça de modelo (ação camadas do edit-slide): chega slide a slide
  const desenho = camadasEmAndamento(piece ? getAdaptedFields(piece).camadas_job : undefined);
  const editorialCarousel =
    piece?.channel_type === "instagram_carousel" && art.layout === "editorial";
  // Só pede sozinho quando a imagem sai da IA inclusa. Com a chave da pessoa
  // (GPT etc.) a geração custa dinheiro: aí a tela mostra quem gera e espera o
  // clique (regra: toda geração paga mostra provedor e pede o sim).
  const providers = useAppSetting<AiProviders>("ai_providers");
  // só com a escolha lida: a leitura que falhou (sem resposta anterior) não vira
  // "inclusa", que dispararia o lote sozinho pelo provedor que estiver escolhido
  const imageIncluded =
    providers.data !== undefined &&
    (providers.data?.image?.driver ?? "lovable-gateway") === "lovable-gateway";
  // IA de Imagem por chave sem a chave salva (ou sem dar para conferir): a trava
  // entra no lugar de "Gerar fotos" e de "Tentar de novo", que só repetiriam o erro.
  // Conectar não pede as fotos (geração paga): o botão volta, com o foco nele.
  const ia = useConexaoDaIa("image");
  // o nome da lista de Ajustes › IA ("GPT Image…"), nunca o id cru do modelo
  const modeloDaImagem = nomeDoModeloDeImagem(ia.config);
  const fotosSemChave = !imageIncluded && ia.estado !== "on" ? ia.integracao : null;
  const fotosRef = useRef<HTMLButtonElement>(null);
  useFocoAoConectar(ia.integracao, fotosRef);
  // as fotos são opcionais (a peça segue só com o texto): a trava fica em outline,
  // e o navy da tela continua sendo Aprovar ou Publicar
  const travaDasFotos = fotosSemChave ? (
    <ConexaoTrava
      integracao={fotosSemChave}
      acao="gerar as fotos do carrossel"
      objeto="as fotos do carrossel"
      ganho={`As fotos saem pelo modelo ${modeloDaImagem}, cobradas na sua conta do provedor. Sem a chave, o carrossel segue só com o texto.`}
      secundaria
      testId="fotos-sem-chave"
    />
  ) : null;
  // a IA de imagem de Ajustes › IA cria os slides da peça de modelo como imagem (lote 4)
  const capaz = !providers.isLoading && slidesSaemComoImagem(providers.data?.image);
  // a peça inteira sendo criada como imagem (lote 3 do slide inteiro): chega slide a slide
  const inteiroJob = piece ? inteiroJobDaPeca(piece) : null;
  // logo depois do Gerar, a saga ainda está pedindo os slides: o relógio anda mais rápido
  // para a espera acabar em no máximo 30 s; com a cadeia andando, para ver "parado"
  const comecandoAgora = faseDosSlidesComoImagem(piece, { capaz }) === "comecando";
  const agoraDaCadeia = useNow(
    inteiroJob?.status === "running" || comecandoAgora,
    comecandoAgora ? 5_000 : 30_000,
  );
  const fase = faseDosSlidesComoImagem(piece, { capaz, agora: agoraDaCadeia });
  const criandoInteiros = fase === "criando";
  const comecando = fase === "comecando";
  useEffect(() => {
    aoMudarSlides?.(fase);
  }, [fase, aoMudarSlides]);
  // por que os slides não começaram como imagem (a saga grava o código; a frase é fixa e a
  // criação começa sozinha: InteirosStatus)
  const naoComecou = piece?.status === "draft" ? naoComecouDaPeca(piece) : null;
  usePieceRealtime(piece?.id, {
    poll: Boolean(running) || Boolean(desenho) || criandoInteiros || comecando,
  });
  // Peça de modelo com o modelo de imagem capaz (lote 4): a saga cria os slides como
  // imagem, e as fotos ficam só para os slides que seguirem com o desenho de antes, no
  // fim da criação. Pedir fotos aqui daria foto e slide inteiro para o mesmo slide.
  const slidesComoImagem = Boolean(piece?.reference_model_id) && (Boolean(inteiroJob) || capaz);
  const semFotos =
    editorialCarousel &&
    !slidesComoImagem &&
    slides.length > 0 &&
    slides.every((s) => !s.image_path);
  const requestPhotos = () => {
    if (!piece) return;
    generateSlides.mutate(
      { pieceId: piece.id, slideIndexes: editorialPhotoIndexes(slides), composition: "inline" },
      {
        onError: (error) =>
          toast.error("Não foi possível gerar as fotos", {
            description: humanizeError(error.message),
          }),
      },
    );
  };
  const started = useRef<string | null>(null);
  useEffect(() => {
    if (!imageIncluded) return;
    // lote parado: quem retoma é useRetomarFotosParadas (duas chamadas disputavam o lote)
    if (!piece || !semFotos || running || fotosParadas.parado || slideJob?.status === "error")
      return;
    if (started.current === piece.id || generateSlides.isPending) return;
    started.current = piece.id;
    generateSlides.mutate(
      { pieceId: piece.id, slideIndexes: editorialPhotoIndexes(slides), composition: "inline" },
      {
        onError: (error) =>
          toast.error("Não foi possível gerar as fotos", {
            description: humanizeError(error.message),
          }),
      },
    );
  }, [
    piece,
    semFotos,
    running,
    fotosParadas.parado,
    slideJob?.status,
    slides,
    generateSlides,
    imageIncluded,
  ]);
  // a lista de peças não escuta o Realtime da peça: enquanto o lote roda,
  // relê a cada 4 s para as miniaturas ganharem as fotos
  useEffect(() => {
    if (!running && !desenho && !criandoInteiros && !comecando) return;
    const timer = setInterval(
      () => void queryClient.invalidateQueries({ queryKey: ["pieces"] }),
      4000,
    );
    return () => clearInterval(timer);
  }, [running, desenho, criandoInteiros, comecando, queryClient]);

  const approve = (target: ContentPiece) =>
    updateStatus.mutate(
      { pieceId: target.id, status: "approved" },
      {
        onSuccess: () => toast.success("Peça aprovada", { description: "Agora é só publicar." }),
        onError: (error) =>
          toast.retry("A peça não foi aprovada", {
            description: humanizeError(error.message),
            onRetry: () => approve(target),
          }),
      },
    );

  if (pieces.isLoading || esperandoPreferida) {
    return (
      <Skeleton className="h-24 w-full rounded-xl" aria-busy="true" aria-label="Abrindo a peça" />
    );
  }
  if (!piece) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-[var(--via-text-muted)]">
          Nenhuma peça para publicar ainda. Crie a primeira e ela aparece aqui.
        </p>
        {onCreate ? <Button onClick={onCreate}>Criar a primeira peça</Button> : null}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <figure className="space-y-3">
        <figcaption className="text-[11px] font-medium uppercase tracking-[0.16em] text-[var(--via-text-muted)]">
          {CHANNEL_TYPE_LABELS[piece.channel_type] ?? piece.channel_type}
          {pieceShape(piece) ? ` · ${pieceShape(piece)}` : ""}
        </figcaption>
        <PieceStrip piece={piece} />
        <CamadasStatus pieceId={piece.id} job={getAdaptedFields(piece).camadas_job} compacto />
        {inteiroJob || naoComecou ? (
          // o andamento; a criação parada continua sozinha e a que não começou começa
          // sozinha, com esta tela ou a peça aberta (sem botão)
          <InteirosStatus piece={piece} slides={slides} compacto />
        ) : comecando ? (
          // a saga está pedindo os slides como imagem: o andamento chega em instantes
          <p
            role="status"
            aria-busy="true"
            className="inline-flex items-center gap-1.5 text-xs text-[var(--via-text-muted)]"
            data-testid="slides-comecando"
          >
            <Spinner className="size-3" />
            Começando os slides como imagem… o andamento de cada slide aparece aqui em instantes.
          </p>
        ) : null}
        {fotosParadas.parado && slideJob ? (
          <FotosParadasLinha job={slideJob} estado={fotosParadas} />
        ) : running && slideJob ? (
          <p
            role="status"
            className="inline-flex items-center gap-1.5 text-xs tabular-nums text-[var(--via-text-muted)]"
          >
            <Spinner className="size-3" />
            Gerando as fotos ({slideJob.done}/{slideJob.total})… cada uma entra no slide quando fica
            pronta.
          </p>
        ) : generateSlides.isPending ? (
          <p
            role="status"
            className="inline-flex items-center gap-1.5 text-xs text-[var(--via-text-muted)]"
          >
            <Spinner className="size-3" />
            Pedindo as fotos do carrossel…
          </p>
        ) : semFotos && slideJob?.status === "error" ? (
          // o lote de fotos falhou: antes a tela ficava muda, com Aprovar liberado; o
          // motivo vem do lote (sem a chave, a trava no lugar de "Tentar de novo")
          <div className="space-y-3" data-testid="fotos-falharam">
            <div
              className="flex flex-wrap items-center gap-3 text-sm text-[var(--via-text-body)]"
              role="alert"
            >
              {/* com a trava, só a primeira frase: o próximo passo é dela. O erro antigo
                  de chave depois de conectar não manda conectar de novo */}
              <span>
                As fotos do carrossel não saíram, e a peça está só com o texto.
                {travaDasFotos
                  ? null
                  : faltouChaveDaIa(slideJob.error)
                    ? ia.integracao && ia.estado === "on"
                      ? " A chave já está conectada."
                      : null
                    : ` ${falhaDasFotos(slideJob.error, slideJob.error_detail)}`}
                {travaDasFotos || providers.isLoading
                  ? null
                  : imageIncluded
                    ? " Tentar de novo usa a IA inclusa, com os créditos de IA do Lovable."
                    : ` Tentar de novo usa ${modeloDaImagem}, cobrado na sua conta do provedor.`}
              </span>
              {travaDasFotos ? null : (
                <Button ref={fotosRef} variant="outline" size="sm" onClick={requestPhotos}>
                  Tentar de novo
                </Button>
              )}
            </div>
            {travaDasFotos}
          </div>
        ) : semFotos && !providers.isLoading && !imageIncluded ? (
          (travaDasFotos ?? (
            <div className="flex flex-wrap items-center gap-3 text-sm text-[var(--via-text-muted)]">
              <span>
                O carrossel está sem fotos. Elas saem por {modeloDaImagem}, cobradas na sua conta do
                provedor.
              </span>
              <Button ref={fotosRef} variant="outline" size="sm" onClick={requestPhotos}>
                Gerar fotos
              </Button>
            </div>
          ))
        ) : null}
      </figure>

      {/* reescritas esgotadas: a melhor versão veio para a revisão com o
          veredito do revisor (saga, 12/11/2026); a tela diz o que ele pediu,
          sem termos do motor, e leva direto para ajustar */}
      {piece.status === "draft" && piece.audit?.judge?.verdict === "rewrite" ? (
        <div className="space-y-2 text-sm" data-testid="revisor-pediu-ajuste">
          <p className="text-[var(--via-text-body)]">
            A revisão de qualidade não aprovou esta versão.{" "}
            {motivo
              ? `Antes de ${isAdmin ? "aprovar" : "pedir a aprovação"}, ajuste: ${motivo}`
              : `Abra a peça e confira o texto antes de ${isAdmin ? "aprovar" : "pedir a aprovação"}.`}
          </p>
          {/* a revisão não aprovou: o destaque (navy) é ajustar, e Aprovar fica em outline */}
          <Button asChild size="sm">
            <Link to="/biblioteca/$pieceId" params={{ pieceId: piece.id }}>
              Ajustar a peça
            </Link>
          </Button>
        </div>
      ) : null}

      {roleLoading ? null : !isAdmin ? (
        // aprovar, agendar e publicar são do administrador: o botão não aparece para os outros
        <p className="text-sm text-[var(--via-text-body)]" data-testid="publicar-so-admin">
          {piece.status === "draft"
            ? "A peça está em revisão. Peça a um administrador para aprovar e publicar."
            : "Peça a um administrador para agendar ou publicar esta peça."}
        </p>
      ) : piece.status === "draft" ? (
        <Button
          variant={piece.audit?.judge?.verdict === "rewrite" ? "outline" : "default"}
          onClick={() => approve(piece)}
          // os slides começando ou sendo criados como imagem: aprovar espera (a linha acima diz)
          disabled={updateStatus.isPending || criandoInteiros || comecando}
        >
          {updateStatus.isPending ? <Spinner /> : <ThumbsUp aria-hidden="true" />}
          {updateStatus.isPending ? "Aprovando…" : "Aprovar"}
        </Button>
      ) : (
        <PublishWithArts piece={piece} />
      )}

      <p className="text-sm text-[var(--via-text-muted)]">
        Quer ajustar antes?{" "}
        <Link
          to="/biblioteca/$pieceId"
          params={{ pieceId: piece.id }}
          className="text-[var(--via-text-muted)] underline underline-offset-4 hover:text-[var(--via-text-primary)]"
        >
          Abrir a peça inteira
        </Link>
      </p>
    </div>
  );
}

// ── Prévia: os slides da peça lado a lado, no mesmo desenho da Biblioteca ──

/** Largura da miniatura; o render nasce em 540px e encolhe por escala. */
/** 4:5 e 1:1 a 132px; 9:16 mais estreito (96px) para a tira ler como Stories, não como grade de Reels. */
const THUMB_WIDTH: Record<TweetCardAspect, number> = { "4:5": 132, "1:1": 132, "9:16": 96 };

function PieceStrip({ piece }: { piece: ContentPiece }) {
  const brand = useTweetCardBrand(contaDaPeca(piece));
  const art = DEFAULT_ART;
  const adapted = getAdaptedFields(piece);
  const isCarousel = piece.channel_type === "instagram_carousel";
  const aspect: TweetCardAspect = piece.channel_type === "instagram_stories" ? "9:16" : "4:5";
  const units: Array<TweetCardSlide | StoryFrame> = isCarousel
    ? [...(adapted.slides ?? [])].sort((a, b) => a.index - b.index)
    : piece.channel_type === "instagram_stories"
      ? [...(adapted.frames ?? [])].sort((a, b) => a.index - b.index)
      : adapted.card
        ? [adapted.card]
        : [];

  // Sem arte (thread, LinkedIn, X em texto, Reel): o começo do texto.
  if (units.length === 0) {
    return (
      <blockquote className="line-clamp-4 border-l-2 border-[var(--via-navy)] pl-4 text-sm leading-relaxed text-[var(--via-text-primary)]">
        {pieceRowExcerpt(piece)}
      </blockquote>
    );
  }

  const { width, height } = TWEET_CARD_DISPLAY_SIZES[aspect];
  const thumb = THUMB_WIDTH[aspect];
  const scale = thumb / width;
  return (
    <ol className="-mx-1 flex snap-x gap-2.5 overflow-x-auto px-1 pb-2" aria-label="Prévia da peça">
      {units.map((unit, index) => (
        <li
          key={unit.index}
          className="relative shrink-0 snap-start overflow-hidden rounded-[10px] shadow-[var(--via-shadow-md)]"
          style={{ width: thumb, height: height * scale }}
        >
          <div
            className="pointer-events-none absolute left-0 top-0 origin-top-left"
            style={{ width, height, transform: `scale(${scale})` }}
            aria-hidden="true"
          >
            <UnitRender
              unit={unit}
              index={index}
              total={units.length}
              format={
                isCarousel
                  ? "carousel"
                  : piece.channel_type === "instagram_stories"
                    ? "story"
                    : "post"
              }
              aspect={aspect}
              brand={brand}
              art={art}
            />
          </div>
          <span className="sr-only">{unit.text}</span>
        </li>
      ))}
    </ol>
  );
}

function UnitRender({
  unit,
  index,
  total,
  format,
  aspect,
  brand,
  art,
}: {
  unit: TweetCardSlide | StoryFrame;
  index: number;
  total: number;
  format: "carousel" | "story" | "post";
  aspect: TweetCardAspect;
  brand: ReturnType<typeof useTweetCardBrand>;
  art: ReturnType<typeof normalizeBrandKitContent>["art"];
}) {
  const imageUrl = useSignedUrl("renders", unit.image_path ?? null).data ?? null;
  // carrossel sempre; Stories e Post também, quando a marca usa o editorial
  return format === "carousel" || art.layout === "editorial" ? (
    <CarouselSlideRender
      format={format}
      text={unit.text}
      brand={brand}
      aspect={aspect}
      index={index}
      total={total}
      imageUrl={imageUrl}
      photoPromoted={"photo_promoted" in unit ? unit.photo_promoted : false}
      artRendered={"cover_art_rendered" in unit ? unit.cover_art_rendered : false}
      art={art}
      slide={unit as TweetCardSlide}
    />
  ) : (
    <TweetCardRender
      text={unit.text}
      brand={brand}
      aspect={aspect}
      imageUrl={imageUrl}
      background="brand"
      imagePlaceholder={Boolean(unit.image_brief) && !unit.image_path}
    />
  );
}
