import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import {
  claudeRequestState,
  isConnectorOnlyOpen,
  isEditActive,
  type VideoEdit,
} from "@/hooks/use-video-edit";
import { supabase } from "@/integrations/supabase/client";
import { useTrabalhoAtivo } from "@/hooks/use-trabalho-ativo";
import { ouvirTabela } from "@/lib/realtime-central";
import { andamentoDoClaude } from "@/lib/video-edit-claude";

// ---------------------------------------------------------------------------
// Selo da capa em Vídeos para a última edição de cada vídeo pronto: o motor
// editando, o Claude da pessoa montando, ou o pedido parado esperando o Claude
// (ou uma resposta da pessoa). Uma leitura só para a lista inteira; a
// edição de um vídeo aberto continua em use-video-edit.ts.
// ---------------------------------------------------------------------------

export type EditBadgeKind = "editando" | "esperando_claude" | "pergunta" | "sem_noticia";

export interface EditBadge {
  kind: EditBadgeKind;
  label: string;
  /** a pessoa precisa agir (abrir o Claude ou responder): sobe na galeria */
  needsPerson: boolean;
}

type EditRow = Pick<VideoEdit, "status" | "analysis"> & { source_id: string; created_at: string };

/**
 * Selo da edição mais recente de um vídeo, ou null quando não há nada em andamento.
 * Com o Claude montando, a mesma conta do editor (video-edit-claude.ts): sem
 * notícia dele há 20 min (ou com a fala dele por último), o selo não diz "Editando…".
 */
export function editBadge(
  edit: (Pick<VideoEdit, "status" | "analysis"> & { created_at?: string }) | null | undefined,
  now = Date.now(),
): EditBadge | null {
  if (!edit) return null;
  if (isEditActive(edit as VideoEdit)) {
    return { kind: "editando", label: "Editando…", needsPerson: false };
  }
  const claude = claudeRequestState(edit, now);
  if (claude === "montando") {
    const andamento = andamentoDoClaude(
      { created_at: edit.created_at ?? new Date(now).toISOString(), analysis: edit.analysis },
      now,
    );
    if (andamento.semNoticiaMin !== null) {
      return { kind: "sem_noticia", label: "Sem notícia do seu Claude", needsPerson: true };
    }
    if (andamento.falouPorUltimo) {
      return { kind: "sem_noticia", label: "Seu Claude mandou uma mensagem", needsPerson: true };
    }
    return { kind: "editando", label: "Editando…", needsPerson: false };
  }
  if (claude === "esperando") {
    return { kind: "esperando_claude", label: "Esperando o seu Claude", needsPerson: true };
  }
  if (claude === "pergunta") {
    return { kind: "pergunta", label: "Seu Claude perguntou algo", needsPerson: true };
  }
  return null;
}

/**
 * A última edição de cada vídeo (linhas já em ordem do mais novo ao mais
 * antigo). Igual a useLatestVideoEdit: a linha aberta pelo conector sem pedido
 * não conta.
 */
export function latestEditByJob(rows: EditRow[]): Map<string, EditRow> {
  const out = new Map<string, EditRow>();
  for (const row of rows) {
    if (out.has(row.source_id) || isConnectorOnlyOpen(row)) continue;
    out.set(row.source_id, row);
  }
  return out;
}

const COLUMNS = "source_id, status, analysis, created_at";

/** Selos de edição dos vídeos listados (só os prontos podem ser editados). */
export function useVideoEditBadges(jobIds: string[]): Map<string, EditBadge> {
  const queryClient = useQueryClient();
  const ids = useMemo(() => [...jobIds].sort(), [jobIds]);
  const enabled = ids.length > 0;
  const trabalho = useTrabalhoAtivo();

  useEffect(() => {
    if (!enabled) return;
    // a tabela já está na publicação do Realtime (seed-instancia.sql)
    // canal único da aba (lib/realtime-central.ts): só escuta com trabalho andando
    return ouvirTabela("video_edits", "*", () => {
      void queryClient.invalidateQueries({ queryKey: ["video-edit-badges"] });
    });
  }, [enabled, queryClient]);

  const query = useQuery({
    queryKey: ["video-edit-badges", ids],
    enabled,
    retry: false,
    // o pedido parado vira "esperando" quando a reserva do Claude vence, sem evento;
    // só com trabalho andando (L4)
    refetchInterval: (q) =>
      trabalho || (q.state.data ?? []).some((row) => row.status === "suggested") ? 60_000 : false,
    queryFn: async (): Promise<EditRow[]> => {
      const { data, error } = await supabase
        .from("video_edits")
        .select(COLUMNS)
        .in("source_id", ids)
        .order("created_at", { ascending: false })
        .limit(200);
      if (error) {
        // tabela ausente (motor não publicado): sem selo, sem erro na tela
        const code = (error as { code?: string }).code;
        if (code === "PGRST205" || code === "42P01") return [];
        throw error;
      }
      return (data ?? []) as unknown as EditRow[];
    },
  });

  const { data, dataUpdatedAt } = query;
  // a hora da leitura: cada releitura recalcula o "montando → esperando"
  return useMemo(() => {
    const out = new Map<string, EditBadge>();
    for (const [jobId, row] of latestEditByJob(data ?? [])) {
      const badge = editBadge(row, dataUpdatedAt || Date.now());
      if (badge) out.set(jobId, badge);
    }
    return out;
  }, [data, dataUpdatedAt]);
}
