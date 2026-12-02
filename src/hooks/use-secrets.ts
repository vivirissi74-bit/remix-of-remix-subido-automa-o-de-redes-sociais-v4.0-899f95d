import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { invalidateConnectionQueries } from "@/hooks/use-connection-refresh";
import type { StorableSecretName } from "@/hooks/use-app-settings";
import { supabase } from "@/integrations/supabase/client";
import { getFunctionErrorMessage } from "@/lib/edge-functions";

// ---------------------------------------------------------------------------
// Chaves das integrações (Ajustes › Integrações, Ajustes › IA e o passo Conexões
// do onboarding): salvar com conferência no provedor e desconectar. As duas
// ações terminam relendo TUDO o que diz "conectado ou não", para o contador, os
// selos e os botões mostrarem o estado de agora.
// ---------------------------------------------------------------------------

/** O que depende da conta de um provedor, além do estado de conexão. */
function invalidateAccountData(queryClient: QueryClient): void {
  invalidateConnectionQueries(queryClient);
  // a conferência da conta pode ter marcado vozes e apresentadores de outra conta
  void queryClient.invalidateQueries({ queryKey: ["brand-voices"] });
  void queryClient.invalidateQueries({ queryKey: ["avatars"] });
  // listas que vêm da conta do provedor (vozes, apresentadores, modelos ligados)
  void queryClient.invalidateQueries({ queryKey: ["voices"] });
  void queryClient.invalidateQueries({ queryKey: ["heygen"] });
  void queryClient.invalidateQueries({ queryKey: ["video-models"] });
}

export interface SaveSecretResult {
  /** salvo, mas com algo a fazer (ex.: a voz padrão não existe na conta da chave nova) */
  aviso: string | null;
  avisoLink: "vozes" | "avatares";
  /** salvo com ressalva (conta sem saldo, ou o provedor não respondeu ao teste): a frase para a tela */
  naoConferida: string | null;
}

/**
 * Grava uma chave: `store-secret {name, value}`. O servidor testa a chave no
 * provedor antes de gravar; chave recusada volta como erro (nada é salvo).
 */
export function useSaveSecret() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      name,
      value,
    }: {
      name: StorableSecretName;
      value: string;
    }): Promise<SaveSecretResult> => {
      const { data, error } = await supabase.functions.invoke("store-secret", {
        body: { name, value },
      });
      if (error) {
        throw new Error(
          await getFunctionErrorMessage(error, "Não foi possível salvar a chave. Tente de novo."),
        );
      }
      const body = data as {
        aviso?: unknown;
        aviso_link?: unknown;
        nao_conferida?: unknown;
      } | null;
      return {
        aviso: typeof body?.aviso === "string" && body.aviso ? body.aviso : null,
        avisoLink: body?.aviso_link === "avatares" ? "avatares" : "vozes",
        naoConferida:
          typeof body?.nao_conferida === "string" && body.nao_conferida ? body.nao_conferida : null,
      };
    },
    // também na falha: uma chave recusada não muda nada, mas a tela confirma o estado real
    onSettled: () => invalidateAccountData(queryClient),
  });
}

/**
 * Desconecta uma integração: remove cada chave dela (`store-secret
 * {action: "delete", name}`). Só admin; o servidor confere de novo.
 */
export function useDisconnectSecrets() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (names: StorableSecretName[]): Promise<void> => {
      for (const name of names) {
        const { data, error } = await supabase.functions.invoke("store-secret", {
          body: { action: "delete", name },
        });
        if (error) {
          throw new Error(
            await getFunctionErrorMessage(
              error,
              "Não deu para desconectar agora. Tente de novo em instantes.",
            ),
          );
        }
        // servidor antigo ignora a ação e responde outra coisa: não é "desconectado"
        if ((data as { removed?: unknown } | null)?.removed !== name) {
          throw new Error("Não deu para desconectar agora. Tente de novo em instantes.");
        }
      }
    },
    // falhou no meio? parte das chaves já saiu: a tela relê de qualquer jeito
    onSettled: () => invalidateAccountData(queryClient),
  });
}
