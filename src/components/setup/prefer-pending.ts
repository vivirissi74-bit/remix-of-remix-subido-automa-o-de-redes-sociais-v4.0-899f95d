/**
 * O "Pronto" do Criar pede as peças desta geração (`prefer`). Enquanto a lista
 * de peças ainda não traz nenhuma delas, a tela espera (Skeleton) em vez de
 * mostrar outra peça por um instante.
 */
export function preferidaPendente(
  pieces: ReadonlyArray<{ id: string }> | undefined,
  prefer: readonly string[],
): boolean {
  if (prefer.length === 0) return false;
  const ids = new Set((pieces ?? []).map((piece) => piece.id));
  return !prefer.some((id) => ids.has(id));
}
