import { camadasEmAndamento } from "@/lib/camadas";
import { inteiroJobDaPeca, inteiroRodando, inteiroServe, slidesMudando } from "@/lib/inteiro";
import { loteParado } from "@/lib/slide-edit";
import { useRef, useState, type ReactNode } from "react";

import { CarouselSlideRender } from "@/components/carousel-slide-render";
import { TweetCardRender, type TweetCardBrand } from "@/components/tweet-card-render";
import {
  type ContentPiece,
  type StoryFrame,
  type TweetCardSlide,
  getAdaptedFields,
  useSaveSlideRenders,
  useUploadRender,
} from "@/hooks/use-content-pieces";
import { useTweetCardBrand } from "@/hooks/use-tweet-card-brand";
import { contaDaPeca } from "@/lib/conta-da-peca";
import { DEFAULT_ART } from "@/lib/carousel-art";
import type { normalizeBrandKitContent } from "@/hooks/use-versioned-brand";
import { brandFontsReady, fontesFaltando, referenceFontsOf } from "@/lib/brand-fonts";
import {
  exportNodeToPng,
  TWEET_CARD_DISPLAY_SIZES,
  type TweetCardAspect,
} from "@/lib/render-export";
import { signedUrl } from "@/lib/signed-url";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// Artes do deck (carrossel, stories, card do post) rasterizadas como na prévia.
// Um lugar só para a Biblioteca (ZIP e publicar) e para o Criar/onboarding
// (publicar): quem publica nunca precisa exportar antes, em tela nenhuma.
// ---------------------------------------------------------------------------

export type DeckUnit = TweetCardSlide | StoryFrame;
export type DeckArt = { index: number; blob: Blob };
type CarouselArt = ReturnType<typeof normalizeBrandKitContent>["art"];

type ExportSlide = {
  index: number;
  text: string;
  url: string | null;
  promoted: boolean;
  artRendered: boolean;
  editorial?: TweetCardSlide;
};

/** Unidades do deck na ordem de publicação: slides, frames ou o card do post. */
export function deckUnitsOf(piece: ContentPiece): DeckUnit[] {
  const adapted = getAdaptedFields(piece);
  if (piece.channel_type === "instagram_carousel") {
    return [...(adapted.slides ?? [])].sort((a, b) => a.index - b.index);
  }
  if (piece.channel_type === "instagram_stories") {
    return [...(adapted.frames ?? [])].sort((a, b) => a.index - b.index);
  }
  if (piece.channel_type === "instagram_post" && adapted.card) return [adapted.card];
  return [];
}

