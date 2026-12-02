// ---------------------------------------------------------------------------
// Card de um modelo em Biblioteca › Modelos (20/11/2026). O card mostra o post
// original (capa e slides guardados em renders/reference-models/<id>/), só como
// miniatura para a pessoa reconhecer o estilo; nada disso entra numa peça.
// Aqui ficam as decisões puras do card: o motivo curto e o próximo passo de uma
// leitura que falhou.
// ---------------------------------------------------------------------------

import { humanizeError } from "@/lib/humanize-error";
import { needsPrintsAgain } from "../../supabase/functions/_shared/reference-resume";

export interface FailureSummary {
  /** o que aconteceu, numa frase curta */
  motivo: string;
  /** o próximo passo, como segue "Próximo:" na tela (o do servidor vai como veio) */
  proximo: string;
}

const MOTIVO_MAX = 90;

const curto = (texto: string): string => {
  const limpo = texto
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.:;,\s]+$/, "");
  return limpo.length > MOTIVO_MAX ? `${limpo.slice(0, MOTIVO_MAX - 1).trimEnd()}…` : limpo;
};

/**
 * Motivo e próximo passo de um modelo que não ficou pronto. A frase do servidor
 * pode já trazer "Próximo: …": o card separa as duas partes em vez de repetir.
 */
export function failureSummary(
  model: { platform: string; slide_paths?: string[] | null; error?: string | null },
  stalled: boolean,
  canRetry: boolean,
): FailureSummary {
  if (needsPrintsAgain(model)) {
    return {
      motivo: "As imagens enviadas não foram guardadas",
      proximo: "envie os prints de novo pelo Criar.",
    };
  }
  const retry = canRetry
    ? stalled
      ? "abra o modelo e clique em “Ler de novo”."
      : "abra o modelo e clique em “Tentar de novo”."
    : "peça a quem criou o modelo, ou a um administrador, para tentar de novo.";
  if (stalled) return { motivo: "A leitura parou no meio", proximo: retry };
  const erro = model.error?.trim() ? humanizeError(model.error) : "";
  const [antes, depois] = erro.split(/\s*Próximo:\s*/);
  const motivo = curto(antes ?? "") || "A análise não terminou";
  const proximoDoServidor = (depois ?? "").trim();
  return {
    motivo,
    // o próximo passo do servidor só vale para quem pode agir; os outros pedem
    proximo: proximoDoServidor && canRetry ? proximoDoServidor : retry,
  };
}
