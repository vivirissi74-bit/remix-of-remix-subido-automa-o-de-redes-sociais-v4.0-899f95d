// Contas do Zernio para a tela Contas (docs/contas-casos-de-uso.md).
//
// - GET /v1/accounts devolve, por padrão, só as contas DENTRO do limite do
//   plano; com includeOverLimit=true, todas. A conta acima do limite sumia da
//   tela sem aviso — agora ela vem marcada (B3).
// - GET /v1/accounts/health traz a validade do token. O formato exato da
//   resposta não está documentado no cliente gerado: a leitura aceita as
//   variações conhecidas e, na dúvida, não marca nada (B2).

type Json = Record<string, unknown>;

export type AccountStatus = 'ok' | 'reconnect' | 'over_limit';

export const accountIdOf = (a: Json): string => String(a._id ?? a.id ?? a.accountId ?? '');

/** Linhas de uma resposta de lista (`{accounts:[...]}` ou array cru). */
export function accountRows(r: unknown): Json[] {
  if (Array.isArray(r)) return r as Json[];
  const o = (r ?? {}) as Json;
  if (Array.isArray(o.accounts)) return o.accounts as Json[];
  if (Array.isArray(o.data)) return o.data as Json[];
  return [];
}

/**
 * Junta as listas sem repetir conta. `within` = dentro do plano; o que só
 * aparece em `all` está acima do limite.
 */
export function mergeAccounts(within: Json[], all: Json[]): { row: Json; overLimit: boolean }[] {
  const inPlan = new Set(within.map(accountIdOf).filter(Boolean));
  const seen = new Set<string>();
  const out: { row: Json; overLimit: boolean }[] = [];
  for (const row of [...within, ...all]) {
    const id = accountIdOf(row);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const flagged = row.isOverLimit === true || row.overLimit === true;
    out.push({ row, overLimit: flagged || !inPlan.has(id) });
  }
  return out;
}

const BAD = /expir|invalid|revok|disconnect|reconnect|reauth|unauthori|error/i;

/** Precisa reconectar? Lê as variações conhecidas da resposta de saúde. */
export function needsReconnect(h: Json): boolean {
  if (h.needsReconnect === true || h.needsReauth === true || h.requiresReconnect === true) return true;
  if (h.tokenValid === false || h.isValid === false || h.valid === false) return true;
  const token = h.tokenStatus ?? h.token;
  if (typeof token === 'string' && BAD.test(token)) return true;
  if (token && typeof token === 'object') {
    const t = token as Json;
    if (t.valid === false || t.isValid === false || t.expired === true) return true;
    if (typeof t.status === 'string' && BAD.test(t.status)) return true;
  }
  return typeof h.status === 'string' && BAD.test(h.status);
}

/** accountId → precisa reconectar. Resposta ilegível = mapa vazio (nada marcado). */
export function reconnectMap(raw: unknown): Map<string, boolean> {
  const map = new Map<string, boolean>();
  for (const h of accountRows(raw)) {
    const id = accountIdOf(h) || String((h.account as Json | undefined)?._id ?? '');
    if (id) map.set(id, needsReconnect(h));
  }
  return map;
}

export function statusOf(overLimit: boolean, reconnect: boolean | undefined): AccountStatus {
  if (overLimit) return 'over_limit';
  return reconnect ? 'reconnect' : 'ok';
}
