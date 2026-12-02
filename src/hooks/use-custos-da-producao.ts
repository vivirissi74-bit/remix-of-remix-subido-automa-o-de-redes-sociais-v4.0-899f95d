import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import {
  custosDaProducao,
  inicioDoMes,
  type CustosDaProducao,
  type EdicaoDeCusto,
  type EtapaDeCusto,
  type PecaDeCusto,
  type VideoDeCusto,
} from "@/lib/custos-da-producao";

// ---------------------------------------------------------------------------
// O gasto do mês para a Produção do Início: peças (tokens de cada etapa em
// generation_jobs.timings, pelo preço conferido), vídeos (director_jobs.costs) e edições pelo
// Claude do servidor (video_edits.cost_usd). Leitura só; com algo andando,
// relê a cada 30 s para o "até agora" subir sem recarregar.
// ---------------------------------------------------------------------------

const LIMITE = 1000;

type PecaRow = Omit<PecaDeCusto, "etapas" | "amostra"> & {
  amostra: unknown;
  classifying: EtapaDeCusto | null;
  generating: EtapaDeCusto | null;
  judging: EtapaDeCusto | null;
};

type VideoRow = {
  id: string;
  status: string;
  created_at: string;
  brief: { title?: string; smp?: string; objetivo?: string } | null;
  plan: { concept?: string } | null;
  costs: VideoDeCusto["costs"];
  excluido: string | null;
};

export const CUSTOS_DA_PRODUCAO_KEY = ["custos-da-producao"] as const;

export function useCustosDaProducao() {
  return useQuery({
    queryKey: CUSTOS_DA_PRODUCAO_KEY,
    staleTime: 30_000,
    refetchInterval: (query) =>
      (query.state.data?.itens ?? []).some((item) => item.andando) ? 30_000 : false,
    queryFn: async (): Promise<CustosDaProducao> => {
      const desde = inicioDoMes().toISOString();
      const [pecas, videos, edicoes] = await Promise.all([
        supabase
          .from("generation_jobs")
          .select(
            "id, prompt, status, created_at, amostra:timings->sample, classifying:timings->classifying, generating:timings->generating, judging:timings->judging",
          )
          .gte("created_at", desde)
          .order("created_at", { ascending: false })
          .limit(LIMITE),
        supabase
          .from("director_jobs")
          .select("id, status, created_at, brief, plan, costs, excluido:config->>excluido_em")
          .gte("created_at", desde)
          .order("created_at", { ascending: false })
          .limit(LIMITE),
        supabase
          .from("video_edits")
          .select("created_at, cost_usd")
          .gte("created_at", desde)
          .order("created_at", { ascending: false })
          .limit(LIMITE),
      ]);
      if (pecas.error) throw new Error(pecas.error.message);
      if (videos.error) throw new Error(videos.error.message);
      const linhasDeVideo = (videos.data ?? []) as unknown as VideoRow[];
      // vídeo excluído sai da lista, mas o que ele gastou continua no mês
      const excluidos = new Set(linhasDeVideo.filter((v) => v.excluido).map((v) => v.id));
      const resultado = custosDaProducao({
        pecas: ((pecas.data ?? []) as unknown as PecaRow[]).map((p) => ({
          id: p.id,
          prompt: p.prompt,
          status: p.status,
          created_at: p.created_at,
          etapas: { classifying: p.classifying, generating: p.generating, judging: p.judging },
          amostra: p.amostra === true,
        })),
        videos: linhasDeVideo.map((v) => ({
          id: v.id,
          status: v.status,
          created_at: v.created_at,
          titulo: v.plan?.concept || v.brief?.title || v.brief?.smp || v.brief?.objetivo || "",
          costs: v.costs,
        })),
        // sem permissão de ler as edições (ou tabela antiga): o resto segue
        edicoes: edicoes.error ? [] : ((edicoes.data ?? []) as EdicaoDeCusto[]),
      });
      // bateu no limite: o mês tem mais do que foi lido e o total fica abaixo do real
      const cortado = [pecas.data, videos.data, edicoes.data].some(
        (d) => (d?.length ?? 0) >= LIMITE,
      );
      return {
        ...resultado,
        parcial: resultado.parcial || cortado,
        itens: resultado.itens.filter((i) => !excluidos.has(i.id)),
      };
    },
  });
}
