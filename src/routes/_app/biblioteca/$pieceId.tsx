import { useIsMutating } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import {
  Archive,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ImageIcon,
  MoreHorizontal,
  RefreshCw,
  Trash2,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { useFlash } from "@/hooks/use-feedback";
import { toast } from "@/lib/toast";
import { pecaVemDoCache } from "@/lib/peca-do-cache";
import { desenhoComAjuste } from "@/lib/desenho-com-ajuste";
import type { AjusteManual } from "@/lib/ajuste-manual";
import "@/components/analytics/analytics.css";

import { PieceResult } from "@/components/analytics/piece-result";
import { BlockHeading, StateLine } from "@/components/analytics/shared";
import { CarouselSlideRender } from "@/components/carousel-slide-render";
import { useDeckExport } from "@/components/piece-deck-export";
import { Reveal } from "@/components/dashboard/motion";
import { PageEyebrow } from "@/components/page-header";
import { PublishBlock } from "@/components/publish-block";
import { envioAberto, estadoDaData, fraseDaData } from "@/lib/publicar-peca";
import { ConexaoTrava } from "@/components/conexao-trava";
import { ThreadPreview } from "@/components/thread-preview";
import { TweetCardRender, type TweetCardBrand } from "@/components/tweet-card-render";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { FeedbackLabel, SuccessBurst } from "@/components/ui/feedback";
import { CaptionEditor } from "@/components/biblioteca/caption-editor";
import { SlideEditor } from "@/components/biblioteca/slide-editor";
import { useEdicaoDeSlides } from "@/hooks/use-edit-slide";
import { useUmaVezPorMudanca } from "@/hooks/use-uma-vez-por-mudanca";
import { Button, buttonVariants } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { DateTimeInput } from "@/components/ui/date-time-input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { CHANNEL_TYPE_LABELS, type ChannelType } from "@/hooks/use-channels";
import {
  PIECE_STATUS_LABELS,
  adaptedContentToText,
  getAdaptedFields,
  pieceImageBrief,
  pieceShape,
  useContentPiece,
  useGenerateImage,
  useGenerateSlideImages,
  usePieceContextItems,
  usePieceImageUrl,
  usePieceRealtime,
  useSaveSlideRenders,
  useSchedulePiece,
  useUpdatePieceStatus,
  useUploadRender,
  type AdaptedFields,
  type ContentPiece,
  type PieceStatus,
  type SlideImagesJob,
  type StoryFrame,
  type TweetCardSlide,
} from "@/hooks/use-content-pieces";
import { usePublishedPost } from "@/hooks/use-published-posts";
import { useCancelPublish, useUpdateZernioSchedule } from "@/hooks/use-zernio";
import { useConexao, useConexaoDaIa, useFocoAoConectar } from "@/hooks/use-conexao";
import { useSignedUrl } from "@/hooks/use-storage";
import { AiCostLine } from "@/components/biblioteca/ai-cost-line";
import { useDeletePiece } from "@/hooks/use-delete-content";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useTweetCardBrand } from "@/hooks/use-tweet-card-brand";
import { contaDaPeca } from "@/lib/conta-da-peca";
import { DEFAULT_ART } from "@/lib/carousel-art";
import { type CarouselArt } from "@/lib/carousel-art";
import { editorialPhotoIndexes } from "@/lib/carousel-editorial";
import {
  acessoAoSlide,
  explicacaoDasFotos,
  fimDoLote,
  indicesComLugarDeFoto,
  rotuloDoLote,
  slideDeModelo,
  slidesSemFoto,
} from "@/lib/slide-edit";
import { brandFontsReady, fontesFaltando, referenceFontsOf } from "@/lib/brand-fonts";
import { useRetomarFotosParadas } from "@/hooks/use-retomar-fotos";
import { useNow } from "@/hooks/use-context-stuck";
import { FotosParadasLinha } from "@/components/fotos-paradas";
import { signedUrl } from "@/lib/signed-url";
import {
  buildCarouselZip,
  downloadBlob,
  exportNodeToPng,
  TWEET_CARD_DISPLAY_SIZES,
  type TweetCardAspect,
} from "@/lib/render-export";
import { cn } from "@/lib/utils";
import { falhaDasFotos, faltouChaveDaIa, motivoDaRevisao } from "@/lib/humanize-error";
import { nomeDoModeloDeImagem } from "@/lib/modelo-de-imagem";
import { Spinner } from "@/components/ui/spinner";
import { CamadasStatus } from "@/components/camadas-status";
import { InteirosStatus } from "@/components/inteiros-status";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { exclusaoDaPeca } from "@/lib/excluir-peca";
import { ExcluirEsteSlide } from "@/components/biblioteca/excluir-este-slide";
import { slidesSaemComoImagem } from "@/components/criar/gerar-gate";
import { camadasEmAndamento } from "@/lib/camadas";
import {
  AVISO_DA_PROPORCAO,
  arteSaindo,
  avisoDaEdicaoQueNaoEntrou,
  avisoDaProporcaoDoSlide,
  avisoDoSlide,
  avisosDoInteiro,
  indicesComoImagem,
  inteiroJobDaPeca,
  inteiroRodando,
  inteiroServe,
  proporcaoServeAoInteiro,
  slideNaCadeia,
} from "@/lib/inteiro";
import { useAppSetting, type AiProviders } from "@/hooks/use-app-settings";
import { useMudancasDosSlides } from "@/hooks/use-mudancas-do-inteiro";
import { isUuid } from "@/lib/uuid";
import {
  dadosMarcados,
  emLista,
  fraseDoSemDado,
  fraseDosTrechos,
  fraseDosTrechosNoAprovar,
  trechosAVerificar,
  type LugarComVerificar,
} from "@/lib/verificar-na-peca";
import { useConfirmarDados, useDesfazerConfirmacao } from "@/hooks/use-confirmar-dados";
import { useConexaoDoClaude } from "@/hooks/use-conexao-do-claude";
import { EditarComClaude, VersoesDaPeca } from "@/components/biblioteca/editar-com-claude";
import {
  BarraDoAjuste,
  CamadaDoAjuste,
  useEditorDoAjuste,
  useLeituraDoSlide,
  useSalvarDoEditor,
} from "@/components/biblioteca/ajuste-manual";
import { useArquivosDaPeca } from "@/hooks/use-editar-peca-claude";
import { humanizeError } from "@/lib/humanize-error";
import {
  claudeEditando,
  conteudoParaVer,
  slidesComMovimento,
  versoesDaPeca,
} from "@/lib/versoes-da-peca";
import {
  referenceFailedNotice,
  referenceFailedOf,
  showsReferenceFailed,
} from "@/lib/reference-failed";

export const Route = createFileRoute("/_app/biblioteca/$pieceId")({
  component: PieceDetailPage,
});

const TWEET_CARD_CHANNELS: readonly ChannelType[] = [
  "instagram_post",
  "instagram_carousel",
  "instagram_stories",
];

const STORY_ROLE_LABELS: Record<StoryFrame["role"], string> = {
  gancho: "Gancho",
  desenvolvimento: "Desenvolvimento",
  cta: "Chamada",
};

// ---------------------------------------------------------------------------
// Detalhe da peça na linguagem do kit: cabeçalho grande (ícone do canal uma
// vez, estado como chip, data), a decisão em pílula no topo, a pré-visualização
// num painel de vidro e, ao lado, Revisão (anel + critérios), Publicação e
// Resultado como seções abertas. Origem e base da peça ficam recolhidas.
// ---------------------------------------------------------------------------

