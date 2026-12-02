import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { supabase } from "@/integrations/supabase/client";
import { definirCotacao } from "@/lib/custo-em-real";

// ---------------------------------------------------------------------------
// Carrega o dólar do dia (PTAX) para o app inteiro: a ação `cotacao` da
// provider-credits devolve a guardada e só busca no Banco Central quando ela
// venceu. Montado uma vez, no layout da área logada; quem mostra custo usa
// `useCotacao()` de lib/custo-em-real. Falhou: o app segue em dólar.
// ---------------------------------------------------------------------------

export const COTACAO_QUERY_KEY = ["cotacao-dolar"] as const;

export function useCarregarCotacao(enabled: boolean) {
  const query = useQuery({
    queryKey: COTACAO_QUERY_KEY,
    enabled,
    staleTime: 60 * 60_000,
    refetchInterval: 3 * 60 * 60_000,
    retry: 1,
    queryFn: async (): Promise<unknown> => {
      const { data, error } = await supabase.functions.invoke("provider-credits", {
        body: { action: "cotacao" },
      });
      if (error) throw new Error(error.message);
      return (data as { cotacao?: unknown } | null)?.cotacao ?? null;
    },
  });
  useEffect(() => {
    if (!query.isSuccess) return;
    // o catálogo de vídeo guarda as linhas cruas (src/queries/sessao.ts, L6) e as
    // telas formatam o preço com a cotação no render: nada a reler aqui
    definirCotacao(query.data);
  }, [query.isSuccess, query.data]);
}
