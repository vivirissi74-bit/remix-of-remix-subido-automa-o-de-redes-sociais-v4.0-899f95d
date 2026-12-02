/** Id no formato do banco (uuid). Id fora do formato não vai ao banco: o
 *  Postgres devolve 400 e a consulta ficaria repetindo a falha em vez de dizer
 *  "não encontrada". */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): boolean {
  return typeof value === "string" && UUID_RE.test(value);
}
