import { useMutation, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { getFunctionErrorMessage } from "@/lib/edge-functions";
import { criarKeys } from "@/queries/criar";
import { pecasKeys } from "@/queries/pecas";

export async function excluir(kind: "piece" | "video" | "context", id: string): Promise<void> {
  const { error } = await supabase.functions.invoke("delete-content", { body: { kind, id } });
  if (error) throw new Error(await getFunctionErrorMessage(error, "Não deu para excluir."));
}

export function useDeletePiece() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (pieceId: string) => excluir("piece", pieceId),
    onSuccess: (_data, pieceId) => {
      queryClient.removeQueries({ queryKey: pecasKeys.item(pieceId) });
      for (const queryKey of [
        pecasKeys.todas(),
        pecasKeys.contagemDaEsteira(),
        pecasKeys.pendentes(),
        pecasKeys.agendadas(),
        // rascunho mais antigo do Início: o ponto do assistente também lê dele
        pecasKeys.rascunhoMaisAntigo(),
        // as peças do job na página da geração
        criarKeys.pecasDoJob(),
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });
}

export function useDeleteVideo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => excluir("video", jobId),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["director-jobs"] }),
  });
}