function PieceDetailPage() {
  const { pieceId } = Route.useParams();
  // link quebrado não vai ao banco: "Peça não encontrada" na hora, sem novas tentativas
  const idValido = isUuid(pieceId);
  const pieceQuery = useContentPiece(idValido ? pieceId : undefined);
  const piece = pieceQuery.data ?? null;
  // versões da peça editada pelo Claude: a prévia mostra a escolhida (null = a em uso)
  const [vendo, setVendo] = useState<string | null>(null);

  // App neutro (F2): sem identidade da marca; nome e @ da conta escolhida para a peça.
  const brand = useTweetCardBrand(contaDaPeca(piece));

  // peça guardada de outra visita pode ser de outra versão: skeleton até a de agora chegar
  if (idValido && (pieceQuery.isLoading || pecaVemDoCache(pieceQuery))) {
    return (
      <div className="w-full space-y-8" aria-busy="true">
        <p role="status" className="sr-only">
          Carregando a peça…
        </p>
        <div className="flex items-start gap-4">
          <Skeleton className="size-12 rounded-[14px]" />
          <div className="space-y-2">
            <Skeleton className="h-8 w-64" />
            <Skeleton className="h-5 w-40" />
          </div>
        </div>
        <div className="@container">
          <div className="grid gap-8 @3xl:grid-cols-[minmax(0,1fr)_340px]">
            <Skeleton className="h-[480px] w-full rounded-[var(--via-radius-lg)]" />
            <div className="space-y-4">
              <Skeleton className="h-28 w-full rounded-[var(--via-radius-lg)]" />
              <Skeleton className="h-40 w-full rounded-[var(--via-radius-lg)]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (pieceQuery.isError || !piece) {
    return (
      <div className="via-tile via-tile--atmos ce-chart-empty flex flex-col items-center gap-4 !px-6 !py-10 text-center">
        <p className="text-base font-medium text-[var(--via-text-primary)]">Peça não encontrada</p>
        <p className="max-w-sm text-sm text-[var(--via-text-muted)]">
          Ela pode ter sido removida ou o link está incorreto.
        </p>
        <Button asChild className="rounded-full">
          <Link to="/biblioteca">Voltar para a Biblioteca</Link>
        </Button>
      </div>
    );
  }

  const { emUso } = versoesDaPeca(piece.adapted_content);
  const verOutra = vendo !== null && vendo !== emUso;
  const pieceNaTela = verOutra
    ? {
        ...piece,
        adapted_content: conteudoParaVer(
          piece.adapted_content,
          vendo,
        ) as ContentPiece["adapted_content"],
      }
    : piece;
  return (
    <PieceDetail
      // trocar de versão remonta a prévia (slide aberto, campos digitados)
      key={verOutra ? vendo : "viva"}
      piece={pieceNaTela}
      pecaViva={piece}
      vendo={verOutra ? vendo : null}
      onVer={setVendo}
      brand={brand}
    />
  );
}

function PieceDetail({
  piece,
  pecaViva,
  vendo,
  onVer,
  brand,
}: {
  piece: ContentPiece;
  /** a peça como está (a versão em uso); `piece` pode ser outra versão, só para ver */
  pecaViva: ContentPiece;
  vendo: string | null;
  onVer: (id: string | null) => void;
  brand: TweetCardBrand;
}) {
  // vendo outra versão: só a prévia; editar, aprovar e publicar valem para a versão em uso
  const somenteVer = vendo !== null;
  const adapted = getAdaptedFields(piece);
  const isTweetCard = TWEET_CARD_CHANNELS.includes(piece.channel_type);
  const isCarousel = piece.channel_type === "instagram_carousel";
  const isStories = piece.channel_type === "instagram_stories";
  const isPost = piece.channel_type === "instagram_post";
  /**
   * Reel: a peça não tem card nem slides para pré-visualizar — a coluna da
   * esquerda vira a produção de vídeo (docs/11-video-replicate.md §5).
   */
  const isReel = piece.channel_type === "instagram_reel";
  /** Canais com deck de fotos IA (batch por unidade: slide, frame ou card). */
  const isPhotoDeck = isCarousel || isStories || isPost;

  // A saída do canal (ZIP no carrossel/stories, PNG no card, copiar o texto
  // onde não há arte). Em rascunho a decisão é a ação principal; em aprovada
  // e publicada, publicar; só em rejeitada/arquivada a saída vira a principal.
  const temExport = isTweetCard;
  const temAspecto = isPost || isCarousel;
  const exportVariant =
    piece.status === "rejected" || piece.status === "archived" ? "default" : "outline";

  // Aspect do card (post/carrossel alternam 4:5 e 1:1; stories é sempre 9:16).
  const [aspectChoice, setAspectChoice] = useState<TweetCardAspect>("4:5");
  const aspect: TweetCardAspect =
    piece.channel_type === "instagram_stories" ? "9:16" : aspectChoice;

  const exportRef = useRef<HTMLDivElement>(null);
  const [exporting, setExporting] = useState(false);
  const uploadRender = useUploadRender();

  // Imagem de IA opcional (generate-image → adapted_content.image_path).
  const imageUrl = usePieceImageUrl(piece).data ?? null;
  const imageBrief = pieceImageBrief(piece);
  const generateImage = useGenerateImage();

  // Canais com deck geram foto POR UNIDADE (seção abaixo da prévia) e sem
  // image_brief não há o que gerar — nos dois casos o item some do menu. Se o
  // menu ficaria vazio, o botão "⋯" também não aparece.
  const podeGerarImagem = !isPhotoDeck && !isReel && Boolean(imageBrief);
  const temMenuBase = temExport || podeGerarImagem;

  // ── Deck de fotos por unidade: slides (carrossel), frames (stories), card ──
  const deckUnits: Array<TweetCardSlide | StoryFrame> = isCarousel
    ? [...(adapted.slides ?? [])].sort((a, b) => a.index - b.index)
    : isStories
      ? [...(adapted.frames ?? [])].sort((a, b) => a.index - b.index)
      : isPost && adapted.card
        ? [adapted.card]
        : [];
  // o campo do slide e o da legenda dividem a mesma escolha de IA: ela aparece uma vez só
  const temCampoDoSlide =
    deckUnits.length > 0 && piece.status !== "rejected" && piece.status !== "archived";
  // peça de modelo de referência: as fontes da planta também têm que estar prontas no export
  const referenceFonts = referenceFontsOf(deckUnits as TweetCardSlide[]);
  const [deckIndex, setDeckIndex] = useState(0);
  const slideJob = isPhotoDeck ? adapted.slide_images_job : undefined;
  // lote que parou no meio (a função caiu): a tela retoma sozinha as fotos que faltam
  const fotosParadas = useRetomarFotosParadas(isPhotoDeck ? piece.id : undefined, slideJob);
  const batchRunning = slideJob?.status === "running" && !fotosParadas.parado;
  // desenho em camadas da peça de modelo (ação camadas do edit-slide): chega slide a slide
  const desenho = isPhotoDeck && camadasEmAndamento(adapted.camadas_job);
  // Realtime da peça: o batch grava adapted_content foto a foto.
  // pedido de slide ao Claude: a entrega chega pelo conector, fora desta aba
  const pedidoAoClaude = Boolean(piece.adapted_content.pedido_claude);
  // a peça inteira sendo criada como imagem (lote 3): anda no servidor, um slide por vez
  const inteiroJob = isCarousel ? inteiroJobDaPeca(piece) : null;
  // o relógio anda com a cadeia: sem batida há 4 min (a função caiu), a tela deixa de dizer "criando"
  const agoraDaCadeia = useNow(inteiroJob?.status === "running", 30_000);
  const criandoInteiros = inteiroRodando(inteiroJob, agoraDaCadeia);
  // o slide que é imagem recebendo uma mudança pelo campo: a imagem nova sai em segundo plano
  const slideNaTela = deckUnits[Math.min(deckIndex, deckUnits.length - 1)]?.index;
  const mudancas = useMudancasDosSlides(isCarousel ? piece : null, slideNaTela);
  // o Claude da pessoa abriu a peça pelo conector (peca_abrir) e ainda não entregou
  const editandoPeloClaude = Boolean(claudeEditando(pecaViva.adapted_content));
  // o Claude do admin conectado: o código da peça aparece na faixa do topo (aviso do [VERIFICAR])
  const { etapa: claudeDaFaixa } = useConexaoDoClaude();
  // agendada no Zernio: o Claude não muda e a versão em uso não troca
  const envio = usePublishedPost(piece.id).data;
  // publicar agora em curso não é agendamento (30/11/2026): a tela diz "sendo publicada"
  const envioVivo = envioAberto(envio);
  const agendada = envioVivo === "agendado";
  const publicando = envioVivo === "publicando";
  // slides com movimento (motion design do Claude): MP4 por cima do slide na prévia
  const movimento = slidesComMovimento(piece.adapted_content);
  const arquivosDoMovimento = useArquivosDaPeca(movimento.map((m) => m.path)).data ?? {};
  const videoDoSlide = (index: number) => {
    const m = movimento.find((x) => x.index === index);
    return m ? (arquivosDoMovimento[m.path] ?? null) : null;
  };
  usePieceRealtime(piece.id, {
    poll:
      editandoPeloClaude ||
      Boolean(batchRunning) ||
      pedidoAoClaude ||
      Boolean(desenho) ||
      criandoInteiros ||
      mudancas.algumMudando,
  });
  // aprovar, rejeitar, arquivar, exportar e publicar esperam a criação ou a mudança terminar
  const esperaDaPeca: EsperaDaPeca = criandoInteiros
    ? "inteiros"
    : mudancas.algumMudando
      ? "mudanca"
      : null;
  // Visual do deck: 'brand' (default — fundo de MARCA determinístico da paleta
  // + foto IA detalhada no bloco abaixo do texto) ou 'background' (foto IA
  // full-bleed atrás do texto, opcional).
  const [slideImageMode, setSlideImageMode] = useState<"brand" | "background">("brand");
  // ARTE do carrossel: vem do design system da MARCA (brand_kit.art), não da
  // peça e não da tela — "não tem que ter seletor no carrossel".
  const carouselArt = DEFAULT_ART;
  // O preview acompanha a composição do batch mais recente.
  const batchComposition = slideJob?.composition;
  useEffect(() => {
    if (batchComposition) {
      setSlideImageMode(batchComposition === "background" ? "background" : "brand");
    }
  }, [batchComposition]);
  const saveSlideRenders = useSaveSlideRenders();

  // Export do deck (ZIP e publicar): o mesmo preparo que o Criar usa.
  const { renderDeckArts, exportArea } = useDeckExport({
    channelType: piece.channel_type,
    deckUnits,
    brand,
    aspect,
    carouselArt,
    slideImageMode,
  });

  // "O que mudar neste slide": a IA recebe o slide como está na prévia. O pedido em
  // andamento, a conferência e a rodada de "Todos os slides" ficam aqui porque o
  // campo é remontado a cada troca de slide.
  // o slide do carrossel em exibição (o de modelo pode ser a imagem inteira)
  const slideAtual = isCarousel
    ? (deckUnits[Math.min(deckIndex, deckUnits.length - 1)] as TweetCardSlide | undefined)
    : undefined;
  // o slide da prévia na criação da peça inteira: sendo criado agora ou na fila
  const naCadeia =
    slideNaTela === undefined ? null : slideNaCadeia(inteiroJob, slideNaTela, agoraDaCadeia);
  // altura ÷ largura da prévia: a imagem do slide inteiro só aparece em 4:5
  const proporcaoDaPrevia =
    TWEET_CARD_DISPLAY_SIZES[aspect].height / TWEET_CARD_DISPLAY_SIZES[aspect].width;
  // os avisos fixos do slide dizem o próximo passo pela IA de imagem de Ajustes › IA e pelo papel
  const providersDaImagem = useAppSetting<AiProviders>("ai_providers");
  const imagemCria = slidesSaemComoImagem(providersDaImagem.data?.image);
  const { isAdmin } = useIsAdmin();
  const slideNaTelaRef = useRef(slideNaTela);
  slideNaTelaRef.current = slideNaTela;
  // a peça de agora, para o desenho com o ajuste à mão (o pedido lê na hora do clique)
  const pecaAtualRef = useRef(piece);
  pecaAtualRef.current = piece;
  /**
   * O slide como está na prévia agora (o mesmo render do export). null quando a
   * pessoa já foi para outro slide ou a captura falhou: o pedido segue sem imagem.
   */
  const capturarSlide = async (
    index: number,
    opcoes?: { fotoUrl?: string },
  ): Promise<Blob | null> => {
    const node = exportRef.current;
    if (!node || slideNaTelaRef.current !== index) return null;
    try {
      if (isCarousel) {
        await brandFontsReady(brand.typography?.heading, brand.typography?.body, ...referenceFonts);
      }
      // imagem de slide em camadas que ainda não tem arquivo fica sem src: não é esperada
      const imagens = () =>
        [...node.querySelectorAll("img")].filter(
          (img) => !img.matches("[data-camadas] img:not([src])"),
        );
      const carregou = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;
      const camadasProntas = () => !node.querySelector("[data-camadas]:not([data-camadas-pronto])");
      // conferência da foto nova: a foto pedida tem que estar na prévia, inteira
      const fotoNova = opcoes?.fotoUrl;
      const pronta = () =>
        camadasProntas() &&
        imagens().every(carregou) &&
        (!fotoNova ||
          imagens().some((img) => (img.currentSrc || img.src) === fotoNova && carregou(img)));
      // a foto do slide precisa ter carregado; espera pouco
      const prazo = Date.now() + 4000;
      while (Date.now() < prazo && !pronta()) {
        await new Promise((resolve) => setTimeout(resolve, 120));
      }
      if (slideNaTelaRef.current !== index) return null;
      // sem a foto nova pintada, a IA olharia o slide sem ela (ou com a de antes): não captura.
      // No pedido de edição (sem `fotoUrl`), segue com o que houver, como sempre.
      if (fotoNova && !pronta()) return null;
      // só para a IA ver: fonte de sistema no lugar de uma que não embutiu não trava o pedido
      return await exportNodeToPng(node, { aspect, allowFontFallback: true });
    } catch {
      return null;
    }
  };

  const edicaoDeSlides = useEdicaoDeSlides(piece.id, {
    capturarSlide,
    // só para a IA ver: sem aviso de exportação e sem recusar a arte por causa de fonte
    capturarTodos: () => renderDeckArts({ paraIa: true }),
    slideNaTela: () => slideNaTelaRef.current,
    // o desenho em camadas da prévia com o ajuste à mão dentro (o pedido parte dele)
    desenhoNaTela: (index) => {
      const host = exportRef.current?.querySelector<HTMLElement>("[data-camadas-pronto]");
      const raiz = host?.firstElementChild as HTMLElement | null | undefined;
      if (!raiz || slideNaTelaRef.current !== index) return null;
      const adapted = pecaAtualRef.current.adapted_content as {
        slides?: { index: number; ajustes?: { manual?: AjusteManual | null } }[];
        camadas?: Record<
          string,
          {
            html?: string;
            largura?: number;
            altura?: number;
            gerado_em?: string;
            restaurado_em?: string;
          }
        >;
      };
      const desenho = adapted.camadas?.[String(index)];
      const ajuste = adapted.slides?.find((s) => s.index === index)?.ajustes?.manual;
      if (!desenho?.html || !ajuste) return null;
      try {
        const html = desenhoComAjuste(raiz, desenho.html, ajuste, {
          largura: desenho.largura ?? 1080,
          altura: desenho.altura ?? 1350,
        });
        // de qual desenho a prévia saiu: o servidor ignora o desenho da tela se ele já for outro
        return html
          ? { html, de: `${desenho.gerado_em ?? ""}|${desenho.restaurado_em ?? ""}` }
          : null;
      } catch {
        return null;
      }
    },
    lote: () => slideJob,
  });

  // um slide saiu (ou voltou pelo Desfazer): resultados guardados por número saem
  const quantosNaPeca = deckUnits.length;
  const quantosAntes = useRef(quantosNaPeca);
  const { esquecerPorNumero } = edicaoDeSlides;
  useEffect(() => {
    if (quantosAntes.current === quantosNaPeca) return;
    quantosAntes.current = quantosNaPeca;
    esquecerPorNumero();
  }, [quantosNaPeca, esquecerPorNumero]);

  const exportCarouselZip = async () => {
    if (exporting || deckUnits.length === 0) return;
    setExporting(true);
    try {
      const renders = await renderDeckArts();

      // 4. ZIP com as artes numeradas + legenda.txt (stories não têm legenda).
      const zip = await buildCarouselZip(renders, adapted.caption);
      downloadBlob(zip, `${isStories ? "stories" : "carrossel"}-${piece.id.slice(0, 8)}.zip`);

      // 5. Persiste as artes no bucket + adapted_content.slide_renders.
      try {
        await saveSlideRenders.mutateAsync({ pieceId: piece.id, renders });
        toast.success(isStories ? "Stories exportados" : "Carrossel exportado", {
          description: `${renders.length} artes no ZIP, também salvas na peça.`,
        });
      } catch (uploadError) {
        toast.error("ZIP baixado, mas as artes não foram salvas na peça", {
          description: uploadError instanceof Error ? uploadError.message : undefined,
        });
      }
    } catch (error) {
      toast.error(
        isStories
          ? "Não foi possível exportar os stories"
          : "Não foi possível exportar o carrossel",
        {
          description: error instanceof Error ? error.message : undefined,
        },
      );
    } finally {
      setExporting(false);
    }
  };

  /**
   * Antes de publicar no Instagram: gera e salva as artes sozinho, como estão
   * na prévia. A pessoa não precisa exportar nada antes.
   */
  const prepareArts = async (): Promise<void> => {
    if (batchRunning) {
      throw new Error("As fotos ainda estão sendo geradas. Aguarde e publique de novo.");
    }
    if (criandoInteiros) {
      throw new Error("Os slides ainda estão sendo criados. Aguarde e publique de novo.");
    }
    if (mudancas.algumMudando) {
      throw new Error("Espere a mudança do slide terminar e publique de novo.");
    }
    if (exporting) throw new Error("Uma exportação está em andamento. Aguarde e publique de novo.");
    setExporting(true);
    try {
      if (isCarousel || isStories) {
        if (deckUnits.length === 0) throw new Error("Esta peça ainda não tem slides.");
        const renders = await renderDeckArts();
        await saveSlideRenders.mutateAsync({ pieceId: piece.id, renders });
        return;
      }
      const node = exportRef.current;
      if (!node) throw new Error("A prévia da arte não carregou. Recarregue a página.");
      if (isCarousel) {
        await brandFontsReady(brand.typography?.heading, brand.typography?.body, ...referenceFonts);
      }
      const blob = await exportNodeToPng(node, { aspect, allowFontFallback: !isCarousel });
      await uploadRender.mutateAsync({ pieceId: piece.id, blob });
    } finally {
      setExporting(false);
    }
  };
  // Copiar o código da peça salva a arte de agora para o Claude ver, uma vez por
  // mudança real do deck: copiar de novo com a arte igual não rasteriza tudo outra vez.
  // Se o servidor apagou a arte de algum slide (edição, Desfazer, troca de versão), salva de novo.
  const artesSalvas = new Set((adapted.slide_renders ?? []).map((r) => r.index));
  const salvarArteParaOClaude = useUmaVezPorMudanca(
    prepareArts,
    JSON.stringify([aspect, slideImageMode, brand, deckUnits]),
    deckUnits.every((unit) => artesSalvas.has(unit.index)),
  );

  const runGenerateImage = () => {
    if (!imageBrief || generateImage.isPending) return;
    // Aviso de INÍCIO, não só de fim: o menu fecha ao selecionar e leva junto
    // o spinner — o toast persistente é o sinal de que há algo rodando.
    const emCurso = toast.loading("Gerando a imagem…", {
      description: "Leva alguns segundos. Você pode continuar revisando.",
    });
    generateImage.mutate(
      { pieceId: piece.id },
      {
        onSuccess: () =>
          toast.success(imageUrl ? "Nova imagem gerada" : "Imagem gerada", {
            id: emCurso,
            description: "Ela já aparece na prévia da peça.",
          }),
        onError: (error) =>
          toast.error("Não foi possível gerar a imagem", {
            id: emCurso,
            description: error.message,
          }),
      },
    );
  };

  // pelo botão, a confirmação fica no próprio botão; pelo menu (que fecha), vai em toast
  const [copied, flashCopied] = useFlash();
  const copyText = (fromMenu = false) => {
    const text = adaptedContentToText(piece.channel_type, adapted);
    if (!text) {
      toast.error("Nada para copiar", {
        description: "O texto deste canal ainda não foi gerado. Aguarde a geração terminar.",
      });
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () =>
        fromMenu
          ? toast.success("Texto copiado", { description: "Texto da peça com a legenda." })
          : flashCopied(),
      () =>
        toast.error("Não foi possível copiar o texto", {
          description: "Permita o acesso à área de transferência no navegador e tente de novo.",
        }),
    );
  };

  const exportPng = async () => {
    const node = exportRef.current;
    if (!node || exporting) return;
    setExporting(true);
    try {
      if (isCarousel) {
        await brandFontsReady(brand.typography?.heading, brand.typography?.body, ...referenceFonts);
      }
      const blob = await exportNodeToPng(node, { aspect, allowFontFallback: !isCarousel });
      downloadBlob(blob, `tweet-card-${piece.id.slice(0, 8)}.png`);
      try {
        await uploadRender.mutateAsync({ pieceId: piece.id, blob });
        toast.success("PNG exportado", {
          description: "Arquivo baixado e salvo na peça.",
        });
      } catch (uploadError) {
        toast.error("PNG baixado, mas não foi salvo na peça", {
          description: uploadError instanceof Error ? uploadError.message : undefined,
        });
      }
    } catch (error) {
      toast.error("Não foi possível exportar o PNG", {
        description: error instanceof Error ? error.message : undefined,
      });
    } finally {
      setExporting(false);
    }
  };

  // mexer à mão (fundo, textos, grafismos; sem IA): clicou no elemento da prévia, ele se move
  const ajuste = useEditorDoAjuste(deckUnits, pecaViva.updated_at, (i) => i === 0 && !isPost);
  const leituraDoSlide = useLeituraDoSlide(exportRef, [deckIndex, deckUnits.length, aspect]);
  const salvarAjuste = useSalvarDoEditor({
    editor: ajuste,
    pieceId: piece.id,
    adaptedVivo: pecaViva.adapted_content as Record<string, unknown>,
  });
  const unidadeDoDeck = adapted.frames?.length ? "quadro" : "slide";
  const indiceNaTelaAntes = deckUnits[Math.min(deckIndex, deckUnits.length - 1)]?.index ?? 0;
  const motivoDoAjuste =
    piece.status !== "draft"
      ? "Para mexer no slide à mão, a peça precisa estar em rascunho."
      : editandoPeloClaude
        ? "O seu Claude está editando esta peça: espere ele entregar para mexer à mão."
        : edicaoDeSlides.ocupado || mudancas.algumMudando
          ? `Espere a mudança do ${unidadeDoDeck} terminar.`
          : criandoInteiros
            ? "Espere os slides terminarem de ser criados como imagem."
            : batchRunning || fotosParadas.retomando
              ? "Espere as fotos terminarem."
              : desenho
                ? "Espere os slides terminarem de ser desenhados no estilo do modelo."
                : !leituraDoSlide.tipo
                  ? `Este ${unidadeDoDeck} ainda não dá para mexer à mão.`
                  : // o vídeo do slide com movimento cobre o desenho; a foto parada tem o botão por cima
                    videoDoSlide(indiceNaTelaAntes) || fotosParadas.parado
                    ? "Este slide não se mexe à mão agora."
                    : null;
  const indiceNaTela = indiceNaTelaAntes;
  // o primeiro trecho com [VERIFICAR] que tem campo: abre o slide dele (ou a legenda) e foca o campo
  const irParaOLugar = (lugar: LugarComVerificar) => {
    const id = lugar.onde === "legenda" ? "texto-da-legenda" : "pedido-do-slide";
    if (lugar.onde !== "legenda" && lugar.numero) {
      setDeckIndex(Math.min(lugar.numero - 1, Math.max(0, deckUnits.length - 1)));
    }
    // o campo do slide remonta com o slide novo: foca depois de a tela trocar
    window.setTimeout(() => {
      const campo = document.getElementById(id);
      campo?.scrollIntoView({ behavior: "smooth", block: "center" });
      campo?.focus({ preventScroll: true });
    }, 60);
  };
  // trocou de slide: a escolha do anterior sai (a camada é do slide novo)
  const soltarEscolha = ajuste.setSel;
  useEffect(() => {
    soltarEscolha(null);
  }, [indiceNaTela, soltarEscolha]);

  const temPreview = isReel || hasPreview(piece.channel_type, adapted, deckUnits.length);
  const forma = pieceShape(piece);
  const deckLabel = (item: TweetCardSlide | StoryFrame, index: number, total: number) => {
    if (isStories) {
      const role = (item as StoryFrame).role;
      const roleLabel = STORY_ROLE_LABELS[role] ?? role ?? "";
      return `Frame ${index + 1} de ${total}${roleLabel ? ` · ${roleLabel}` : ""}`;
    }
    if (isPost) return "Card do post";
    const fecho = (item as TweetCardSlide).role === "cta" ? " · Fecho" : "";
    return `Slide ${index + 1} de ${total}${fecho}`;
  };

  return (
    // `@container` vai no ENVOLTÓRIO, não na grade: um elemento não consulta a
    // si próprio, então `@3xl:grid-cols` nunca valeria.
    <div className="@container w-full space-y-8">
      <Reveal index={0}>
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-4">
            <div className="min-w-0 space-y-2">
              <PageEyebrow />
              <h1 className="text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
                {CHANNEL_TYPE_LABELS[piece.channel_type] ?? piece.channel_type}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--via-text-muted)]">
                <PieceStatusChip status={piece.status} />
                {forma ? <span>{forma}</span> : null}
                <span className="tabular-nums">
                  gerada em {format(new Date(piece.created_at), "dd/MM/yyyy HH:mm")}
                </span>
                {/* "sai" só com o envio agendado; a data só do Calendário não envia nada */}
                {envio?.status === "scheduled" && envio.scheduled_for ? (
                  <span className="text-[13px] tabular-nums">
                    sai {format(new Date(envio.scheduled_for), "dd/MM 'às' HH:mm")}
                  </span>
                ) : piece.scheduled_at && piece.status !== "published" ? (
                  <span className="text-[13px] tabular-nums">
                    no Calendário em {format(new Date(piece.scheduled_at), "dd/MM 'às' HH:mm")}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex max-w-full flex-col items-stretch gap-2.5 @3xl:items-end">
            <div className="flex flex-wrap items-center gap-2 @3xl:justify-end">
              {/* DECISÃO no topo: quem revisa dezenas por dia não pode rolar a
                peça inteira para alcançar Aprovar. */}
              {piece.status === "draft" && !somenteVer ? (
                <Decision
                  piece={piece}
                  podeAjustar={temCampoDoSlide || Boolean(adapted.caption)}
                  espera={esperaDaPeca}
                  ajustando={ajuste.pendente}
                />
              ) : null}

              {somenteVer ? null : isCarousel || isStories ? (
                <Button
                  variant={exportVariant}
                  onClick={() => void exportCarouselZip()}
                  // Durante o batch de fotos (ou a criação ou a mudança dos slides como imagem) o ZIP
                  // sairia com artes parciais.
                  disabled={exporting || batchRunning || Boolean(esperaDaPeca) || ajuste.pendente}
                  title={
                    batchRunning
                      ? "Aguarde as fotos ficarem prontas para exportar"
                      : esperaDaPeca === "inteiros"
                        ? "Aguarde os slides ficarem prontos para exportar"
                        : esperaDaPeca === "mudanca"
                          ? "Espere a mudança do slide terminar para exportar"
                          : undefined
                  }
                  data-via-event="baixar_peca"
                >
                  {exporting || batchRunning || esperaDaPeca ? (
                    <Spinner />
                  ) : (
                    <Download aria-hidden="true" />
                  )}
                  {isStories ? "Exportar stories (ZIP)" : "Exportar carrossel (ZIP)"}
                </Button>
              ) : isTweetCard ? (
                <Button
                  variant={exportVariant}
                  onClick={() => void exportPng()}
                  disabled={exporting}
                >
                  {exporting ? <Spinner /> : <Download aria-hidden="true" />}
                  Exportar PNG
                </Button>
              ) : (
                // Sem arte para exportar (reel, thread, LinkedIn), copiar É a saída.
                <Button variant={exportVariant} onClick={() => copyText()}>
                  <FeedbackLabel done={copied} doneLabel="Copiado">
                    <Copy aria-hidden="true" />
                    Copiar texto
                  </FeedbackLabel>
                </Button>
              )}

              {temMenuBase && !somenteVer ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="Mais ações">
                      <MoreHorizontal aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56">
                    {temExport ? (
                      <DropdownMenuItem onSelect={() => copyText(true)}>
                        <Copy aria-hidden="true" />
                        Copiar texto
                      </DropdownMenuItem>
                    ) : null}
                    {podeGerarImagem ? (
                      <DropdownMenuItem
                        onSelect={runGenerateImage}
                        disabled={generateImage.isPending}
                      >
                        {generateImage.isPending ? <Spinner /> : <ImageIcon aria-hidden="true" />}
                        {imageUrl ? "Gerar outra imagem" : "Gerar imagem"}
                      </DropdownMenuItem>
                    ) : null}
                    {podeGerarImagem ? (
                      // provedor e custo antes do clique, mesmo sem preço cadastrado
                      <div className="px-2 pb-1.5 pt-0.5">
                        <AiCostLine role="image" />
                      </div>
                    ) : null}
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
            {/* editar com o Claude da pessoa, ao lado de Ajustar / Aprovar (desenho de 22/11/2026) */}
            {isReel ? null : (
              <div
                className={ajuste.pendente ? "pointer-events-none opacity-50" : undefined}
                inert={ajuste.pendente}
              >
                <EditarComClaude
                  pieceId={piece.id}
                  canal={piece.channel_type}
                  status={pecaViva.status}
                  agendada={agendada}
                  publicando={publicando}
                  editando={editandoPeloClaude}
                  adapted={pecaViva.adapted_content as Record<string, unknown>}
                  onCopiar={
                    (isCarousel || isStories) && !somenteVer
                      ? // a arte de agora fica salva para o Claude ver (peca_abrir manda o link)
                        salvarArteParaOClaude
                      : undefined
                  }
                />
              </div>
            )}
          </div>
        </header>
      </Reveal>

      <div className="grid gap-8 @3xl:grid-cols-[minmax(0,1fr)_340px]">
        {/* Coluna esquerda — pré-visualização por canal */}
        <Reveal index={1} className="min-w-0 space-y-8">
          {isReel ? (
            <ReelAntigo />
          ) : !temPreview ? (
            <AdaptedMissing />
          ) : (
            <section
              aria-label="Pré-visualização"
              className="via-tile via-tile--atmos ce-chart-empty space-y-4 !p-4 sm:!p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="via-eyebrow">Pré-visualização</p>
                {temAspecto ? (
                  <div role="group" aria-label="Proporção do card" className="flex gap-1.5">
                    {(["4:5", "1:1"] as const).map((value) => (
                      <ChoiceChip
                        key={value}
                        selected={aspectChoice === value}
                        onClick={() => setAspectChoice(value)}
                      >
                        {value}
                      </ChoiceChip>
                    ))}
                  </div>
                ) : null}
              </div>

              {isPhotoDeck && deckUnits.length > 0 ? (
                <>
                  <DeckViewer
                    slides={deckUnits}
                    index={deckIndex}
                    onIndex={setDeckIndex}
                    labelOf={deckLabel}
                    render={(current, safeIndex, currentImageUrl) =>
                      comVideoDoSlide(
                        videoDoSlide(current.index),
                        isCarousel ? (
                          <CarouselSlideRender
                            ref={exportRef}
                            text={current.text}
                            brand={brand}
                            aspect={aspect}
                            index={safeIndex}
                            total={deckUnits.length}
                            imageUrl={currentImageUrl}
                            photoPromoted={
                              "photo_promoted" in current ? current.photo_promoted : false
                            }
                            artRendered={
                              "cover_art_rendered" in current ? current.cover_art_rendered : false
                            }
                            art={carouselArt}
                            slide={current as TweetCardSlide}
                            avisarFalhaDoInteiro
                            ajusteManual={ajuste.de(current.index)}
                            textosManuais={ajuste.textosDe(current.index)}
                          />
                        ) : carouselArt.layout === "editorial" ? (
                          <CarouselSlideRender
                            ref={exportRef}
                            format={isStories ? "story" : "post"}
                            text={current.text}
                            brand={brand}
                            aspect={aspect}
                            index={safeIndex}
                            total={deckUnits.length}
                            imageUrl={currentImageUrl}
                            photoPromoted={
                              "photo_promoted" in current ? current.photo_promoted : false
                            }
                            art={carouselArt}
                            slide={current as TweetCardSlide}
                            ajusteManual={ajuste.de(current.index)}
                            textosManuais={ajuste.textosDe(current.index)}
                          />
                        ) : (
                          <TweetCardRender
                            ref={exportRef}
                            text={current.text}
                            brand={brand}
                            aspect={aspect}
                            imageUrl={currentImageUrl}
                            imageMode={slideImageMode === "background" ? "background" : "inline"}
                            background={slideImageMode === "brand" ? "brand" : "plain"}
                            imagePlaceholder={Boolean(current.image_brief) && !current.image_path}
                          />
                        ),
                      )
                    }
                    // modo de ajuste à mão: a camada que escolhe, arrasta e dá zoom
                    sobre={
                      !motivoDoAjuste && !somenteVer ? (
                        <CamadaDoAjuste
                          editor={ajuste}
                          slideRef={exportRef}
                          index={indiceNaTela}
                          leitura={leituraDoSlide}
                          parado={salvarAjuste.salvando}
                          unidade={unidadeDoDeck}
                        />
                      ) : null
                    }
                    // Peças antigas têm UMA imagem em adapted_content.image_path
                    // (caminho single legado) — sem o fallback ela sumiria do preview.
                    fallbackImageUrl={imageUrl}
                    // foto nova pedida no slide (ou primeira geração): o estado fica na prévia;
                    // o slide em criação como imagem (lote 3) e a mudança do slide que é imagem também
                    photoBusy={
                      mudancas.mudandoNaTela
                        ? true
                        : naCadeia
                          ? naCadeia === "criando"
                          : !fotosParadas.parado || fotosParadas.retomando
                    }
                    photoStatus={
                      mudancas.mudandoNaTela ? (
                        <>
                          <Spinner className="size-3.5" />
                          Aplicando a mudança neste slide… leva de 1 a 2 minutos.
                        </>
                      ) : naCadeia === "criando" ? (
                        <>
                          <Spinner className="size-3.5" />
                          Criando este slide como imagem…
                        </>
                      ) : naCadeia === "na_fila" ? (
                        "Na fila para virar imagem."
                      ) : fotosParadas.parado && slideJob ? (
                        <FotosParadasLinha
                          job={slideJob}
                          estado={fotosParadas}
                          comoStatus={false}
                        />
                      ) : batchRunning && slideJob ? (
                        <>
                          <Spinner className="size-3.5" />
                          {slideJob.total === 1
                            ? "Criando a foto nova. Ela entra aqui quando ficar pronta."
                            : `Criando fotos (${slideJob.done}/${slideJob.total}). Cada uma entra quando fica pronta.`}
                        </>
                      ) : null
                    }
                  />
                  {(isCarousel || isStories) && !somenteVer ? (
                    // mexer à mão: clicou no elemento do slide, ele se move (sem modo)
                    <BarraDoAjuste
                      editor={ajuste}
                      index={indiceNaTela}
                      leitura={leituraDoSlide}
                      proximaVersao={salvarAjuste.proximaVersao}
                      salvando={salvarAjuste.salvando}
                      onSalvar={salvarAjuste.onSalvar}
                      onDescartar={salvarAjuste.onDescartar}
                      unidade={unidadeDoDeck}
                      slideRef={exportRef}
                      bloqueado={Boolean(motivoDoAjuste)}
                    />
                  ) : null}
                  {/* vendo outra versão: só a prévia (excluir gravaria a versão vista por cima da em uso) */}
                  {(isCarousel || isStories) && !somenteVer ? (
                    <div className="mt-3 flex flex-wrap items-start gap-x-4 gap-y-2">
                      <ExcluirEsteSlide
                        piece={piece}
                        index={deckUnits[Math.min(deckIndex, deckUnits.length - 1)].index}
                        numero={Math.min(deckIndex, deckUnits.length - 1) + 1}
                        admin={isAdmin}
                        pausadoPor={
                          ajuste.pendente
                            ? "Salve ou descarte os ajustes à mão antes."
                            : edicaoDeSlides.ocupado
                              ? "Espere a mudança dos slides terminar."
                              : criandoInteiros
                                ? "Espere os slides terminarem de ser criados como imagem."
                                : mudancas.algumMudando
                                  ? "Espere a mudança do slide terminar."
                                  : batchRunning || fotosParadas.retomando
                                    ? "Espere as fotos terminarem."
                                    : undefined
                        }
                      />
                    </div>
                  ) : null}
                  {salvarAjuste.burst}
                  {salvarAjuste.dialogo}
                  <div className="mt-3">
                    <CamadasStatus
                      pieceId={piece.id}
                      job={adapted.camadas_job}
                      pendentes={
                        piece.adapted_content.camadas_pendentes as
                          | Record<string, unknown>
                          | undefined
                      }
                      // redesenhar muda a peça: o "Salvar como versão nova" do ajuste recusaria
                      pausadoPor={
                        ajuste.pendente
                          ? "Salve ou descarte os ajustes à mão para desenhar de novo."
                          : undefined
                      }
                    />
                  </div>
                  {isCarousel && piece.reference_model_id ? (
                    // a criação dos slides como imagem: andamento, retomada e começo sozinhos
                    <div className="mt-3 empty:hidden">
                      <InteirosStatus piece={piece} slides={deckUnits as TweetCardSlide[]} />
                    </div>
                  ) : null}
                  {slideAtual ? (
                    <AvisosDoSlide
                      slide={slideAtual}
                      proporcao={proporcaoDaPrevia}
                      // o próximo passo dos avisos é o campo de edição: só para quem pode editar
                      comProximo={
                        temCampoDoSlide && acessoAoSlide(piece.status, isAdmin) === "editar"
                      }
                      capaz={providersDaImagem.isLoading || imagemCria}
                      admin={isAdmin}
                      mudando={mudancas.mudandoNaTela}
                      naoEntrou={mudancas.naoEntrouNaTela}
                      atualizado={mudancas.atualizadoNaTela}
                    />
                  ) : null}
                </>
              ) : (
                <ChannelPreview
                  piece={piece}
                  adapted={adapted}
                  brand={brand}
                  aspect={aspect}
                  exportRef={exportRef}
                  imageUrl={imageUrl}
                />
              )}
            </section>
          )}

          {temCampoDoSlide && !somenteVer ? (
            <SlideEditor
              // um slide saiu: o campo remonta, e o texto digitado não fica sob o vizinho
              key={`${Math.min(deckIndex, deckUnits.length - 1)}:${deckUnits.length}`}
              piece={piece}
              index={deckUnits[Math.min(deckIndex, deckUnits.length - 1)].index}
              unidade={adapted.frames?.length ? "quadro" : "slide"}
              indices={deckUnits.map((unit) => unit.index)}
              edicao={edicaoDeSlides}
              pausadoPor={
                ajuste.pendente
                  ? "Salve ou descarte os ajustes à mão para pedir à IA."
                  : criandoInteiros
                    ? "Espere os slides terminarem de ser criados como imagem."
                    : mudancas.mudandoNaTela
                      ? "Espere a mudança deste slide terminar."
                      : undefined
              }
            />
          ) : null}

          {isPhotoDeck && deckUnits.length > 0 && !somenteVer ? (
            // a foto não troca no meio do ajuste à mão (o corte é da foto de agora)
            <div inert={ajuste.pendente} className={ajuste.pendente ? "opacity-50" : undefined}>
              <DeckPhotos
                piece={piece}
                slides={deckUnits}
                slideJob={slideJob}
                fotosParadas={fotosParadas}
                cadeiaAndando={criandoInteiros}
                isCarousel={isCarousel}
                art={carouselArt}
                imageMode={slideImageMode}
                onImageModeChange={setSlideImageMode}
              />
            </div>
          ) : null}

          {/* Canais sem tweet-card não têm onde embutir a imagem: ela aparece
              como bloco próprio, logo abaixo da prévia do texto. */}
          {imageUrl && !isTweetCard ? (
            <section className="space-y-3" aria-label="Imagem da peça">
              <p className="via-eyebrow">Imagem</p>
              <FadeImage
                src={imageUrl}
                alt="Imagem gerada por IA para esta peça"
                className="w-full rounded-[var(--via-radius-md)] object-cover shadow-[var(--via-shadow-md)]"
              />
            </section>
          ) : null}

          {adapted.caption && !somenteVer ? (
            <CaptionEditor
              piece={piece}
              caption={adapted.caption}
              mostrarIA={!temCampoDoSlide}
              // salvar a legenda muda a peça: o "Salvar como versão nova" do ajuste recusaria
              pausadoPor={
                ajuste.pendente
                  ? "Salve ou descarte os ajustes à mão para mudar a legenda."
                  : undefined
              }
            />
          ) : null}
        </Reveal>

        {/* Coluna direita — revisão, publicação, resultado, origem */}
        <Reveal index={2} className="space-y-8">
          {/* [VERIFICAR] no texto: fora do recolhido "Base da peça", antes de aprovar e publicar */}
          {!somenteVer && (piece.status === "draft" || piece.status === "approved") ? (
            <TrechosAVerificar
              piece={piece}
              isAdmin={isAdmin}
              campoDoSlide={temCampoDoSlide && acessoAoSlide(piece.status, isAdmin) === "editar"}
              campoDaLegenda={
                Boolean(adapted.caption) && acessoAoSlide(piece.status, isAdmin) === "editar"
              }
              slidesQueSaoImagem={
                isCarousel
                  ? deckUnits.flatMap((u, i) => (inteiroServe(u as TweetCardSlide) ? [i + 1] : []))
                  : []
              }
              onIrPara={irParaOLugar}
              claudePronto={claudeDaFaixa === "pronto"}
              pausadoPor={
                ajuste.pendente
                  ? "Salve ou descarte os ajustes à mão para confirmar os dados."
                  : publicando
                    ? "Esta peça está sendo publicada: os dados não mudam mais."
                    : agendada
                      ? "Esta peça está agendada: os dados não mudam agora."
                      : editandoPeloClaude
                        ? "O seu Claude está editando esta peça: espere ele entregar."
                        : esperaDaPeca || batchRunning || desenho
                          ? "Espere a peça terminar de gerar para confirmar os dados."
                          : undefined
              }
            />
          ) : null}
          {isReel ? null : (
            <VersoesDaPeca
              pieceId={piece.id}
              adapted={pecaViva.adapted_content}
              vendo={vendo}
              onVer={onVer}
              // peça aprovada só troca de versão com admin (a mesma regra da edição)
              podeUsar={pecaViva.status === "draft" || isAdmin}
              // ver outra versão remonta a prévia: o ajuste à mão sem salvar sumiria calado
              verTravado={
                ajuste.pendente ? "Salve ou descarte os ajustes à mão para ver outra versão." : null
              }
              travado={
                ajuste.pendente
                  ? "Salve ou descarte os ajustes à mão para trocar de versão."
                  : editandoPeloClaude
                    ? "O seu Claude está editando esta peça: espere ele entregar para trocar de versão."
                    : publicando
                      ? "Esta peça está sendo publicada: a versão em uso não muda."
                      : agendada
                        ? "Esta peça está agendada: a versão em uso não muda."
                        : pecaViva.status === "published"
                          ? "Esta peça já foi publicada: a versão em uso não muda."
                          : esperaDaPeca || batchRunning
                            ? "Espere a peça terminar de gerar para trocar de versão."
                            : null
              }
            />
          )}
          <ReviewSection piece={piece} />

          {!somenteVer && (piece.status === "approved" || piece.status === "published") ? (
            <section aria-labelledby="publicacao-title" className="space-y-4">
              <BlockHeading eyebrow="Publicação" id="publicacao-title" />
              {piece.status === "approved" && !isReel ? <SchedulePieceBlock piece={piece} /> : null}
              {isReel ? null : (
                <PublishBlock piece={piece} prepareArts={isPhotoDeck ? prepareArts : undefined} />
              )}
            </section>
          ) : null}

          {/* Métricas do post no Zernio — só aparece com published_posts.zernio_post_id. */}
          <PieceResult pieceId={piece.id} />

          {somenteVer ? null : (
            <MoreActions piece={piece} espera={esperaDaPeca} ajustando={ajuste.pendente} />
          )}
          <OriginDisclosure piece={piece} />
          <CoreContentDisclosure piece={piece} />
        </Reveal>
      </div>

      {exportArea}
    </div>
  );
}

/**
 * Peça de Reel feita pelo motor antigo, que saiu do produto (13/11/2026, decisão
 * do Samuel): vídeo se cria e se publica em Vídeos.
 */
function ReelAntigo() {
  return (
    <section aria-labelledby="reel-antigo-title" className="space-y-3">
      <h2 id="reel-antigo-title" className="text-base font-medium text-[var(--via-text-primary)]">
        Vídeo agora se cria em Vídeos
      </h2>
      <p className="text-sm text-[var(--via-text-muted)]">
        Este Reel foi feito pelo fluxo antigo, que saiu do produto. Próximo: crie o vídeo em Vídeos,
        onde você escolhe o caminho, vê o custo e publica no Instagram.
      </p>
      <Button asChild variant="outline">
        <Link to="/videos/novo">Criar em Vídeos</Link>
      </Button>
    </section>
  );
}

/** Há o que pré-visualizar para este canal? (o Reel não passa por aqui) */
function hasPreview(channel: ChannelType, adapted: AdaptedFields, deckSize: number): boolean {
  switch (channel) {
    case "instagram_post":
    case "instagram_carousel":
    case "instagram_stories":
      return deckSize > 0;
    case "x_post":
    case "threads_post":
    case "facebook_post":
      return Boolean(adapted.text);
    case "linkedin_post":
      return Boolean(adapted.blocks || adapted.text);
    default:
      return false;
  }
}

function PieceStatusChip({ status }: { status: PieceStatus }) {
  return (
    <span
      className={cn(
        "via-meta-chip",
        status === "published" && "!border-transparent !bg-[var(--via-navy)] !text-white",
        status === "rejected" &&
          "!border-transparent !bg-[rgba(184,92,92,0.12)] !text-[var(--via-coral-dark)]",
        status === "archived" && "!text-[var(--via-text-muted)]",
      )}
    >
      {PIECE_STATUS_LABELS[status]}
    </span>
  );
}

/** Imagem que aparece com fade (opacity, 220ms) quando termina de carregar. */
function FadeImage({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (ref.current?.complete) setLoaded(true);
  }, [src]);
  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      onLoad={() => setLoaded(true)}
      className={cn(
        "transition-opacity duration-[var(--via-dur)] ease-[var(--via-ease-out)]",
        loaded ? "opacity-100" : "opacity-0",
        className,
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Previews por canal (docs/05 §4.2)
// ---------------------------------------------------------------------------

interface PreviewProps {
  piece: ContentPiece;
  adapted: AdaptedFields;
  brand: TweetCardBrand;
  aspect: TweetCardAspect;
  exportRef: RefObject<HTMLDivElement | null>;
  /** Signed URL da imagem de IA da peça (null enquanto não foi gerada). */
  imageUrl: string | null;
}

function ChannelPreview({ piece, adapted, brand, aspect, exportRef, imageUrl }: PreviewProps) {
  switch (piece.channel_type) {
    case "instagram_post": {
      if (!adapted.card?.text) return <AdaptedMissing />;
      return (
        <PreviewFrame>
          <TweetCardRender
            ref={exportRef}
            text={adapted.card.text}
            brand={brand}
            aspect={aspect}
            imageUrl={imageUrl}
            imagePlaceholder={Boolean(adapted.card.image_brief)}
          />
        </PreviewFrame>
      );
    }
    case "x_post":
    case "threads_post": {
      if (!adapted.text) return <AdaptedMissing />;
      return (
        <ThreadPreview
          text={adapted.text}
          thread={adapted.thread ?? []}
          brand={brand}
          imagePath={adapted.image_path}
        />
      );
    }
    case "linkedin_post":
      return <LinkedinPreview adapted={adapted} />;
    case "facebook_post": {
      if (!adapted.text) return <AdaptedMissing />;
      return (
        <p className="mx-auto max-w-[540px] whitespace-pre-wrap text-sm leading-relaxed text-[var(--via-text-primary)]">
          {adapted.text}
        </p>
      );
    }
    // Carrossel/stories passam pelo DeckViewer; o Reel pela produção de vídeo.
    default:
      return <AdaptedMissing />;
  }
}

/** Painel de vidro do kit: uma frase e uma ação. */
function AdaptedMissing() {
  return (
    <div className="via-tile via-tile--atmos ce-chart-empty flex flex-col items-center gap-4 !px-6 !py-10 text-center">
      <p className="text-base font-medium text-[var(--via-text-primary)]">
        Texto deste canal ainda não gerado
      </p>
      <p className="max-w-sm text-sm text-[var(--via-text-muted)]">
        A geração ainda pode estar adaptando a peça.
      </p>
      <Button asChild variant="outline" className="rounded-full">
        <Link to="/">Criar outra peça</Link>
      </Button>
    </div>
  );
}

function PreviewFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-[540px] overflow-hidden rounded-[14px] shadow-[var(--via-shadow-md)]">
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Deck (carrossel/stories/card): navegação por setas, cada troca entra com fade
// ---------------------------------------------------------------------------

function DeckViewer({
  slides,
  index,
  onIndex,
  labelOf,
  render,
  fallbackImageUrl,
  photoStatus,
  photoBusy,
  sobre,
}: {
  slides: Array<TweetCardSlide | StoryFrame>;
  index: number;
  onIndex: (next: number) => void;
  labelOf: (item: TweetCardSlide | StoryFrame, index: number, total: number) => string;
  render: (
    current: TweetCardSlide | StoryFrame,
    safeIndex: number,
    currentImageUrl: string | null,
  ) => ReactNode;
  /** Imagem única legada (adapted_content.image_path) — usada quando a unidade não tem foto própria. */
  fallbackImageUrl?: string | null;
  /** Foto sendo criada agora: aparece por cima da prévia, sem travar a tela. */
  photoStatus?: ReactNode;
  /** o selo está trabalhando (false no lote parado sem retomada em curso) */
  photoBusy?: boolean;
  /** por cima da prévia (o modo de ajuste à mão) */
  sobre?: ReactNode;
}) {
  const safeIndex = Math.min(index, slides.length - 1);
  const current = slides[safeIndex];
  // Foto do slide corrente (signed URL cacheada por path); sem foto própria,
  // cai na imagem única legada da peça.
  const currentImageUrl =
    useSignedUrl("renders", current?.image_path ?? null).data ?? fallbackImageUrl ?? null;

  if (!current) return <AdaptedMissing />;

  return (
    <div className="space-y-4">
      <div
        key={safeIndex}
        className="ce-reveal relative"
        aria-busy={photoStatus ? (photoBusy ?? true) : undefined}
      >
        <PreviewFrame>{render(current, safeIndex, currentImageUrl)}</PreviewFrame>
        {sobre}
        {photoStatus ? (
          <p
            role="status"
            className="absolute bottom-3 left-1/2 inline-flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-center gap-2 rounded-full border border-[var(--via-border)] bg-[var(--via-surface)] px-3 py-1.5 text-sm text-[var(--via-text-primary)] shadow-[var(--via-shadow-sm)]"
          >
            {photoStatus}
          </p>
        ) : null}
      </div>

      {slides.length > 1 ? (
        <div className="flex items-center justify-center gap-3">
          <Button
            variant="outline"
            size="icon"
            className="size-9"
            onClick={() => onIndex(Math.max(0, safeIndex - 1))}
            disabled={safeIndex === 0}
            aria-label="Anterior"
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span className="min-w-40 text-center text-xs tabular-nums text-[var(--via-text-muted)]">
            {labelOf(current, safeIndex, slides.length)}
            {current.image_path ? " · com foto" : ""}
          </span>
          <Button
            variant="outline"
            size="icon"
            className="size-9"
            onClick={() => onIndex(Math.min(slides.length - 1, safeIndex + 1))}
            disabled={safeIndex === slides.length - 1}
            aria-label="Próximo"
          >
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      ) : (
        <p className="text-center text-xs text-[var(--via-text-muted)]">
          {labelOf(current, safeIndex, slides.length)}
          {current.image_path ? " · com foto" : ""}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Slide inteiro numa imagem (docs/slide-inteiro-plano.md): o slide da peça de
// modelo é a imagem criada a partir do slide original, com os textos da peça.
// Um caminho só (16/11/2026): sem botão de imagem abaixo da prévia. O que não
// deu certo vira um aviso fixo com o próximo passo, e o próximo passo é o campo
// "O que mudar neste slide": a imagem nova não passou (o slide segue com o
// desenho de antes), a imagem ficou velha (o texto mudou) ou a última mudança
// não entrou. A mudança que entra fecha com o efeito de conclusão.
// ---------------------------------------------------------------------------

function AvisosDoSlide({
  slide,
  proporcao,
  comProximo,
  capaz,
  admin,
  mudando,
  naoEntrou,
  atualizado,
}: {
  slide: TweetCardSlide;
  /** altura ÷ largura da prévia: a imagem do slide só aparece em 4:5 */
  proporcao: number;
  /** quem vê pode mudar o slide (o próximo passo dos avisos é o campo de edição) */
  comProximo: boolean;
  /** a IA de imagem de Ajustes › IA cria e muda slide como imagem */
  capaz: boolean;
  admin: boolean;
  /** o slide está recebendo uma mudança (o andamento aparece na prévia) */
  mudando: boolean;
  /** a mudança deste slide não entrou e nada foi gravado (a função caiu) */
  naoEntrou: boolean;
  /** a imagem nova deste slide acabou de entrar: o próximo passo do efeito (null sem efeito) */
  atualizado: string | null;
}) {
  const em45 = proporcaoServeAoInteiro(proporcao);
  // a imagem inteira ou a arte com os textos por cima: as duas só em 4:5 (R4)
  const foraDe45 = avisoDaProporcaoDoSlide(slide, proporcao);
  // a arte sem os textos (ou o fundo limpo dos elementos) saindo agora: status no slide,
  // com o relógio andando até ela sair ou o processo cair (a tela pede de novo, R3)
  const agora = useNow(arteSaindo(slide), 15_000);
  const preparando = !mudando && arteSaindo(slide, agora);
  // enquanto a mudança sai, a prévia diz o que está acontecendo: nenhum aviso velho embaixo
  const aviso = comProximo && !mudando ? avisoDoSlide(slide, { capaz, admin, agora }) : null;
  const semRegistro = comProximo && !mudando && naoEntrou;
  // fixo enquanto a conferência da imagem não está ok (qualquer estado da peça)
  const conferencia = em45 ? avisosDoInteiro(slide) : [];
  if (!aviso && !semRegistro && !atualizado && !conferencia.length && !foraDe45 && !preparando)
    return null;
  return (
    <div className="mt-3 space-y-2">
      {atualizado ? <SuccessBurst compacto title="Slide atualizado" detail={atualizado} /> : null}
      {preparando ? (
        <p
          role="status"
          aria-busy="true"
          className="flex items-start gap-1.5 text-sm text-[var(--via-text-muted)]"
          data-testid="arte-saindo"
        >
          <Spinner className="mt-0.5 size-3.5 shrink-0" />
          <span>
            Separando os textos e os elementos da imagem para o ajuste à mão. Leva de 1 a 3 minutos;
            pode sair desta tela.
          </span>
        </p>
      ) : null}
      {!em45 && (foraDe45 || aviso || semRegistro) ? (
        <p className="text-sm text-[var(--via-text-muted)]">{AVISO_DA_PROPORCAO}</p>
      ) : semRegistro ? (
        // nada gravado: a frase da tela no lugar do aviso de uma falha anterior
        <p aria-live="polite" className="text-sm text-[var(--via-text-primary)]">
          {avisoDaEdicaoQueNaoEntrou()}
        </p>
      ) : aviso ? (
        <p aria-live="polite" className="text-sm text-[var(--via-text-primary)]">
          {aviso.texto}
          {aviso.ajustes && admin ? (
            <>
              {" "}
              <Link
                to="/config"
                search={{ aba: "ia" }}
                className="font-medium text-[var(--via-text-primary)] underline"
              >
                Abrir Ajustes › IA
              </Link>
            </>
          ) : null}
        </p>
      ) : null}
      {conferencia.length ? (
        <div role="note" className="space-y-1">
          {conferencia.map((linha) => (
            <p key={linha} className="text-sm text-[var(--via-text-primary)]">
              {linha}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fotos do deck — seção aberta abaixo da prévia (07 §3.5 scope 'slides')
// ---------------------------------------------------------------------------

function DeckPhotos({
  piece,
  slides,
  slideJob,
  fotosParadas,
  pausadoPor,
  cadeiaAndando = false,
  isCarousel,
  art,
  imageMode,
  onImageModeChange,
}: {
  piece: ContentPiece;
  slides: Array<TweetCardSlide | StoryFrame>;
  slideJob: SlideImagesJob | undefined;
  /** lote que parou no meio: a retomada é da página (useRetomarFotosParadas) */
  fotosParadas: ReturnType<typeof useRetomarFotosParadas>;
  /** outro trabalho da peça que não corre junto com as fotos (a frase diz qual) */
  pausadoPor?: string;
  /**
   * os slides sendo criados como imagem (lote 4): as fotos não têm o que fazer (a
   * foto vai dentro da imagem de cada slide; o que seguir com o desenho de antes
   * ganha a dele sozinho no fim). Uma linha diz isso, sem botão.
   */
  cadeiaAndando?: boolean;
  /** Carrossel usa a arte dedicada (capa full-bleed + miolo sólido). */
  isCarousel: boolean;
  /** Vocabulário de arte da MARCA — igual para toda peça. */
  art: CarouselArt;
  imageMode: "brand" | "background";
  onImageModeChange: (mode: "brand" | "background") => void;
}) {
  const generateSlides = useGenerateSlideImages();
  // IA de Imagem por chave sem a chave salva: a trava entra no lugar de "Gerar N
  // fotos" e "Tentar de novo (N)", que só dariam o mesmo erro. Conectar não pede as
  // fotos (geração paga): o botão volta, com o foco nele.
  const ia = useConexaoDaIa("image");
  const acaoRef = useRef<HTMLButtonElement>(null);
  useFocoAoConectar(ia.integracao, acaoRef);
  // a escolha de Ajustes › IA ainda chegando: sem saber se trava, nem botão nem trava
  const lendoIa = ia.estado === "conferindo" && ia.integracao === null;

  // Peça de modelo de referência: só os slides com lugar de foto na planta mostram
  // foto. Contar ou gerar nos outros seria prometer uma imagem que o slide não exibe.
  const deModelo = isCarousel && slides.some(slideDeModelo);
  // o slide que é a imagem inteira já tem a foto dentro dela: foto e slide inteiro nunca
  // para o mesmo slide (lote 4)
  const comoImagem = deModelo ? indicesComoImagem(slides as TweetCardSlide[]) : [];
  const lugaresDeFoto = deModelo ? indicesComLugarDeFoto(slides as TweetCardSlide[]) : [];
  const modeloIndexes = lugaresDeFoto.filter((index) => !comoImagem.includes(index));
  const fotosNaImagem = lugaresDeFoto.length > 0 && modeloIndexes.length === 0;
  const comLugar = deModelo ? slides.filter((s) => modeloIndexes.includes(s.index)) : slides;
  const withPhoto = comLugar.filter((slide) => slide.image_path).length;
  // Design system gráfico (photo_slot 'none'): o ornamento É a arte e a foto
  // nunca aparece. Gerar imagem aí é queimar crédito num arquivo que ninguém vê.
  const artSemFoto = isCarousel && art.photo_slot === "none";
  const running = slideJob?.status === "running" && !fotosParadas.parado;
  // a foto que falhou num slide que depois virou imagem não volta a ser pedida
  const failedIndexes =
    slideJob?.status === "error"
      ? (slideJob.failed_indexes ?? []).filter((index) => !comoImagem.includes(index))
      : [];
  const gerando = generateSlides.isPending || running || fotosParadas.retomando;

  // Fim do lote (running → done): o efeito de conclusão aparece no próprio bloco.
  const [prontas, mostrarProntas] = useFlash(4000);
  const statusAnterior = useRef(slideJob?.status);
  useEffect(() => {
    if (fimDoLote({ status: statusAnterior.current }, slideJob) === "ok") mostrarProntas();
    statusAnterior.current = slideJob?.status;
  }, [slideJob, mostrarProntas]);

  // os slides sendo criados como imagem, ou todos os lugares de foto em slides que já são a
  // imagem inteira: nada a contar nem a gerar aqui; uma linha diz por quê (foto e slide
  // inteiro nunca para o mesmo slide)
  const soLinha = cadeiaAndando
    ? "Espere os slides terminarem de ser criados como imagem: a foto de cada slide vem dentro da imagem dele."
    : fotosNaImagem && !running && !failedIndexes.length && !fotosParadas.parado && !prontas
      ? "As fotos estão dentro da imagem de cada slide."
      : null;
  if (soLinha) {
    return (
      <section aria-label="Fotos" className="space-y-2" data-testid="fotos-na-imagem">
        <BlockHeading eyebrow="Fotos" />
        <StateLine className="text-xs">{soLinha}</StateLine>
      </section>
    );
  }

  // Carrossel editorial: capa + até 3 slides do miolo (nunca dois seguidos,
  // nunca o último), como no padrão da casa. As fotos do miolo vivem num bloco
  // abaixo do texto, então o brief é de cena concreta ("inline").
  const editorial = isCarousel && art.layout === "editorial";
  const editorialIndexes = editorialPhotoIndexes(slides);
  // Só a PRIMEIRA geração fica aqui: os slides que levam foto e ainda não têm.
  // Trocar a foto de um slide é pedido em "O que mudar neste slide" (12/11/2026).
  const faltam = slidesSemFoto(
    slides,
    deModelo ? modeloIndexes : editorial ? editorialIndexes : isCarousel ? [0] : null,
  );

  const soFalhasFaltam =
    failedIndexes.length > 0 && faltam.every((index) => failedIndexes.includes(index));
  // falta foto (primeira leva, falha ou troca que falhou, com `faltam` vazio) e a
  // chave da IA de Imagem não está salva: a trava ocupa a linha de ações no lugar
  // de "Gerar N fotos" e "Tentar de novo". Com o lote andando, nunca.
  const fotosSemChave =
    (faltam.length > 0 || failedIndexes.length > 0) &&
    !artSemFoto &&
    !fotosParadas.parado &&
    !gerando &&
    ia.estado !== "on"
      ? ia.integracao
      : null;

  const startBatch = (slideIndexes: number[]) => {
    if (gerando || artSemFoto || !slideIndexes.length) return;
    generateSlides.mutate(
      {
        pieceId: piece.id,
        slideIndexes,
        // A geração OBEDECE o modo do deck. Carrossel clássico: a única foto
        // que entra na arte é a da CAPA, full-bleed → brief atmosférico.
        composition: editorial
          ? "inline"
          : isCarousel || imageMode === "background"
            ? "background"
            : "inline",
      },
      {
        onSuccess: (data) => {
          toast.success("Gerando fotos", {
            description: `${data.total} ${data.total === 1 ? "foto" : "fotos"} a caminho. Cada uma aparece no slide assim que fica pronta.`,
          });
        },
        onError: (error) => {
          toast.error("Não foi possível gerar as fotos", { description: error.message });
        },
      },
    );
  };

  const progresso = slideJob ? Math.round((slideJob.done / Math.max(slideJob.total, 1)) * 100) : 0;

  return (
    <section aria-labelledby="fotos-title" aria-busy={gerando} className="space-y-4">
      <BlockHeading
        eyebrow="Fotos"
        title={`${withPhoto}/${comLugar.length} com foto`}
        id="fotos-title"
        aside={
          isCarousel || art.layout === "editorial" ? (
            /* Sem controle visual aqui de propósito: composição, fundo e
               tratamento da foto são do design system da marca. */
            <span className="text-xs text-[var(--via-text-muted)]">
              Arte no layout padrão do carrossel
            </span>
          ) : (
            <div role="group" aria-label="Composição da foto" className="flex gap-1.5">
              {(
                [
                  ["brand", "Fundo de marca"],
                  ["background", "Foto de fundo"],
                ] as const
              ).map(([mode, label]) => (
                <ChoiceChip
                  key={mode}
                  selected={imageMode === mode}
                  onClick={() => onImageModeChange(mode)}
                >
                  {label}
                </ChoiceChip>
              ))}
            </div>
          )
        }
      />

      {running && slideJob ? (
        <div className="space-y-1.5" role="status">
          <p className="inline-flex items-center gap-1.5 text-xs tabular-nums text-[var(--via-text-muted)]">
            <Spinner className="size-3" />
            Gerando fotos ({slideJob.done}/{slideJob.total})…
          </p>
          <span className="via-bar !max-w-none">
            <span
              className="via-bar__fill transition-[width] duration-[var(--via-t-slow)] ease-[var(--via-ease-out)]"
              style={{ width: `${progresso}%` }}
            />
          </span>
        </div>
      ) : null}

      {prontas && !running ? (
        <SuccessBurst title="Fotos prontas" detail="Próximo: confira cada slide na prévia." />
      ) : null}

      {/* com a trava, o motivo é dela; o erro antigo de chave depois de conectar não
          manda conectar de novo */}
      {slideJob?.status === "error" && !fotosSemChave ? (
        <StateLine className="text-xs !text-[var(--via-coral-dark)]">
          {!faltouChaveDaIa(slideJob.error)
            ? falhaDasFotos(slideJob.error, slideJob.error_detail)
            : ia.integracao && ia.estado === "on"
              ? "A chave já está conectada. Próximo: clique em Tentar de novo."
              : falhaDasFotos(null, null)}
        </StateLine>
      ) : null}

      <div className="flex flex-wrap gap-2" aria-busy={lendoIa || undefined}>
        {/* as que faltam são as que falharam: um botão só ("Tentar de novo") */}
        {/* lote parado: o selo da prévia diz e retoma (um botão só) */}
        {lendoIa && (faltam.length > 0 || failedIndexes.length > 0) && !fotosParadas.parado ? (
          <Skeleton className="h-8 w-36 rounded-full" />
        ) : null}
        {faltam.length > 0 &&
        !artSemFoto &&
        !soFalhasFaltam &&
        !fotosParadas.parado &&
        !fotosSemChave &&
        !lendoIa ? (
          <Button
            ref={acaoRef}
            variant="outline"
            size="sm"
            onClick={() => startBatch(faltam)}
            disabled={gerando || Boolean(pausadoPor)}
          >
            {gerando ? <Spinner /> : <ImageIcon aria-hidden="true" />}
            {rotuloDoLote({ editorial, isCarousel, deModelo, faltam: faltam.length, gerando })}
          </Button>
        ) : null}
        {fotosSemChave ? (
          // as fotos são opcionais: outline, o navy da tela é outro (Aprovar, Publicar)
          <ConexaoTrava
            integracao={fotosSemChave}
            acao="gerar as fotos"
            objeto="as fotos de uma peça"
            ganho={`As fotos saem pelo modelo ${nomeDoModeloDeImagem(ia.config)}. Sem a chave, a peça segue só com o texto.`}
            secundaria
            className="basis-full"
            testId="fotos-sem-chave"
          />
        ) : failedIndexes.length > 0 && !lendoIa ? (
          <Button
            ref={soFalhasFaltam ? acaoRef : undefined}
            variant="outline"
            size="sm"
            onClick={() => startBatch(failedIndexes)}
            disabled={gerando || artSemFoto || Boolean(pausadoPor)}
          >
            <RefreshCw aria-hidden="true" />
            Tentar de novo ({failedIndexes.length})
          </Button>
        ) : null}
      </div>
      {pausadoPor && (faltam.length > 0 || failedIndexes.length > 0) ? (
        <p role="status" className="text-sm text-[var(--via-text-muted)]">
          {pausadoPor}
        </p>
      ) : null}
      {/* provedor e custo antes do clique, mesmo sem preço cadastrado */}
      {artSemFoto || (faltam.length === 0 && failedIndexes.length === 0) ? null : (
        <AiCostLine role="image" />
      )}

      {artSemFoto ? (
        <p className="text-xs text-[var(--via-text-muted)]" data-testid="arte-sem-foto">
          Este layout do carrossel não usa foto. Para ter foto na capa, crie a peça com um modelo
          que tenha foto.
        </p>
      ) : deModelo && lugaresDeFoto.length === 0 ? (
        <StateLine className="text-xs">
          O modelo desta peça não tem lugar de foto. Os slides saem só com o layout e os textos do
          modelo.
        </StateLine>
      ) : (
        <StateLine className="text-xs">
          {explicacaoDasFotos({ isCarousel, editorial, deModelo })}
        </StateLine>
      )}
    </section>
  );
}

/** Blocos formatados do LinkedIn (hook/contexto/lista/insight/ponte/cta). */
function LinkedinPreview({ adapted }: { adapted: AdaptedFields }) {
  const blocks = adapted.blocks;
  if (!blocks && !adapted.text) return <AdaptedMissing />;
  return (
    <div className="mx-auto max-w-[540px] space-y-4 text-sm leading-relaxed text-[var(--via-text-primary)]">
      {blocks ? (
        <>
          {blocks.hook ? <p className="font-medium">{blocks.hook}</p> : null}
          {blocks.contexto ? <p className="whitespace-pre-wrap">{blocks.contexto}</p> : null}
          {blocks.lista?.length ? (
            <ul className="list-disc space-y-1 pl-5">
              {blocks.lista.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : null}
          {blocks.insight ? <p className="whitespace-pre-wrap">{blocks.insight}</p> : null}
          {blocks.ponte ? <p className="whitespace-pre-wrap">{blocks.ponte}</p> : null}
          {blocks.cta ? <p className="font-medium">{blocks.cta}</p> : null}
        </>
      ) : (
        <p className="whitespace-pre-wrap">{adapted.text}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Revisão — só o que pede ação (decisão do Samuel, 12/11/2026: sem nota, sem
// linhas de critério e sem chips "ok"). Peça que passou em tudo não mostra nada.
// ---------------------------------------------------------------------------

function ReviewSection({ piece }: { piece: ContentPiece }) {
  const audit = piece.audit;
  const judge = audit?.judge;
  const reescrever = judge?.verdict === "rewrite";
  // o diagnóstico vem na língua do motor ("Camada 8:", "hook"): só o que dá para ler
  const motivos = reescrever
    ? [
        ...new Set(
          (judge.diagnosis ?? []).map(motivoDaRevisao).filter((m): m is string => Boolean(m)),
        ),
      ]
    : [];
  // só admin aprova: para os outros, o próximo passo é ajustar o texto
  const { isAdmin } = useIsAdmin();
  const conferir = audit?.grounding?.flagged ?? [];
  const regras = audit?.linter?.passed === false ? (audit.linter.violations ?? []) : [];
  // modelo pedido no Criar e não aplicado: a peça saiu no Editorial da casa e diz por quê.
  // Peça que já saiu da revisão não mostra (a seção é "Antes de aprovar").
  const modelo = showsReferenceFailed(piece.status)
    ? referenceFailedNotice(referenceFailedOf(piece.adapted_content), "peca")
    : null;
  if (!reescrever && conferir.length === 0 && regras.length === 0 && !modelo) return null;

  return (
    <section aria-labelledby="revisao-title" className="space-y-3">
      <BlockHeading eyebrow="Antes de aprovar" id="revisao-title" />
      <ul className="space-y-3 text-sm">
        {modelo ? (
          <li className="space-y-0.5" data-testid="modelo-nao-aplicado">
            <p className="font-medium text-[var(--via-text-primary)]">{modelo.titulo}</p>
            <p className="text-[var(--via-text-muted)]">
              {modelo.detalhe}{" "}
              <Link
                to="/criar"
                className="text-[var(--via-text-primary)] underline-offset-4 hover:underline"
                data-testid="modelo-nao-aplicado-criar"
              >
                Ir ao Criar
              </Link>
            </p>
          </li>
        ) : null}
        {reescrever ? (
          <li className="space-y-0.5">
            <p className="font-medium text-[var(--via-text-primary)]">
              A revisão pediu outra versão
            </p>
            {motivos.length > 0 ? (
              <ul className="space-y-1 text-[var(--via-text-muted)]">
                {motivos.slice(0, 5).map((motivo, index) => (
                  <li key={index}>{motivo.charAt(0).toUpperCase() + motivo.slice(1)}</li>
                ))}
              </ul>
            ) : (
              <p className="text-[var(--via-text-muted)]">
                A revisão de qualidade não aprovou o texto.{" "}
                {isAdmin
                  ? "Releia a peça e ajuste o texto antes de aprovar."
                  : "Releia a peça e ajuste o texto."}
              </p>
            )}
          </li>
        ) : null}
        {conferir.length > 0 ? (
          <li className="space-y-1">
            <p className="font-medium text-[var(--via-text-primary)]">
              {conferir.length === 1
                ? "1 trecho para conferir"
                : `${conferir.length} trechos para conferir`}
            </p>
            <ul className="space-y-1 text-[var(--via-text-muted)]">
              {conferir.slice(0, 5).map((flag, index) => (
                <li key={index}>“{flag.claim}”</li>
              ))}
            </ul>
          </li>
        ) : null}
        {regras.length > 0 ? (
          <li className="space-y-1">
            <p className="font-medium text-[var(--via-text-primary)]">Fora das regras da marca</p>
            <ul className="space-y-1 text-[var(--via-text-muted)]">
              {regras.slice(0, 5).map((v, index) => (
                <li key={index}>“{v.match}”</li>
              ))}
            </ul>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Decisão — aprovar / rejeitar (só em revisão), nos mesmos diálogos de sempre
// ---------------------------------------------------------------------------

/** Os campos de edição da página, na ordem em que "Ajustar a peça" procura. */
const CAMPOS_DE_AJUSTE = ["pedido-do-slide", "pedido-da-legenda", "texto-da-legenda"];

/** Leva a pessoa ao primeiro campo de edição da página. */
function irParaOAjuste() {
  const campo = CAMPOS_DE_AJUSTE.map((id) => document.getElementById(id)).find(Boolean);
  campo?.scrollIntoView({ behavior: "smooth", block: "center" });
  campo?.focus({ preventScroll: true });
}

/**
 * Os trechos com [VERIFICAR] no que a peça publica (IA2): fora do recolhido "Base da
 * peça", com quantos são e onde, o caminho até o campo do primeiro deles e, para
 * administrador em revisão, "Confirmei os dados" (tira o marcador e deixa o dado,
 * numa versão nova). O publicar recusa a peça com o marcador.
 */
function TrechosAVerificar({
  piece,
  isAdmin,
  campoDoSlide,
  campoDaLegenda,
  slidesQueSaoImagem,
  onIrPara,
  pausadoPor,
  claudePronto,
}: {
  piece: ContentPiece;
  isAdmin: boolean;
  /** o Claude do admin está conectado (o código da peça aparece no topo) */
  claudePronto: boolean;
  /** a página tem o campo "O que mudar neste slide" para esta pessoa */
  campoDoSlide: boolean;
  /** a página tem o campo da legenda para esta pessoa */
  campoDaLegenda: boolean;
  /** as posições (1, 2…) dos slides que são uma imagem só */
  slidesQueSaoImagem: number[];
  onIrPara: (lugar: LugarComVerificar) => void;
  /** por que confirmar espera agora (ajuste à mão sem salvar, peça gerando, Claude editando) */
  pausadoPor?: string;
}) {
  const confirmar = useConfirmarDados(piece.id);
  const desfazer = useDesfazerConfirmacao(piece.id);
  const [confirmando, setConfirmando] = useState(false);
  const [feito, setFeito] = useState(false);
  const pausadoAgora = useRef(pausadoPor);
  pausadoAgora.current = pausadoPor;
  const trechos = trechosAVerificar(piece.channel_type, piece.adapted_content);
  // fim visível: o efeito de conclusão fica uns segundos depois de o aviso sumir
  useEffect(() => {
    if (!feito) return;
    const t = window.setTimeout(() => setFeito(false), 8000);
    return () => window.clearTimeout(t);
  }, [feito]);
  const aprovada = piece.status === "approved";
  const proximoDepois = aprovada ? "Próximo: publicar ou agendar." : "Próximo: aprovar a peça.";
  if (!trechos) {
    return feito ? (
      <div data-testid="dados-confirmados">
        <SuccessBurst
          compacto
          title="Dados confirmados"
          detail={`O marcador saiu do texto. ${proximoDepois}`}
        />
      </div>
    ) : null;
  }
  const temCampo = (l: LugarComVerificar) =>
    l.onde === "legenda" ? campoDaLegenda : Boolean(l.numero) && campoDoSlide;
  const comCampo = trechos.lugares.find(temCampo) ?? null;
  const rotuloDoCampo = comCampo
    ? comCampo.onde === "legenda"
      ? "Ir para a legenda"
      : `Ir para o ${comCampo.onde}`
    : null;
  // em revisão ou aprovada (o publicar só sai da aprovada e recusa a peça com o marcador)
  const podeConfirmar = isAdmin && trechos.total > trechos.semDado;
  const dados = dadosMarcados(piece.adapted_content, piece.core_content);
  const imagens = trechos.lugares
    .filter((l) => l.onde.startsWith("slide") && l.numero && slidesQueSaoImagem.includes(l.numero))
    .map((l) => l.onde);
  // o trecho sem o dado só se reescreve: no campo, pelo Claude do admin ou pelo admin
  const semDadoComCampo = trechos.lugares.some((l) => l.semDado > 0 && temCampo(l));
  const semDado = fraseDoSemDado(
    trechos,
    semDadoComCampo ? "campo" : !isAdmin ? "admin" : claudePronto ? "claude" : "conectar",
  );
  const soAdmin = !isAdmin
    ? aprovada
      ? "Só um administrador altera a peça aprovada."
      : comCampo
        ? "Só um administrador confirma os dados de uma vez; você pode trocar o dado no campo."
        : "Só um administrador confirma os dados. Passe a ele o código da peça, que está no topo."
    : null;

  const onConfirmar = async () => {
    try {
      const r = await confirmar.mutateAsync({ visto: piece.updated_at });
      setFeito(true);
      toast.success("Dados confirmados", {
        // trecho sem o dado continua marcado: o próximo passo é ele, não aprovar
        description: `A versão ${r.numero} já está em uso. ${semDado ?? proximoDepois}`,
        action: r.versao_antes
          ? {
              label: "Desfazer",
              onClick: () => {
                if (pausadoAgora.current) {
                  toast.error("Não deu para desfazer agora", { description: pausadoAgora.current });
                  return;
                }
                desfazer.mutate(undefined, {
                  onSuccess: () =>
                    toast.success("Confirmação desfeita", {
                      description: "Os trechos voltaram a ficar marcados com [VERIFICAR].",
                    }),
                  onError: (err) =>
                    toast.error("Não deu para desfazer", {
                      description: humanizeError(err.message),
                    }),
                });
              },
            }
          : undefined,
      });
    } catch (err) {
      toast.error("Não deu para confirmar os dados", {
        description: humanizeError(err instanceof Error ? err.message : String(err)),
      });
    }
  };

  return (
    <section
      aria-labelledby="trechos-a-verificar"
      aria-busy={confirmar.isPending || undefined}
      className="rounded-[20px] border border-[var(--via-border-soft)] bg-[var(--via-navy-06)] px-5 py-4"
      data-testid="trechos-a-verificar"
      id="trechos-a-verificar-bloco"
    >
      <h2 id="trechos-a-verificar" className="text-base font-medium text-[var(--via-text-primary)]">
        {aprovada ? "A confirmar antes de publicar" : "A confirmar antes de aprovar"}
      </h2>
      <p className="mt-1 text-sm text-[var(--via-text-body)]" role="status">
        {fraseDosTrechos(trechos, aprovada ? "publicar" : "aprovar")}
      </p>
      {semDado ? <p className="mt-1 text-sm text-[var(--via-text-muted)]">{semDado}</p> : null}
      {soAdmin ? <p className="mt-1 text-sm text-[var(--via-text-muted)]">{soAdmin}</p> : null}
      {podeConfirmar || (rotuloDoCampo && comCampo) ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {podeConfirmar ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmando(true)}
              disabled={Boolean(pausadoPor) || confirmar.isPending}
              data-testid="confirmar-dados"
            >
              {confirmar.isPending ? <Spinner /> : <Check aria-hidden="true" />}
              {confirmar.isPending ? "Confirmando…" : "Confirmei os dados"}
            </Button>
          ) : null}
          {rotuloDoCampo && comCampo ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onIrPara(comCampo)}>
              {rotuloDoCampo}
            </Button>
          ) : null}
        </div>
      ) : null}
      {podeConfirmar && pausadoPor ? (
        <p className="mt-2 text-sm text-[var(--via-text-muted)]">{pausadoPor}</p>
      ) : null}
      <ConfirmDialog
        open={confirmando}
        onOpenChange={setConfirmando}
        title="Confirmar os dados marcados?"
        description={
          <div className="space-y-2">
            <p>
              O marcador [VERIFICAR] sai e o dado fica no texto, como está abaixo. Confira cada um:
              a peça vai ao ar com eles.
            </p>
            <ul className="list-disc space-y-1 pl-4 text-[var(--via-text-primary)]">
              {dados.map((dado) => (
                <li key={dado}>{dado}</li>
              ))}
            </ul>
            {imagens.length ? (
              <p>
                {imagens.length === 1
                  ? `O ${imagens[0]} é uma imagem só: com o texto confirmado, ele volta ao desenho de antes.`
                  : `Os slides ${emLista(imagens.map((o) => o.replace("slide ", "")))} são uma imagem só: com o texto confirmado, eles voltam ao desenho de antes.`}{" "}
                Para a imagem de novo, escreva “refazer este slide” no campo do slide.
              </p>
            ) : null}
            {semDado ? <p>{semDado} Ele continua marcado depois desta confirmação.</p> : null}
            <p>A versão de agora fica na lista de versões, e “Desfazer” volta a ela.</p>
          </div>
        }
        confirmLabel="Confirmar os dados"
        busyLabel="Confirmando…"
        cancelLabel="Conferir antes"
        onConfirm={onConfirmar}
      />
    </section>
  );
}

/**
 * O trabalho que segura aprovar, rejeitar, arquivar, exportar e publicar: a peça
 * inteira sendo criada como imagem, ou um slide que é imagem recebendo uma mudança.
 */
type EsperaDaPeca = "inteiros" | "mudanca" | null;

/** A frase da espera, com o que está esperando (`acao`: "aprovar ou rejeitar", "arquivar"…). */
function fraseDaEspera(espera: Exclude<EsperaDaPeca, null>, acao: string): string {
  return espera === "inteiros"
    ? `Espere os slides terminarem de ser criados como imagem para ${acao}.`
    : `Espere a mudança do slide terminar para ${acao}.`;
}

function Decision({
  piece,
  podeAjustar,
  espera = null,
  ajustando = false,
}: {
  piece: ContentPiece;
  /** o slide está sendo ajustado à mão: a ação da tela é Salvar, e aprovar espera */
  ajustando?: boolean;
  /** a página tem campo de edição (o do slide ou o da legenda) para onde levar a pessoa */
  podeAjustar: boolean;
  /** a criação dos slides ou a mudança de um slide anda: aprovar e rejeitar esperam o fim */
  espera?: EsperaDaPeca;
}) {
  const [approveOpen, setApproveOpen] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const updateStatus = useUpdatePieceStatus();
  // aprovar é só de admin (o banco recusa os outros): usuário comum vê a quem pedir
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  // A revisão de qualidade não aprovou esta versão (14/11/2026): o destaque da tela
  // vai para ajustar, e Aprovar fica em outline. Uma ação navy por tela.
  const ajustarPrimeiro = podeAjustar && piece.audit?.judge?.verdict === "rewrite";
  const ajustar = irParaOAjuste;

  return (
    <>
      {ajustarPrimeiro ? (
        <Button onClick={ajustar} data-testid="ajustar-a-peca">
          Ajustar a peça
        </Button>
      ) : null}
      {espera ? (
        <span role="status" className="text-sm text-[var(--via-text-muted)]">
          {fraseDaEspera(espera, isAdmin ? "aprovar ou rejeitar" : "rejeitar")}
        </span>
      ) : null}
      {adminLoading ? null : isAdmin ? (
        <Button
          variant={ajustarPrimeiro || ajustando ? "outline" : "default"}
          onClick={() => setApproveOpen(true)}
          disabled={updateStatus.isPending || Boolean(espera) || ajustando}
          title={ajustando ? "Salve ou descarte os ajustes à mão para aprovar" : undefined}
          data-via-event="aprovar_peca"
        >
          <ThumbsUp aria-hidden="true" />
          Aprovar
        </Button>
      ) : (
        <span className="text-sm text-[var(--via-text-muted)]" data-testid="aprovar-so-admin">
          Peça a um administrador para aprovar.
        </span>
      )}
      <Button
        variant="ghost"
        onClick={() => setRejectOpen(true)}
        disabled={updateStatus.isPending || Boolean(espera) || ajustando}
        className="text-[var(--via-coral-dark)] hover:text-[var(--via-coral-dark)]"
      >
        <ThumbsDown aria-hidden="true" />
        Rejeitar
      </Button>

      <VerdictDialog
        open={approveOpen}
        onOpenChange={setApproveOpen}
        piece={piece}
        verdict="approved"
      />
      <VerdictDialog
        open={rejectOpen}
        onOpenChange={setRejectOpen}
        piece={piece}
        verdict="rejected"
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Mais ações — regenerar / arquivar
// ---------------------------------------------------------------------------

/** Mesmo prazo do servidor (IG_PENDING_STALE_MS): envio 'pending' sem post parado há mais que isto caiu. */
const ENVIO_PARADO_MS = 15 * 60_000;

function MoreActions({
  piece,
  espera = null,
  ajustando = false,
}: {
  /** ajuste à mão sem salvar: arquivar e excluir esperam (como aprovar e rejeitar) */
  ajustando?: boolean;
  piece: ContentPiece;
  /** a criação dos slides ou a mudança de um slide anda: arquivar espera o fim */
  espera?: EsperaDaPeca;
}) {
  const updateStatus = useUpdatePieceStatus();
  // Arquivar peça com post ATIVO no Zernio precisa cancelar lá primeiro —
  // senão o Zernio publica sozinho no horário e o webhook tenta ressuscitá-la.
  const { data: publishedPost } = usePublishedPost(piece.id);
  const cancelActivePublish = useCancelPublish();
  const activePublish =
    publishedPost && ["pending", "scheduled", "publishing"].includes(publishedPost.status)
      ? publishedPost
      : null;
  // Envio em andamento (o "Publicar" desta peça ou a linha 'pending' sem post, recente):
  // o servidor recusa o cancelamento até terminar, então arquivar e excluir esperam.
  const publicandoAgora =
    useIsMutating({
      predicate: (m) => {
        const v = m.state.variables as { pieceId?: unknown; mode?: unknown } | undefined;
        return v?.pieceId === piece.id && (v.mode === "now" || v.mode === "schedule");
      },
    }) > 0;
  const pendenteSemPost = publishedPost?.status === "pending" && !publishedPost.zernio_post_id;
  const now = useNow(pendenteSemPost, 15_000);
  const envioEmAndamento =
    publicandoAgora ||
    (pendenteSemPost &&
      now - Date.parse(publishedPost.updated_at ?? publishedPost.created_at) <= ENVIO_PARADO_MS);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const { isAdmin } = useIsAdmin();
  const deletePiece = useDeletePiece();
  const navigate = useNavigate();

  const archiveLocal = () => {
    updateStatus.mutate(
      { pieceId: piece.id, status: "archived" },
      {
        onSuccess: () =>
          toast.success(activePublish ? "Envio cancelado e peça arquivada" : "Peça arquivada"),
        onError: (error) =>
          toast.error("Não foi possível arquivar", { description: error.message }),
      },
    );
  };

  const archive = () => {
    if (activePublish) {
      cancelActivePublish.mutate(
        { publishedPostId: activePublish.id, pieceId: piece.id },
        {
          onSuccess: archiveLocal,
          onError: (error) =>
            toast.error("Não foi possível cancelar o envio agendado", {
              description: `${error.message} A peça não foi arquivada. Tente de novo.`,
            }),
        },
      );
      return;
    }
    archiveLocal();
  };

  // a peça inteira sai por aqui; o X sobre o slide, na Biblioteca, tira só um slide
  const inteira = exclusaoDaPeca(piece, { agendada: Boolean(activePublish) });

  // ConfirmDialog: só fecha quando a exclusão termina ou falha
  const remove = async () => {
    if (activePublish) {
      try {
        await cancelActivePublish.mutateAsync({
          publishedPostId: activePublish.id,
          pieceId: piece.id,
        });
      } catch (error) {
        toast.error("Não foi possível cancelar o envio agendado", {
          description: `${error instanceof Error ? error.message : ""} A peça não foi excluída. Tente de novo.`,
        });
        return;
      }
    }
    try {
      await deletePiece.mutateAsync(piece.id);
      toast.success("Peça excluída");
      // a peça já saiu: nada a perguntar sobre ajuste à mão sem salvar
      void navigate({ to: "/biblioteca", search: (prev) => prev, ignoreBlocker: true });
    } catch (error) {
      toast.error("Não foi possível excluir", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const archived = piece.status === "archived";
  if (archived && !isAdmin) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-[var(--via-border-soft)] pt-5">
      {archived ? null : (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="text-[var(--via-text-muted)]"
            onClick={() => setArchiveOpen(true)}
            disabled={updateStatus.isPending || Boolean(espera) || envioEmAndamento || ajustando}
          >
            <Archive aria-hidden="true" />
            Arquivar
          </Button>
          {espera ? (
            <span role="status" className="text-sm text-[var(--via-text-muted)]">
              {fraseDaEspera(espera, "arquivar")}
            </span>
          ) : null}
        </>
      )}
      {isAdmin ? (
        <Button
          variant="ghost"
          size="sm"
          className="text-[var(--via-coral-dark)] hover:text-[var(--via-coral-dark)]"
          onClick={() => setDeleteOpen(true)}
          disabled={envioEmAndamento || ajustando}
        >
          <Trash2 aria-hidden="true" />
          {inteira.botao}
        </Button>
      ) : null}
      {envioEmAndamento && !espera ? (
        <span role="status" className="text-sm text-[var(--via-text-muted)]">
          O envio para a rede está em andamento. Arquivar e excluir voltam quando ele terminar.
        </span>
      ) : ajustando && !espera ? (
        <span role="status" className="text-sm text-[var(--via-text-muted)]">
          {isAdmin
            ? "Salve ou descarte os ajustes à mão para arquivar ou excluir."
            : "Salve ou descarte os ajustes à mão para arquivar."}
        </span>
      ) : null}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={inteira.titulo}
        description={<p>{inteira.descricao}</p>}
        confirmLabel={inteira.confirmLabel}
        busyLabel="Excluindo…"
        onConfirm={remove}
      />

      <AlertDialog open={archiveOpen} onOpenChange={setArchiveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar esta peça?</AlertDialogTitle>
            <AlertDialogDescription>
              {activePublish ? "O envio agendado desta peça será cancelado. " : ""}A peça vai para
              Arquivadas, com o histórico preservado.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={archive}
              disabled={updateStatus.isPending || cancelActivePublish.isPending}
            >
              {updateStatus.isPending || cancelActivePublish.isPending ? "Arquivando…" : "Arquivar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Origem e base da peça — recolhidas (não decidem nada; ficam a um clique)
// ---------------------------------------------------------------------------

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="border-t border-[var(--via-border-soft)] pt-4"
    >
      <CollapsibleTrigger className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md py-1 text-left focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]">
        <span className="via-eyebrow">{title}</span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-[var(--via-text-muted)] transition-transform duration-[var(--via-dur)]",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="space-y-4 pt-3 text-sm">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function MetaField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-[var(--via-text-muted)]">{label}</dt>
      <dd
        className={cn(
          "min-w-0 text-right text-[var(--via-text-primary)]",
          mono && "truncate font-mono text-xs",
        )}
        title={mono ? value : undefined}
      >
        {value}
      </dd>
    </div>
  );
}

function OriginDisclosure({ piece }: { piece: ContentPiece }) {
  const version = (value: number | null) => (value == null ? "—" : `v${value}`);
  const contextIds = piece.context_ids;
  const itemsQuery = usePieceContextItems(contextIds);
  const items = itemsQuery.data ?? [];
  const resolvedIds = new Set(items.map((item) => item.id));
  const missingIds = contextIds.filter((id) => !resolvedIds.has(id));

  return (
    <Disclosure title="Origem">
      <dl className="space-y-2">
        <MetaField label="Persona" value={version(piece.persona_version)} />
        <MetaField label="Bandeira" value={version(piece.strategy_version)} />
        <MetaField label="Regras da marca" value={version(piece.guardrails_version)} />
        <MetaField label="Identidade visual" value={version(piece.brand_kit_version)} />
        <MetaField label="Versão do gerador" value={piece.engine_version ?? "—"} />
        <div className="flex items-baseline justify-between gap-3">
          <dt className="shrink-0 text-[var(--via-text-muted)]">Geração</dt>
          <dd className="min-w-0 truncate text-right font-mono text-xs">
            <Link
              to="/criar/$jobId"
              params={{ jobId: piece.job_id }}
              className="text-[var(--via-text-primary)] underline-offset-4 hover:underline"
              title={piece.job_id}
              data-testid="piece-geracao-link"
            >
              {piece.job_id}
            </Link>
          </dd>
        </div>
        {piece.render_path ? <MetaField label="Arte salva" value={piece.render_path} mono /> : null}
      </dl>

      {/* O Contexto saiu (23/11): peça nova não tem fonte salva; a antiga (e a pesquisa web) lista o título, sem link */}
      {contextIds.length > 0 ? (
        <div className="space-y-2">
          <p className="text-xs font-medium text-[var(--via-text-muted)]">Fontes usadas</p>
          {itemsQuery.isLoading ? (
            <Skeleton className="h-10 w-full" />
          ) : (
            <ul className="space-y-1.5">
              {items.map((item) => (
                <li key={item.id} className="text-[var(--via-text-primary)]">
                  {item.title}
                </li>
              ))}
              {missingIds.map((id) => (
                <li key={id} className="font-mono text-xs text-[var(--via-text-muted)]" title={id}>
                  {id.slice(0, 8)}… (fonte removida)
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </Disclosure>
  );
}

function CoreContentDisclosure({ piece }: { piece: ContentPiece }) {
  const core = piece.core_content ?? {};
  const blocks = [...(core.funnel_blocks ?? [])].sort((a, b) => a.layer - b.layer);
  const vazio = !core.idea && !core.hook?.written && blocks.length === 0 && !core.cta;

  return (
    <Disclosure title="Base da peça">
      {core.idea ? (
        <div>
          <p className="text-xs font-medium text-[var(--via-text-muted)]">Ideia</p>
          <p className="mt-1 text-[var(--via-text-primary)]">{core.idea}</p>
        </div>
      ) : null}
      {core.hook?.written ? (
        <div>
          <p className="text-xs font-medium text-[var(--via-text-muted)]">Gancho</p>
          <p className="mt-1 text-[var(--via-text-primary)]">{core.hook.written}</p>
          {core.hook.visual ? (
            <p className="mt-1 text-xs text-[var(--via-text-muted)]">Visual: {core.hook.visual}</p>
          ) : null}
        </div>
      ) : null}
      {blocks.length > 0 ? (
        <div className="space-y-3">
          <p className="text-xs font-medium text-[var(--via-text-muted)]">Estrutura do texto</p>
          <ol className="space-y-3 border-l border-[var(--via-border-soft)] pl-3">
            {blocks.map((block) => (
              <li key={block.layer}>
                <p className="text-xs font-medium text-[var(--via-text-muted)]">
                  Parte {block.layer} — {block.name}
                </p>
                <p className="mt-1 whitespace-pre-wrap text-[var(--via-text-primary)]">
                  {block.content}
                </p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {core.proof?.claim ? (
        <div>
          <p className="text-xs font-medium text-[var(--via-text-muted)]">Prova central</p>
          <p className="mt-1 text-[var(--via-text-primary)]">{core.proof.claim}</p>
        </div>
      ) : null}
      {core.verify_flags?.length ? (
        <div>
          <p className="text-xs font-medium text-[var(--via-text-primary)]">
            A confirmar antes de aprovar [VERIFICAR]
          </p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-[var(--via-text-primary)]">
            {core.verify_flags.map((flag, index) => (
              <li key={index}>{flag}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {core.cta ? (
        <div>
          <p className="text-xs font-medium text-[var(--via-text-muted)]">Chamada para ação</p>
          <p className="mt-1 text-[var(--via-text-primary)]">{core.cta}</p>
        </div>
      ) : null}
      {vazio ? (
        <p className="text-[var(--via-text-muted)]">A base desta peça ainda não está disponível.</p>
      ) : null}
    </Disclosure>
  );
}

// ---------------------------------------------------------------------------
// Agendamento local (F5.4) — a data coloca a peça no Calendário
// ---------------------------------------------------------------------------

function SchedulePieceBlock({ piece }: { piece: ContentPiece }) {
  // agendar é só de admin: usuário comum vê a data, sem o campo que o banco recusa
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const { data: publishedPost } = usePublishedPost(piece.id);
  if (adminLoading) return null;
  if (!isAdmin) {
    // "agendada" só com o envio agendado de verdade (defeito de 23/11/2026)
    const frase = fraseDaData(
      estadoDaData({ scheduledAt: piece.scheduled_at, envio: publishedPost, agora: Date.now() }),
      { admin: false },
    );
    return frase ? <StateLine className="text-[13px]">{frase}</StateLine> : null;
  }
  return <SchedulePieceForm piece={piece} />;
}

function SchedulePieceForm({ piece }: { piece: ContentPiece }) {
  const schedulePiece = useSchedulePiece();
  // Se a peça já tem post AGENDADO no Zernio, reagendar/remover precisa propagar
  // — senão o calendário local e o Zernio divergem (Zernio primeiro, local depois).
  const { data: publishedPost } = usePublishedPost(piece.id);
  const updateZernioSchedule = useUpdateZernioSchedule();
  const cancelPublish = useCancelPublish();
  const zernioScheduled = publishedPost?.status === "scheduled" ? publishedPost : null;
  // sem o Zernio, "Agendar envio" não existe: a frase aponta a trava logo abaixo
  const zernio = useConexao("zernio");
  // datetime-local trabalha em hora LOCAL sem timezone; converte de/para ISO.
  const toLocalInput = (iso: string) => {
    const d = new Date(iso);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };
  const [value, setValue] = useState(() =>
    piece.scheduled_at ? toLocalInput(piece.scheduled_at) : "",
  );
  const [confirmClear, setConfirmClear] = useState(false);
  // a data também é gravada pela confirmação do "Agendar envio" (PublishBlock):
  // o campo acompanha a data de agora em vez de ficar com a de quando abriu
  const [dataGravada, setDataGravada] = useState(piece.scheduled_at);
  if (dataGravada !== piece.scheduled_at) {
    setDataGravada(piece.scheduled_at);
    setValue(piece.scheduled_at ? toLocalInput(piece.scheduled_at) : "");
  }

  const pending =
    schedulePiece.isPending || updateZernioSchedule.isPending || cancelPublish.isPending;

  const saveLocal = (scheduledAt: string) => {
    schedulePiece.mutate(
      { pieceId: piece.id, scheduledAt },
      {
        // a data do Calendário não envia nada: só o "Agendar envio" agenda (23/11/2026)
        onSuccess: () =>
          zernioScheduled
            ? toast.success("Envio reagendado", {
                description: "O Zernio publica na data nova e o Calendário já mostra essa data.",
              })
            : toast.success("Data marcada no Calendário", {
                description: "Ainda não está agendada para sair: use Agendar envio, logo abaixo.",
              }),
        onError: (error) =>
          toast.error(
            zernioScheduled
              ? "Envio reagendado, mas o Calendário não atualizou"
              : "Não foi possível marcar a data",
            {
              description: zernioScheduled
                ? `${error.message} Clique em Reagendar de novo para atualizar o Calendário.`
                : error.message,
            },
          ),
      },
    );
  };

  const save = () => {
    if (!value || pending) return;
    const scheduledAt = new Date(value).toISOString();
    // data que já passou não agenda nada (e o servidor recusa o envio nela)
    if (new Date(value).getTime() <= Date.now()) {
      toast.error("Escolha um horário no futuro", {
        description: zernioScheduled
          ? "O envio agendado precisa de uma data que ainda não passou."
          : "A data marcada já passou.",
      });
      return;
    }
    if (zernioScheduled) {
      updateZernioSchedule.mutate(
        { publishedPostId: zernioScheduled.id, pieceId: piece.id, scheduledFor: scheduledAt },
        {
          onSuccess: () => saveLocal(scheduledAt),
          onError: (error) =>
            toast.error("Não foi possível reagendar o envio", {
              description: `${error.message} Nada foi alterado. Tente de novo.`,
            }),
        },
      );
      return;
    }
    saveLocal(scheduledAt);
  };

  const clearLocal = async () => {
    try {
      await schedulePiece.mutateAsync({ pieceId: piece.id, scheduledAt: null });
      setValue("");
      toast.success(zernioScheduled ? "Envio cancelado e data removida" : "Data removida");
    } catch (error) {
      toast.error("Não foi possível remover a data", {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  // Com envio agendado no Zernio, remover a data cancela o envio: pede confirmação.
  const cancelAndClear = async () => {
    if (!zernioScheduled) return clearLocal();
    try {
      await cancelPublish.mutateAsync({ publishedPostId: zernioScheduled.id, pieceId: piece.id });
    } catch (error) {
      toast.error("Não foi possível cancelar o envio", {
        description: `${error instanceof Error ? error.message : String(error)} A data foi mantida. Tente de novo.`,
      });
      return;
    }
    await clearLocal();
  };

  const clear = () => {
    if (pending) return;
    if (zernioScheduled) {
      setConfirmClear(true);
      return;
    }
    void clearLocal();
  };

  return (
    <div className="space-y-2">
      <Label htmlFor="schedule-at" className="text-[13px] font-medium text-[var(--via-text-muted)]">
        {zernioScheduled ? "Dia e hora do envio" : "Dia e hora no Calendário"}
      </Label>
      <div className="flex flex-wrap items-center gap-2">
        <DateTimeInput
          id="schedule-at"
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        <Button variant="outline" onClick={save} disabled={!value || pending}>
          {/* "Agendar envio", logo abaixo, é o que manda ao Zernio; aqui é só a data */}
          {zernioScheduled ? "Reagendar envio" : piece.scheduled_at ? "Mudar data" : "Salvar data"}
        </Button>
      </div>
      {piece.scheduled_at ? (
        <p className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--via-text-muted)]">
          <span className="tabular-nums" role="status">
            {/* "agendada" só com o envio de verdade; a data só do Calendário diz isso (23/11/2026) */}
            {fraseDaData(
              estadoDaData({
                scheduledAt: piece.scheduled_at,
                envio: publishedPost,
                agora: Date.now(),
              }),
            )}
            {!zernioScheduled && zernio === "off"
              ? " Para sair sozinha no horário, conecte o Zernio abaixo."
              : null}
          </span>
          <button
            type="button"
            onClick={clear}
            className="cursor-pointer underline-offset-4 transition-colors hover:text-[var(--via-coral-dark)] hover:underline"
          >
            Remover
          </button>
        </p>
      ) : (
        <StateLine className="text-[13px]">
          {zernio === "off"
            ? "A data coloca a peça no Calendário. Para sair sozinha no horário, conecte o Zernio abaixo."
            : "A data coloca a peça no Calendário. Para sair sozinha no horário, use Agendar envio."}
        </StateLine>
      )}
      <ConfirmDialog
        open={confirmClear}
        onOpenChange={setConfirmClear}
        title="Cancelar o agendamento desta peça?"
        description={
          zernioScheduled?.scheduled_for
            ? `O envio marcado para ${format(new Date(zernioScheduled.scheduled_for), "dd/MM 'às' HH:mm")} sai do Zernio, a peça não vai para a rede e a data sai do Calendário. Você pode agendar de novo.`
            : "O envio sai do Zernio, a peça não vai para a rede e a data sai do Calendário. Você pode agendar de novo."
        }
        confirmLabel="Cancelar agendamento"
        cancelLabel="Manter agendamento"
        busyLabel="Cancelando…"
        onConfirm={cancelAndClear}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Diálogo de veredito (aprovar / rejeitar)
// ---------------------------------------------------------------------------

/** Dialog de aprovação (notas opcionais) / rejeição (notas obrigatórias). */
function VerdictDialog({
  piece,
  verdict,
  open,
  onOpenChange,
}: {
  piece: ContentPiece;
  verdict: "approved" | "rejected";
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const updateStatus = useUpdatePieceStatus();
  const [notes, setNotes] = useState("");
  const isReject = verdict === "rejected";
  // aprovar com [VERIFICAR] no texto: o diálogo diz quantos e onde (IA2)
  const trechos = isReject ? null : trechosAVerificar(piece.channel_type, piece.adapted_content);

  const handleOpenChange = (next: boolean) => {
    if (next) setNotes("");
    onOpenChange(next);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (updateStatus.isPending) return;
    if (isReject && !notes.trim()) {
      toast.error("Escreva o motivo da rejeição para continuar.");
      return;
    }
    updateStatus.mutate(
      { pieceId: piece.id, status: verdict, notes: notes.trim() || undefined },
      {
        onSuccess: () => {
          toast.success(isReject ? "Peça rejeitada" : "Peça aprovada", {
            description: isReject
              ? "O motivo orienta as próximas gerações."
              : "Agora você pode agendar a peça.",
          });
          onOpenChange(false);
        },
        onError: (error) => {
          toast.error(isReject ? "Não foi possível rejeitar" : "Não foi possível aprovar", {
            description: error.message,
          });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isReject ? "Rejeitar peça" : "Aprovar peça"}</DialogTitle>
          <DialogDescription>
            {isReject
              ? "Explique o que não funcionou. Isso orienta as próximas gerações."
              : "Se quiser, anote o que funcionou nesta peça."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {trechos ? (
            <p
              className="rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-navy-06)] px-4 py-3 text-sm text-[var(--via-text-body)]"
              role="status"
              data-testid="aprovar-com-verificar"
            >
              {fraseDosTrechosNoAprovar(trechos)}
            </p>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="verdict-notes">
              {isReject ? "Motivo (obrigatório)" : "Comentário (opcional)"}
            </Label>
            <Textarea
              id="verdict-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={
                isReject
                  ? "Ex.: gancho genérico, a prova não sustenta a tese…"
                  : "Ex.: gancho forte, boa ligação com a oferta…"
              }
              className="min-h-24"
              required={isReject}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={updateStatus.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant={isReject ? "destructive" : "default"}
              disabled={updateStatus.isPending || (isReject && !notes.trim())}
            >
              {updateStatus.isPending ? <Spinner /> : <Check aria-hidden="true" />}
              {isReject ? "Rejeitar" : "Aprovar"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Slide com movimento (motion design do Claude da pessoa): o MP4 toca por cima do
 * slide, sem som e em loop. O slide desenhado fica embaixo (a exportação lê dele).
 */
function comVideoDoSlide(video: string | null, slide: ReactNode): ReactNode {
  if (!video) return slide;
  return (
    <div className="relative" data-testid="slide-com-movimento">
      {slide}
      <video
        src={video}
        autoPlay
        muted
        loop
        playsInline
        aria-label="Slide com movimento"
        className="absolute inset-0 size-full rounded-[inherit] bg-black object-cover"
      />
      <span className="pointer-events-none absolute top-2.5 right-2.5 rounded-full bg-[var(--via-navy)] px-2 py-0.5 text-[11px] font-medium tracking-[0.08em] text-white uppercase">
        Vídeo
      </span>
    </div>
  );
}
