// O próprio app é o relógio da instância (decisão do Samuel, 12/11/2026): enquanto
// alguém está com o app aberto, ele aciona o motor de vídeo, a edição, a
// conferência e as leituras do Radar e das métricas, pela reserva de vez no banco
// (acionar_motores, migration 0060). Nada disso aparece na tela: a pessoa só vê
// o resultado. A única coisa visível é o defeito real: vídeo ativo parado mesmo
// com o app aberto. Aqui mora a lógica pura do batimento e desse aviso.

import { prazoDoMotorParado, ultimoSinalDoMotor, type VideoEmProducao } from "./video-elapsed";

// ── Batimento ───────────────────────────────────────────────────────────────

/**
 * Com trabalho em andamento, uma batida por minuto (a cadência do motor). Dois
 * segundos de folga: o banco carimba a reserva DEPOIS do pedido sair daqui, e uma
 * batida no segundo 60 cravado era recusada e perdia a volta (até 2 min parado).
 */
export const BATIMENTO_ATIVO_MS = 62_000;
/** De quanto em quanto tempo o app confere se já é hora de bater. */
export const CONFERE_BATIMENTO_MS = 5_000;
/**
 * Sem trabalho em andamento, uma batida a cada 4 min (L4; antes 2). Abaixo dos
 * 5 min dos vigias (`vigia_rodar`), para nenhum perder a vez; Radar e métricas
 * vencem em 15 e 30.
 */
export const BATIMENTO_OCIOSO_MS = 4 * 60_000;

export function esperaDoBatimento(haTrabalho: boolean): number {
  return haTrabalho ? BATIMENTO_ATIVO_MS : BATIMENTO_OCIOSO_MS;
}

/** Bate agora? Só com a aba visível, sem outra batida em curso e passado o intervalo. */
export function podeBater(estado: {
  visivel: boolean;
  emCurso: boolean;
  ultimaMs: number;
  agoraMs: number;
  esperaMs: number;
}): boolean {
  if (!estado.visivel || estado.emCurso) return false;
  return estado.agoraMs - estado.ultimaMs >= estado.esperaMs;
}

// ── Vídeo parado mesmo com o app aberto ─────────────────────────────────────

/** Parado há mais que isto, com o app aberto, é defeito: vale avisar o admin. */
export const VIDEO_PARADO_MS = 15 * 60_000;
/** O app precisa estar aberto há este tempo antes de acusar (o motor leva um minuto para pegar). */
export const APP_ABERTO_MS = 3 * 60_000;

/**
 * Os vídeos ativos que não andam há mais de 15 min mesmo com o app aberto há
 * pelo menos 3 min. Com muitos ativos, o prazo cresce com a volta do rodízio do
 * motor (um vídeo por passada), para não acusar fila como defeito.
 */
export function videosParados<T extends VideoEmProducao>(
  ativos: T[],
  agoraMs: number,
  appAbertoDesdeMs: number,
): T[] {
  if (agoraMs - appAbertoDesdeMs < APP_ABERTO_MS) return [];
  return ativos.filter((job) => {
    const sinal = ultimoSinalDoMotor(job);
    if (sinal == null) return false;
    const prazo = Math.max(VIDEO_PARADO_MS, prazoDoMotorParado(job.status, ativos.length));
    return agoraMs - sinal > prazo;
  });
}

/** "há 20 min", "há 2 h". */
export function haQuanto(desdeMs: number, agoraMs: number): string {
  const min = Math.floor(Math.max(0, agoraMs - desdeMs) / 60_000);
  if (min < 60) return `há ${min} min`;
  const horas = Math.floor(min / 60);
  return horas < 24 ? `há ${horas} h` : `há ${Math.floor(horas / 24)} dia(s)`;
}
