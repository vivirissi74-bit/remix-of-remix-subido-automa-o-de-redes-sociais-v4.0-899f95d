// ---------------------------------------------------------------------------
// Custo da montagem no servidor (vídeo de cenas sem o sandbox do Higgsfield):
// supabase/functions/director-advance (montarNoServidor, legendarNoServidor).
// Por vídeo: um util_audio_merge por cena (a fala de cada cena), um util_concat
// (só com mais de uma cena), um util_audio_merge da trilha e um util_captions
// (cog-ffmpeg: queima a legenda e nivela o volume; roda mesmo sem legenda).
// Todos cobrados por execução no catálogo (`cost.usd`, per_run).
// A tela soma isto ao teto do Gerar: com o sandbox do Higgsfield a montagem sai
// de graça, então o valor é teto, nunca abaixo do que o servidor pode cobrar.
// ---------------------------------------------------------------------------

export const MONTAGEM_CAPABILITIES = ["util_audio_merge", "util_concat", "util_captions"] as const;
export type MontagemCapability = (typeof MONTAGEM_CAPABILITIES)[number];

/** Preço por execução de cada utilitário (do catálogo); ausente = sem preço. */
export type PrecosDaMontagem = Partial<Record<MontagemCapability, number>>;

/** Preço por execução de uma linha do catálogo (`cost` jsonb); null se não for per_run. */
export function precoPorExecucao(cost: unknown): number | null {
  const c = (cost ?? {}) as { unit?: unknown; usd?: unknown };
  if (c.unit !== "per_run" || typeof c.usd !== "number" || !Number.isFinite(c.usd)) return null;
  return c.usd;
}

/**
 * Teto da montagem em US$ para `cenas` cenas. null = algum utilitário necessário
 * sem preço no catálogo (a tela diz "sem estimativa" da montagem, não some).
 */
export function montagemUsd(
  precos: PrecosDaMontagem,
  cenas: number,
  legenda: boolean,
): number | null {
  const n = Math.max(1, Math.trunc(cenas));
  const merge = precos.util_audio_merge;
  const concat = precos.util_concat;
  const captions = precos.util_captions;
  if (merge == null) return null;
  if (n > 1 && concat == null) return null;
  // o passo final nivela o volume com ou sem legenda: entra sempre
  void legenda;
  if (captions == null) return null;
  const total = merge * (n + 1) + (n > 1 ? (concat ?? 0) : 0) + captions;
  return Number(total.toFixed(4));
}
