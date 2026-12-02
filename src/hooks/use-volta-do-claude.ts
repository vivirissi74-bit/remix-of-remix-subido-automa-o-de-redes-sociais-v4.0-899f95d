import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { invalidateConnectionQueries } from "@/hooks/use-connection-refresh";

import { postConnector } from "@/hooks/use-mcp-tokens";
import type { EstadoDaVolta } from "@/lib/conexao-do-claude";
import { conectorClaudeKeys } from "@/queries/conector-claude";

export interface VoltaDoClaude {
  estado: EstadoDaVolta;
  /** O endereço publicado do app (public_app), para o link da janela anônima. */
  app: string | null;
}

const ESTADOS: readonly EstadoDaVolta[] = ["nenhum", "esperando", "conectado", "nao_terminou"];

/** Só enquanto o Claude ainda pode estar voltando: confere de novo até o prazo vencer. */
const RECONFERIR_MS = 20_000;

/**
 * Diagnóstico depois da volta do claude.ai (Lote 67): só admin (o servidor recusa
 * os outros). Sem trabalho em andamento não relê sozinho; com um código emitido há
 * menos de 1 min ("esperando"), confere de novo até virar conectado ou não terminou.
 */
export function useVoltaDoClaude(enabled: boolean) {
  const queryClient = useQueryClient();
  const volta = useQuery({
    queryKey: conectorClaudeKeys.volta(),
    enabled,
    retry: false,
    // servidor em erro: não relê sem fim (volta com a aba ou a próxima ação)
    refetchInterval: (query) =>
      query.state.status === "error"
        ? false
        : query.state.data?.estado === "esperando"
          ? RECONFERIR_MS
          : false,
    queryFn: async (): Promise<VoltaDoClaude> => {
      const r = (await postConnector("/status", {})) as Record<string, unknown>;
      const estado = ESTADOS.includes(r.estado as EstadoDaVolta)
        ? (r.estado as EstadoDaVolta)
        : "nenhum";
      return { estado, app: typeof r.app === "string" ? r.app : null };
    },
  });
  // virou conectado com a tela aberta: relê os acessos e o "Claude conectado?" de toda
  // tela, para o cartão sair do passo 1 junto com a comemoração
  const antes = useRef<EstadoDaVolta | null>(null);
  const estado = volta.data?.estado ?? null;
  useEffect(() => {
    if (estado === "conectado" && antes.current !== null && antes.current !== "conectado")
      invalidateConnectionQueries(queryClient);
    if (estado) antes.current = estado;
  }, [estado, queryClient]);
  return volta;
}
