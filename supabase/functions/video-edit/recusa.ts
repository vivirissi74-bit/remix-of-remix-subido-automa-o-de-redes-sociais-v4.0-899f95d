// Entrega do Claude recusada (no_video, bad_video). Antes, a recusa só voltava
// ao Claude: se ele parasse ali, a tela seguia "editando" sem dizer nada (edição
// 2f01e943 no remix, 17/11/2026). Agora o motivo fica na edição, em
// analysis.ultima_recusa, e a tela mostra "A última entrega foi recusada: …".
// O status não muda: a edição continua aberta para ele enviar de novo.
// Puro, sem rede (testado em recusa_test.ts).

export type CodigoDaRecusa = 'no_video' | 'bad_video';

export interface RecusaDaEntrega {
  /** ISO */
  em: string;
  codigo: CodigoDaRecusa;
  motivo: string;
}

const MOTIVO_MAX = 300;

/** A análise com a última recusa no lugar da anterior; o resto fica como está. */
export function comRecusa<T extends object>(
  analysis: T, codigo: CodigoDaRecusa, motivo: string, agora = new Date(),
): T & { ultima_recusa: RecusaDaEntrega } {
  return {
    ...analysis,
    ultima_recusa: { em: agora.toISOString(), codigo, motivo: motivo.trim().slice(0, MOTIVO_MAX) },
  };
}
