// A peça aberta de novo vem primeiro da memória do React Query (visita anterior,
// até 5 min). Ela pode ser de outra versão (o slide mudou, a criação andou, o
// Desfazer voltou), então a página não a pinta: mostra o skeleton até a leitura
// de agora chegar. Depois de aberta, as releituras (Realtime) trocam no lugar.

export interface EstadoDaLeitura {
  data?: unknown;
  isFetching: boolean;
  isFetchedAfterMount: boolean;
}

/** a página tem só a peça guardada de antes e a leitura de agora ainda não chegou */
export function pecaVemDoCache(q: EstadoDaLeitura): boolean {
  return q.data !== undefined && q.isFetching && !q.isFetchedAfterMount;
}
