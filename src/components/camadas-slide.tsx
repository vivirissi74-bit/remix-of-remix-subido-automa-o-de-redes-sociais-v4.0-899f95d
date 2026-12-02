// Slide de modelo de referência desenhado EM CAMADAS (15/11/2026): o HTML que a
// IA fez a partir do slide original (adapted_content.camadas), com o texto e as
// imagens da peça nos lugares. Ver src/lib/camadas.ts.
//
// Fica por cima do desenho da planta, dentro do `.via-slide` (tamanho de tela,
// 540 de largura): aparece quando o encaixe foi conferido. Enquanto isso, um
// skeleton opaco cobre o slide (24/11/2026, teste do Lote 64: ao trocar de slide, a
// planta embaixo aparecia por 1–2 s com outro desenho, outro ícone). O skeleton
// fica fora do export (data-export-exclude), que espera o data-camadas-pronto.
// Sem esmaecer de propósito: o export copia a opacidade do momento. O
// desenho tem 1080 de largura e é reduzido na mesma escala; o PNG exportado sai
// em 1080. `data-camadas-pronto` diz ao export que o encaixe já foi conferido.

import { useQueries } from "@tanstack/react-query";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { useSignedUrl } from "@/hooks/use-storage";
import { brandFontsReady, loadBrandFonts } from "@/lib/brand-fonts";
import {
  ajustarEncaixe,
  caberNaCaixa,
  desenhoDaArte,
  enderecoChegando,
  esperarFontesDoDesenho,
  garantirContraste,
  preencherCamadas,
  sanearCamadas,
  type CamadasDoSlide,
} from "@/lib/camadas";
import {
  imagemDeFundoDasCamadas,
  marcarCaixasDasImagens,
  marcarGrafismos,
} from "@/lib/ajuste-manual";
import { signedUrl } from "@/lib/signed-url";

/** A conferência de contraste nunca segura o slide mais que isto. */
const CONTRASTE_PRAZO_MS = 4000;

interface Props {
  camadas: CamadasDoSlide;
  blocos: Record<string, string>;
  /** a foto do slide (já assinada pelo chamador) */
  imageUrl: string | null;
  backgroundPath: string | null;
  /** lugares de imagem da marca: id do bloco → caminho no bucket renders */
  lugares: Record<string, string>;
  /** largura do slide na tela (540) */
  largura: number;
  /** posição do slide: separa os ids de SVG de cada slide na mesma página */
  indice: number;
}

export function CamadasSlide({
  camadas,
  blocos,
  imageUrl,
  backgroundPath,
  lugares,
  largura,
  indice,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [pronto, setPronto] = useState(false);
  const fundoAssinado = useSignedUrl("renders", backgroundPath);
  const fundo = fundoAssinado.data ?? null;
  const ids = Object.keys(lugares).sort();
  const assinadas = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["signed-url", "renders", lugares[id]],
      staleTime: 3300 * 1000,
      queryFn: () => signedUrl("renders", lugares[id], 3600),
    })),
  });
  const urlsDosLugares = assinadas.map((q) => q.data ?? "").join("|");
  // lugar sem endereço leva a imagem vazia (que conta como carregada): enquanto um
  // endereço ainda chega, o slide não fica pronto, senão o export sai sem a imagem
  const chegando = enderecoChegando([backgroundPath ? fundoAssinado : null, ...assinadas]);
  const imagens = useMemo(() => {
    const out: Record<string, string | null> = { foto: imageUrl, fundo };
    const urls = urlsDosLugares.split("|");
    ids.forEach((id, k) => (out[`lugar-${id}`] = urls[k] || null));
    return out;
    // ids vem de `lugares`, que já entra pela lista de urls
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageUrl, fundo, urlsDosLugares]);
  const escala = largura / camadas.largura;
  const html = camadas.html;
  // a imagem que cobre o desenho inteiro: no ajuste à mão, só corte e zoom
  const fundoDoDesenho = imagemDeFundoDasCamadas(html, camadas.largura, camadas.altura);
  const fontes = camadas.fontes.join("|");
  const textos = JSON.stringify(blocos);

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let vivo = true;
    setPronto(false);
    host.removeAttribute("data-camadas-pronto");
    host.innerHTML = sanearCamadas(html);
    const raiz = host.firstElementChild as HTMLElement | null;
    const marcarPronto = () => {
      if (!vivo || chegando) return;
      host.setAttribute("data-camadas-pronto", "1");
      setPronto(true);
    };
    if (!raiz) {
      marcarPronto();
      return;
    }
    raiz.style.transform = `scale(${escala})`;
    raiz.style.transformOrigin = "top left";
    preencherCamadas(raiz, JSON.parse(textos) as Record<string, string>, imagens, `c${indice}`);
    // ajuste à mão: a imagem que se move vai com a caixa dela (a de fundo tem só corte
    // e zoom), e cada grafismo solto (aspas, linha, selo, número) ganha um nome
    marcarCaixasDasImagens(raiz, fundoDoDesenho);
    marcarGrafismos(raiz);
    const familias = fontes ? fontes.split("|") : [];
    loadBrandFonts(...familias);
    void brandFontsReady(...familias)
      .catch(() => undefined)
      .then(async () => {
        if (!vivo) return;
        // as faces que o desenho usa de fato (peso, estilo, subset), antes de medir: a
        // prévia e o export medem com a mesma letra
        await esperarFontesDoDesenho(raiz);
        if (!vivo) return;
        if (desenhoDaArte(raiz)) {
          // o desenho da arte: cada texto cabe na caixa onde a imagem tinha o texto. As
          // caixas já não se cruzam, e a medida é em px do layout: a mesma em qualquer
          // largura de contêiner (o encaixe geral mede na tela e varia com a escala)
          caberNaCaixa(raiz);
        } else {
          ajustarEncaixe(raiz);
        }
        // texto que não se lê sobre o que está atrás dele troca de cor; se a conferência
        // falhar ou demorar, o slide aparece como está
        await Promise.race([
          garantirContraste(raiz).catch((e) => {
            console.warn("[camadas] contraste não conferido", e);
          }),
          new Promise((r) => setTimeout(r, CONTRASTE_PRAZO_MS)),
        ]);
        marcarPronto();
      });
    return () => {
      vivo = false;
    };
  }, [html, fontes, escala, textos, imagens, indice, chegando, fundoDoDesenho]);

  return (
    <>
      <div
        ref={hostRef}
        data-camadas=""
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 2,
          overflow: "hidden",
          width: largura,
          height: camadas.altura * escala,
          visibility: pronto ? "visible" : "hidden",
        }}
      />
      {pronto ? null : (
        // o desenho ainda monta (endereços, letras, contraste): o padrão de carregamento,
        // nunca a planta de baixo com outro desenho; fora do export
        <div
          data-export-exclude=""
          data-camadas-carregando=""
          aria-busy="true"
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 3,
            overflow: "hidden",
            background: "var(--via-surface)",
          }}
        >
          <span className="sr-only" role="status">
            Carregando o slide
          </span>
          <Skeleton className="absolute inset-0 size-full rounded-none" />
        </div>
      )}
    </>
  );
}
