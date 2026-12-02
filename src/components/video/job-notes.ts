// ---------------------------------------------------------------------------
// Avisos que o motor grava no job e a pessoa precisa ler no cartão: a voz
// trocada (voice_note), a legenda pedida que não saiu (captions_note do
// apresentador e do agente) e o kit da marca que não foi aplicado na HeyGen
// (brand_kit_note do agente) e a legenda que a montagem no servidor não queimou
// (legenda_aviso). Campos em supabase/functions/director-advance
// (AvatarState / AgentState, semLegenda).
// ---------------------------------------------------------------------------

type NoteArts = {
  voice_note?: unknown;
  legenda_aviso?: unknown;
  avatar?: { captions_note?: unknown } | null;
  agent?: { captions_note?: unknown; brand_kit_note?: unknown; duration_note?: unknown } | null;
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Avisos do job, na ordem de leitura, sem vazios nem repetidos. */
export function jobNotes(artifacts: unknown): string[] {
  const arts = (artifacts ?? {}) as NoteArts;
  const notes = [
    text(arts.voice_note),
    text(arts.avatar?.captions_note),
    text(arts.agent?.duration_note),
    text(arts.agent?.brand_kit_note),
    text(arts.agent?.captions_note),
    text(arts.legenda_aviso),
  ].filter(Boolean);
  return [...new Set(notes)];
}
