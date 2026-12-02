// "Minha foto vira apresentador" pelo Replicate: a voz da narração.
//
// O Replicate recebe o áudio pronto. O servidor (director-advance, pista
// replicate do avatar_video) aceita a voz da marca na ElevenLabs ou uma voz
// salva de Marca → Vozes (`brand_voice_id`), que fala por speechBytes — o clone
// HeyGen inclusive. A validação (_shared/avatar-video.ts) só aceita
// `voice.provider: "elevenlabs"` nessa pista: a voz salva vai por
// `brand_voice_id`, e o provedor real sai dela.

/** Uma voz de Marca → Vozes, no que importa aqui. */
export interface PhotoVoiceRow {
  id: string;
  name: string;
  provider: "elevenlabs" | "heygen";
  provider_voice_id: string | null;
  source: string;
  status: string;
}

export const PHOTO_VOICE_DEFAULT = "elevenlabs";
const BRAND_PREFIX = "brand:";

const brandId = (pick: string | null) =>
  pick?.startsWith(BRAND_PREFIX) ? pick.slice(BRAND_PREFIX.length) : null;

/** Motivo para uma voz salva não servir na pista do Replicate; null = serve. */
export function photoVoiceUnusable(v: Pick<PhotoVoiceRow, "provider" | "source">): string | null {
  // voz da biblioteca HeyGen não tem rota de áudio garantida fora da HeyGen
  return v.provider === "heygen" && v.source !== "clone" ? "não vale com o Replicate" : null;
}

/** A voz salva escolhida, se for uma e estiver pronta e utilizável. */
function chosenRow(pick: string | null, voices: readonly PhotoVoiceRow[]) {
  const id = brandId(pick);
  const row = id ? voices.find((v) => v.id === id) : null;
  return row && row.status === "ready" && !photoVoiceUnusable(row) ? row : null;
}

/** `voice` do job na pista do Replicate. */
export function photoVoicePayload(
  pick: string | null,
  voices: readonly PhotoVoiceRow[],
): { provider: "elevenlabs"; voice_id?: string; brand_voice_id?: string } {
  const row = chosenRow(pick, voices);
  if (!row) return { provider: "elevenlabs" };
  return {
    provider: "elevenlabs",
    brand_voice_id: row.id,
    ...(row.provider === "elevenlabs" && row.provider_voice_id
      ? { voice_id: row.provider_voice_id }
      : {}),
  };
}

/** Quem fala e com que voz, para a linha de narração antes do Gerar. */
export function photoNarration(
  pick: string | null,
  voices: readonly PhotoVoiceRow[],
): { provider: "elevenlabs" | "heygen"; voice: string } {
  const row = chosenRow(pick, voices);
  return row
    ? { provider: row.provider, voice: row.name }
    : { provider: "elevenlabs", voice: "Voz da marca" };
}
