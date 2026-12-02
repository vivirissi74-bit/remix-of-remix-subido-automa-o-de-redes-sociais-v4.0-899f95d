import { formatCusto } from "@/lib/custo-em-real";
import type { HeygenRef } from "@/hooks/use-heygen-studio";

// ---------------------------------------------------------------------------
// Regras puras do construtor de avatar (docs/hub-motor-contratos.md §8).
// ---------------------------------------------------------------------------

export const PRICE_TBD = "preço a confirmar";

/**
 * Custo de uma linha `avatar_create` do catálogo. Sem linha, sem número,
 * zero ou `cost.verified` diferente de true → "preço a confirmar"; nunca "grátis".
 */
export function avatarCreateCostLabel(row: { cost: unknown } | undefined): string {
  const cost = (row?.cost ?? {}) as { usd?: unknown; verified?: unknown };
  if (!row || cost.verified !== true || typeof cost.usd !== "number" || !(cost.usd > 0))
    return PRICE_TBD;
  return `${formatCusto(cost.usd)} por avatar`;
}

export type AvatarBuildState =
  | { kind: "creating"; text: string }
  | { kind: "consent"; text: string }
  | { kind: "ready"; text: string }
  | { kind: "failed"; text: string };

/**
 * O que a tela diz do avatar. O pronto vem de `ready` (no twin ele já inclui
 * o consentimento); o valor cru do consentimento só separa a recusa.
 */
export function avatarBuildState(
  ref: Pick<HeygenRef, "ready" | "status" | "error" | "type" | "consent_status">,
): AvatarBuildState {
  if (ref.ready) return { kind: "ready", text: "Pronto" };
  if (ref.status === "failed") return { kind: "failed", text: `Falhou: ${failureReason(ref)}` };
  if (ref.type === "digital_twin") {
    if (ref.consent_status === "rejected")
      return {
        kind: "failed",
        text: "Falhou: a autorização foi recusada. Gere um novo link e grave de novo.",
      };
    // autorização já gravada e a HeyGen ainda treina: não é mais a pessoa que falta
    if (ref.consent_status === "accepted" && ref.status === "processing")
      return { kind: "creating", text: "Autorização recebida. Treinando o clone…" };
    return { kind: "consent", text: "Aguardando seu consentimento" };
  }
  return { kind: "creating", text: "Criando…" };
}

/**
 * Motivo da falha gravado pela HeyGen (`error.message` da look, em inglês) na
 * língua da tela e com o que fazer; frase que já está em português passa como está.
 */
function failureReason(ref: Pick<HeygenRef, "error" | "type">): string {
  const raw = (ref.error ?? "").trim();
  const twin = ref.type === "digital_twin";
  if (!raw || raw === "sem motivo informado")
    return twin
      ? "a HeyGen não conseguiu treinar o clone com este vídeo. Envie outro vídeo: só você, olhando para a câmera, falando sem música."
      : "a HeyGen não conseguiu criar o avatar.";
  if (/duration|\b15 ?s\b|\b600 ?s\b|too (short|long)/i.test(raw))
    return "o vídeo precisa ter de 15 s a 10 min. Envie outro vídeo.";
  if (/[ãõçáéíóúâêôà]/i.test(raw)) return raw;
  return twin
    ? `a HeyGen não aceitou este vídeo. Resposta da HeyGen: ${raw}`
    : `a HeyGen não conseguiu criar o avatar. Resposta da HeyGen: ${raw}`;
}

/**
 * Voz salva no apresentador que a HeyGen não fala (as do Replicate, MiniMax):
 * a tela avisa antes do Gerar em vez de trocar em silêncio. Não vale quando ele
 * tem voz própria para a HeyGen (`heygen_voice`).
 */
export function vozForaDaHeygen(
  voice: { provider?: string; voice_id?: string; heygen_voice?: unknown } | null | undefined,
): boolean {
  return voice?.provider === "replicate" && Boolean(voice.voice_id) && !voice.heygen_voice;
}

/** O link de autorização do clone vale 24 h (o avatar-studio gera outro no "Gerar novo link"). */
export const CONSENT_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Linha curta sob o crachá do apresentador em Apresentadores: o que falta com o clone da
 * HeyGen e o próximo passo. Nada quando não há clone ou ele está pronto.
 */
export function situacaoDoClone(
  ref:
    | Pick<HeygenRef, "ready" | "status" | "error" | "type" | "consent_status" | "consent_url_at">
    | null
    | undefined,
  agora: number,
  admin: boolean,
): string | null {
  if (!ref || ref.ready) return null;
  const estado = avatarBuildState(ref);
  // quem não é admin não abre o apresentador: a frase diz a quem pedir
  const passo = (acao: string) =>
    admin ? `Clique no apresentador para ${acao}.` : `Peça a um administrador para ${acao}.`;
  if (estado.kind === "failed") return `O clone da HeyGen falhou. ${passo("ver o motivo")}`;
  if (estado.kind === "consent") {
    const venceu = ref.consent_url_at != null && agora - ref.consent_url_at > CONSENT_TTL_MS;
    return venceu
      ? `Falta a autorização e o link venceu. ${passo("gerar outro link ou arquivar")}`
      : `Falta gravar a autorização na HeyGen. ${passo("pegar o link")}`;
  }
  return "A HeyGen está preparando o clone. Leva alguns minutos e fica pronto sozinho.";
}

/** Foto de prévia que a HeyGen devolve ao criar o clone (só https). */
export function previaDoClone(ref: Pick<HeygenRef, "preview_image_url"> | null | undefined) {
  const url = ref?.preview_image_url ?? null;
  return url && url.startsWith("https://") ? url : null;
}

/** Foto que o servidor copia da prévia da HeyGen (avatar-studio, `heygen-preview.<ext>`). */
const PREVIA_DA_HEYGEN = /\/heygen-preview\.[a-z]+$/;

/**
 * Decisão do Samuel (23/11/2026): as listas de apresentadores mostram só o que foi autorizado.
 * O cadastro que nasceu de um clone da HeyGen ("Criar avatar › Meu clone") entra só pronto ou
 * com a autorização aceita; a prévia da HeyGen gravada como foto não conta (a releitura a grava
 * mesmo sem autorização). O apresentador que já existia com foto própria (enviada no cadastro)
 * e ganhou um clone continua: o clone pendente não tira a pessoa dos fluxos de foto. Sem clone
 * (foto, descrição), não há essa autorização a pedir.
 */
export function apresentadorAutorizado(avatar: {
  reference_image_path?: string | null;
  identity_pack_paths?: string[] | null;
  provider_refs?: { heygen?: Pick<HeygenRef, "type" | "ready" | "consent_status"> | null } | null;
}): boolean {
  const ref = avatar.provider_refs?.heygen;
  if (!ref || ref.type !== "digital_twin") return true;
  if (ref.ready === true || ref.consent_status === "accepted") return true;
  const fotoPropria =
    (avatar.reference_image_path != null && !PREVIA_DA_HEYGEN.test(avatar.reference_image_path)) ||
    (avatar.identity_pack_paths ?? []).some((p) => !PREVIA_DA_HEYGEN.test(p));
  return fotoPropria;
}
