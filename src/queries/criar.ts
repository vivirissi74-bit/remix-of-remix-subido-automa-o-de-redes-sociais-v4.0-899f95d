/**
 * Chaves de cache do Criar (`generation_jobs` e as peças de cada job), num lugar
 * só (camada de dados, passo 3; L6). Sem id, a família inteira; com id, o item.
 */
export const criarKeys = {
  jobs: () => ["jobs"] as const,
  job: (id?: string) => (id ? (["job", id] as const) : (["job"] as const)),
  pecasDoJob: (id?: string) => (id ? (["job-pieces", id] as const) : (["job-pieces"] as const)),
  statusPorJob: (ids: readonly string[]) => ["pieces", "status-por-job", ids] as const,
};
