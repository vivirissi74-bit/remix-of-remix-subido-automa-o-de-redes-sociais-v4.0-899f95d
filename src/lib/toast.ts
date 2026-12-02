import { toast as sonner } from "sonner";

import { trocaAChave } from "@/lib/chave-recusada";
import { humanizeError } from "@/lib/humanize-error";
import { openIntegration } from "@/lib/integration-modal";
import { chaveRecusadaNoTexto } from "../../supabase/functions/_shared/chave-recusada";

// `toast` do app: igual ao do sonner, mas a descrição de `toast.error` passa
// pelo humanizeError — vários pontos repassam `error.message` cru (Supabase em
// inglês, JSON de provedor, jargão interno) e assim nenhum chega à tela assim.
// O título também passa pelo humanizeError: vários pontos chamam
// `toast.error(err.message)` e a mensagem crua virava o título. Frase que já
// está boa passa intacta.
//
// Chave de IA vencida, inválida ou restrita (crua ou já traduzida): o toast
// ganha "Trocar a chave", que abre a integração ali mesmo (quem não é admin vê a
// quem pedir). Quem já passou uma ação fica com a dela.
const error: typeof sonner.error = (message, data) => {
  const integracao = trocaAChave(
    (typeof message === "string" ? chaveRecusadaNoTexto(message) : null) ??
      (typeof data?.description === "string" ? chaveRecusadaNoTexto(data.description) : null),
  );
  const comDescricao =
    data && typeof data.description === "string" && data.description.trim()
      ? { ...data, description: humanizeError(data.description) }
      : data;
  return sonner.error(
    typeof message === "string" ? humanizeError(message) : message,
    integracao && !data?.action
      ? {
          ...comDescricao,
          action: { label: "Trocar a chave", onClick: () => openIntegration(integracao) },
        }
      : comDescricao,
  );
};

/**
 * Erro que oferece a saída ali mesmo (heurística 9 de Nielsen): o que houve,
 * o que fazer e o botão "Tentar de novo".
 */
const retry = (message: string, data: { description?: string; onRetry: () => void }) =>
  error(message, {
    description: data.description,
    // chave ou modelo recusados: tentar de novo dá no mesmo. Com a chave, o botão é
    // "Trocar a chave"; com o modelo, a frase diz onde escolher outro
    ...((chaveRecusadaNoTexto(message) ?? chaveRecusadaNoTexto(data.description))
      ? {}
      : { action: { label: "Tentar de novo", onClick: data.onRetry } }),
  });

export const toast = Object.assign((...args: Parameters<typeof sonner>) => sonner(...args), {
  ...sonner,
  error,
  retry,
});
