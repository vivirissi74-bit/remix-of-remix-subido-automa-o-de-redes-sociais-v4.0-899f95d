import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BRAND_AUTOPILOT_SETTING_KEY, useBrandAutopilotState } from "@/hooks/use-brand-autopilot";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";

// ---------------------------------------------------------------------------
// Site da marca: mora onde o onboarding já o grava
// (app_settings.brand_autopilot.input.site), que é de onde o Video Agent lê o
// site para montar o kit da marca na HeyGen. Um lugar só para ler e gravar:
// o bloco "Site da marca" e o ladrilho "Do seu site" usam este hook.
// ---------------------------------------------------------------------------

type Autopilot = { input?: { site?: unknown } & Record<string, unknown> } & Record<string, unknown>;

// Chave própria: useBrandAutopilotState guarda em ["app-settings", chave] só o
// estado com etapas (ou null). Dividir a chave com o valor cru fazia o fluxo de
// configuração achar que a leitura estava ativa depois de salvar só o site.
// Invalidar o prefixo ["app-settings", chave] relê as duas.
const QUERY_KEY = ["app-settings", BRAND_AUTOPILOT_SETTING_KEY, "bruto"] as const;

export function useSiteDaMarca() {
  const atual = useQuery({
    queryKey: QUERY_KEY,
    queryFn: async (): Promise<Autopilot | null> => {
      const { data, error } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", BRAND_AUTOPILOT_SETTING_KEY)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data?.value ?? null) as Autopilot | null;
    },
  });
  const queryClient = useQueryClient();
  // upsert: num remix novo sem a leitura automática da marca a linha ainda não existe
  const update = useMutation({
    mutationFn: async (value: Autopilot): Promise<void> => {
      const { error } = await supabase
        .from("app_settings")
        .upsert({ key: BRAND_AUTOPILOT_SETTING_KEY, value: value as Json }, { onConflict: "key" });
      if (error) throw new Error(error.message);
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["app-settings", BRAND_AUTOPILOT_SETTING_KEY] }),
  });
  const site = typeof atual.data?.input?.site === "string" ? atual.data.input.site : "";
  // a leitura da marca reescreve este valor a cada etapa: gravar no meio perderia o site
  // (o estado da leitura vive na chave do autopilot, atualizada a cada etapa)
  const estadoDaLeitura = useBrandAutopilotState();
  const lendoAMarca =
    atual.data?.status === "running" || estadoDaLeitura.data?.status === "running";

  /** Grava só o site, preservando o resto do valor. Recusa sem leitura confiável. */
  const salvar = (novo: string, opts?: Parameters<typeof update.mutate>[1]) => {
    if (!atual.isSuccess || lendoAMarca) return;
    const value: Autopilot = {
      ...(atual.data ?? {}),
      input: { ...(atual.data?.input ?? {}), site: novo },
    };
    update.mutate(value, opts);
  };

  return {
    site,
    carregando: atual.isLoading,
    erro: atual.isError,
    lendoAMarca,
    reler: () => void atual.refetch(),
    salvar,
    salvando: update.isPending,
  };
}
