import { CamadasSlide } from "@/components/camadas-slide";
import { camadasServem, lugaresDaPlanta } from "@/lib/camadas";
import { arteDoSlide, inteiroServe, lugaresDaArte } from "@/lib/inteiro";
import {
  ajusteDoSlide,
  comTextosNoSlide,
  cssDoAjuste,
  imagemDeFundoDasCamadas,
  type AjusteManual,
  type TipoDoAjuste,
} from "@/lib/ajuste-manual";
import { Bookmark, Link2, Send, UserPlus } from "lucide-react";
import {
  Fragment,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";

import { TWEET_CARD_DISPLAY_SIZES, type TweetCardAspect } from "@/lib/render-export";
import type { TweetCardBrand } from "@/components/tweet-card-render";
import { DEFAULT_ART, type CarouselArt } from "@/lib/carousel-art";
import { artInk, contraste } from "@/lib/brand-ink";
import { loadBrandFonts } from "@/lib/brand-fonts";
import { PlanGraphics } from "@/components/modelos/plan-graphics";
import { useSignedUrl } from "@/hooks/use-storage";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import {
  isFilledShape,
  semMarcas,
  slotBlend,
  tidyPlan,
  type PlanBlock,
  type PlanGraphic,
  type SlotBlend,
} from "../../supabase/functions/_shared/reference-plan";
import { restoreDecorativeArrows } from "../../supabase/functions/_shared/reference-anchor";
// a abertura lateral é a mesma conta que o servidor usa no limite de letras por largura
import { folgaLateral } from "../../supabase/functions/_shared/reference-fit";
import {
  BASE_SHIFT,
  CAP_RATIO,
  X_RATIO,
  leadingOf,
} from "../../supabase/functions/_shared/reference-type";
import { boldKeyNumber, coverHeadline, splitSentences } from "@/lib/carousel-editorial";
import { fitsInMid } from "@/lib/carousel-fit";
import {
  desenhoCorrigido,
  ehSelo,
  cartaoDaFoto,
  folgaDoSelo,
  fundoDoPainel,
  ladosComImagem,
  limitesDosGrafismos,
  puxaoDaPontuacao,
  sinalDe,
  sinalDoIcone,
  sinalRepetido,
  trechosRicos,
} from "@/lib/carousel-reference-draw";
import { bodyScale, splitSlideText, stripEmphasis, titleScale, toWords } from "@/lib/carousel-text";
import type { SlideCta, TweetCardSlide } from "@/hooks/use-content-pieces";

// ---------------------------------------------------------------------------
// CarouselSlideRender — CHASSI da arte de carrossel.
//
// Não tem estética própria e NÃO tem catálogo. Monta uma estrutura semântica
// fixa e a pinta com o design system DA MARCA:
//
//   MATÉRIA (brand_kit: paleta, tipografia, logo) → custom properties
//   FORMA   (brand_kit.art: vocabulário fechado)  → data-attributes
//
//   .via-slide[data-layout][data-frame][data-texture][data-photo-slot]…
//     ├─ .photo  (foto de IA, revelada conforme data-photo-grade)
//     ├─ .scrim
//     ├─ .deco   (textura e moldura)
//     └─ .pad
//         ├─ .top  → .eyebrow (marca) · .num
//         ├─ .mid  → .title (palavra a palavra) · .body
//         └─ .bot  → .handle · .pg
//
// O que existia antes era um seletor de temas: onze peles com hex e fonte
// literais no CSS, escolhidas peça a peça. A marca podia ter a paleta extraída
// do próprio site que a arte saía nas cores da pele. Aqui não há o que
// escolher na peça — a arte é a da marca.
//
// Duas restrições que NÃO podem ser afrouxadas:
//  1. a caixa tem tamanho FIXO (TWEET_CARD_DISPLAY_SIZES) e é escalada por
//     transform. O PNG rasteriza este mesmo node; se a largura viva variasse,
//     a arte exportada mudaria com o tamanho da janela;
//  2. tudo dentro é dimensionado em `cqw` sobre `container-type: inline-size`,
//     então a mesma arte serve o preview de 540px e o canvas de 1080px.
// ---------------------------------------------------------------------------

export interface CarouselSlideRenderProps {
  text: string;
  brand: TweetCardBrand;
  aspect: TweetCardAspect;
  /** Posição no deck (0 = capa). Decide o `data-kind`. */
  index: number;
  total: number;
  /** Foto do slide (o vocabulário da marca decide se e como usa). */
  imageUrl?: string | null;
  /** Slide do miolo promovido a foto pelo usuário. */
  photoPromoted?: boolean;
  /**
   * A imagem já traz a manchete tipografada (capa gerada como peça de arte).
   * Então o chassi NÃO desenha texto — a arte é a imagem inteira.
   */
  artRendered?: boolean;
  /** Vocabulário de arte da marca. Sem ele, o padrão sóbrio. */
  art?: CarouselArt;
  /**
   * Estrutura editorial do slide (manchete, parágrafos, foto ou gráfico) que o
   * gerador entrega no layout `editorial`. Sem ela, o chassi deriva do `text`.
   */
  slide?: Pick<
    TweetCardSlide,
    | "title"
    | "paragraphs"
    | "visual"
    | "chart"
    | "role"
    | "cta"
    | "blocks"
    | "reference"
    | "background_path"
    | "grafismos"
    | "ajustes"
    | "photo_slot"
    | "photo_cutout"
    | "camadas"
    | "inteiro"
    | "image_path"
  >;
  /**
   * Ajuste à mão (src/lib/ajuste-manual.ts). Sem a prop, vale o guardado no
   * slide (`ajustes.manual`); com ela (o rascunho da tela de ajuste), vale ela.
   */
  ajusteManual?: AjusteManual | null;
  /**
   * Textos escritos à mão no ajuste (id do bloco → texto; no editorial, titulo e
   * corpo), por cima dos do slide. Só a tela de ajuste passa.
   */
  textosManuais?: Record<string, string>;
  /**
   * Prévia da peça: quando a imagem do slide inteiro não carrega, uma linha
   * abaixo do slide avisa (fora do nó exportado). Capas e export não mostram.
   */
  avisarFalhaDoInteiro?: boolean;
  /**
   * Peça que o chassi editorial desenha: carrossel (padrão), um quadro de
   * Stories (9:16: abertura, miolo, fecho) ou o card único do Post.
   */
  format?: "carousel" | "story" | "post";
  className?: string;
  ref?: Ref<HTMLDivElement>;
}

const FALLBACK_FONT =
  'Geist, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Ajuste da manchete pedido na edição do slide editorial (0,8 a 1,4); fora disso, nada. */
function editorialTitleScale(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(1.4, Math.max(0.8, value))
    : null;
}

/** Papel do slide no deck — a arte muda de composição por aqui. */
export function slideKind(index: number, total: number): "cover" | "point" | "cta" {
  if (index === 0) return "cover";
  if (index === total - 1 && total > 1) return "cta";
  return "point";
}

// ---------------------------------------------------------------------------
// Ajuste medido do texto.
//
// O degrau por comprimento não basta: o vocabulário de arte muda o corpo base
// (coluna vertical roda fino, colagem roda grande), então o MESMO texto cabe
// numa composição e estoura na outra. Aqui a arte é medida e o texto encolhe
// até caber (`--fit`), em px de LAYOUT — a escala do contêiner não muda o
// resultado, e por isso o preview e o PNG convergem para o mesmo valor.
// ---------------------------------------------------------------------------
const FIT_MIN = 0.34;
const FIT_STEP = 0.04;

function useFitText(ref: { current: HTMLDivElement | null }, deps: unknown[]): void {
  useLayoutEffect(() => {
    const slide = ref.current;
    if (!slide) return;
    if (!slide.querySelector(".mid")) return;

    // Sem a trava, o próprio ajuste redimensiona o título, o observer dispara
    // e o ajuste roda dentro de si mesmo.
    let ajustando = false;

    const ajustar = () => {
      if (ajustando) return;
      ajustando = true;
      try {
        let fit = 1;
        slide.style.setProperty("--fit", "1");
        // `fitsInMid` mede geometria dos quatro lados: `scrollHeight` é CEGO
        // para vazamento pela borda inicial, que é o que `center` e `flex-end`
        // produzem. Cada leitura força reflow, daí o passo grosso.
        while (!fitsInMid(slide) && fit > FIT_MIN) {
          fit = Math.round((fit - FIT_STEP) * 100) / 100;
          slide.style.setProperty("--fit", String(fit));
        }
      } finally {
        requestAnimationFrame(() => {
          ajustando = false;
        });
      }
    };

    // Primeira medição SÍNCRONA (useLayoutEffect): a arte nunca é pintada no
    // tamanho errado antes de encolher.
    ajustar();

    // As remedições, não: cada família da marca dispara um `loadingdone`, e
    // sem coalescer são várias rajadas de laço de reflow seguidas.
    let agendado = 0;
    const remedir = () => {
      if (agendado) return;
      agendado = requestAnimationFrame(() => {
        agendado = 0;
        ajustar();
      });
    };

    // A fonte da marca chega DEPOIS da primeira medição — medir com o fallback
    // e trocar por uma família mais larga é como a arte estoura só no export.
    const observer = new ResizeObserver(remedir);
    const title = slide.querySelector(".title");
    const body = slide.querySelector(".body");
    if (title) observer.observe(title);
    if (body) observer.observe(body);
    document.fonts?.addEventListener?.("loadingdone", remedir);

    return () => {
      if (agendado) cancelAnimationFrame(agendado);
      observer.disconnect();
      document.fonts?.removeEventListener?.("loadingdone", remedir);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

export function CarouselSlideRender({
  text,
  brand,
  aspect,
  index,
  total,
  imageUrl,
  photoPromoted,
  artRendered = false,
  art = DEFAULT_ART,
  slide: slideDaPeca,
  format = "carousel",
  className,
  avisarFalhaDoInteiro = false,
  ajusteManual,
  textosManuais,
  ref,
}: CarouselSlideRenderProps) {
  // escopo do CSS do ajuste à mão: um por slide na página (prévia e export)
  const escopoDoAjuste = useId().replace(/[^A-Za-z0-9_-]/g, "");
  const { width, height } = TWEET_CARD_DISPLAY_SIZES[aspect];
  // o Post é um card só: miolo, nunca capa
  const kind = format === "post" ? "point" : slideKind(index, total);
  // o texto escrito à mão no ajuste entra por cima do slide (o encaixe roda como sempre)
  const slide = useMemo(
    () =>
      slideDaPeca && textosManuais && Object.keys(textosManuais).length
        ? (comTextosNoSlide(
            slideDaPeca as Record<string, unknown>,
            textosManuais,
            kind === "cover",
          ) as typeof slideDaPeca)
        : slideDaPeca,
    [slideDaPeca, textosManuais, kind],
  );

  const displayFont = brand.typography?.heading?.trim() || FALLBACK_FONT;
  const bodyFont = brand.typography?.body?.trim() || displayFont;
  // O fundo é EIXO DA ARTE, não prop: uma prop separada duplicaria a fonte e
  // já deu nisso — o seletor de fundo na revisão não mudava nada porque o
  // chamador não repassava. Uma fonte só.
  const tinta = artInk(brand.palette, art.surface === "ink");

  // As famílias da marca são pedidas na primeira vez que a arte aparece. O
  // export chama `brandFontsReady` e ESPERA — aqui basta disparar.
  useEffect(() => {
    loadBrandFonts(displayFont, bodyFont);
  }, [displayFont, bodyFont]);

  // Peça de modelo de referência (docs/modelos-de-referencia.md): o slide é
  // desenhado na planta guardada nele, não no layout editorial. Só no carrossel.
  const reference = format === "carousel" && slide?.blocks ? slide.reference : undefined;
  const referenceTitle = reference && !reference.usar_marca ? reference.fontes.titulo : null;
  const referenceBody = reference && !reference.usar_marca ? reference.fontes.texto : null;
  useEffect(() => {
    loadBrandFonts(referenceTitle, referenceBody);
  }, [referenceTitle, referenceBody]);
  // o slide inteiro numa imagem (src/lib/inteiro.ts): só com o texto de agora e em 4:5
  const inteiroPath =
    reference && slide && inteiroServe(slide, height / width) ? slide.inteiro?.atual?.path : null;
  // o slide criado como imagem que saiu também sem os textos: em camadas, a arte de fundo;
  // com o fundo limpo, ele de fundo e cada elemento recortado da arte por cima (Lote 62)
  const arte = reference && slide ? arteDoSlide(slide) : null;
  const fundoDaPeca = arte?.fundo_limpo ?? arte?.path ?? slide?.background_path ?? null;
  const lugaresDasImagens = reference
    ? { ...lugaresDaPlanta(reference.plan), ...lugaresDaArte(arte) }
    : {};
  const [inteiroFalhou, setInteiroFalhou] = useState(false);

  // Foto: a capa sempre pede; o miolo só quando o usuário promoveu aquele
  // slide. O VOCABULÁRIO tem a última palavra — um sistema gráfico
  // (photo_slot 'none') não recebe a camada, e o ornamento é a arte.
  const querFoto = Boolean(imageUrl) && (kind === "cover" || photoPromoted === true);
  // A capa como PEÇA DE ARTE ignora o `photo_slot`: aquele eixo governa a
  // fotografia do miolo. Um design system gráfico (photo_slot 'none') continua
  // tendo capa — ela é que não é uma foto.
  const capaDeArte = artRendered && Boolean(imageUrl) && kind === "cover";
  const comFoto = capaDeArte || (querFoto && art.photo_slot !== "none");

  const { title, body } = splitSlideText(text);
  const palavras = toWords(title);
  const corpo = stripEmphasis(body);

  // Escala o card fixo para caber no container; o node exportado (ref) fica no
  // tamanho base — o PNG não muda com o tamanho da tela.
  const containerRef = useRef<HTMLDivElement>(null);
  const slideRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const update = () => setScale(Math.min(1, container.clientWidth / width));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    return () => observer.disconnect();
  }, [width]);

  // texto do botão do fecho na cor de destaque: branco quando contrasta, senão a tinta
  const onAccent = contraste(tinta.accent, "#ffffff") >= 3 ? "#ffffff" : tinta.ink;
  const slideStyle: CSSProperties = {
    width,
    height,
    ...tinta.vars,
    "--font-display": displayFont,
    "--font-body": bodyFont,
    // a pessoa pode aumentar ou diminuir a manchete de um slide editorial (edição do slide)
    "--title-scale": art.title_scale * (editorialTitleScale(slide?.ajustes?.manchete) ?? 1),
    "--t0": titleScale(title.length),
    "--b0": bodyScale(corpo.length),
    "--on-accent": onAccent,
  } as CSSProperties;

  const editorial = !reference && art.layout === "editorial";
  // o desenho em camadas aparece por cima da planta quando o encaixe dele serve
  const camadasNoSlide = Boolean(
    reference &&
    slide?.blocks &&
    !inteiroPath &&
    camadasServem(slide.camadas, slide.blocks, height / width, reference.usar_marca && !arte),
  );
  // Ajuste à mão (src/lib/ajuste-manual.ts): o que dá para mover em cada tipo de slide.
  // A planta sem camadas não tem ajuste (o desenho dela ainda está chegando).
  const tipoDoAjuste: TipoDoAjuste | null = inteiroPath
    ? "inteiro"
    : camadasNoSlide
      ? "camadas"
      : editorial
        ? "editorial"
        : null;
  // a imagem de fundo do desenho em camadas: "fundo" ou a foto que cobre o slide inteiro
  const fundoDasCamadas =
    tipoDoAjuste === "camadas" && slide?.camadas
      ? imagemDeFundoDasCamadas(slide.camadas.html, slide.camadas.largura, slide.camadas.altura)
      : null;
  // a foto em que o corte vale: a imagem inteira, o fundo das camadas ou a foto do slide
  const fundoDoAjuste =
    tipoDoAjuste === "inteiro"
      ? (inteiroPath ?? null)
      : tipoDoAjuste === "camadas"
        ? fundoDasCamadas === "fundo"
          ? fundoDaPeca
          : fundoDasCamadas === "foto"
            ? (slide?.image_path ?? null)
            : fundoDasCamadas?.startsWith("lugar-") && reference
              ? (lugaresDaPlanta(reference.plan)[fundoDasCamadas.slice(6)] ?? null)
              : null
        : tipoDoAjuste === "editorial"
          ? (slide?.image_path ?? null)
          : null;
  // o arquivo de cada imagem do desenho em camadas (o enquadramento da foto do cartão
  // vale só na foto em que foi feito)
  const arquivosDasImagens: Record<string, string | null> | null =
    tipoDoAjuste === "camadas"
      ? {
          foto: slide?.image_path ?? null,
          fundo: fundoDaPeca,
          ...Object.fromEntries(
            Object.entries(lugaresDasImagens).map(([id, c]) => [`lugar-${id}`, c ?? null]),
          ),
        }
      : null;
  const ajusteEfetivo = ajusteManual !== undefined ? ajusteManual : ajusteDoSlide(slide);
  const cssDoAjusteManual = tipoDoAjuste
    ? cssDoAjuste(ajusteEfetivo, {
        tipo: tipoDoAjuste,
        escopo: escopoDoAjuste,
        base:
          tipoDoAjuste === "camadas" && slide?.camadas
            ? { w: slide.camadas.largura, h: slide.camadas.altura }
            : { w: width, h: height },
        fundoDe: fundoDoAjuste,
        fundoCamadas: fundoDasCamadas,
        proporcao: height / width,
        arquivos: arquivosDasImagens ?? undefined,
      })
    : "";
  // o fecho do carrossel: a tese, o próximo passo e o botão (docs/carrossel-editorial.md)
  const fecho = editorial && format === "carousel" && slide?.role === "cta";
  useFitText(slideRef, [art, title, corpo, aspect, kind, comFoto, capaDeArte, slide]);
  // também quando muda o formato (4:5 ↔ 1:1) ou a fonte da marca: a caixa medida
  // é justa nas linhas, e sem ajustar de novo o texto ficava cortado na prévia
  useFitBlocks(slideRef, [
    slide,
    reference,
    imageUrl,
    aspect,
    brand.name,
    brand.typography?.heading,
    brand.typography?.body,
  ]);

  return (
    <div ref={containerRef} className={className} style={{ width: "100%" }}>
      <div style={{ width: "100%", height: height * scale, overflow: "hidden" }}>
        <div style={{ transform: `scale(${scale})`, transformOrigin: "top left" }}>
          <div
            ref={(node) => {
              slideRef.current = node;
              if (typeof ref === "function") ref(node);
              else if (ref) ref.current = node;
            }}
            className="via-slide"
            style={slideStyle}
            data-carousel-slide={index}
            data-kind={kind}
            data-photo={comFoto && !editorial ? "on" : "off"}
            data-art-rendered={capaDeArte ? "true" : "false"}
            data-cover-photo={editorial && kind === "cover" && imageUrl ? "on" : "off"}
            data-closing={fecho ? "on" : "off"}
            data-layout={reference ? "referencia" : art.layout}
            data-format={format}
            data-frame={art.frame}
            data-texture={art.texture}
            data-photo-slot={art.photo_slot}
            data-photo-grade={art.photo_grade}
            data-wordplay={art.wordplay}
            data-shadow={art.shadow}
            data-title-case={art.title_case}
            data-edge={art.edge}
            data-density={art.density}
            data-carousel-surface={art.surface}
            data-align={
              editorial && slide?.ajustes?.alinhamento === "centro" ? "centro" : undefined
            }
            data-title-underline={
              editorial && slide?.ajustes?.manchete_sublinhada ? "on" : undefined
            }
            data-aj={tipoDoAjuste ? escopoDoAjuste : undefined}
            data-ajuste-tipo={tipoDoAjuste ?? undefined}
            data-fundo-de={fundoDoAjuste ?? undefined}
            data-fundo-img={fundoDasCamadas ?? undefined}
            data-arquivos-img={arquivosDasImagens ? JSON.stringify(arquivosDasImagens) : undefined}
          >
            {cssDoAjusteManual ? <style>{cssDoAjusteManual}</style> : null}
            {reference && slide?.blocks ? (
              <ReferenceContent
                reference={reference}
                blocks={slide.blocks}
                backgroundPath={slide.background_path ?? null}
                brand={brand}
                imageUrl={imageUrl ?? null}
                fallbackFont={FALLBACK_FONT}
                ratio={height / width}
                photoSlot={slide.photo_slot ?? null}
                photoCutout={slide.photo_cutout === true}
              />
            ) : null}
            {/* slide inteiro numa imagem (adapted_content.inteiros): por cima de tudo.
                Enquanto ela carrega, a planta embaixo fica coberta (skeleton ou a
                imagem de antes); só aparece se a imagem falhar. Com ela, o desenho em
                camadas não monta (nem encaixe nem contraste rodam). */}
            {inteiroPath ? (
              <SlideInteiroImagem path={inteiroPath} onFalha={setInteiroFalhou} />
            ) : null}
            {/* desenho em camadas por cima da planta: aparece quando o encaixe foi conferido */}
            {camadasNoSlide && slide?.camadas && slide.blocks && reference ? (
              <CamadasSlide
                camadas={slide.camadas}
                blocos={slide.blocks}
                imageUrl={imageUrl ?? null}
                backgroundPath={fundoDaPeca}
                lugares={lugaresDasImagens}
                largura={width}
                indice={index}
              />
            ) : null}
            {editorial ? (
              <EditorialContent
                text={text}
                slide={slide}
                kind={kind}
                format={format}
                brand={brand}
                imageUrl={imageUrl ?? null}
                photoPromoted={photoPromoted === true}
                capaDeArte={capaDeArte}
              />
            ) : null}
            {/* elementos que a pessoa pediu por cima do slide editorial (ícone, seta,
                linha, moldura), nas margens e na cor de destaque da marca */}
            {editorial && slide?.grafismos?.length ? (
              <PlanGraphics
                graphics={slide.grafismos}
                ratio={height / width}
                color="var(--accent)"
                className="via-ed-overlay"
              />
            ) : null}
            {editorial || reference ? null : comFoto ? (
              <>
                <div className="photo">
                  <img src={imageUrl ?? undefined} alt="" crossOrigin="anonymous" />
                </div>
                <div className="scrim" />
              </>
            ) : null}
            {editorial || reference ? null : <div className="deco" aria-hidden="true" />}

            {/* Arte fechada: a manchete já está NA imagem. Desenhar o chassi
                por cima sairia manchete em dobro. Sem a marca (peça antiga ou
                recusa do modelo), o chassi desenha como sempre. */}
            {capaDeArte || editorial || reference ? null : (
              <div className="pad">
                <header className="top">
                  <span className="eyebrow">
                    {brand.logoUrl ? (
                      <img className="mark" src={brand.logoUrl} alt="" crossOrigin="anonymous" />
                    ) : null}
                    {brand.name}
                  </span>
                  <span className="num">{String(index + 1).padStart(2, "0")}</span>
                </header>

                <div className="mid">
                  <h3 className="title">
                    {/* O espaço vai FORA do span: composições que pintam fundo em
                      cada palavra fariam do espaço uma tarja solta. Nó de texto
                      também não conta em nth-child, então a alternância por
                      palavra continua valendo. */}
                    {palavras.map((palavra, i) => (
                      <Fragment key={i}>
                        {i > 0 ? " " : null}
                        <span className={palavra.em ? "w em" : "w"}>{palavra.text}</span>
                      </Fragment>
                    ))}
                  </h3>
                  {corpo ? <p className="body">{corpo}</p> : null}
                </div>

                <footer className="bot">
                  <span className="handle">
                    {kind === "cover" ? "arraste →" : brand.handle ? `@${brand.handle}` : ""}
                  </span>
                  <span className="pg">
                    {index + 1}/{total}
                  </span>
                </footer>
              </div>
            )}
          </div>
        </div>
      </div>
      {/* fora do nó exportado: o slide mostra a planta e a pessoa sabe por quê */}
      {avisarFalhaDoInteiro && inteiroPath && inteiroFalhou ? (
        <p role="status" className="mt-2 text-sm text-[var(--via-text-muted)]">
          A imagem deste slide não carregou. Atualize a página para tentar de novo.
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Layout EDITORIAL — o padrão da casa (docs/carrossel-editorial.md).
//
// Fundamentos fixos, matéria da marca:
//   · capa: foto sangrada, véu escuro embaixo, assinatura da marca (avatar,
//     nome, @), manchete com a virada em negrito e "Arrasta pro lado →";
//   · miolo: fundo papel, margem lateral de 8,4% e o bloco CENTRADO na
//     vertical — manchete curta, parágrafos curtos com o número-chave em
//     negrito e, quando houver, UM apoio: foto 16:9 na largura do texto ou
//     gráfico de barras com a última barra na cor de destaque;
//   · sem cabeçalho, rodapé nem numeração: a página respira.
// Fontes e cores vêm do brand kit (--font-*, --ink, --paper, --accent).
// ---------------------------------------------------------------------------

/** `**negrito**` vira peso; o resto é texto corrido. */
function Emphasis({ text }: { text: string }) {
  return (
    <>
      {text
        .split(/(\*\*[^*]+\*\*)/g)
        .map((trecho, i) =>
          trecho.startsWith("**") && trecho.endsWith("**") && trecho.length > 4 ? (
            <strong key={i}>{trecho.slice(2, -2)}</strong>
          ) : (
            <Fragment key={i}>{trecho}</Fragment>
          ),
        )}
    </>
  );
}

/** Corpo sem estrutura → parágrafos de até duas frases (o ritmo do exemplo). */
function toParagraphs(body: string): string[] {
  const linhas = body
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (linhas.length > 1) return linhas;
  const frases = splitSentences(linhas[0] ?? "");
  const saida: string[] = [];
  for (let i = 0; i < frases.length; i += 2) saida.push(frases.slice(i, i + 2).join(" "));
  return saida;
}

/**
 * Manchete do miolo a partir do texto corrido: a primeira frase quando cabe em
 * até três linhas; se for longa, corta na pausa (vírgula, dois-pontos) e o
 * resto vira o começo do corpo. Nunca repete texto nem corta com reticências.
 */
const MANCHETE_MAX = 95;
const PAUSA_MAX = 70;
function editorialSplit(text: string): { title: string; body: string } {
  const texto = stripEmphasis(text).replace(/\r\n?/g, "\n").trim();
  const linhas = texto
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (linhas.length > 1 && linhas[0].length <= MANCHETE_MAX) {
    return { title: linhas[0], body: linhas.slice(1).join("\n") };
  }
  const plano = linhas.join(" ");
  const frase = splitSentences(plano)[0] ?? plano;
  if (frase.length > MANCHETE_MAX) {
    let corte = -1;
    const re = /[,;:—–]\s+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(frase)) !== null) {
      if (m.index <= PAUSA_MAX && m.index >= 18) corte = m.index;
    }
    if (corte > 0) {
      const resto = plano.slice(corte + 1).trim();
      return {
        title: `${frase.slice(0, corte).trim()}.`,
        body: resto.charAt(0).toLocaleUpperCase("pt-BR") + resto.slice(1),
      };
    }
  }
  return { title: frase, body: plano.slice(frase.length).trim() };
}

function EditorialContent({
  text,
  slide,
  kind,
  format,
  brand,
  imageUrl,
  photoPromoted,
  capaDeArte,
}: {
  text: string;
  slide?: CarouselSlideRenderProps["slide"];
  kind: "cover" | "point" | "cta";
  format: NonNullable<CarouselSlideRenderProps["format"]>;
  brand: TweetCardBrand;
  imageUrl: string | null;
  photoPromoted: boolean;
  capaDeArte: boolean;
}) {
  if (kind === "cover") {
    const manchete = coverHeadline(
      slide?.paragraphs?.length ? slide.paragraphs.join(" ") : stripTitleBreak(text),
    );
    return (
      <>
        {imageUrl ? (
          <div className="photo">
            <img src={imageUrl} alt="" crossOrigin="anonymous" />
          </div>
        ) : null}
        {capaDeArte ? null : (
          <>
            <div className="scrim" />
            <div className="mid">
              {brand.name || brand.logoUrl ? (
                <div className="byline">
                  <span className="avatar">
                    {brand.logoUrl ? (
                      <img src={brand.logoUrl} alt="" crossOrigin="anonymous" />
                    ) : (
                      brand.name.slice(0, 1)
                    )}
                  </span>
                  <span className="who">
                    <span className="name">{brand.name}</span>
                    {/* só o @ real: um @ inventado do nome pode ser de outra pessoa */}
                    {brand.handle ? <span className="at">@{brand.handle}</span> : null}
                  </span>
                </div>
              ) : null}
              <p className="title">
                <Emphasis text={manchete} />
              </p>
              {/* story avança por toque: não inventar a seta */}
              {format === "story" ? null : <span className="cta">Arrasta pro lado →</span>}
            </div>
          </>
        )}
      </>
    );
  }

  if (format === "carousel" && slide?.role === "cta") {
    return <EditorialClosing slide={slide} brand={brand} />;
  }

  const derivado = editorialSplit(text);
  const titulo = slide?.title?.trim() || derivado.title;
  // peça do adapter (sem parágrafos): o negrito no número sai daqui
  const paragrafos = slide?.paragraphs?.length
    ? slide.paragraphs
    : toParagraphs(slide?.title ? text : derivado.body).map(boldKeyNumber);
  // foto promovida pela pessoa vence o `none` do escritor; o gráfico fica
  const visual =
    slide?.visual === "chart"
      ? "chart"
      : (imageUrl && photoPromoted) || slide?.visual === "photo"
        ? "photo"
        : "none";
  const chart = visual === "chart" ? slide?.chart : undefined;

  return (
    <div className="mid">
      {titulo ? <h3 className="title">{stripEmphasis(titulo)}</h3> : null}
      {paragrafos.length ? (
        <div className="body">
          {paragrafos.map((p, i) => (
            <p key={i}>
              <Emphasis text={p} />
            </p>
          ))}
        </div>
      ) : null}
      {visual === "photo" && imageUrl ? (
        <figure className="media">
          <img src={imageUrl} alt="" crossOrigin="anonymous" />
        </figure>
      ) : null}
      {chart && chart.bars.length > 0 ? <EditorialChart chart={chart} /> : null}
      {/* fecho do story: a marca assina de novo, pequena */}
      {format === "story" && kind === "cta" && (brand.name || brand.logoUrl) ? (
        <div className="byline byline--small">
          <span className="avatar">
            {brand.logoUrl ? (
              <img src={brand.logoUrl} alt="" crossOrigin="anonymous" />
            ) : (
              brand.name.slice(0, 1)
            )}
          </span>
          <span className="who">
            <span className="name">{brand.name}</span>
          </span>
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fecho do carrossel — o último card, em tinta, como a capa fecha em preto.
// A tese em manchete; o próximo passo como uma mensagem da marca (balão, quando
// o canal é conversa) ou texto corrido; o botão do canal com o ícone (WhatsApp,
// Direct, site ou perfil), os dois botões que o Instagram oferece (salvar e
// compartilhar) e a assinatura da marca. Os botões não clicam: são a arte
// dizendo o que fazer. Cor e fonte vêm do brand kit; o verde é do WhatsApp.
// ---------------------------------------------------------------------------

const CTA_FALLBACK: SlideCta = { kind: "direct", label: "Mandar mensagem" };

/** Glifo oficial do WhatsApp (traço em currentColor), para o botão do fecho. */
function WhatsAppMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="currentColor"
        d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.885-9.885 9.885m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"
      />
    </svg>
  );
}

function CtaIcon({ kind }: { kind: SlideCta["kind"] }) {
  if (kind === "whatsapp") return <WhatsAppMark />;
  if (kind === "site") return <Link2 aria-hidden="true" />;
  if (kind === "perfil") return <UserPlus aria-hidden="true" />;
  return <Send aria-hidden="true" />;
}

function EditorialClosing({
  slide,
  brand,
}: {
  slide: NonNullable<CarouselSlideRenderProps["slide"]>;
  brand: TweetCardBrand;
}) {
  const titulo = stripEmphasis(slide.title ?? "");
  const passo = slide.paragraphs?.find((p) => p.trim()) ?? "";
  const cta = slide.cta?.label ? slide.cta : CTA_FALLBACK;
  const conversa = cta.kind === "whatsapp" || cta.kind === "direct";
  return (
    <div className="mid">
      {titulo ? <h3 className="title">{titulo}</h3> : null}
      {passo ? (
        conversa ? (
          <div className="bubble">
            <p>
              <Emphasis text={passo} />
            </p>
            <span className="when">agora</span>
          </div>
        ) : (
          <div className="body">
            <p>
              <Emphasis text={passo} />
            </p>
          </div>
        )
      ) : null}
      <div className="tray">
        <span className={`btn btn--${cta.kind}`}>
          <CtaIcon kind={cta.kind} />
          <span>{cta.label}</span>
        </span>
        <span className="chips">
          <span className="chip">
            <Bookmark aria-hidden="true" />
            Salvar
          </span>
          <span className="chip">
            <Send aria-hidden="true" />
            Compartilhar
          </span>
        </span>
      </div>
      {brand.name || brand.logoUrl ? (
        <div className="byline byline--small">
          <span className="avatar">
            {brand.logoUrl ? (
              <img src={brand.logoUrl} alt="" crossOrigin="anonymous" />
            ) : (
              brand.name.slice(0, 1)
            )}
          </span>
          <span className="who">
            <span className="name">{brand.name}</span>
            {brand.handle ? <span className="at">@{brand.handle}</span> : null}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** Título com quebra explícita vira uma linha só na capa. */
function stripTitleBreak(text: string): string {
  return text.replace(/\s*\n+\s*/g, " ").trim();
}

function EditorialChart({ chart }: { chart: NonNullable<TweetCardSlide["chart"]> }) {
  const max = Math.max(...chart.bars.map((b) => b.value), 1);
  const destaque = chart.highlight ?? chart.bars.length - 1;
  const fmt = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
  return (
    <figure className="chart">
      <figcaption className="chart-label">{chart.label}</figcaption>
      <div className="bars">
        {chart.bars.map((bar, i) => (
          <div key={i} className={i === destaque ? "bar hi" : "bar"}>
            <span className="v">{fmt.format(bar.value)}</span>
            <span
              className="fill"
              style={{ "--h": Math.max(0.04, bar.value / max) } as CSSProperties}
            />
            <span className="k">{bar.label}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

// ---------------------------------------------------------------------------
// Peça de modelo de referência: cada bloco da planta na posição e no tamanho
// medidos no post original, com o texto novo da peça. A planta já passou pela
// lista fechada do servidor (reference-plan.ts): daqui só saem números em %,
// cores hex e nomes de fonte. Cores inline (o export não resolve color-mix).
// ---------------------------------------------------------------------------

const TEXT_BLOCKS = new Set(["manchete", "texto", "numero", "rotulo", "botao"]);
/**
 * Texto com estilo por trecho: **negrito** e [[destaque]] (marcas da peça de
 * modelo; o bloco só guarda a marca quando a planta tem o estilo).
 */
function richText(
  text: string,
  destaque: string | undefined,
  pesoForte: number,
  herdado: { negrito?: boolean; cor?: boolean } = {},
): ReactNode[] {
  // acha a primeira marca; o que vem antes é texto; o miolo da marca é lido de
  // novo (marca dentro de marca: "**a [[b]] c**" fica negrito com "b" na cor)
  const out: ReactNode[] = [];
  let resto = text;
  let k = 0;
  while (resto) {
    const m = /\*\*([\s\S]+?)\*\*|\[\[([\s\S]+?)\]\]/.exec(resto);
    if (!m) {
      out.push(<Fragment key={k++}>{resto}</Fragment>);
      break;
    }
    if (m.index > 0) out.push(<Fragment key={k++}>{resto.slice(0, m.index)}</Fragment>);
    const negrito = m[1] !== undefined;
    const estilo = { negrito: herdado.negrito || negrito, cor: herdado.cor || !negrito };
    out.push(
      <span
        key={k++}
        style={{
          fontWeight: estilo.negrito ? pesoForte : undefined,
          color: estilo.cor ? destaque : undefined,
        }}
      >
        {richText(negrito ? m[1] : m[2], destaque, pesoForte, estilo)}
      </span>,
    );
    resto = resto.slice(m.index + m[0].length);
  }
  return out;
}

/**
 * O mesmo texto com estilo por trecho, para peça de versão 4: a pontuação que
 * encosta numa palavra vai num trecho só dela (`data-ref-punct`), e o ajuste a
 * aproxima da palavra quando a fonte a afasta ("silêncio ." → "silêncio.").
 */
function richTextComPontuacao(
  text: string,
  destaque: string | undefined,
  pesoForte: number,
): ReactNode[] {
  return trechosRicos(text).map((trecho, i) =>
    trecho.negrito || trecho.cor || trecho.pontuacao ? (
      // Chave própria para a pontuação: a margem que a aproxima da palavra é posta
      // fora do React, e um span reaproveitado para outro trecho (texto editado na
      // prévia) ficaria com ela ("Fim. **Já**" → "Fim **Já**" encostado).
      <span
        key={trecho.pontuacao ? `p${i}` : `t${i}`}
        data-ref-punct={trecho.pontuacao ? "" : undefined}
        style={{
          fontWeight: trecho.negrito ? pesoForte : undefined,
          color: trecho.cor ? destaque : undefined,
        }}
      >
        {trecho.texto}
      </span>
    ) : (
      <Fragment key={`t${i}`}>{trecho.texto}</Fragment>
    ),
  );
}

/**
 * Quanto (em % do slide) a caixa de um texto pode descer sem encostar no
 * próximo bloco abaixo dela (na mesma faixa horizontal) nem passar da margem.
 */
function espacoAbaixo(block: PlanBlock, blocos: PlanBlock[], grafismos: PlanGraphic[]): number {
  const base = block.y + block.a;
  let limite = 96;
  // texto sobre um painel (forma ou bloco de fundo que o envolve): não passa da borda dele
  for (const painel of blocos) {
    if (painel.id === block.id || !(painel.papel === "forma" || painel.fundo)) continue;
    const envolve =
      painel.x <= block.x + 0.5 &&
      painel.x + painel.l >= block.x + block.l - 0.5 &&
      painel.y <= block.y + 0.5 &&
      painel.y + painel.a >= base - 0.5;
    if (envolve) limite = Math.min(limite, painel.y + painel.a - 1);
  }
  // caixas dos outros blocos e dos grafismos (linha: a caixa em volta dos pontos)
  const caixas = [
    ...blocos.filter((outro) => outro.id !== block.id),
    ...grafismos.map((g) => {
      if (g.tipo === "linha" && g.pontos?.length) {
        const xs = g.pontos.map((p) => p.x);
        const ys = g.pontos.map((p) => p.y);
        return {
          x: Math.min(...xs),
          y: Math.min(...ys),
          l: Math.max(...xs) - Math.min(...xs),
          a: 0,
        };
      }
      return { x: g.x ?? 0, y: g.y ?? 0, l: g.l ?? 0, a: g.a ?? 0 };
    }),
  ];
  for (const outro of caixas) {
    const lado =
      Math.min(block.x + block.l, outro.x + Math.max(outro.l, 0.5)) - Math.max(block.x, outro.x);
    // o que começa abaixo do INÍCIO do texto (caixas medidas costumam se sobrepor um pouco)
    if (lado <= 0 || outro.y <= block.y + 0.5) continue;
    limite = Math.min(limite, outro.y - 1);
  }
  return Math.max(0, Math.round((limite - base) * 10) / 10);
}

/** Para onde o degradê da foto corre: do lado oposto até o lado em que ela some. */
const FADE_DIRECTION: Record<"cima" | "baixo" | "esquerda" | "direita", string> = {
  cima: "to top",
  baixo: "to bottom",
  esquerda: "to left",
  direita: "to right",
};
const ALIGN: Record<string, "left" | "center" | "right"> = {
  esquerda: "left",
  centro: "center",
  direita: "right",
};

/**
 * Encolhe a letra de cada bloco de texto até caber na caixa dele (no máximo
 * até 55% do tamanho medido). Determinístico: depende só do texto e da caixa.
 */
function useFitBlocks(ref: RefObject<HTMLDivElement | null>, deps: unknown[]) {
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const ajustar = () => {
      // peça de versão 4: a pontuação chega para perto da palavra antes de medir o que cabe
      ajustarPontuacao(root);
      ajustarMedidos(root);
      for (const node of root.querySelectorAll<HTMLElement>("[data-ref-block]")) {
        const base = Number(node.dataset.size);
        // bloco com tipografia medida já foi ajustado (ajustarMedidos)
        if (!base || node.dataset.fit === "medido") continue;
        if (node.dataset.selo !== undefined) {
          ajustarSelo(node, base);
          continue;
        }
        let scale = 1;
        node.style.fontSize = `${base}cqw`;
        node.style.overflowWrap = "normal";
        // não cabe na altura OU uma palavra passa da largura: encolhe a letra
        const sobra = () =>
          node.scrollHeight > node.clientHeight + 1 || node.scrollWidth > node.clientWidth + 1;
        // Antes de encolher, a caixa desce pelo espaço livre abaixo dela (até o
        // próximo bloco ou a margem): a letra fica no tamanho do original. Encolher
        // primeiro deixava o corpo do texto menor que o do post (13/11/2026).
        const altura = Number(node.dataset.h);
        const folga = Number(node.dataset.room);
        // sempre volta à altura medida: o React não reescreve a altura que não mudou
        if (altura) node.style.height = `${altura}%`;
        // Parágrafo da peça nova: a caixa foi medida em volta do texto original e o
        // texto novo tem o mesmo tamanho, então a letra sobe até encher a caixa (até
        // 1,7×). Corrige a letra que a leitura mediu pequena demais (2,2 onde o post
        // tinha 3,6, 13/11/2026) sem passar do espaço que o original ocupava.
        const teto = Number(node.dataset.growMax);
        if (teto > 1 && !sobra()) {
          while (scale < teto) {
            const proximo = Math.min(teto, Math.round((scale + 0.05) * 100) / 100);
            node.style.fontSize = `${(base * proximo).toFixed(3)}cqw`;
            if (sobra()) {
              // para um passo antes do limite: a fonte da marca, se chegar depois, cabe
              scale = Math.max(1, Math.round((scale - 0.05) * 100) / 100);
              node.style.fontSize = `${(base * scale).toFixed(3)}cqw`;
              break;
            }
            scale = proximo;
          }
        }
        // só o que falta de ALTURA (largura não se resolve descendo), em passos
        if (altura && folga > 0) {
          let extra = 0;
          while (extra < folga && node.scrollHeight > node.clientHeight + 1) {
            extra = Math.min(folga, extra + 1);
            node.style.height = `${altura + extra}%`;
          }
        }
        while (scale > 0.55 && sobra()) {
          scale -= 0.05;
          node.style.fontSize = `${(base * scale).toFixed(3)}cqw`;
        }
        // no tamanho mínimo e ainda sobra: aí sim quebra a palavra, para nada ficar cortado
        if (sobra()) node.style.overflowWrap = "anywhere";
      }
    };
    ajustar();
    // a fonte do modelo pode chegar depois do primeiro ajuste (e ser mais larga): ajusta de novo
    const fontes = typeof document !== "undefined" ? document.fonts : undefined;
    const fonteChegou = () => {
      // a razão medida era a da fonte reserva: mede de novo com a fonte certa
      razoesDeFonte.clear();
      vaziosDaPontuacao.clear();
      ajustar();
    };
    fontes?.addEventListener("loadingdone", fonteChegou);
    return () => fontes?.removeEventListener("loadingdone", fonteChegou);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/** Até onde a letra de um selo encolhe antes de a caixa abrir para o lado. */
const SELO_LEGIVEL = 0.6;
/** Até onde a letra de um selo encolhe no fim, para nada ficar cortado. */
const SELO_MIN = 0.3;

/**
 * Selo (peça de versão 4): etiqueta curta com fundo, numa linha só ("01",
 * "Caso", "Saiba +"). O texto cabe inteiro na caixa, na largura (sem o respiro
 * lateral) e na altura, nesta ordem: a letra encolhe até 60% do tamanho medido;
 * se não bastar, a caixa abre para o lado livre; só então a letra encolhe mais.
 * Nunca quebra a palavra: "01" não vira "0" com o "1" escondido na linha de baixo.
 */
function ajustarSelo(node: HTMLElement, base: number) {
  const altura = Number(node.dataset.h);
  const largura = Number(node.dataset.w);
  const folga = Number(node.dataset.seloRoom) || 0;
  if (altura) node.style.height = `${altura}%`;
  // sempre volta à largura medida: o React não reescreve o que não mudou
  if (largura) node.style.maxWidth = `${largura}%`;
  node.style.overflowWrap = "normal";
  // o bloco pode ter sido texto sem fundo antes da edição: o desvio da linha de base não vale aqui
  node.style.marginTop = "";
  const miolo = node.querySelector<HTMLElement>(":scope > [data-ref-inner], :scope > span") ?? node;
  const sobraLargura = () => {
    const estilo = getComputedStyle(node);
    const respiro = (parseFloat(estilo.paddingLeft) || 0) + (parseFloat(estilo.paddingRight) || 0);
    return miolo.scrollWidth > node.clientWidth - respiro + 1;
  };
  const sobra = () => sobraLargura() || miolo.offsetHeight > node.clientHeight + 1;
  let escala = 1;
  const encolher = (piso: number) => {
    while (escala > piso && sobra()) {
      escala = Math.round((escala - 0.04) * 100) / 100;
      node.style.fontSize = `${(base * escala).toFixed(3)}cqw`;
    }
  };
  node.style.fontSize = `${base.toFixed(3)}cqw`;
  encolher(SELO_LEGIVEL);
  if (largura && folga > 0) {
    let extra = 0;
    while (extra < folga && sobraLargura()) {
      extra = Math.min(folga, extra + 0.5);
      node.style.maxWidth = `${largura + extra}%`;
    }
  }
  encolher(SELO_MIN);
}

/** Por fonte e sinal: quanto a pontuação chega para perto da palavra (em em). */
const vaziosDaPontuacao = new Map<string, number>();

/**
 * Pontuação colada na palavra (peça de versão 4). Algumas fontes desenham a
 * vírgula e o ponto com um vazio à esquerda quase do tamanho do espaço entre
 * palavras (Plus Jakarta Sans 800: 0,11 e 0,13 em contra 0,18 do espaço), e
 * "silêncio." se lia "silêncio .". O vazio é medido no canvas, na fonte em uso;
 * só o que passa do normal é tirado (`puxaoDaPontuacao`).
 */
function ajustarPontuacao(root: HTMLElement) {
  const sinais = root.querySelectorAll<HTMLElement>("[data-ref-punct]");
  if (!sinais.length || typeof document === "undefined") return;
  for (const span of sinais) {
    const sinal = [...(span.textContent ?? "")][0];
    if (!sinal) continue;
    const estilo = getComputedStyle(span);
    const chave = `${sinal}|${estilo.fontStyle}|${estilo.fontWeight}|${estilo.fontFamily}`;
    let puxao = vaziosDaPontuacao.get(chave);
    if (puxao === undefined) {
      puxao = 0;
      const fonte = `${estilo.fontStyle} ${estilo.fontWeight} 200px ${estilo.fontFamily}`;
      // fonte ainda chegando: a medida seria a da fonte reserva, então não fica guardada
      let pronta = true;
      try {
        pronta = document.fonts?.check(fonte) ?? true;
      } catch {
        pronta = true;
      }
      try {
        telaDeMedida ??= document.createElement("canvas");
        const ctx = telaDeMedida.getContext("2d");
        if (ctx) {
          ctx.font = fonte;
          const vazio = -ctx.measureText(sinal).actualBoundingBoxLeft / 200;
          const espaco = ctx.measureText(" ").width / 200;
          puxao = puxaoDaPontuacao(vazio, espaco);
        }
      } catch {
        puxao = 0;
      }
      if (pronta) vaziosDaPontuacao.set(chave, puxao);
    }
    span.style.marginLeft = puxao > 0 ? `-${puxao}em` : "";
  }
}

interface MedidasDaFonte {
  /** altura do "x" (ou da maiúscula) ÷ tamanho da letra */
  razao: number | null;
  /** da linha de base ao meio da linha, ÷ tamanho: (subida − descida) ÷ 2 */
  eixo: number | null;
}

const razoesDeFonte = new Map<string, MedidasDaFonte>();
let telaDeMedida: HTMLCanvasElement | null = null;

/**
 * As medidas da FONTE que o bloco usa, tiradas no canvas. A planta guarda o corpo
 * da letra do original; cada fonte tem um corpo diferente para o mesmo tamanho
 * (Inter 0,55; Georgia 0,48), e é por esta razão que a letra da peça sai com o
 * mesmo corpo do post, seja qual for a fonte. O eixo diz onde a linha de base
 * cai dentro da linha. null = não deu para medir (fica a média das fontes).
 */
function medidasDaFonte(node: HTMLElement, tipo: "x" | "cap"): MedidasDaFonte {
  const nada: MedidasDaFonte = { razao: null, eixo: null };
  if (typeof document === "undefined") return nada;
  const estilo = getComputedStyle(node);
  const chave = `${tipo}|${estilo.fontStyle}|${estilo.fontWeight}|${estilo.fontFamily}`;
  const guardada = razoesDeFonte.get(chave);
  if (guardada !== undefined) return guardada;
  const fonte = `${estilo.fontStyle} ${estilo.fontWeight} 200px ${estilo.fontFamily}`;
  // fonte ainda chegando: a medida seria a da fonte reserva, então não fica guardada
  let pronta = true;
  try {
    pronta = document.fonts?.check(fonte) ?? true;
  } catch {
    pronta = true;
  }
  const medidas: MedidasDaFonte = { razao: null, eixo: null };
  try {
    telaDeMedida ??= document.createElement("canvas");
    const ctx = telaDeMedida.getContext("2d");
    if (ctx) {
      ctx.font = fonte;
      const m = ctx.measureText(tipo === "cap" ? "H" : "x");
      const altura = m.actualBoundingBoxAscent;
      // fora de 0,35 a 0,9 não é medida de letra (fonte de símbolos, navegador sem a medida)
      if (Number.isFinite(altura) && altura > 70 && altura < 180) medidas.razao = altura / 200;
      const subida = m.fontBoundingBoxAscent;
      const descida = m.fontBoundingBoxDescent;
      if (Number.isFinite(subida) && Number.isFinite(descida) && subida > 0) {
        const eixo = (subida - descida) / 2 / 200;
        if (eixo > 0.2 && eixo < 0.5) medidas.eixo = eixo;
      }
    }
  } catch {
    medidas.razao = null;
    medidas.eixo = null;
  }
  if (pronta) razoesDeFonte.set(chave, medidas);
  return medidas;
}

/**
 * Ajuste dos blocos com tipografia MEDIDA no original (peça de versão 3).
 * 1. A letra sai com o corpo medido, na razão real da fonte em uso.
 * 2. A entrelinha é a medida (o passo entre linhas de base), em cqw.
 * 3. Só se o texto novo não couber: o texto corrido desce pelo espaço livre e,
 *    por último, a letra encolhe. Quem encolhe leva junto os blocos do MESMO
 *    estilo no slide: parágrafos irmãos nunca ficam com tamanhos diferentes.
 */
function ajustarMedidos(root: HTMLElement) {
  const blocos = [...root.querySelectorAll<HTMLElement>('[data-ref-block][data-fit="medido"]')].map(
    (node) => {
      const tipo = node.dataset.kind === "cap" ? "cap" : "x";
      const fonte = medidasDaFonte(node, tipo);
      const media = tipo === "cap" ? CAP_RATIO : X_RATIO;
      const k = fonte.razao ? Math.min(1.2, Math.max(0.85, media / fonte.razao)) : 1;
      // slide mais baixo que o do modelo (modelo 4:5 numa peça 1:1): tudo é
      // comprimido na vertical, e a letra de TODOS os blocos encolhe na mesma razão
      const aperto = Math.min(1, Number(node.dataset.squeeze) || 1);
      return {
        node,
        medida: Number(node.dataset.size) * aperto,
        base: Number(node.dataset.size) * k * aperto,
        passo: Number(node.dataset.pitch) * aperto,
        eixo: fonte.eixo,
        escala: 1,
      };
    },
  );
  type Medido = (typeof blocos)[number];
  const aplicar = (b: Medido) => {
    b.node.style.fontSize = `${(b.base * b.escala).toFixed(3)}cqw`;
    b.node.style.lineHeight = `${(b.passo * b.escala).toFixed(3)}cqw`;
    // A caixa foi montada com a linha de base a 0,35 em do meio da linha; na fonte
    // em uso ela cai em outro ponto. A diferença desloca o bloco, e o texto novo
    // pousa nas linhas de base do original.
    if (b.eixo !== null && b.node.dataset.box === "linhas") {
      const desvio = (BASE_SHIFT * b.medida - b.eixo * b.base) * b.escala;
      b.node.style.marginTop = `${desvio.toFixed(3)}cqw`;
    }
  };
  // O texto cabe? Mede a pilha de linhas (o miolo do bloco), não o scrollHeight:
  // com entrelinha justa o navegador conta a área da fonte, que passa da linha, e
  // uma manchete que cabia era dada como estourada e encolhia (13/11/2026). A
  // folga é uma fração da linha, igual na prévia de 540 e no PNG de 1080.
  const sobraAltura = (b: Medido) => {
    const miolo = b.node.querySelector<HTMLElement>(":scope > [data-ref-inner]");
    if (!miolo) return b.node.scrollHeight > b.node.clientHeight + 1;
    const linha = parseFloat(getComputedStyle(b.node).lineHeight) || 0;
    return miolo.offsetHeight > b.node.clientHeight + Math.max(1, linha * 0.12);
  };
  const sobraLargura = (b: Medido) => {
    const miolo = b.node.querySelector<HTMLElement>(":scope > [data-ref-inner]");
    return (miolo ?? b.node).scrollWidth > b.node.clientWidth + 1;
  };
  const sobra = (b: Medido) => sobraAltura(b) || sobraLargura(b);
  for (const b of blocos) {
    const { node } = b;
    // selo (versão 4): uma linha só, encolhe sozinho até caber e não puxa os irmãos
    if (node.dataset.selo !== undefined) {
      if (b.base) ajustarSelo(node, b.base);
      continue;
    }
    if (!b.base || !b.passo) continue;
    node.style.overflowWrap = "normal";
    const altura = Number(node.dataset.h);
    const folga = Number(node.dataset.room);
    if (altura) node.style.height = `${altura}%`;
    aplicar(b);
    if (altura && folga > 0) {
      let extra = 0;
      while (extra < folga && sobraAltura(b)) {
        extra = Math.min(folga, extra + 1);
        node.style.height = `${altura + extra}%`;
      }
    }
    while (b.escala > 0.6 && sobra(b)) {
      b.escala = Math.round((b.escala - 0.04) * 100) / 100;
      aplicar(b);
    }
  }
  const porEstilo = new Map<string, number>();
  for (const b of blocos) {
    if (b.node.dataset.selo !== undefined) continue;
    const estilo = b.node.dataset.style ?? b.node.dataset.refBlock ?? "";
    porEstilo.set(estilo, Math.min(porEstilo.get(estilo) ?? 1, b.escala));
  }
  for (const b of blocos) {
    if (!b.base || !b.passo || b.node.dataset.selo !== undefined) continue;
    const escala = porEstilo.get(b.node.dataset.style ?? b.node.dataset.refBlock ?? "") ?? b.escala;
    if (escala < b.escala) {
      b.escala = escala;
      aplicar(b);
    }
    // no tamanho mínimo e ainda sobra: quebra a palavra, para nada ficar cortado
    if (sobra(b)) b.node.style.overflowWrap = "anywhere";
  }
}

/**
 * Quanto a letra de um parágrafo de peça nova pode subir para encher a caixa
 * medida (1 = não sobe). Só sobe quando o texto original, no tamanho medido,
 * ocuparia bem menos que a caixa: sinal de que a leitura mediu a letra pequena
 * demais (2,2 onde o post tinha 3,6). Nunca passa de 1,7× nem do que enche a caixa.
 */
function tetoDaLetra(block: PlanBlock, texto: string, ratio: number): number {
  const t = block.tamanho ?? 4;
  // as letras do original: a planta nova guarda; a antiga só tem o limite (letras × 1,15)
  const original = block.letras ?? (block.max_caracteres ?? 0) / 1.15;
  if (block.papel !== "texto" || original < 60 || semMarcas(texto).length < 60) return 1;
  const porLinha = Math.max(1, block.l / (t * 0.52));
  const linhas = Math.ceil(original / porLinha) + Math.max(0, (block.itens ?? 1) - 1) * 0.3;
  const altura = (linhas * t * 1.2) / ratio;
  const enche = altura / Math.max(0.1, block.a);
  if (enche >= 0.75) return 1;
  // a área da letra cresce com o quadrado do tamanho. Sem trava pela manchete:
  // a leitura mede a manchete pequena pelo mesmo motivo (caixa justa na tinta).
  const teto = Math.min(1.7, Math.sqrt(1 / enche));
  return Math.round(teto * 100) / 100;
}

/**
 * A cor medida da letra, quando ela contrasta com o que fica atrás (o fundo do
 * bloco ou do slide); senão preto ou branco, o que ler melhor.
 */
function legible(measured: string | undefined, behind: string): string {
  const cor = measured ?? "#111111";
  if (contraste(cor, behind) >= 3) return cor;
  return contraste("#ffffff", behind) >= contraste("#111111", behind) ? "#ffffff" : "#111111";
}

/** Letra do nome da marca no lugar do logo: 42% da altura da caixa (em cqw). */
/** Abaixo disto (em cqw) o nome da marca no rodapé não se lê. */
const NOME_LEGIVEL = 1.6;

/** O nome cabe legível na largura da caixa? Senão, a peça assina com as iniciais. */
function nomeCabe(width: number, name: string): boolean {
  // 0,62 em por letra: nome em negrito ou em maiúsculas é mais largo que a média
  return width / Math.max(1, name.length * 0.62) >= NOME_LEGIVEL;
}

/** "Meu Querido Petshop" → "MQ" (as iniciais das duas primeiras palavras). */
function iniciais(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((palavra) => palavra.slice(0, 1).toUpperCase())
    .join("");
}

function signSize(height: number, ratio: number, width?: number, name?: string): number {
  // 0,6 da altura da caixa: com 0,42 o nome num rodapé baixo (3% do slide) ficava
  // minúsculo; a letra pode passar um pouco da caixa, que é só a medida do logo original
  const pelaAltura = Math.round(height * ratio * 0.6 * 10) / 10;
  // o nome inteiro cabe na largura da caixa (≈0,56 em por letra): nunca corta letra
  // ("Meu Querido Petsho", 12/11/2026)
  const pelaLargura =
    width && name ? Math.floor((width / Math.max(1, name.length * 0.56)) * 10) / 10 : Infinity;
  return Math.max(1.4, Math.min(pelaAltura, pelaLargura));
}

/**
 * A imagem que a pessoa pôs num "lugar de imagem" do modelo (bucket `renders`):
 * inteira e centrada na caixa, sem fundo, igual com ou sem as cores da marca.
 * O <img> existe antes do endereço assinado chegar porque o export espera todo
 * <img> do slide carregar; se o arquivo não existe mais, o lugar fica vazio em
 * vez de travar o export.
 */
function SlotImage({
  path,
  box,
  blend,
}: {
  path: string;
  box: CSSProperties;
  /** ilustração da IA em fundo branco ou preto puro: mistura com o slide e o fundo dela some */
  blend?: SlotBlend;
}) {
  const url = useSignedUrl("renders", path);
  if (url.isError) return null;
  return (
    <div className="via-ref-block via-ref-slot" data-blend={blend} style={box}>
      <img src={url.data ?? undefined} alt="" crossOrigin="anonymous" />
    </div>
  );
}

/**
 * O slide inteiro numa imagem (bucket renders), cobrindo o slide. Monta já sem
 * endereço para o export esperar por ela (waitForExportNodes espera toda <img>
 * carregar). Até ela carregar, uma capa cobre o slide (nunca a planta à mostra).
 * Se o endereço ou o arquivo falharem, sai, fica a planta e uma marca
 * escondida que o export lê para dar erro em vez de exportar a planta. O texto
 * da planta continua embaixo, no DOM, para quem lê a tela com leitor.
 */
function SlideInteiroImagem({
  path,
  onFalha,
}: {
  path: string;
  /** avisa o slide quando a imagem não carrega (e quando volta a carregar) */
  onFalha: (falhou: boolean) => void;
}) {
  const url = useSignedUrl("renders", path);
  // o endereço que não carregou: endereço novo (assinado de novo) tenta de novo
  const [falhou, setFalhou] = useState<string | null>(null);
  // a última imagem que apareceu inteira na tela (arquivo e endereço)
  const [pronta, setPronta] = useState<{ path: string; src: string } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const quebrou = url.isError || (Boolean(url.data) && falhou === url.data);
  useEffect(() => {
    onFalha(quebrou);
  }, [quebrou, onFalha]);
  useEffect(() => () => onFalha(false), [onFalha]);
  // imagem que o navegador já tinha pronta antes do React ouvir o load (antes de
  // pintar: sem um quadro de skeleton sobre imagem que já está ali)
  useLayoutEffect(() => {
    const img = imgRef.current;
    if (url.data && img?.complete && img.naturalWidth > 0) setPronta({ path, src: url.data });
  }, [url.data, path]);
  // o export procura esta marca: slide que devia sair em imagem e não carregou não exporta a planta calado
  if (quebrou) return <span data-inteiro-falhou="" data-export-exclude="" hidden />;
  const carregou = Boolean(url.data) && pronta?.src === url.data;
  // Enquanto a imagem de agora não chegou, nada de pintar a planta (o desenho de
  // antes) por baixo: na primeira vez, skeleton; numa troca de imagem (a mudança
  // do slide entrou), a imagem de antes desfocada com o símbolo da SUBIDO; no
  // mesmo arquivo assinado de novo, a de antes nítida. Fora do PNG exportado.
  const anterior = !carregou && pronta ? pronta : null;
  const trocando = anterior !== null && anterior.path !== path;
  return (
    <>
      <img
        ref={imgRef}
        data-inteiro=""
        alt=""
        crossOrigin="anonymous"
        src={url.data ?? undefined}
        onLoad={(e) => {
          // só a imagem de agora: um load atrasado da de antes não tira a capa
          const el = e.currentTarget;
          const src = el.currentSrc || el.src;
          if (url.data && el.naturalWidth > 0 && src === url.data) {
            setPronta({ path, src: url.data });
          }
        }}
        onError={() => setFalhou(url.data ?? null)}
        style={COBRE_O_SLIDE}
      />
      {carregou ? null : (
        <div
          data-export-exclude=""
          data-inteiro-carregando=""
          aria-busy="true"
          // fundo opaco: o skeleton da marca é um véu leve, e a planta não pode aparecer
          style={{
            ...COBRE_O_SLIDE,
            zIndex: 4,
            overflow: "hidden",
            background: "var(--via-surface)",
          }}
        >
          <span className="sr-only">Carregando a imagem do slide</span>
          {anterior ? (
            <img
              alt=""
              crossOrigin="anonymous"
              src={anterior.src}
              style={{
                ...COBRE_O_SLIDE,
                zIndex: 0,
                ...(trocando ? { filter: "blur(14px)", transform: "scale(1.08)" } : null),
              }}
            />
          ) : (
            <Skeleton className="absolute inset-0 size-full rounded-none" />
          )}
          {trocando ? (
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="flex size-24 items-center justify-center rounded-full bg-white/90 text-[var(--via-text-primary)]">
                <Spinner className="size-14" />
              </span>
            </span>
          ) : null}
        </div>
      )}
    </>
  );
}

const COBRE_O_SLIDE: CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 3,
  width: "100%",
  height: "100%",
  objectFit: "cover",
};

const isImageBlock = (block: PlanBlock) => block.papel === "foto" || block.papel === "grafico";

function ReferenceContent({
  reference,
  blocks,
  brand,
  imageUrl,
  fallbackFont,
  ratio,
  backgroundPath,
  photoSlot,
  photoCutout,
}: {
  /** a caixa que recebe a foto do slide; as outras caixas de foto não desenham (peça antiga: todas) */
  photoSlot?: string | null;
  /** a foto é um recorte sem fundo: fica por cima das formas, inteira na caixa */
  photoCutout?: boolean;
  reference: NonNullable<TweetCardSlide["reference"]>;
  blocks: Record<string, string>;
  brand: TweetCardBrand;
  imageUrl: string | null;
  fallbackFont: string;
  /** altura ÷ largura do slide, para os grafismos não deformarem */
  ratio: number;
  /** arte de fundo criada no estilo do modelo (bucket `renders`) */
  backgroundPath?: string | null;
}) {
  // A arte de fundo é da peça inteira: o endereço assinado fica em cache por
  // caminho, então todos os slides (e o export) reaproveitam a mesma consulta.
  const background = useSignedUrl("renders", backgroundPath ?? null).data ?? null;
  const { fontes, usar_marca: marca } = reference;
  // peças antigas: sublinhado solto vira estilo do texto e o texto que invadia a foto encolhe
  const antiga = useMemo(() => restoreDecorativeArrows(tidyPlan(reference.plan)), [reference.plan]);
  // Peça de versão 4: as correções de desenho de 14/11/2026 (carousel-reference-draw.ts).
  // Peça de versão 2 ou 3, inclusive a aprovada, é desenhada como sempre foi.
  const corrigido = desenhoCorrigido(reference.versao);
  // Só desenho: alinhar itens irmãos e tirar o texto de baixo do ícone mudam a
  // planta, e isso é feito uma vez na criação dela (no servidor). Aqui desfaria a
  // edição que a pessoa pediu no slide.
  const plan = useMemo(() => {
    if (!corrigido) return antiga;
    // "+" ou "=" desenhado antes de um texto que já começa com o mesmo sinal: não repete
    const grafismos = (antiga.grafismos ?? []).filter(
      (g) =>
        !(
          g.tipo === "icone" &&
          sinalRepetido(
            { x: g.x ?? 0, y: g.y ?? 0, l: g.l ?? 0, a: g.a ?? 0 },
            sinalDoIcone(g.d),
            antiga.blocos,
            blocks,
          )
        ),
    );
    return { ...antiga, grafismos };
  }, [antiga, corrigido, blocks]);
  // ornamento de sinal que não será desenhado (o texto vizinho já o traz)
  const sinalOculto = (block: PlanBlock) =>
    corrigido &&
    block.papel === "ornamento" &&
    sinalRepetido(block, sinalDe(block.glifo), plan.blocos, blocks);
  // O que limita a abertura lateral de um texto: na versão 4, também painéis e
  // ícones desenhados como grafismo. Sinal que não é desenhado não segura ninguém.
  const limites = useMemo(
    () =>
      corrigido
        ? [
            ...plan.blocos.filter(
              (b) =>
                !(
                  b.papel === "ornamento" && sinalRepetido(b, sinalDe(b.glifo), plan.blocos, blocks)
                ),
            ),
            ...limitesDosGrafismos(plan.grafismos ?? []),
          ]
        : plan.blocos,
    [corrigido, plan, blocks],
  );
  const fontOfBlock = (block: PlanBlock) =>
    fontOf(block.fonte ? (block.fonte === "texto" ? "texto" : "manchete") : block.papel);
  const fontOf = (papel: string) =>
    marca
      ? papel === "texto"
        ? "var(--font-body)"
        : "var(--font-display)"
      : `"${papel === "texto" ? fontes.texto : fontes.titulo}", ${fallbackFont}`;
  // Forma preenchida (círculo atrás da seta, caixa atrás do texto) fica ATRÁS
  // do texto; por cima, escondia a seta e o texto da caixa (Petz, 11/11/2026).
  const filled = (plan.grafismos ?? []).filter(isFilledShape);
  const strokes = (plan.grafismos ?? []).filter((g) => !isFilledShape(g));
  const graphicColor = marca ? "var(--accent)" : undefined;
  // a cor que fica atrás dos blocos: o papel da marca ou o fundo da planta
  const slideBackground = marca ? artInk(brand.palette).paper : plan.fundo;
  // Assinatura em cartão de perfil (estilo tweet): foto do perfil, nome e @ são três
  // blocos. Caixa quase quadrada é o avatar (logo da marca ou a inicial); das
  // largas, a primeira é o nome e a segunda o @. Antes a marca assinava uma vez
  // por slide e o nome em negrito do cartão sumia (13/11/2026).
  const ehAvatar = (block: PlanBlock) => {
    const proporcao = (block.a * ratio) / Math.max(0.1, block.l);
    return proporcao > 0.6 && proporcao < 1.6;
  };
  const assinaturas = plan.blocos.filter((b) => b.papel === "assinatura");
  const avatar = assinaturas.find(ehAvatar);
  // só é cartão quando o nome (e o @) ficam AO LADO do avatar, na altura dele:
  // logo no canto com o @ no rodapé continua sendo a assinatura de sempre
  const largas = avatar
    ? assinaturas
        .filter(
          (b) =>
            !ehAvatar(b) &&
            b.x >= avatar.x + avatar.l * 0.8 &&
            b.x <= avatar.x + avatar.l + 15 &&
            b.y + b.a > avatar.y - 1 &&
            b.y < avatar.y + avatar.a + 1,
        )
        .sort((a, b) => a.y - b.y)
        .map((b) => b.id)
    : [];
  const primeiroAvatar = avatar?.id;
  const primeiraAssinatura = assinaturas[0]?.id;
  const ehRecorte = (block: PlanBlock) => Boolean(photoCutout) && block.id === photoSlot;
  // peça de versão 4: a foto de dentro de um cartão preenchido não some atrás dele
  const cartaoDe = (block: PlanBlock) =>
    corrigido && isImageBlock(block) && !ehRecorte(block)
      ? cartaoDaFoto(block, plan.blocos, plan.grafismos ?? [])
      : null;
  const drawBlock = (block: PlanBlock) => {
    const box: CSSProperties = {
      left: `${block.x}%`,
      top: `${block.y}%`,
      width: `${block.l}%`,
      height: `${block.a}%`,
      borderRadius: block.raio ? `${block.raio}cqw` : undefined,
    };
    if (block.papel === "foto" && photoSlot && block.id !== photoSlot) return null;
    if (block.papel === "foto" || block.papel === "grafico") {
      // a foto fica dentro do slide: caixa medida além da borda saía cortada embaixo
      const dentro: CSSProperties = {
        ...box,
        width: `${Math.min(block.l, 100 - Math.max(0, block.x))}%`,
        height: `${Math.min(block.a, 100 - Math.max(0, block.y))}%`,
      };
      const recorte = photoCutout && block.id === photoSlot;
      return (
        <div
          key={block.id}
          className={recorte ? "via-ref-block via-ref-cutout" : "via-ref-block via-ref-photo"}
          style={dentro}
        >
          {imageUrl ? <img src={imageUrl} alt="" crossOrigin="anonymous" /> : null}
          {block.papel === "foto" && block.degrade && !recorte ? (
            // a foto some na cor do fundo de agora, como no original (sem corte seco)
            <div
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                pointerEvents: "none",
                // com as cores da marca, o fundo real é o papel da marca (claro ou tinta)
                background: `linear-gradient(${FADE_DIRECTION[block.degrade]}, transparent 50%, ${marca ? "var(--paper)" : (cartaoDe(block)?.fundo ?? plan.fundo)} 100%)`,
              }}
            />
          ) : null}
        </div>
      );
    }
    if (block.papel === "imagem") {
      // lugar de imagem da marca (decisão de 12/11/2026): o espaço é RESERVADO.
      // Sem imagem escolhida, a peça não desenha nada ali e o resto do slide
      // fica onde a planta mediu (os blocos têm posição própria; nada sobe
      // para ocupar o lugar).
      return block.imagem?.path ? (
        <SlotImage
          key={block.id}
          path={block.imagem.path}
          box={box}
          // só mistura quando o fundo de agora é do mesmo lado (claro ou escuro)
          // do fundo para o qual a ilustração foi criada; senão, fica como está
          blend={
            block.imagem.mescla && slotBlend(slideBackground) === block.imagem.mescla
              ? block.imagem.mescla
              : undefined
          }
        />
      ) : null;
    }
    if (block.papel === "forma") {
      return (
        <div
          key={block.id}
          className="via-ref-block"
          style={{ ...box, backgroundColor: marca ? "var(--accent)" : block.fundo }}
        />
      );
    }
    if (block.papel === "assinatura") {
      // cartão de perfil: avatar + nome (+ @). Fora dele, a marca assina uma vez
      // por slide (o original às vezes tinha duas etiquetas iguais)
      const cartao = Boolean(primeiroAvatar) && largas.length > 0;
      if (!cartao && block.id !== primeiraAssinatura) return null;
      if (cartao && block.id !== primeiroAvatar && !largas.slice(0, 2).includes(block.id)) {
        return null;
      }
      if (cartao && block.id === primeiroAvatar) {
        // sem conta escolhida (F2): sem logo nem nome, o avatar não sai (era um círculo vazio)
        if (!brand.logoUrl && !iniciais(brand.name)) return null;
        const atrasAvatar = block.fundo ?? plan.fundo;
        return (
          <div
            key={block.id}
            className="via-ref-block via-ref-sign via-ref-avatar"
            style={{
              ...box,
              borderRadius: "999px",
              overflow: "hidden",
              backgroundColor: brand.logoUrl ? undefined : marca ? "var(--accent)" : "#e5e7eb",
              color: marca ? "var(--on-accent)" : legible(undefined, atrasAvatar),
              justifyContent: "center",
              fontFamily: fontOf("manchete"),
              fontWeight: 700,
              fontSize: `${signSize(block.a, ratio) * 0.7}cqw`,
            }}
          >
            {brand.logoUrl ? (
              <img src={brand.logoUrl} alt="" crossOrigin="anonymous" />
            ) : (
              // monograma das iniciais (combinado com o Samuel): "Meu Querido Petshop" → MQ
              iniciais(brand.name)
            )}
          </div>
        );
      }
      if (cartao) {
        // a primeira larga é o nome (no peso medido do original); a segunda, o @
        const ehNome = block.id === largas[0];
        const texto = ehNome ? brand.name : brand.handle ? `@${brand.handle}` : "";
        if (!texto) return null;
        const atrasNome = block.fundo ?? plan.fundo;
        return (
          <div
            key={block.id}
            className="via-ref-block via-ref-sign"
            data-ref-block={block.id}
            data-size={signSize(block.a, ratio, block.l, texto)}
            style={{
              ...box,
              fontFamily: fontOf(ehNome ? "manchete" : "texto"),
              fontSize: `${signSize(block.a, ratio, block.l, texto)}cqw`,
              fontWeight: ehNome ? (block.peso ?? 700) : 400,
              backgroundColor: block.fundo ? (marca ? "var(--accent)" : block.fundo) : undefined,
              color: marca
                ? "var(--ink)"
                : ehNome
                  ? legible(block.cor, atrasNome)
                  : legible(block.cor ?? "#6b7280", atrasNome),
              justifyContent: "flex-start",
              whiteSpace: "nowrap",
            }}
          >
            {texto}
          </div>
        );
      }
      if (brand.logoUrl) {
        return (
          <div key={block.id} className="via-ref-block via-ref-sign" style={box}>
            <img src={brand.logoUrl} alt="" crossOrigin="anonymous" />
          </div>
        );
      }
      // Sem logo, o nome da marca no lugar dele: sobre o fundo do bloco quando
      // ele tem um, na cor que lê melhor, e encolhido até caber na caixa. Sem
      // isso o nome saía escuro sobre a caixa escura e transbordava (Petz, 11/11).
      const atras = block.fundo ?? plan.fundo;
      // O logo do original era um símbolo pequeno e o nome inteiro não cabe legível
      // na caixa dele ("Meu Querido Petshop" saiu com letra de 0,77% da largura,
      // 13/11/2026): a marca assina com as iniciais, no tamanho da caixa do logo.
      // só em peça nova (versão 3): as antigas, inclusive as aprovadas, ficam como foram criadas
      if ((reference.versao ?? 1) >= 3 && !nomeCabe(block.l, brand.name)) {
        const sigla = iniciais(brand.name);
        const letra = Math.max(
          NOME_LEGIVEL + 0.4,
          Math.min(block.a * ratio * 0.8, block.l / Math.max(1, sigla.length * 0.7)),
        );
        return (
          <div
            key={block.id}
            className="via-ref-block via-ref-sign"
            style={{
              ...box,
              overflow: "visible",
              fontFamily: fontOf("manchete"),
              fontSize: `${letra.toFixed(2)}cqw`,
              fontWeight: 800,
              letterSpacing: "0.02em",
              whiteSpace: "nowrap",
              backgroundColor: block.fundo ? (marca ? "var(--accent)" : block.fundo) : undefined,
              color: marca
                ? block.fundo
                  ? "var(--on-accent)"
                  : "var(--ink)"
                : legible(undefined, atras),
              justifyContent:
                block.alinhamento === "esquerda"
                  ? "flex-start"
                  : block.alinhamento === "direita"
                    ? "flex-end"
                    : "center",
            }}
          >
            {sigla}
          </div>
        );
      }
      return (
        <div
          key={block.id}
          className="via-ref-block via-ref-sign"
          data-ref-block={block.id}
          data-size={signSize(block.a, ratio, block.l, brand.name)}
          style={{
            ...box,
            // a fonte do título do modelo (a do CSS é a da marca, que destoava no meio da peça)
            fontFamily: fontOf("manchete"),
            fontSize: `${signSize(block.a, ratio, block.l, brand.name)}cqw`,
            backgroundColor: block.fundo ? (marca ? "var(--accent)" : block.fundo) : undefined,
            color: marca
              ? block.fundo
                ? "var(--on-accent)"
                : "var(--ink)"
              : legible(undefined, atras),
            // centralizado na caixa (o logo do original costuma ficar no meio, entre
            // linhas); só encosta num lado quando a planta mediu esse alinhamento
            justifyContent:
              block.alinhamento === "esquerda"
                ? "flex-start"
                : block.alinhamento === "direita"
                  ? "flex-end"
                  : "center",
            // uma linha só: o ajuste encolhe a letra até o nome caber na largura
            whiteSpace: "nowrap",
          }}
        >
          {brand.name}
        </div>
      );
    }
    if (block.papel === "ornamento") {
      // versão 4: sinal que o texto vizinho já traz no começo não é desenhado de novo
      if (sinalOculto(block)) return null;
      const atras = block.fundo ?? plan.fundo;
      return (
        <div
          key={block.id}
          className="via-ref-block via-ref-text via-ref-glyph"
          data-ref-block={block.id}
          data-size={block.tamanho ?? 8}
          data-role="ornamento"
          style={{
            ...box,
            fontFamily: fontOf("manchete"),
            fontSize: `${block.tamanho ?? 8}cqw`,
            fontWeight: block.peso ?? 700,
            textAlign: ALIGN[block.alinhamento ?? "centro"],
            color: marca ? "var(--accent)" : legible(block.cor, atras),
            backgroundColor: block.fundo ? (marca ? "var(--paper)" : block.fundo) : undefined,
          }}
        >
          {block.glifo ?? ""}
        </div>
      );
    }
    if (!TEXT_BLOCKS.has(block.papel)) return null;
    // legenda da foto ou crédito que a peça deixou vazio: nada a desenhar (nem a etiqueta vazia)
    if (block.conteudo && !(blocks[block.id] ?? "").trim()) return null;
    const filled = Boolean(block.fundo);
    // versão 4: fundo quase da cor do painel que envolve o texto não é desenhado (virava faixa)
    const pintaFundo =
      filled && !(corrigido && fundoDoPainel(block, plan.blocos, plan.grafismos ?? []));
    // versão 4: selo (etiqueta curta com fundo) fica numa linha e encolhe até caber
    const selo = corrigido && ehSelo(block, blocks[block.id] ?? "");
    // Peça de versão 3 com o bloco medido no original: o desenho segue a medida
    // (corpo, entrelinha, caixa das linhas). Senão, o caminho de antes.
    const medido = (reference.versao ?? 1) >= 3 && Boolean(block.medida);
    const tamanho = block.tamanho ?? 4;
    const passo = leadingOf(block) * tamanho;
    // A cor da letra foi medida sobre o que havia atrás dela no original (às
    // vezes uma foto). Aqui o fundo é a cor chapada do bloco ou do slide: se
    // a letra não contrasta com ela, vale preto ou branco, o que ler melhor.
    const atras = block.fundo ?? plan.fundo;
    const legivel = legible(block.cor, atras);
    const traco = block.sublinhado;
    // Caixa de destaque (palavra com fundo): abraça o texto novo. A largura medida era
    // a da palavra do original, e uma palavra mais curta ficava num bloco branco largo
    // ("IAS", 12/11/2026). Ancora pelo alinhamento medido e não passa da caixa.
    // Só palavra/etiqueta curta abraça o texto; parágrafo (texto) sobre painel de cor
    // mantém a caixa medida, senão o painel encolhia junto com as linhas.
    const abraca = filled && block.papel !== "texto";
    // palavra seguinte na mesma linha logo à direita (mesma altura de caixa): a caixa
    // encosta nela, sem buraco no meio. Alinhamento centro medido não é trocado.
    const colaNaDireita =
      abraca &&
      block.alinhamento !== "centro" &&
      plan.blocos.some(
        (o) =>
          o.id !== block.id &&
          TEXT_BLOCKS.has(o.papel) &&
          Math.abs(o.y - block.y) < 1 &&
          Math.abs(o.a - block.a) < 1.5 &&
          o.x >= block.x + block.l - 1 &&
          o.x <= block.x + block.l + 6,
      );
    // `max-content` + teto na largura medida: a largura não depende do espaço até a
    // borda do slide (com `fit-content` e o `left` deslocado, a caixa estreitava e
    // quebrava a palavra cedo)
    // A caixa medida é justa na tinta: abre para o lado livre, conforme o
    // alinhamento. Uma linha só abre até onde houver espaço (título que no
    // original cabia numa linha continua numa linha); parágrafo abre só 6%.
    const lateral = (() => {
      if (!medido || filled) return null;
      const livre = folgaLateral(block, limites);
      if (corrigido) {
        // a caixa já entra na da imagem ao lado: não abre mais para esse lado
        const imagem = ladosComImagem(block, plan.blocos);
        if (imagem.esquerda) livre.esquerda = 0;
        if (imagem.direita) livre.direita = 0;
      }
      const teto = (block.linhas ?? 2) <= 1 ? 100 : block.l * 0.06;
      const al = block.alinhamento ?? "esquerda";
      if (al === "centro") {
        const cada = Math.min(livre.esquerda, livre.direita, teto / 2);
        return { left: `${block.x - cada}%`, width: `${block.l + cada * 2}%` };
      }
      if (al === "direita") {
        const abre = Math.min(livre.esquerda, teto);
        return { left: `${block.x - abre}%`, width: `${block.l + abre}%` };
      }
      return { width: `${block.l + Math.min(livre.direita, teto)}%` };
    })();
    const destaque: CSSProperties = abraca
      ? {
          width: "max-content",
          maxWidth: `${block.l}%`,
          paddingInline: "0.3em",
          ...(colaNaDireita || block.alinhamento === "direita"
            ? { left: "auto", right: `${100 - (block.x + block.l)}%` }
            : block.alinhamento === "centro"
              ? { left: `${block.x + block.l / 2}%`, transform: "translateX(-50%)" }
              : null),
        }
      : {};
    return (
      <div
        // O selo é ajustado fora do React (letra, largura, margem). Chave própria:
        // quando o bloco vira selo ou deixa de ser (texto editado), o nó nasce de
        // novo e não herda o ajuste do outro tipo.
        key={selo ? `${block.id}:selo` : block.id}
        className="via-ref-block via-ref-text"
        data-ref-block={block.id}
        data-size={tamanho}
        data-role={block.papel}
        data-h={block.a}
        data-fit={medido ? "medido" : undefined}
        // caixa na convenção "pilha de linhas" (a etiqueta fica com a caixa da pílula)
        data-box={medido && !filled ? "linhas" : undefined}
        // slide desta peça mais baixo que o do modelo: quanto tudo é comprimido na vertical
        data-squeeze={
          medido && reference.proporcao
            ? Math.min(1, ratio / reference.proporcao).toFixed(4)
            : undefined
        }
        data-kind={medido ? block.medida : undefined}
        data-pitch={medido ? passo.toFixed(3) : undefined}
        // mesmo estilo (medida, tamanho, peso): se um encolhe, os irmãos acompanham
        data-style={
          selo
            ? `selo|${block.id}`
            : medido
              ? `${block.medida}|${tamanho}|${(block.peso ?? 400) >= 600 ? "forte" : "leve"}`
              : undefined
        }
        data-selo={selo ? "" : undefined}
        // selo: a largura medida e quanto a caixa pode abrir antes de a letra passar de 60%
        data-w={selo ? block.l : undefined}
        data-selo-room={
          selo
            ? folgaDoSelo(
                colaNaDireita || block.alinhamento === "direita"
                  ? "direita"
                  : block.alinhamento === "centro"
                    ? "centro"
                    : "esquerda",
                folgaLateral(block, limites),
              )
            : undefined
        }
        // Peça de versão 2 (planta só da IA): a letra do parágrafo sobe até encher a
        // caixa. Com a tipografia medida isso não existe: o tamanho já é o do post.
        data-grow-max={
          !medido && (reference.versao ?? 1) >= 2
            ? tetoDaLetra(block, blocks[block.id] ?? "", ratio)
            : 1
        }
        // peça antiga (sem versão) fica como foi criada: a caixa não cresce
        data-room={
          // só texto corrido desce (manchete e rótulo ficam centrados na caixa medida)
          abraca || block.papel !== "texto" || (reference.versao ?? 1) < 2
            ? 0
            : espacoAbaixo(block, plan.blocos, plan.grafismos ?? [])
        }
        style={{
          ...box,
          ...lateral,
          ...destaque,
          fontFamily: fontOfBlock(block),
          fontSize: `${tamanho}cqw`,
          // a entrelinha medida, como passo entre linhas de base. Hastes e pernas
          // passam da caixa de linha em entrelinha justa: não são cortadas
          ...(medido
            ? { lineHeight: `${passo.toFixed(3)}cqw`, ...(filled ? null : { overflow: "visible" }) }
            : null),
          fontWeight: block.peso ?? 700,
          textAlign: ALIGN[block.alinhamento ?? "esquerda"],
          textTransform: block.caixa_alta ? "uppercase" : undefined,
          letterSpacing: block.espacamento ? `${block.espacamento}em` : undefined,
          color: marca ? (filled ? "var(--on-accent)" : "var(--ink)") : legivel,
          backgroundColor: pintaFundo ? (marca ? "var(--accent)" : block.fundo) : undefined,
          ...(selo ? { whiteSpace: "nowrap", lineHeight: 1 } : null),
          ...(traco
            ? {
                textDecorationLine: "underline",
                textDecorationColor: marca ? "currentColor" : traco.cor,
                textDecorationThickness: `max(1px, ${traco.espessura}cqw)`,
                textUnderlineOffset: "0.2em",
              }
            : null),
        }}
      >
        {(() => {
          const texto = blocks[block.id] ?? "";
          // peso do trecho em negrito: um degrau acima do texto do bloco
          const forte = Math.min(900, Math.max(700, (block.peso ?? 400) + 300));
          // destaque legível: com a marca, a cor de acento (nunca sobre o próprio acento);
          // sem a marca, a cor medida quando contrasta com o fundo de trás
          const corDestaque = !block.destaque
            ? undefined
            : marca
              ? filled
                ? undefined
                : "var(--accent)"
              : legible(block.destaque, block.fundo ?? plan.fundo);
          // versão 4: a pontuação vai num trecho próprio, para colar na palavra
          const rico = corrigido ? richTextComPontuacao : richText;
          // um span só: manchete e rótulo são flex em coluna e cada trecho viraria uma linha
          // bloco medido: o miolo é um bloco só, e a altura dele é a pilha de linhas
          // (é por ela que o ajuste sabe se o texto cabe)
          if (!block.marcador) {
            return medido ? (
              <div data-ref-inner="">{rico(texto, corDestaque, forte)}</div>
            ) : (
              <span>{rico(texto, corDestaque, forte)}</span>
            );
          }
          // lista: o símbolo do original e o recuo (o texto quebra alinhado ao item)
          const itens = texto.split("\n").map((item, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                gap: "0.45em",
                // lista medida: o espaço entre itens é o do original (zero quando o passo já é o do item)
                marginTop: i ? (medido ? `${block.entre_itens ?? 0}em` : "0.35em") : 0,
                justifyContent:
                  block.alinhamento === "centro"
                    ? "center"
                    : block.alinhamento === "direita"
                      ? "flex-end"
                      : "flex-start",
              }}
            >
              <span aria-hidden="true" style={{ flex: "none", textDecorationLine: "none" }}>
                {block.marcador}
              </span>
              <span style={{ minWidth: 0 }}>{rico(item, corDestaque, forte)}</span>
            </div>
          ));
          return medido ? <div data-ref-inner="">{itens}</div> : itens;
        })()}
      </div>
    );
  };
  return (
    <div
      className="via-ref"
      style={{ backgroundColor: marca ? "var(--paper)" : plan.fundo }}
      data-brand-colors={marca ? "on" : "off"}
    >
      {/* arte de fundo por baixo de tudo; com as cores da marca ela não entra.
          O <img> existe mesmo sem endereço: o export espera ele carregar. */}
      {backgroundPath && !marca ? (
        <img className="via-ref-bg" src={background ?? undefined} alt="" crossOrigin="anonymous" />
      ) : null}
      {/* camadas: foto, formas preenchidas, caixas de forma, o recorte (por cima do
          cartão, como a figura que espia no original), texto e ornamentos, e as linhas */}
      {plan.blocos
        .filter((block) => isImageBlock(block) && !ehRecorte(block) && !cartaoDe(block))
        .map(drawBlock)}
      <PlanGraphics graphics={filled} ratio={ratio} color={graphicColor} />
      {/* a foto que mora dentro de um cartão preenchido vem logo por cima dele: do
          cartão desenhado como grafismo aqui; do cartão em bloco, depois dele. As
          formas seguintes (véu, faixa) continuam por cima da foto. */}
      {plan.blocos.filter((block) => cartaoDe(block) && !cartaoDe(block)?.id).map(drawBlock)}
      {plan.blocos
        .filter((block) => block.papel === "forma")
        .flatMap((forma) => [
          drawBlock(forma),
          ...plan.blocos.filter((block) => cartaoDe(block)?.id === forma.id).map(drawBlock),
        ])}
      {plan.blocos.filter(ehRecorte).map(drawBlock)}
      {plan.blocos
        .filter((block) => !isImageBlock(block) && block.papel !== "forma")
        .map(drawBlock)}
      <PlanGraphics graphics={strokes} ratio={ratio} color={graphicColor} />
    </div>
  );
}
