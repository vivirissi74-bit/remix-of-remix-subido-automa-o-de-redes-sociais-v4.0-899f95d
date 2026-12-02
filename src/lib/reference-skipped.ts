// ---------------------------------------------------------------------------
// Slides do post que NÃO entraram no modelo de referência. O modelo é feito só
// de imagens: slide em vídeo fica de fora, e também o que passa do limite de
// slides. A tela avisa quantos ficaram de fora e por quê, em vez de mostrar um
// modelo menor que o post sem explicação.
//
// O servidor grava os números em `analysis.videos_fora` e `analysis.imagens_fora`.
// Modelo lido antes disso só tem a frase em `analysis.problemas`: lemos dela.
// ---------------------------------------------------------------------------

export interface SkippedSlides {
  /** slides em vídeo */
  videos: number;
  /** slides de imagem além do limite do modelo */
  imagens: number;
}

interface AnalysisLike {
  videos_fora?: unknown;
  imagens_fora?: unknown;
  problemas?: unknown;
}

const VIDEO_NOTE = /^(\d+) slide\(s\) em vídeo ficaram de fora/;
const LIMIT_NOTE = /^(\d+) slide\(s\) ficaram de fora: o modelo guarda até/;

const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;

function fromNotes(problemas: unknown, pattern: RegExp): number {
  if (!Array.isArray(problemas)) return 0;
  for (const item of problemas) {
    const match = typeof item === "string" ? item.match(pattern) : null;
    if (match) return Number(match[1]);
  }
  return 0;
}

export function skippedSlides(analysis: AnalysisLike | null | undefined): SkippedSlides {
  return {
    videos: count(analysis?.videos_fora) ?? fromNotes(analysis?.problemas, VIDEO_NOTE),
    imagens: count(analysis?.imagens_fora) ?? fromNotes(analysis?.problemas, LIMIT_NOTE),
  };
}

/** A frase que o servidor guarda em `problemas` sobre slide de fora (a tela já diz com as próprias palavras). */
export const isSkippedNote = (problem: string): boolean =>
  VIDEO_NOTE.test(problem) || LIMIT_NOTE.test(problem);

const slides = (n: number) => (n === 1 ? "1 slide" : `${n} slides`);

/**
 * O aviso da tela: quantos ficaram de fora, por quê e o que fazer. `null`
 * quando o modelo tem todos os slides do post.
 */
export function skippedNotice(
  analysis: AnalysisLike | null | undefined,
  kept?: number | null,
): string | null {
  const { videos, imagens } = skippedSlides(analysis);
  if (!videos && !imagens) return null;
  const parts: string[] = [];
  if (videos) {
    parts.push(
      `${slides(videos)} em vídeo ${videos === 1 ? "ficou" : "ficaram"} de fora: o modelo é feito só de imagens.`,
    );
  }
  if (imagens) {
    parts.push(
      `${slides(imagens)} ${imagens === 1 ? "ficou" : "ficaram"} de fora porque ${imagens === 1 ? "passa" : "passam"} do limite de slides de um modelo.`,
    );
  }
  if (kept) parts.push(`O modelo ficou com ${slides(kept)}.`);
  if (videos) {
    parts.push("Para incluir um slide em vídeo, envie um print dele junto com os outros slides.");
  }
  return parts.join(" ");
}
