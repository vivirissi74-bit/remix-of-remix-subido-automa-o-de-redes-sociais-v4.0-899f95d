// Catálogo de formatos do criador (sem JSX): nome curto, ordem de leitura e
// o que sai de cada um. Compartilhado pelos chips da home e pelos ladrilhos
// de /criar.

import { CANAIS_DE_PECA, CHANNEL_TYPES, type ChannelType } from "@/hooks/use-channels";
import type { CarouselArt } from "@/lib/carousel-art";
import type { TweetCardAspect } from "@/lib/render-export";

/** Nome curto do formato (o catálogo tem o nome completo, "Instagram Post"). */
export const FORMAT_LABELS: Record<ChannelType, string> = {
  instagram_post: "Post",
  instagram_carousel: "Carrossel",
  instagram_stories: "Stories",
  instagram_reel: "Reel",
  x_post: "X",
  threads_post: "Threads",
  linkedin_post: "LinkedIn",
  facebook_post: "Facebook",
};

/** Ordem de leitura: Instagram primeiro (post → carrossel → stories → reel). */
export const FORMAT_ORDER: readonly ChannelType[] = [
  "instagram_post",
  "instagram_carousel",
  "instagram_stories",
  "instagram_reel",
  ...CHANNEL_TYPES.filter((type) => !type.startsWith("instagram_")),
];

/**
 * Formatos estáticos que o Criar oferece (peça de texto/arte): o Reel é vídeo e vive
 * no hub; X, Threads e Facebook saíram da tela (23/11/2026, CANAIS_DE_PECA).
 */
export const STATIC_FORMATS: readonly ChannelType[] = FORMAT_ORDER.filter((type) =>
  CANAIS_DE_PECA.includes(type),
);

/** Formatos das contas primeiro (F5: "Você publica aqui"), depois os outros. */
export function formatosEmOrdem(daConta: readonly ChannelType[]): ChannelType[] {
  const primeiro = STATIC_FORMATS.filter((type) => daConta.includes(type));
  return [...primeiro, ...STATIC_FORMATS.filter((type) => !daConta.includes(type))];
}

/**
 * O que você recebe, curto: o que o caminho de geração entrega de fato (os adapters
 * em _shared/adapters/* e o caminho editorial, _shared/editorial-carousel.ts). F5:
 * `channels.config` (slides, telas, proporção, posts por thread) não muda mais o que
 * sai, então o rótulo não o lê. O argumento `config` fica para os chamadores antigos.
 */
export function formatYield(
  type: ChannelType,
  _config: Record<string, unknown> | null | undefined,
  art: CarouselArt,
): string {
  const editorial = art.layout === "editorial";
  switch (type) {
    case "instagram_carousel":
      // editorial: capa + 6 a 8 de miolo + fecho
      return editorial ? "8–10 slides 4:5" : "7–10 slides 4:5";
    case "instagram_stories":
      return editorial ? "4–5 telas 9:16" : "3–6 telas 9:16";
    case "instagram_post":
      return editorial ? "1 imagem 4:5" : "1 imagem 1:1";
    case "x_post":
    case "threads_post":
      return "Post + thread de até 4";
    case "linkedin_post":
      return "Texto + card 1:1";
    case "facebook_post":
      return "Texto + imagem 1:1";
    case "instagram_reel":
      return "Vídeo 9:16";
  }
}

/** Tempo típico de geração (texto + arte), arredondado para cima. */
export const FORMAT_MINUTES: Record<ChannelType, number> = {
  instagram_carousel: 3,
  instagram_stories: 2,
  instagram_post: 1,
  instagram_reel: 5,
  x_post: 1,
  threads_post: 1,
  linkedin_post: 1,
  facebook_post: 1,
};

/** Proporção da peça: o ladrilho centraliza a amostra no mesmo quadro 4:5. */
export function previewAspect(type: ChannelType, art: CarouselArt): TweetCardAspect {
  if (type === "instagram_stories") return "9:16";
  if (type === "x_post" || type === "threads_post" || type === "linkedin_post") return "1:1";
  if (type === "instagram_post" && art.layout !== "editorial") return "1:1";
  return "4:5";
}
