import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { EspacoBruto } from "@/lib/espaco";

/** O espaço da instância (storage_overview, só admin). Relido a cada 5 min ou ao voltar à aba. */
export function useStorageOverview(enabled: boolean) {
  return useQuery({
    queryKey: ["storage-overview"],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<EspacoBruto> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- função nova, fora dos tipos gerados
      const { data, error } = await (supabase as any).rpc("storage_overview");
      if (error) throw new Error(error.message);
      return data as EspacoBruto;
    },
  });
}
