// "Agendar envio" da peça (PublishBlock, no detalhe da peça e no onboarding).
//
// Até 20/11/2026 o botão só habilitava depois de a data ser salva no campo
// "Data e hora" de cima (SchedulePieceForm). No onboarding esse campo não
// existe, então o botão nunca habilitava; no detalhe, escolher a data sem
// clicar em "Agendar" deixava o botão parado, e o motivo só aparecia num
// `title` que o botão desabilitado não mostra. Agora o dia e a hora são
// escolhidos na própria confirmação, como no publicar do vídeo, com as mesmas
// regras de horário (lib/publicar-video.ts).

import { AGENDAR_MIN_MS, horaSugerida, paraCampoDeHora } from "@/lib/publicar-video";

/**
 * O valor inicial do campo "Dia e hora" ao abrir o Agendar envio: a data já
 * marcada na peça, se ainda dá para agendar nela; senão, amanhã às 9h.
 */
export function horaInicialDoEnvio(scheduledAt: string | null, agora: number): string {
  if (scheduledAt) {
    const ms = new Date(scheduledAt).getTime();
    if (Number.isFinite(ms) && ms >= agora + AGENDAR_MIN_MS) return paraCampoDeHora(ms);
  }
  return horaSugerida(agora);
}

/**
 * A data escolhida na confirmação é outra que a gravada na peça? O servidor lê
 * `scheduled_at` da peça ao agendar, então a data nova é gravada antes (e a peça
 * aparece no Calendário nesse dia). Mesma data, ao minuto: nada a gravar.
 */
export function precisaGravarData(scheduledAt: string | null, escolhidaIso: string): boolean {
  if (!scheduledAt) return true;
  const atual = new Date(scheduledAt).getTime();
  if (!Number.isFinite(atual)) return true;
  return Math.floor(atual / 60_000) !== Math.floor(new Date(escolhidaIso).getTime() / 60_000);
}
