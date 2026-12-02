// Lote de fotos que parou no meio (a função caiu sem gravar falha): a tela percebe
// sozinha, sem recarregar, e pede ao servidor as fotos que faltam (ação
// `retomar_fotos` do edit-slide, pela IA inclusa, como a primeira leva). Sozinha, uma
// vez por peça nesta aba; depois (ou se não der), fica o botão para tentar de novo.

import { useEffect } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { getFunctionError } from "@/lib/edge-functions";
import { loteParado } from "@/lib/slide-edit";
import { useNow } from "@/hooks/use-context-stuck";

const RETOMADAS = new Set<string>();

export function useRetomarFotosParadas(
  pieceId: string | undefined,
  job: { status?: string; started_at?: string } | null | undefined,
) {
  const agora = useNow(job?.status === "running", 30_000);
  const parado = loteParado(job, agora);
  const queryClient = useQueryClient();
  const retomar = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.functions.invoke("edit-slide", {
        body: { action: "retomar_fotos", piece_id: id },
      });
      if (error) {
        const lido = await getFunctionError(error, "Não deu para retomar as fotos agora.");
        throw new Error(lido.message);
      }
    },
    onSuccess: (_d, id) => {
      void queryClient.invalidateQueries({ queryKey: ["piece", id] });
      void queryClient.invalidateQueries({ queryKey: ["pieces"] });
    },
  });
  const { mutate, isPending, reset } = retomar;
  // lote novo: o erro da tentativa anterior não vale mais
  const inicio = job?.started_at ?? "";
  useEffect(() => {
    reset();
  }, [inicio, reset]);
  useEffect(() => {
    // sozinha, uma vez por peça nesta aba: se a foto derrubar a função de novo, a
    // retomada não vira um ciclo a cada 10 minutos; fica o botão para a pessoa decidir
    if (!pieceId || !parado || RETOMADAS.has(pieceId) || isPending) return;
    RETOMADAS.add(pieceId);
    mutate(pieceId);
  }, [pieceId, parado, isPending, mutate]);
  return {
    parado,
    retomando: isPending,
    erro: retomar.isError ? retomar.error.message : null,
    tentarDeNovo: () => {
      if (pieceId && !isPending) mutate(pieceId);
    },
  };
}
