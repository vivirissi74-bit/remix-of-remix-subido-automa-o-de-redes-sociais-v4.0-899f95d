// "Confirmei os dados" (IA2, revisão de 23/11/2026): a ação `confirmar_dados` do
// edit-slide troca cada "[VERIFICAR: X]" por "X" no que vai ao ar e cria a versão
// "Com as suas mudanças" (a mesma lista das versões do Claude e do ajuste à mão),
// com a trava do updated_at que a tela tinha.
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { invalidatePieces } from "@/hooks/use-content-pieces";
import { supabase } from "@/integrations/supabase/client";
import { getFunctionErrorMessage } from "@/lib/edge-functions";
import { pecasKeys } from "@/queries/pecas";

export interface DadosConfirmados {
  versao_em_uso: string;
  numero: number;
  /** a versão que guarda a peça de antes, para o Desfazer */
  versao_antes: string | null;
  trocados: number;
}

export function useConfirmarDados(pieceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ visto }: { visto: string }): Promise<DadosConfirmados> => {
      const { data, error } = await supabase.functions.invoke("edit-slide", {
        body: { action: "confirmar_dados", piece_id: pieceId, visto },
      });
      if (error)
        throw new Error(await getFunctionErrorMessage(error, "Não deu para confirmar os dados."));
      return data as DadosConfirmados;
    },
    onSuccess: async () => {
      // a peça (texto, slides, versões e a base) e as listas mostram o estado de agora
      invalidatePieces(queryClient, pieceId);
      await queryClient.invalidateQueries({ queryKey: pecasKeys.item(pieceId) });
    },
  });
}

/**
 * O Desfazer do "Confirmei os dados": a mesma ação com `desfazer`, que volta a
 * versão de antes e também a base da peça (gancho, ideia e pendências), que a
 * troca de versão sozinha não volta.
 */
export function useDesfazerConfirmacao(pieceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<void> => {
      const { error } = await supabase.functions.invoke("edit-slide", {
        body: { action: "confirmar_dados", piece_id: pieceId, desfazer: true },
      });
      if (error) throw new Error(await getFunctionErrorMessage(error, "Não deu para desfazer."));
    },
    onSuccess: async () => {
      invalidatePieces(queryClient, pieceId);
      await queryClient.invalidateQueries({ queryKey: pecasKeys.item(pieceId) });
    },
  });
}
