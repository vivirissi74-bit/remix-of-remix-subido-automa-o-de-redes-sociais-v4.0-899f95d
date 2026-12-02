import { useQuery } from "@tanstack/react-query";

import {
  MONTAGEM_CAPABILITIES,
  type MontagemCapability,
  montagemUsd,
  type PrecosDaMontagem,
  precoPorExecucao,
} from "@/lib/montagem-custo";
import { catalogoOpcoes, linhasDasCapacidades, type Catalogo } from "@/queries/sessao";

/** O passo final que o servidor usa (director-advance, COG_FFMPEG) e o preço dele no seed. */
const COG_FFMPEG = "magpai-app/cog-ffmpeg";
const PRECO_COG_FFMPEG_USD = 0.005;

/** Preços dos utilitários da montagem no servidor (primário ativo de cada um). */
export function usePrecosDaMontagem() {
  // fatia do catálogo da sessão (src/queries/sessao.ts): nenhum pedido novo (L6)
  return useQuery({
    ...catalogoOpcoes(),
    select: (catalogo: Catalogo): PrecosDaMontagem => {
      const data = linhasDasCapacidades(catalogo, MONTAGEM_CAPABILITIES);
      const precos: PrecosDaMontagem = {};
      for (const row of (data ?? []) as { capability: string; model_id: string; cost: unknown }[]) {
        const cap = row.capability as MontagemCapability;
        // o servidor só usa o cog-ffmpeg no passo final: outra linha de util_captions
        // (o autocaption do lote 66, num remix antigo) não é o que se paga
        if (cap === "util_captions" && row.model_id !== COG_FFMPEG) continue;
        if (precos[cap] != null) continue; // o primário vem primeiro
        const usd = precoPorExecucao(row.cost);
        if (usd != null) precos[cap] = usd;
      }
      // instância que nasceu antes do cog-ffmpeg não tem a linha (ou tem outra): o
      // servidor usa o modelo fixado no código, com este preço
      precos.util_captions ??= PRECO_COG_FFMPEG_USD;
      return precos;
    },
  });
}

/** Teto da montagem para o vídeo de cenas (null = sem estimativa ou carregando). */
export function useMontagemUsd(cenas: number, legenda: boolean): number | null {
  const { data } = usePrecosDaMontagem();
  return data ? montagemUsd(data, cenas, legenda) : null;
}
