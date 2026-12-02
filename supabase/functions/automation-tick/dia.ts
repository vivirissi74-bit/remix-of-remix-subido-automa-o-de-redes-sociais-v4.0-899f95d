/**
 * Início do dia de hoje em America/Sao_Paulo, como instante UTC. O Brasil não
 * tem horário de verão desde 2019, então o fuso é fixo em -03:00 (sem lib).
 */
export function inicioDoDiaSaoPaulo(agora: Date = new Date()): Date {
  const OFFSET_MS = 3 * 60 * 60 * 1000;
  const local = new Date(agora.getTime() - OFFSET_MS);
  return new Date(
    Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + OFFSET_MS,
  );
}
