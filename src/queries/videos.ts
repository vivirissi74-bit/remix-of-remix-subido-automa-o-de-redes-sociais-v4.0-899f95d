/**
 * Chaves de cache dos vídeos (`director_jobs`), num lugar só (camada de dados,
 * passo 3; L6). Do geral para o específico: invalidar `todas()` relê listas e
 * itens; o Realtime e as mutações de um vídeo usam `item(id)` com `exact`.
 */
export const videosKeys = {
  todas: () => ["director-jobs"] as const,
  /** A página padrão mantém a chave de sempre; páginas maiores têm a sua. */
  lista: (limite: number, padrao: number) =>
    limite === padrao ? (["director-jobs"] as const) : (["director-jobs", "ate", limite] as const),
  item: (id: string | undefined) => ["director-jobs", id] as const,
  ativas: () => ["director-jobs", "ativas"] as const,
  parados: () => ["director-jobs", "parados"] as const,
};
