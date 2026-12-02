// Ajuste à mão do slide (23/11/2026, docs/prototipos/editar-slide-manual.html):
// salvar é a ação `ajuste_manual` do edit-slide, que grava o ajuste nos slides e
// cria a versão "Com as suas mudanças" (a mesma lista das versões do Claude).
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { AjusteManual } from "@/lib/ajuste-manual";
import { getFunctionErrorMessage } from "@/lib/edge-functions";
import { pecasKeys } from "@/queries/pecas";

export function useSalvarAjusteManual(pieceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      ajustes,
      textos,
      visto,
    }: {
      ajustes: Record<string, AjusteManual | null>;
      /** textos escritos à mão: índice do slide → id do texto → texto */
      textos: Record<string, Record<string, string>>;
      /** updated_at da peça quando o ajuste abriu: o servidor recusa se ela mudou no meio */
      visto: string;
    }): Promise<{ versao_em_uso: string; numero: number; versao_antes: string | null }> => {
      const { data, error } = await supabase.functions.invoke("edit-slide", {
        body: { action: "ajuste_manual", piece_id: pieceId, visto, ajustes, textos },
      });
      if (error)
        throw new Error(await getFunctionErrorMessage(error, "Não deu para salvar o ajuste."));
      return data as { versao_em_uso: string; numero: number; versao_antes: string | null };
    },
    onSuccess: async () => {
      // a peça (slides e versões) e a lista da Biblioteca mostram o estado de agora
      await queryClient.invalidateQueries({ queryKey: pecasKeys.item(pieceId) });
      void queryClient.invalidateQueries({ queryKey: pecasKeys.todas() });
    },
  });
}
