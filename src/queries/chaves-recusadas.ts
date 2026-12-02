import { queryOptions } from "@tanstack/react-query";

import { lerAppSetting } from "@/hooks/use-app-settings";
import {
  chaveDoCarimbo,
  lerCarimbo,
  PROVEDORES_DA_CHAVE,
  type Carimbo,
  type ProvedorDaChave,
} from "../../supabase/functions/_shared/chave-recusada";

/**
 * Chaves de IA que o provedor recusou (app_settings `chave_recusada:<provedor>`,
 * gravado por _shared/llm.ts quando a chave venceu ou não vale, apagado quando ela
 * responde ou é trocada). Uma consulta para os três provedores; as três keys entram
 * no mesmo pedido de app_settings das outras leituras do instante (lerAppSetting).
 * Relida com as conexões: ao salvar ou apagar chave, ao voltar à aba e quando uma
 * recusa aparece na tela (useConnectionRefresh).
 */
export const chavesRecusadasKeys = {
  todas: () => ["chave-recusada"] as const,
};

export type ChavesRecusadas = Partial<Record<ProvedorDaChave, Carimbo>>;

export const chavesRecusadasOpcoes = () =>
  queryOptions({
    queryKey: chavesRecusadasKeys.todas(),
    staleTime: 30_000,
    queryFn: async (): Promise<ChavesRecusadas> => {
      const valores = await Promise.all(
        PROVEDORES_DA_CHAVE.map((provedor) => lerAppSetting(chaveDoCarimbo(provedor))),
      );
      const recusadas: ChavesRecusadas = {};
      PROVEDORES_DA_CHAVE.forEach((provedor, i) => {
        const carimbo = lerCarimbo(valores[i]);
        if (carimbo) recusadas[provedor] = carimbo;
      });
      return recusadas;
    },
  });
