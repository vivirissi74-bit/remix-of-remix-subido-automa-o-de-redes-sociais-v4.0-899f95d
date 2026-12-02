import type { SceneEditModes } from "@/components/video/scene-edit";

// ---------------------------------------------------------------------------
// Qual leitura de "o que cada cena permite" vale na tela (scene-edit.tsx).
// ---------------------------------------------------------------------------

type ModesSnapshot = {
  edit_modes?: Record<string, SceneEditModes> | null;
  edit_modes_at?: string | null;
};

/** Depois disso a tela pede as opções de novo ao voltar o foco. */
export const EDIT_MODES_FRESH_MS = 5 * 60_000;

const atMs = (iso: string | null | undefined) => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? ms : -Infinity;
};

/**
 * O que cada cena permite: a leitura mais nova entre a gravada no job (o motor
 * regrava a cada edição, chega pelo Realtime) e a resposta de
 * `scene_edit_options`. Empate ou sem data: vale a do job.
 */
export function pickEditModes(
  saved: ModesSnapshot | null | undefined,
  fresh: ModesSnapshot | null | undefined,
): Record<string, SceneEditModes> | null {
  const a = saved?.edit_modes ?? null;
  const b = fresh?.edit_modes ?? null;
  if (!a || !b) return a ?? b;
  return atMs(fresh?.edit_modes_at) > atMs(saved?.edit_modes_at) ? b : a;
}
