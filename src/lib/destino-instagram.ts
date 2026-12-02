// ---------------------------------------------------------------------------
// Onde a peça ou o vídeo sai no Instagram: Feed (Reel, no vídeo), Story ou os dois
// (30/11/2026, decisão do Samuel). Textos da tela e leitura do estado de cada
// destino. As regras do envio estão em supabase/functions/_shared/instagram-destinos.ts.
// ---------------------------------------------------------------------------

import {
  destinoGravado,
  destinosDoPost,
  type DestinoInstagram,
  type EstadoDoDestino,
} from "../../supabase/functions/_shared/instagram-destinos";
import { humanizeError } from "@/lib/humanize-error";

export type { DestinoInstagram, EstadoDoDestino };
export { destinoGravado, destinosDoPost };

/** 'peca' = Feed · Story · Feed e Story; 'video' = Reel · Story · Reel e Story. */
export type TipoDoEnvio = "peca" | "video";

const PRINCIPAL: Record<TipoDoEnvio, string> = { peca: "Feed", video: "Reel" };

export const DESTINOS_NA_TELA: readonly DestinoInstagram[] = ["principal", "story", "ambos"];

/** O rótulo do chip. */
export function rotuloDoDestino(destino: DestinoInstagram, tipo: TipoDoEnvio): string {
  if (destino === "principal") return PRINCIPAL[tipo];
  if (destino === "story") return "Story";
  return `${PRINCIPAL[tipo]} e Story`;
}

/** O aviso sob a escolha (null no Feed/Reel). `quadros`: slides do carrossel. */
export function avisoDoDestino(destino: DestinoInstagram, quadros: number): string | null {
  if (destino === "principal") return null;
  const base = "O Story sai sem legenda e some em 24 horas.";
  return quadros > 1 ? `${base} Cada slide vira um story, na ordem.` : base;
}

/** "em 5 stories" / "no Story". */
function nosStories(quadros: number): string {
  return quadros > 1 ? `em ${quadros} stories` : "no Story";
}

/**
 * Onde sai, para a confirmação: "Sai no Feed e em 5 stories, na ordem."
 * `quadros`: quantas mídias viram story (slides do carrossel, telas dos Stories).
 */
export function fraseDoDestino(
  destino: DestinoInstagram,
  tipo: TipoDoEnvio,
  quadros: number,
): string {
  const principal = PRINCIPAL[tipo];
  const ordem = quadros > 1 ? ", na ordem" : "";
  if (destino === "principal") return `Sai no ${principal}.`;
  if (destino === "story") return `Sai ${nosStories(quadros)}${ordem}, sem legenda.`;
  return `Sai no ${principal} e ${nosStories(quadros)}${ordem}. O Story sai sem legenda.`;
}

export interface LinhaDoDestino {
  chave: "principal" | "story";
  /** "Feed", "Reel", "Story" ou "Stories" */
  rotulo: string;
  estado: "esperando" | "publicado" | "falhou" | "em parte";
  /** a frase do estado, com o motivo quando falhou */
  frase: string;
  url: string | null;
}

/**
 * O estado de cada destino, para mostrar um sem esconder o outro: uma linha do
 * Feed/Reel e uma dos stories (com quantos saíram e o motivo do que falhou).
 * Vazio com um destino só (o estado de sempre já diz tudo).
 */
export function linhasDosDestinos(
  destinos: readonly EstadoDoDestino[],
  tipo: TipoDoEnvio,
): LinhaDoDestino[] {
  if (destinos.length < 2) return [];
  const linhas: LinhaDoDestino[] = [];
  const principal = destinos.find((d) => d.tipo === "principal");
  if (principal) {
    linhas.push({
      chave: "principal",
      rotulo: PRINCIPAL[tipo],
      estado: principal.status,
      frase:
        principal.status === "publicado"
          ? "Publicado."
          : principal.status === "falhou"
            ? principal.erro
              ? `Não saiu: ${humanizeError(principal.erro)}`
              : "Não saiu."
            : "Saindo agora.",
      url: principal.url,
    });
  }
  const stories = destinos.filter((d) => d.tipo === "story");
  if (stories.length) {
    const no = stories.filter((d) => d.status === "publicado").length;
    const falharam = stories.filter((d) => d.status === "falhou");
    const esperando = stories.some((d) => d.status === "esperando");
    const estado: LinhaDoDestino["estado"] = esperando
      ? "esperando"
      : falharam.length === 0
        ? "publicado"
        : no === 0
          ? "falhou"
          : "em parte";
    const erro = falharam.find((d) => d.erro)?.erro ?? null;
    const motivo = erro ? humanizeError(erro) : null;
    const quais = falharam
      .map((d) => d.quadro)
      .filter((q): q is number => q !== null)
      .join(", ");
    let frase: string;
    if (estado === "publicado") {
      frase = stories.length > 1 ? `${stories.length} stories publicados.` : "Publicado.";
    } else if (estado === "esperando") {
      frase =
        stories.length > 1
          ? `Saindo agora: ${no} de ${stories.length} publicados.`
          : "Saindo agora.";
    } else if (estado === "falhou") {
      frase = `${stories.length > 1 ? "Nenhum story saiu" : "Não saiu"}${motivo ? `: ${motivo}` : "."}`;
    } else {
      frase = `${no} de ${stories.length} publicados; ${quais ? (falharam.length > 1 ? `não saíram os stories ${quais}` : `não saiu o story ${quais}`) : "alguns não saíram"}${motivo ? `: ${motivo}` : "."}`;
    }
    linhas.push({
      chave: "story",
      rotulo: stories.length > 1 ? "Stories" : "Story",
      estado,
      frase,
      url: null,
    });
  }
  return linhas;
}

/**
 * O resumo de onde saiu, depois de publicar: "Publicado no Feed e em 5 stories".
 * null com um destino só ou sem nada no ar.
 */
export function resumoDoQueSaiu(
  destinos: readonly EstadoDoDestino[],
  tipo: TipoDoEnvio,
): string | null {
  if (destinos.length < 2) return null;
  const principal = destinos.find((d) => d.tipo === "principal" && d.status === "publicado");
  const stories = destinos.filter((d) => d.tipo === "story" && d.status === "publicado").length;
  const partes = [
    principal ? `no ${PRINCIPAL[tipo]}` : null,
    stories ? (stories > 1 ? `em ${stories} stories` : "no Story") : null,
  ].filter(Boolean);
  return partes.length ? `Publicado ${partes.join(" e ")}` : null;
}

/** O destino e quantos stories um envio leva, pelo estado dos destinos (null com um só). */
export function destinoDosDestinos(
  destinos: readonly EstadoDoDestino[],
): { destino: DestinoInstagram; quadros: number } | null {
  if (destinos.length < 2) return null;
  const quadros = destinos.filter((d) => d.tipo === "story").length;
  const principal = destinos.some((d) => d.tipo === "principal");
  if (!quadros) return null;
  return { destino: principal ? "ambos" : "story", quadros };
}
