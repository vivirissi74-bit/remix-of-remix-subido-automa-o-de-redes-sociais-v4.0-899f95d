/**
 * Chaves de cache das peças (`content_pieces`), num lugar só (camada de dados,
 * passo 3; L6). `todas()` é o prefixo das listas; a peça aberta tem a sua.
 */
export const pecasKeys = {
  todas: () => ["pieces"] as const,
  lista: (filtros: { status?: unknown; channelType?: unknown }) => ["pieces", filtros] as const,
  item: (id: string | undefined) => ["piece", id] as const,
  contagemDaEsteira: () => ["piece-stage-counts"] as const,
  pendentes: () => ["pieces-pending-count"] as const,
  /** Rascunho mais antigo do Início (use-dashboard-suggestions); o assistente lê do cache. */
  rascunhoMaisAntigo: () => ["dashboard", "oldest-draft"] as const,
  agendadas: (inicio?: string, fim?: string) =>
    inicio === undefined
      ? (["pieces-scheduled"] as const)
      : (["pieces-scheduled", inicio, fim] as const),
  regeneracao: (id: string | undefined) => ["piece-regeneration", id] as const,
  itensDeContexto: (ids: readonly string[]) => ["piece-context-items", ids] as const,
  /** Links assinados dos arquivos da peça (slides com movimento), no bucket renders. */
  arquivos: (paths: readonly string[]) => ["piece-files", paths] as const,
};
