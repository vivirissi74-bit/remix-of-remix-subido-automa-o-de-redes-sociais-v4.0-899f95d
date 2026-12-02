import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Invalidação vinda do Realtime, sem cascata (lentidão, 21/11/2026,
 * docs/diagnostico-lentidao.md). O motor de vídeo atualiza `director_jobs` umas 84
 * vezes por vídeo, e a saga do Criar atualiza `generation_jobs` a cada etapa: cada
 * evento invalidava a família inteira pelo prefixo e relia todas as listas e todos
 * os itens abertos, em toda aba.
 *
 * Agora: o item do evento é relido na hora, pela chave exata. As listas juntam os
 * eventos de uma rajada e são relidas uma vez só, no fim da janela. Mutação feita
 * pela pessoa continua invalidando direto (estado atual depois da ação): isto vale
 * só para o que chega pelo Realtime.
 */

/** Janela em que os eventos de uma rajada viram uma releitura só das listas. */
export const JANELA_DAS_LISTAS_MS = 2_000;

export interface ReleituraAgrupada {
  /** Pede a releitura; várias chamadas dentro da janela viram uma. */
  pedir: () => void;
  /**
   * Desmontou: a releitura pendente roda agora, em vez de se perder. Sem isto, sair
   * da tela dentro da janela deixava a lista da próxima tela velha por até 30 s.
   */
  descarregar: () => void;
}

/**
 * Agrupa pedidos: a primeira chamada abre a janela e a releitura roda uma vez no
 * fim dela, com o que chegou até lá. Puro e testável (o relógio entra por fora).
 */
export function agruparReleitura(
  reler: () => void,
  janelaMs: number = JANELA_DAS_LISTAS_MS,
  relogio: {
    setTimeout: (fn: () => void, ms: number) => unknown;
    clearTimeout: (id: unknown) => void;
  } = {
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (id) => globalThis.clearTimeout(id as ReturnType<typeof setTimeout>),
  },
): ReleituraAgrupada {
  let pendente: unknown = null;
  return {
    pedir: () => {
      if (pendente !== null) return;
      pendente = relogio.setTimeout(() => {
        pendente = null;
        reler();
      }, janelaMs);
    },
    descarregar: () => {
      if (pendente === null) return;
      relogio.clearTimeout(pendente);
      pendente = null;
      reler();
    },
  };
}

/** Relê só as consultas cuja chave passa no filtro (as listas de uma família). */
export function invalidarListas(
  queryClient: QueryClient,
  ehLista: (queryKey: QueryKey) => boolean,
): void {
  void queryClient.invalidateQueries({ predicate: (query) => ehLista(query.queryKey) });
}

/**
 * Listas de vídeo: a página padrão (`["director-jobs"]`), as páginas maiores
 * (`["director-jobs","ate",n]`), a contagem de ativos e os parados. Os itens
 * (`["director-jobs", id]`) ficam de fora: o do evento é relido pela chave exata.
 */
export function ehListaDeVideos(queryKey: QueryKey): boolean {
  if (queryKey[0] !== "director-jobs") return false;
  if (queryKey.length === 1) return true;
  return queryKey[1] === "ate" || queryKey[1] === "ativas" || queryKey[1] === "parados";
}

/**
 * Listas do Criar: os jobs (`["jobs"]`) e as listas de peças (`["pieces", …]`).
 * O job e as peças de um job (`["job", id]`, `["job-pieces", id]`) são relidos
 * pela chave exata do evento.
 */
export function ehListaDoCriar(queryKey: QueryKey): boolean {
  return queryKey[0] === "jobs" || queryKey[0] === "pieces";
}

/** Id da linha que chegou no evento do Realtime, ou null. */
export function idDoEvento(payload: { new?: unknown }, coluna = "id"): string | null {
  const linha = payload.new as Record<string, unknown> | null | undefined;
  const valor = linha?.[coluna];
  return typeof valor === "string" && valor ? valor : null;
}
