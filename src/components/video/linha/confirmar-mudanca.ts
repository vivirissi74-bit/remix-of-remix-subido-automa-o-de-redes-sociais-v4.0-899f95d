// O texto da confirmação do "Mudar um detalhe da cena N" (regra "Carregamento e
// confirmação" do AGENTS.md): gasta no modelo de edição, então confirma com o custo
// antes, como o Gerar da cena (`confirmacaoDaCena`). Puro: a tela monta o ConfirmDialog.

import type { TextoDaConfirmacao } from "@/lib/confirmar-gasto";
import { formatCusto } from "@/lib/custo-em-real";

/**
 * "Mudar um detalhe da cena 2?" com o teto do catálogo e de que ele depende
 * (`estimativaDaMudanca`: "Kling 4.0 · 5 s · cobrado na sua conta do Replicate").
 * Sem preço no catálogo: "Sem estimativa de custo", nunca a linha some.
 */
export function confirmacaoDaMudanca(p: {
  numero: number;
  /** teto da mudança em dólar; null = sem preço no catálogo */
  usd: number | null;
  depende: string;
}): TextoDaConfirmacao {
  const valor = p.usd != null ? `Custa até ${formatCusto(p.usd)}` : "Sem estimativa de custo";
  return {
    title: `Mudar um detalhe da cena ${p.numero}?`,
    description:
      `${valor}: ${p.depende}. A cena de agora fica no vídeo até a mudada chegar, ` +
      "e dá para voltar a ela.",
    confirmLabel: `Mudar a cena ${p.numero}`,
    busyLabel: "Enviando…",
  };
}