export function useDeckExport(input: {
  channelType: ContentPiece["channel_type"];
  deckUnits: DeckUnit[];
  brand: TweetCardBrand;
  aspect: TweetCardAspect;
  carouselArt: CarouselArt;
  slideImageMode: "brand" | "background";
}): {
  renderDeckArts: (opcoes?: { paraIa?: boolean }) => Promise<DeckArt[]>;
  exportArea: ReactNode;
} {
  const { channelType, deckUnits, brand, aspect, carouselArt, slideImageMode } = input;
  const isCarousel = channelType === "instagram_carousel";
  const isStories = channelType === "instagram_stories";
  // peça de modelo de referência: as fontes da planta também têm que estar prontas no export
  const referenceFonts = referenceFontsOf(deckUnits as TweetCardSlide[]);
  // todo slide sai como a imagem inteira: a letra está na imagem, a fonte não muda o PNG
  const { width: larguraDaTela, height: alturaDaTela } = TWEET_CARD_DISPLAY_SIZES[aspect];
  const todosComoImagem =
    isCarousel &&
    deckUnits.length > 0 &&
    deckUnits.every((unit) => inteiroServe(unit as TweetCardSlide, alturaDaTela / larguraDaTela));

  // Área escondida montando TODAS as unidades com foto.
  const [exportSlides, setExportSlides] = useState<ExportSlide[] | null>(null);
  const exportNodesRef = useRef(new Map<number, HTMLDivElement>());
  const nodeRef = (index: number) => (node: HTMLDivElement | null) => {
    if (node) exportNodesRef.current.set(index, node);
    else exportNodesRef.current.delete(index);
  };

  /**
   * Rasteriza TODAS as unidades do deck como na prévia e devolve os PNGs na
   * ordem de publicação. Serve o ZIP e a publicação: a arte que sai é a que
   * está na tela, nunca uma exportação antiga.
   */
  // Uma rasterização por vez: a área escondida é uma só. O "Exportar carrossel" e a
  // captura para a IA (campo do slide) esperam um ao outro em vez de se derrubarem.
  const filaRef = useRef<Promise<unknown>>(Promise.resolve());
  const renderDeckArts = (opcoes: { paraIa?: boolean } = {}): Promise<DeckArt[]> => {
    const vez = filaRef.current.then(
      () => rasterizar(opcoes),
      () => rasterizar(opcoes),
    );
    filaRef.current = vez.catch(() => undefined);
    return vez;
  };

  /**
   * `paraIa`: as artes são só para a IA ver o slide (campo "O que mudar neste
   * slide"). Não avisa de fonte nem recusa a arte por causa dela: o pedido não
   * depende disso, e o aviso fala de exportação que a pessoa não pediu.
   */
  const rasterizar = async ({ paraIa = false }: { paraIa?: boolean }): Promise<DeckArt[]> => {
    try {
      // 1. Signed URL por unidade com foto (imperativo — fora do ciclo de hooks).
      const prepared = await Promise.all(
        deckUnits.map(async (slide): Promise<ExportSlide> => {
          let url: string | null = null;
          if (slide.image_path) {
            url = await signedUrl("renders", slide.image_path, 3600).catch(() => null);
          }
          // o export tem que sair IGUAL ao preview: leva a marca de promoção
          const promoted = "photo_promoted" in slide ? slide.photo_promoted === true : false;
          // o export tem que sair IGUAL ao preview, inclusive na capa de arte
          const artRendered =
            "cover_art_rendered" in slide ? slide.cover_art_rendered === true : false;
          // e com a estrutura editorial (manchete, parágrafos, foto/gráfico) ou,
          // em peça de modelo de referência, com os blocos e a planta do slide
          const editorial =
            "title" in slide || "paragraphs" in slide || "blocks" in slide
              ? (slide as TweetCardSlide)
              : undefined;
          return { index: slide.index, text: slide.text, url, promoted, artRendered, editorial };
        }),
      );
      // As fontes da pele TÊM que estar carregadas antes de rasterizar.
      if (isCarousel) {
        await brandFontsReady(brand.typography?.heading, brand.typography?.body, ...referenceFonts);
      }

      exportNodesRef.current.clear();
      setExportSlides(prepared);

      // 2. Espera os N cards montarem e as fotos carregarem na área escondida. No
      // export de verdade, imagem de slide inteiro que não carregou é erro: a planta
      // não sai calada no lugar dela (para a IA ver, segue com o que houver).
      await waitForExportNodes(exportNodesRef.current, prepared.length, {
        exigirInteiros: !paraIa,
      });
      // cada desenho em camadas já esperou as faces dele antes de medir; aqui, nenhuma
      // face ainda baixando entra na captura (o PNG sai com a letra da prévia)
      await document.fonts?.ready.catch(() => undefined);
      // a letra só está na imagem quando TODA imagem de slide inteiro carregou de fato
      const imagensProntas =
        todosComoImagem && [...exportNodesRef.current.values()].every(inteiroCarregou);
      if (isCarousel && !paraIa && !imagensProntas) {
        const faltando = fontesFaltando(brand.typography?.heading, brand.typography?.body);
        if (faltando.length > 0) {
          toast.warning("Fontes da marca não carregaram", {
            description: `${faltando.join(", ")} — as artes vão sair com outra fonte. Recarregue a página e exporte de novo.`,
          });
        }
      }

      // 3. Exporta cada card na ordem de publicação.
      const renders: DeckArt[] = [];
      for (const slide of prepared) {
        const node = exportNodesRef.current.get(slide.index);
        if (!node)
          throw new Error(
            `O slide ${slide.index + 1} não carregou. Recarregue a página e tente de novo.`,
          );
        const blob = await exportNodeToPng(node, {
          aspect,
          // Pele com tipografia própria não pode cair em fonte de sistema
          // calada: melhor o erro na cara do que um ZIP com a arte errada.
          // Com todo slide em imagem inteira (carregada), a letra já está na imagem.
          allowFontFallback: paraIa || !isCarousel || imagensProntas,
          slide: slide.index + 1,
        });
        renders.push({ index: slide.index, blob });
      }
      return renders;
    } finally {
      setExportSlides(null);
    }
  };

  /* Área ESCONDIDA do export: monta todos os cards em tamanho base (540px →
     scale 1) fora da viewport; o export lê cada node. Não usa display:none —
     html-to-image precisa de layout real. */
  const exportArea = exportSlides ? (
    <div
      aria-hidden="true"
      style={{ position: "fixed", left: -10_000, top: 0, width: 540, pointerEvents: "none" }}
    >
      {exportSlides.map((slide) =>
        isCarousel ? (
          <CarouselSlideRender
            key={slide.index}
            ref={nodeRef(slide.index)}
            text={slide.text}
            brand={brand}
            aspect={aspect}
            index={slide.index}
            total={exportSlides.length}
            imageUrl={slide.url}
            photoPromoted={slide.promoted}
            artRendered={slide.artRendered}
            art={carouselArt}
            slide={slide.editorial}
          />
        ) : carouselArt.layout === "editorial" ? (
          <CarouselSlideRender
            key={slide.index}
            ref={nodeRef(slide.index)}
            format={isStories ? "story" : "post"}
            text={slide.text}
            brand={brand}
            aspect={aspect}
            index={slide.index}
            total={exportSlides.length}
            imageUrl={slide.url}
            photoPromoted={slide.promoted}
            art={carouselArt}
            slide={slide.editorial}
          />
        ) : (
          <TweetCardRender
            key={slide.index}
            ref={nodeRef(slide.index)}
            text={slide.text}
            brand={brand}
            aspect={aspect}
            imageUrl={slide.url}
            imageMode={slideImageMode === "background" ? "background" : "inline"}
            background={slideImageMode === "brand" ? "brand" : "plain"}
          />
        ),
      )}
    </div>
  ) : null;

  return { renderDeckArts, exportArea };
}

