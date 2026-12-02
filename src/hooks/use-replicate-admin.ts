import { useMutation } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { getFunctionError } from "@/lib/edge-functions";

// ---------------------------------------------------------------------------
// Ajustes › Integrações › Replicate: aviso de conclusão (webhook) e conferência
// do catálogo de modelos. As duas ações moram na função `generate-video`, que
// também guardava o motor antigo de Reel (saiu em 13/11/2026); só estas duas
// seguem em uso pela tela.
// ---------------------------------------------------------------------------

const NOT_DEPLOYED_MESSAGE =
  "O aviso de conclusão e a conferência dos modelos do Replicate não estão disponíveis nesta conta agora. Fale com o suporte.";

async function invokeReplicateAdmin<T>(
  body: Record<string, unknown>,
  fallback: string,
): Promise<T> {
  const { data, error } = await supabase.functions.invoke("generate-video", { body });
  if (error) {
    const status = (error as { context?: { status?: number } } | null)?.context?.status;
    if (status === 404) throw new Error(NOT_DEPLOYED_MESSAGE);
    const parsed = await getFunctionError(error, fallback);
    throw new Error(parsed.message);
  }
  return data as T;
}

export interface CatalogReportEntry {
  capability: string;
  model_id: string;
  ok: boolean;
  issues: string[];
}

export interface ValidateCatalogResult {
  checked: number;
  broken: number;
  report: CatalogReportEntry[];
}

/** Busca o signing secret no Replicate e grava no Vault (admin). */
export function useSetupReplicateWebhook() {
  return useMutation({
    mutationFn: async () =>
      invokeReplicateAdmin<{ ok: boolean; webhook_configured: boolean }>(
        { action: "setup" },
        "Não foi possível configurar o aviso de conclusão do Replicate. Tente de novo.",
      ),
  });
}

/** Confere slug, schema e placeholders de cada modelo ativo (admin). */
export function useValidateVideoCatalog() {
  return useMutation({
    mutationFn: async () =>
      invokeReplicateAdmin<ValidateCatalogResult>(
        { action: "validate_catalog" },
        "Não foi possível conferir os modelos do Replicate. Tente de novo.",
      ),
  });
}
