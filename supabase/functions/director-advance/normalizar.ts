// director-advance/normalizar.ts — cenas postas na resolução das outras antes de juntar
// (montagem no servidor, lane clássica).
//
// A cena só conta como normalizada quando o clipe normalizado foi guardado. Antes ela
// entrava em `srv.normalizadas` no envio: a normalização que falhava (modelo, prazo) deixava
// a cena marcada sem clipe novo, e toda volta à junção parava em "continua em outra
// resolução depois de normalizada", para sempre.
//
// Puro: a rede e o banco ficam no index.ts.

/** O pedaço de `srv` que estas funções leem e mudam. */
export interface NormalizadasDaMontagem {
  normalizadas?: number[];
}

/** O clipe normalizado da cena foi guardado: só agora ela conta como normalizada (uma vez). */
export function marcarNormalizada(srv: NormalizadasDaMontagem, shot: number): void {
  srv.normalizadas = [...(srv.normalizadas ?? []).filter((s) => s !== shot), shot];
}

/** O arquivo é o clipe normalizado da cena (`cena-<n>-norm.mp4`). */
export const ehClipeNormalizado = (path: string | undefined) => !!path && /-norm\.mp4$/.test(path);

/**
 * As cenas fora do padrão que já foram normalizadas e continuam fora: a montagem para (não
 * normaliza de novo sem fim). Conta só a cena cujo clipe de agora é o normalizado: a lista
 * gravada por um envio que falhou (job de antes desta regra) não trava a junção.
 */
export function foraDepoisDeNormalizar(
  srv: NormalizadasDaMontagem, fora: readonly number[], clipeDe: (shot: number) => string | undefined,
): number[] {
  return fora.filter((shot) => srv.normalizadas?.includes(shot) && ehClipeNormalizado(clipeDe(shot)));
}
