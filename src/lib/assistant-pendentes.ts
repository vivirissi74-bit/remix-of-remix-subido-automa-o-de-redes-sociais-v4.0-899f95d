import type { QueryClient } from "@tanstack/react-query";

import { pecasKeys } from "@/queries/pecas";

// Ponto de "peças em revisão" no botão do assistente: só lê o cache, nunca busca
// (peso zero com o assistente fechado). Três leituras já existentes contam os
// rascunhos; vale a mais recente que não foi invalidada, para o ponto mostrar o
// estado de agora depois de aprovar ou excluir.

/** Contagem gravada pela resposta do chat (estado_conta). */
export const PENDENTES_KEY = pecasKeys.pendentes();
const FONTES: { key: readonly unknown[]; rascunhos: (data: unknown) => number | null }[] = [
  // Início: rascunho mais antigo, com a contagem
  {
    key: pecasKeys.rascunhoMaisAntigo(),
    rascunhos: (d) => num((d as { count?: unknown } | undefined)?.count),
  },
  // Biblioteca: contagem por estágio
  {
    key: pecasKeys.contagemDaEsteira(),
    rascunhos: (d) => num((d as { draft?: unknown } | undefined)?.draft),
  },
  { key: PENDENTES_KEY, rascunhos: (d) => num(d) },
];

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** true = há peça esperando revisão, pelo dado mais novo do cache; sem dado, false. */
export function temPendentesNoCache(queryClient: QueryClient): boolean {
  let melhor: { quando: number; valor: number } | null = null;
  for (const fonte of FONTES) {
    const estado = queryClient.getQueryState(fonte.key);
    if (!estado || estado.isInvalidated || !estado.dataUpdatedAt) continue;
    const valor = fonte.rascunhos(estado.data);
    if (valor === null) continue;
    if (!melhor || estado.dataUpdatedAt > melhor.quando) {
      melhor = { quando: estado.dataUpdatedAt, valor };
    }
  }
  return (melhor?.valor ?? 0) > 0;
}
