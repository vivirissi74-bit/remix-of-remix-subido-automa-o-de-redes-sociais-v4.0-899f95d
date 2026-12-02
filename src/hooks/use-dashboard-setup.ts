import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { supabase } from "@/integrations/supabase/client";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { useOnboardingProgress, type SetupFlowStep } from "@/hooks/use-onboarding";
import { useZernioAccounts } from "@/hooks/use-zernio";

// ---------------------------------------------------------------------------
// Primeiros passos — estado consolidado da conta para a faixa do Dashboard.
// App neutro (F4, 22/11/2026): Conexões (Zernio e ao menos uma conta) → Criar →
// Publicar, sem a leitura da marca. Lê a chave do Zernio, as contas e as
// contagens de peças/publicações. Cada passo aponta para o passo do fluxo único
// (`SetupFlow`, modal) que o resolve.
// ---------------------------------------------------------------------------

// Os mesmos passos do fluxo único (`SetupFlow`), com os mesmos nomes: o Início e
// o modal não podem contar histórias diferentes (revisão de 11/11/2026).
export type SetupStepId = "conexoes" | "criar" | "publicar";

export type SetupStepTo = "/config" | "/" | "/biblioteca";

export interface SetupStep {
  id: SetupStepId;
  label: string;
  done: boolean;
  to: SetupStepTo;
  /** Passo do `SetupFlow` que resolve este item; `null` = navegar para `to`. */
  flowStep: SetupFlowStep | null;
}

export interface DashboardSetup {
  isLoading: boolean;
  steps: SetupStep[];
  doneCount: number;
  next: SetupStep | null;
  allDone: boolean;
}

function useCount(table: "published_posts", since: string | null = null, enabled = true) {
  return useQuery({
    queryKey: ["dashboard", "count", table, since],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<number> => {
      let query = supabase
        .from(table)
        .select("id", { count: "exact", head: true })
        .eq("status", "published");
      if (since) query = query.gte("created_at", since);
      const { count, error } = await query;
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
  });
}

/**
 * Peças que a PESSOA criou. As três amostras do teste de tom de instâncias antigas
 * (job com `timings.sample`) não contam: com elas, "Criar" aparecia feito sem
 * ninguém ter criado nada.
 */
function useOwnPieceCount(since: string | null, enabled = true) {
  return useQuery({
    queryKey: ["dashboard", "count", "own-pieces", since],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<number> => {
      let query = supabase
        .from("content_pieces")
        .select("id, job:generation_jobs(timings)")
        .order("created_at", { ascending: false })
        .limit(200);
      if (since) query = query.gte("created_at", since);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data ?? []).filter((row) => {
        const timings = (row as { job?: { timings?: unknown } | null }).job?.timings;
        return !(
          timings &&
          typeof timings === "object" &&
          (timings as { sample?: unknown }).sample === true
        );
      }).length;
    },
  });
}

export function useDashboardSetup(): DashboardSetup {
  const onboarding = useOnboardingProgress();
  const secrets = useSecretStatus();
  const zernioKey = secrets.data?.includes("ZERNIO_API_KEY") ?? false;
  const accounts = useZernioAccounts(zernioKey);
  // F4: as contagens não cortam mais pela data da leitura da marca
  const pieces = useOwnPieceCount(null);
  const published = useCount("published_posts", null);

  const isLoading =
    onboarding.isLoading ||
    secrets.isLoading ||
    (zernioKey && accounts.isLoading) ||
    pieces.isLoading ||
    published.isLoading;

  return useMemo(() => {
    // Chave salva e ao menos uma conta conectada. Se a lista não puder ser lida
    // (proxy fora), a chave basta — a faixa não pode travar por isso.
    const conexoesDone = zernioKey && (accounts.isSuccess ? accounts.data.length > 0 : true);
    const pieceDone = (pieces.data ?? 0) > 0;
    const publishDone = (published.data ?? 0) > 0;
    // fluxo (F4): 1 Conexões · 4 Criar · 5 Publicar (os números gravados não mudam)
    const steps: SetupStep[] = [
      { id: "conexoes", label: "Conexões", done: conexoesDone, to: "/config", flowStep: 1 },
      { id: "criar", label: "Criar", done: pieceDone, to: "/", flowStep: 4 },
      { id: "publicar", label: "Publicar", done: publishDone, to: "/biblioteca", flowStep: 5 },
    ];
    const doneCount = steps.filter((s) => s.done).length;
    const next = steps.find((s) => !s.done) ?? null;
    return { isLoading, steps, doneCount, next, allDone: next === null };
  }, [isLoading, zernioKey, accounts.isSuccess, accounts.data, pieces.data, published.data]);
}
