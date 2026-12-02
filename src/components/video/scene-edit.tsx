import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { EDIT_MODES_FRESH_MS, pickEditModes } from "@/components/video/scene-edit-modes";
import type { DirectorJob } from "@/hooks/use-director-jobs";
import { supabase } from "@/integrations/supabase/client";
import { getFunctionErrorMessage } from "@/lib/edge-functions";
import { HIGGSFIELD_VIDEO_MODELS, humanizeModelId } from "@/hooks/use-video-models";
import { humanizeError } from "@/lib/humanize-error";
import { toast } from "@/lib/toast";
import { escolhaDoMotor } from "@/lib/video-editor";

// ---------------------------------------------------------------------------
// Trocar uma cena de um vídeo pronto. O pedido vem do campo único "O que mudar
// na cena N" (video-editor.tsx), que escolhe a saída pelo texto: Corrigir
// (edição por prompt sobre o clipe) ou Refazer (gera a cena de novo). O motor
// guarda o clipe anterior: Desfazer volta a ele. O vídeo final é remontado
// sozinho depois de qualquer troca.
// Contrato: docs/hub-motor-contratos.md §10 (edit_modes / scene_edits).
// ---------------------------------------------------------------------------

export type SceneEditKind = "edit" | "redo";

export interface SceneEditModes {
  edit: {
    available: boolean;
    usd: number | null;
    model_id?: string | null;
    reason?: string | null;
  };
  redo: { available: boolean; usd: number | null; reason?: string | null };
  /** cenas que a mesma geração refaz (grupo multi-cena) */
  scope?: number[];
}

export interface SceneEditState {
  status: "running" | "done" | "failed";
  kind: SceneEditKind | "undo";
  prompt?: string;
  error?: string | null;
  can_undo?: boolean;
  scope?: number[];
}

export interface SceneEditApi {
  modes: (shot: number) => SceneEditModes | null;
  state: (shot: number) => SceneEditState | null;
  /** o vídeo final está sendo remontado depois de uma troca */
  rebuilding: boolean;
  /** já há uma edição em andamento neste vídeo (uma por vez) */
  locked: boolean;
  /** true = o pedido entrou; false = falhou (o aviso já foi mostrado) */
  submit: (shot: number, kind: SceneEditKind, prompt: string) => Promise<boolean>;
  /** provedor e modelo de cada saída, para a linha antes do clique */
  engine: {
    provider: string;
    redoModel: string | null;
    /** model_id do Refazer (o modelo de cena do vídeo, congelado antes do config); null = o padrão do motor */
    redoModelId: string | null;
  };
  /** pede ao servidor o que cada cena permite agora (ex.: depois de conectar um provedor) */
  refresh: () => void;
  undo: (shot: number) => Promise<boolean>;
  busy: boolean;
}

type EditArtifacts = {
  edit_modes?: Record<string, SceneEditModes>;
  /** quando o servidor calculou edit_modes (ISO) */
  edit_modes_at?: string | null;
  scene_edits?: Record<string, SceneEditState>;
  final_rebuilding?: boolean;
};

// As ações moram na video-remake (a porta da tela para vídeo pronto); o
// trabalho roda no director-advance e volta pelo Realtime de director_jobs.
const EDGE = "video-remake";

async function callEdge<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(EDGE, { body });
  if (error) throw new Error(await getFunctionErrorMessage(error, "Não deu para editar a cena."));
  return data as T;
}

/**
 * Edição de cenas de um vídeo de cenas pronto. Pede `scene_edit_options` toda
 * vez que o vídeo abre (e ao abrir a edição de uma cena), porque conectar um
 * provedor muda o que cada cena permite; enquanto a resposta não chega, vale o
 * que o job já tem gravado. null quando não se aplica (vídeo produzindo,
 * estúdios HeyGen/remake): o botão Editar nem aparece.
 */
export function useSceneEdit(job: DirectorJob): SceneEditApi | null {
  const arts = job.artifacts as unknown as EditArtifacts;
  const eligible = job.status === "done" && !job.config?.mode && Boolean(job.artifacts.final);
  const options = useQuery({
    queryKey: ["scene-edit-options", job.id],
    enabled: eligible,
    // ao abrir, sempre; no foco da janela, só se a leitura passou de 5 min
    refetchOnMount: "always",
    staleTime: EDIT_MODES_FRESH_MS,
    retry: false,
    queryFn: () =>
      callEdge<{ edit_modes: Record<string, SceneEditModes>; edit_modes_at?: string | null }>({
        action: "scene_edit_options",
        job_id: job.id,
      }),
  });
  const queryClient = useQueryClient();
  const call = useMutation({
    mutationFn: (body: Record<string, unknown>) => callEdge(body),
    // a tela mostra o estado de agora: o vídeo (cenas, remontagem) e o que cada cena permite
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["director-jobs"] });
      void queryClient.invalidateQueries({ queryKey: ["scene-edit-options", job.id] });
    },
  });
  const modes = pickEditModes(arts, options.data);
  if (!eligible || !modes) return null;
  const edits = arts.scene_edits ?? {};
  const rebuilding = arts.final_rebuilding === true;
  const run = async (
    body: Record<string, unknown>,
    ok: string,
    falha = "Não deu para editar a cena",
  ): Promise<boolean> => {
    try {
      await call.mutateAsync({ job_id: job.id, ...body });
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(falha, {
        description: humanizeError(err instanceof Error ? err.message : String(err)),
      });
      return false;
    }
  };
  // o mesmo motor e modelo que o servidor usa no Refazer: o congelado no job antes do config
  const escolha = escolhaDoMotor(job);
  const replicate = escolha.engine === "replicate";
  const redoModelId = escolha.modelId;
  return {
    modes: (shot) => modes[String(shot)] ?? null,
    state: (shot) => edits[String(shot)] ?? null,
    rebuilding,
    locked: rebuilding || Object.values(edits).some((e) => e.status === "running"),
    busy: call.isPending,
    engine: {
      provider: replicate ? "Replicate" : "Higgsfield",
      redoModel: redoModelId
        ? replicate
          ? humanizeModelId(redoModelId)
          : (HIGGSFIELD_VIDEO_MODELS.find((m) => m.id === redoModelId)?.label ?? redoModelId)
        : null,
      redoModelId,
    },
    submit: (shot, kind, prompt) =>
      run(
        { action: "scene_edit", shot, kind, prompt },
        kind === "edit"
          ? "Corrigindo a cena. O vídeo é remontado em seguida."
          : "Refazendo a cena. O vídeo é remontado em seguida.",
      ),
    undo: (shot) =>
      run({ action: "scene_undo", shot }, "Voltando ao clipe anterior.", "Não deu para desfazer"),
    refresh: () => {
      if (!options.isFetching) void options.refetch();
    },
  };
}

/** Motivo da última edição que falhou (o vídeo de antes continua valendo). */
export function SceneEditError({ shot, api }: { shot: number; api: SceneEditApi }) {
  const st = api.state(shot);
  if (st?.status !== "failed") return null;
  return (
    <p className="pb-3 pl-[92px] pr-3 text-sm text-[var(--via-coral)]">
      A edição não deu certo: {st.error ? humanizeError(st.error) : "tente de novo."} O vídeo de
      antes continua valendo.
    </p>
  );
}
