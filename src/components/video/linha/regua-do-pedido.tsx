import { reguaDoPedido } from "@/lib/linha-da-tela";
import type { FaixaDaTela } from "@/lib/linha-do-tempo";

// ---------------------------------------------------------------------------
// A régua do pedido da cena: trilho cinza do 0 ao máximo do modelo, a faixa
// ideal com tinta navy leve e o ponto do tamanho atual. Só desenho (aria-hidden):
// o estado é dito em texto pelo formulário, ao lado. Só navy e cinza.
// ---------------------------------------------------------------------------

export function ReguaDoPedido({
  tamanho,
  faixa,
  limite,
}: {
  tamanho: number;
  faixa: Pick<FaixaDaTela, "min" | "max">;
  limite: number;
}) {
  const r = reguaDoPedido(tamanho, faixa, limite);
  return (
    <div
      aria-hidden="true"
      className="relative h-1.5 w-full rounded-full bg-[var(--via-gray-100)]"
      data-testid="linha-regua"
    >
      <div
        className="absolute inset-y-0 rounded-full bg-[var(--via-navy-30)]"
        style={{ left: `${r.inicio}%`, width: `${Math.max(r.fim - r.inicio, 0.5)}%` }}
      />
      <div
        className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[var(--via-navy)] transition-[left] duration-150"
        style={{ left: `${r.ponto}%` }}
      />
    </div>
  );
}
