import { humanizeError } from "@/lib/humanize-error";

// O aviso (webhook) que liga junto com a chave do Zernio e do Replicate: os
// textos da falha, sem bastidor, e o próximo passo quando o modal já fechou.

export type AvisoDaChave = "zernio" | "replicate";

export const NOME_DO_AVISO: Record<AvisoDaChave, string> = {
  zernio: "aviso de publicação",
  replicate: "aviso de conclusão",
};

// termos de bastidor que o servidor ainda devolve nessas ações
const BASTIDOR = /secret|vault|webhook|servi[cç]o|deploy|token|ambiente|responsável técnico/i;

/** O que houve, em português de tela. Mensagem de bastidor vira a frase genérica. */
export function mensagemDaFalhaDoAviso(error: unknown): string {
  const raw = error instanceof Error ? error.message : "";
  const texto = humanizeError(raw);
  if (!raw.trim() || BASTIDOR.test(texto)) {
    return "Não deu para ativar agora. Tente de novo em instantes.";
  }
  return texto;
}

/** Próximo passo quando a falha chega com o modal fechado (vai no toast). */
export function proximoPassoDoAviso(aviso: AvisoDaChave): string {
  return aviso === "zernio"
    ? "A chave foi salva. Abra o Zernio em Ajustes › Integrações e ative o aviso de publicação."
    : "A chave foi salva. Abra o Replicate em Ajustes › Integrações, Manutenção, e clique em Reconfigurar aviso.";
}
