import { useQuery } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { DiscoDoBanco } from "@/lib/espaco";

/** O disco do banco (edge function espaco-disco, só admin). Relido a cada 5 min. */
export function useDbDisk(enabled: boolean) {
  return useQuery({
    queryKey: ["db-disk"],
    enabled,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async (): Promise<DiscoDoBanco> => {
      const { data, error } = await supabase.functions.invoke("espaco-disco", { body: {} });
      if (error) throw new Error(error.message);
      return data as DiscoDoBanco;
    },
  });
}