/**
 * Antes de publicar no Instagram, fora da tela da peça (Criar, onboarding):
 * gera e salva as artes sozinho, como estão na prévia. Devolve `undefined`
 * quando o canal não tem arte para preparar.
 */
export function usePreparePieceArts(piece: ContentPiece): {
  prepareArts: (() => Promise<void>) | undefined;
  exportArea: ReactNode;
} {
  // app neutro (F2): desenho do produto; nome e @ da conta da peça
  const brand = useTweetCardBrand(contaDaPeca(piece));
  const carouselArt = DEFAULT_ART;
  const saveSlideRenders = useSaveSlideRenders();
  const uploadRender = useUploadRender();
  const deckUnits = deckUnitsOf(piece);
  const job = getAdaptedFields(piece).slide_images_job;
  const { renderDeckArts, exportArea } = useDeckExport({
    channelType: piece.channel_type,
    deckUnits,
    brand,
    aspect: piece.channel_type === "instagram_stories" ? "9:16" : "4:5",
    carouselArt,
    slideImageMode: job?.composition === "background" ? "background" : "brand",
  });

  const isDeck =
    piece.channel_type === "instagram_carousel" || piece.channel_type === "instagram_stories";
  const isPost = piece.channel_type === "instagram_post";
  if (!isDeck && !isPost) return { prepareArts: undefined, exportArea: null };

  const prepareArts = async (): Promise<void> => {
    if (loteParado(job, Date.now())) {
      throw new Error("As fotos pararam no meio. Crie as que faltam e publique de novo.");
    }
    if (job?.status === "running") {
      throw new Error("As fotos ainda estão sendo geradas. Aguarde e publique de novo.");
    }
    if (camadasEmAndamento(getAdaptedFields(piece).camadas_job)) {
      throw new Error(
        "Os slides ainda estão sendo desenhados no estilo do modelo. Aguarde e publique de novo.",
      );
    }
    // a peça inteira sendo criada como imagem (lote 3 do slide inteiro): as artes sairiam pela metade
    if (inteiroRodando(inteiroJobDaPeca(piece))) {
      throw new Error("Os slides ainda estão sendo criados. Aguarde e publique de novo.");
    }
    // um slide recebendo uma mudança pelo campo de edição: a imagem nova ainda não entrou
    if (slidesMudando(piece).length) {
      throw new Error("Espere a mudança do slide terminar e publique de novo.");
    }
    if (deckUnits.length === 0) throw new Error("Esta peça ainda não tem arte para publicar.");
    const renders = await renderDeckArts();
    if (isDeck) {
      await saveSlideRenders.mutateAsync({ pieceId: piece.id, renders });
      return;
    }
    await uploadRender.mutateAsync({ pieceId: piece.id, blob: renders[0].blob });
  };
  return { prepareArts, exportArea };
}

