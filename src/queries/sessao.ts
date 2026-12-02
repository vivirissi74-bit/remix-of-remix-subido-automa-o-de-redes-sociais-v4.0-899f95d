import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

/**
 * Dados fixos por sessão (camada de dados, passo 1; lentidão L6, 21/11/2026):
 * lidos uma vez e guardados (`staleTime: Infinity`). As telas tiram a sua fatia
 * por `select`, sem pedido novo. Relê quando a ação muda o dado (criar ou apagar
 * avatar e voz), ao voltar à aba (avatares e vozes) e quando o preparo da
 * instância muda algo; o catálogo muda por migration e fica no recarregar.
 * docs/camada-de-dados.md.
 */
export const sessaoKeys = {
  /** Chave do catálogo cru; o preço em real é formatado na tela, com a cotação do dia. */
  catalogo: () => ["video-models", "catalogo"] as const,
};

/** Linha do catálogo `video_models` (ativo), com as colunas do hub quando existem. */
export interface LinhaDoCatalogo {
  id: string;
  model_id: string;
  cost: unknown;
  limits: unknown;
  is_primary: boolean;
  required_inputs?: string[] | null;
  capability?: string | null;
  label?: string | null;
  provider?: string | null;
  tier?: string | null;
  experience?: string[] | null;
}

export interface Catalogo {
  linhas: LinhaDoCatalogo[];
  /** O banco tem as colunas do hub (provider, tier, experience)? */
  hub: boolean;
}

const COLUNAS_BASE = "id, model_id, capability, cost, limits, is_primary, required_inputs";
const COLUNAS_HUB = `${COLUNAS_BASE}, label, provider, tier, experience`;

/** Erro de coluna que ainda não existe (Postgres 42703 / PostgREST PGRST204). */
function colunaFaltando(error: { code?: string; message?: string }): boolean {
  return (
    error.code === "42703" ||
    error.code === "PGRST204" ||
    /column .* does not exist|could not find .* column/i.test(error.message ?? "")
  );
}

/** O catálogo inteiro (só os ativos), numa leitura por sessão. */
export const catalogoOpcoes = () =>
  queryOptions({
    queryKey: sessaoKeys.catalogo(),
    // catálogo vazio (lido antes do preparo do remix, ou preparo que falhou): vence
    // na hora, e a próxima tela relê; com modelos, fica a sessão inteira
    staleTime: (q) => ((q.state.data as Catalogo | undefined)?.linhas.length ? Infinity : 0),
    queryFn: async (): Promise<Catalogo> => {
      const hub = await supabase
        .from("video_models")
        .select(COLUNAS_HUB as "*")
        .eq("active", true);
      if (!hub.error) {
        return { linhas: (hub.data ?? []) as unknown as LinhaDoCatalogo[], hub: true };
      }
      if (!colunaFaltando(hub.error)) throw new Error(hub.error.message);
      // banco antes das colunas do hub: só as antigas
      const base = await supabase
        .from("video_models")
        .select(COLUNAS_BASE as "*")
        .eq("active", true);
      if (base.error) throw new Error(base.error.message);
      return { linhas: (base.data ?? []) as unknown as LinhaDoCatalogo[], hub: false };
    },
  });

/** Ordem do catálogo nas listas: primário primeiro, depois pelo id do modelo. */
export function primarioPrimeiro(a: LinhaDoCatalogo, b: LinhaDoCatalogo): number {
  if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
  return a.model_id < b.model_id ? -1 : a.model_id > b.model_id ? 1 : 0;
}

// ── Fatias do catálogo (puras e testadas contra o filtro antigo do banco) ──

/** Cena/vídeo do Replicate de uma capacidade (antes: eq capability + provider replicate). */
export function linhasDoReplicate(catalogo: Catalogo, capability: string): LinhaDoCatalogo[] {
  return catalogo.linhas
    .filter((l) => l.capability === capability && (!catalogo.hub || l.provider === "replicate"))
    .sort(primarioPrimeiro);
}

/** Modelos de uma experiência do hub (antes: experience cs {slug}); null sem as colunas do hub. */
export function linhasDaExperiencia(
  catalogo: Catalogo,
  experience: string,
): LinhaDoCatalogo[] | null {
  if (!catalogo.hub) return null;
  return catalogo.linhas.filter((l) => (l.experience ?? []).includes(experience));
}

/** Linhas de algumas capacidades, primário primeiro (antes: in capability, order is_primary desc). */
export function linhasDasCapacidades(
  catalogo: Catalogo,
  capacidades: readonly string[],
  provider?: string,
): LinhaDoCatalogo[] {
  return catalogo.linhas
    .filter(
      (l) =>
        capacidades.includes(l.capability ?? "") &&
        (provider === undefined || l.provider === provider),
    )
    .sort((a, b) => (a.is_primary === b.is_primary ? 0 : a.is_primary ? -1 : 1));
}
