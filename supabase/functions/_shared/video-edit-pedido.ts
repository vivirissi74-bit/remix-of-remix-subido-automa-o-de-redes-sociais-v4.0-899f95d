// Um campo só para editar o vídeo pronto (decisão do Samuel, 12/11/2026). Puro,
// sem rede (testado em video-edit-pedido_test.ts).
//
// Toda edição parte do vídeo original (`final`), então um pedido novo sozinho
// apagaria o anterior ("corta as pausas" e depois "música mais baixa" perderia o
// corte). O pedido novo leva junto o que já está aplicado; o "Desfazer" volta à
// versão de antes, não ao original.

export interface PedidoAnterior {
  /** texto que a pessoa escreveu naquela edição (sem o que veio antes dela) */
  pedido?: string | null;
  /** texto completo que o planejador recebeu naquela edição */
  request?: string | null;
}

/** O que já está aplicado na versão atual, em texto (o planejador refaz junto). */
export function jaAplicado(anterior: PedidoAnterior | null | undefined): string {
  return (anterior?.request ?? anterior?.pedido ?? '').trim();
}

/**
 * Pedido que vai ao planejador: o já aplicado (mantido) e o novo. O texto é da
 * pessoa: o planejador o recebe como dado. Cabe em `max`: corta o que já estava
 * aplicado, nunca o pedido novo.
 */
export function pedidoComAnterior(anterior: string, novo: string, max: number): string {
  const pedido = novo.trim().slice(0, max);
  const antes = anterior.trim();
  if (!antes) return pedido;
  const moldura = (a: string) =>
    `Já aplicado nesta versão do vídeo (mantenha tudo isso):\n${a}\n\nPedido novo:\n${pedido}`;
  const sobra = max - moldura('').length;
  if (sobra < 40) return pedido;
  return moldura(antes.length > sobra ? antes.slice(antes.length - sobra) : antes);
}

export interface EdicaoPronta {
  id: string;
  status: string;
  output_path: string | null;
  created_at: string;
}

/**
 * Desfazer: a versão que volta para a tela é a edição pronta mais recente do
 * mesmo original, fora a desfeita. Nenhuma: volta o original.
 */
export function versaoDeAntes(linhas: EdicaoPronta[], desfeita: string): EdicaoPronta | null {
  return (
    linhas
      .filter((l) => l.id !== desfeita && l.status === 'ready' && Boolean(l.output_path))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0] ?? null
  );
}
