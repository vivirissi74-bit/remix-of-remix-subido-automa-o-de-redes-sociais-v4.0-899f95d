// director-advance/retomar.ts — o "Retomar" do vídeo de cenas que falhou antes da primeira fala.
//
// A tela volta o vídeo sem fala gravada a `queued` (useRetryDirectorJob), e o passo de
// `queued` é o roteiro: cada "Retomar" pagava um roteiro novo por cima do anterior. Com o
// roteiro já gravado, o passo segue direto para a narração.
//
// A voz do vídeo que foi apagada não volta com "Retomar": o job guarda o id dela, e escolher
// outra em Vozes não muda o job. A falha sai marcada como não retomável (a tela troca
// "Retomar" por "Criar de novo") e com a frase do próximo passo real.
//
// Puro: o banco e a rede ficam no index.ts.

/** O roteiro já foi pago e gravado: o passo do roteiro segue para a narração, sem pagar outro. */
export function roteiroJaPago(plan: { shots?: readonly unknown[] | null } | null | undefined): boolean {
  return Array.isArray(plan?.shots) && plan.shots.length > 0;
}

/** A voz escolhida no job (brand_voices) não existe mais. */
export class VozDoVideoApagada extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VozDoVideoApagada';
  }
}

/** Código em `artifacts.nao_retomavel` (a tela lê qualquer código: "Retomar" sai). */
export const VOZ_APAGADA = 'voz_apagada';

export const FRASE_VOZ_APAGADA =
  'A voz escolhida para este vídeo não existe mais. Escolha outra voz e crie o vídeo de novo em "Criar de novo".';

/**
 * A narração falhou porque a voz do vídeo não existe mais: marca o job como não retomável
 * (em `artifacts`, que quem chama grava) e devolve o erro com a frase. Outro erro: null.
 */
export function falhaQueNaoRetoma(err: unknown, artifacts: Record<string, unknown>): Error | null {
  if (!(err instanceof VozDoVideoApagada)) return null;
  artifacts.nao_retomavel = { codigo: VOZ_APAGADA };
  return new Error(FRASE_VOZ_APAGADA);
}