const MSG_INTEIRO_NAO_CARREGOU = "A imagem do slide não carregou. Tente de novo.";

/** O slide não tem imagem de slide inteiro, ou ela já carregou de fato. */
function inteiroCarregou(node: HTMLElement): boolean {
  if (node.querySelector("[data-inteiro-falhou]")) return false;
  const img = node.querySelector<HTMLImageElement>("img[data-inteiro]");
  return !img || (img.complete && img.naturalWidth > 0);
}

/**
 * Espera os nodes do export montarem e TODAS as fotos carregarem (polling —
 * o setState da área escondida não expõe um "pronto" síncrono). 30s: as fotos
 * vêm de signed URLs sem cache na primeira carga. `exigirInteiros`: imagem de
 * slide inteiro que não carregou é erro com frase própria, não planta calada.
 */
async function waitForExportNodes(
  nodes: Map<number, HTMLDivElement>,
  expected: number,
  { exigirInteiros = false }: { exigirInteiros?: boolean } = {},
): Promise<void> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (nodes.size === expected) {
      // a imagem do slide inteiro falhou (endereço ou arquivo): sem ela, nada de exportar
      if (
        exigirInteiros &&
        [...nodes.values()].some((node) => node.querySelector("[data-inteiro-falhou]"))
      ) {
        throw new Error(MSG_INTEIRO_NAO_CARREGOU);
      }
      // imagem de slide em camadas que ainda não tem arquivo fica sem src e não é esperada;
      // a imagem do slide inteiro ([data-inteiro]) é esperada mesmo sem src (endereço chegando)
      const images = [...nodes.values()].flatMap((node) =>
        [...node.querySelectorAll("img")].filter(
          (img) => !img.matches("[data-camadas] img:not([src])"),
        ),
      );
      const ready = images.every((img) => img.complete && img.naturalWidth > 0);
      // o desenho em camadas confere o encaixe depois que as fontes chegam
      const camadasProntas = [...nodes.values()].every(
        (node) => !node.querySelector("[data-camadas]:not([data-camadas-pronto])"),
      );
      if (ready && camadasProntas) return;
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  if (exigirInteiros && ![...nodes.values()].every(inteiroCarregou)) {
    throw new Error(MSG_INTEIRO_NAO_CARREGOU);
  }
  throw new Error("Os slides demoraram para ficar prontos. Tente de novo.");
}
