// ---------------------------------------------------------------------------
// "O que mudar nesta legenda" (decisão do Samuel, 12/11/2026: um campo por
// coisa na página da peça). Regras de tela puras; quem grava e confere a regra
// da marca é o servidor (edge edit-slide, ações `legenda`, e
// supabase/functions/_shared/editar-legenda.ts).
// ---------------------------------------------------------------------------

/** O mesmo padrão do servidor (LEGENDA_MAX_PADRAO): limite do Instagram. */
export const LEGENDA_MAX_PADRAO = 2200;
export const LEGENDA_INSTRUCAO_MAX = 500;

/**
 * Limite da legenda: o da rede, constante, igual ao servidor (F5). O argumento fica
 * para os chamadores antigos e é ignorado: channels.config não muda mais o limite.
 */
export function limiteDaLegenda(_config?: unknown): number {
  return LEGENDA_MAX_PADRAO;
}

/** O rascunho é diferente da legenda gravada? Espaço nas pontas não conta. */
export function legendaMudou(rascunho: string, atual: string): boolean {
  return rascunho.replace(/\r\n?/g, "\n").trim() !== atual.replace(/\r\n?/g, "\n").trim();
}

/** Quantas mudanças da legenda dá para desfazer (adapted_content.edicoes_legenda). */
export function mudancasParaDesfazer(adapted: Record<string, unknown> | null | undefined): number {
  const pilha = adapted?.edicoes_legenda;
  return Array.isArray(pilha) ? pilha.filter((p) => typeof p === "string").length : 0;
}

/** O que pode ser salvo agora, e por quê não quando não pode. */
export function estadoDoSalvar(
  rascunho: string,
  atual: string,
  limite: number,
): { pode: boolean; motivo?: string } {
  if (!legendaMudou(rascunho, atual)) return { pode: false };
  if (!rascunho.trim()) return { pode: false, motivo: "A legenda não pode ficar vazia." };
  if (rascunho.trim().length > limite) {
    return {
      pode: false,
      motivo: `Passou do limite do canal: ${rascunho.trim().length} de ${limite} caracteres.`,
    };
  }
  return { pode: true };
}

/** O aviso da confirmação quando a peça já saiu da revisão. */
export function efeitoNaPecaForaDaRevisao(status: string): string {
  return status === "published"
    ? "O post publicado não muda. Só a legenda daqui é alterada."
    : "A peça continua aprovada. Se ela já foi agendada, o agendamento segue com a legenda antiga: cancele e agende de novo para levar esta.";
}
