import type { QueryClient } from "@tanstack/react-query";

import { CREATE_JOB_STORAGE_KEY } from "@/components/criar/create-job-storage";
import { clearAssistantHistory } from "@/lib/assistant-request";
import { CREATE_REQUEST_STORAGE_KEY } from "@/lib/create-retry";
import { esquecerLiberacao } from "@/lib/guarda-do-app";

/**
 * O que é da pessoa e fica no navegador: a criação em andamento no Criar e o
 * pedido guardado para tentar de novo. O resto do localStorage é preferência da
 * aba ou estado da instância (onboarding), igual para todo mundo.
 */
export const CHAVES_DA_CONTA = [CREATE_JOB_STORAGE_KEY, CREATE_REQUEST_STORAGE_KEY] as const;

interface Armazenamento {
  removeItem(key: string): void;
}

/**
 * Nada da conta que saiu fica para a próxima nesta aba (revisão de segurança de
 * 21/11/2026): a conversa do assistente, o que as telas leram (React Query,
 * inclusive o papel de admin), a liberação da guarda e o que a pessoa deixou no
 * localStorage. Vale para "Sair", sessão que expirou e conta trocada sem sair.
 */
export function limparDadosDaConta(
  queryClient: QueryClient,
  armazenamento: { local?: Armazenamento; sessao?: Parameters<typeof clearAssistantHistory>[0] } = {
    local: typeof window !== "undefined" ? window.localStorage : undefined,
    sessao: typeof window !== "undefined" ? window.sessionStorage : undefined,
  },
): void {
  if (armazenamento.sessao) clearAssistantHistory(armazenamento.sessao);
  for (const chave of CHAVES_DA_CONTA) {
    try {
      armazenamento.local?.removeItem(chave);
    } catch {
      // sem storage: nada guardado
    }
  }
  esquecerLiberacao();
  queryClient.clear();
}

/** Última conta que abriu o app neste navegador (só o id). */
export const ULTIMA_CONTA_KEY = "ce-ultima-conta";

interface ArmazenamentoLocal extends Armazenamento {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * A aba foi fechada sem "Sair" e outra conta entrou depois: o que a anterior
 * deixou no localStorage sai antes de a tela ler. O cache em memória já nasceu
 * vazio nesta aba, então só o localStorage é limpo.
 */
export function conferirContaDoNavegador(
  userId: string,
  local: ArmazenamentoLocal | undefined = typeof window !== "undefined"
    ? window.localStorage
    : undefined,
): void {
  if (!local) return;
  try {
    const anterior = local.getItem(ULTIMA_CONTA_KEY);
    if (anterior && anterior !== userId) {
      for (const chave of CHAVES_DA_CONTA) local.removeItem(chave);
    }
    local.setItem(ULTIMA_CONTA_KEY, userId);
  } catch {
    // sem storage: nada guardado
  }
}
