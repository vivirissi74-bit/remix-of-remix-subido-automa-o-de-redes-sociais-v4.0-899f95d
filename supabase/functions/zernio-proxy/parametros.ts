// Filtro dos parâmetros de query dos relatórios de analytics (docs.zernio.com/api/analytics).
// Fica fora do index.ts para ser testado sem rede (supabase/tests/zernio-proxy/parametros_test.ts).
//
// `metricType` (camelCase) é o nome que o Zernio entende nos account-insights do Instagram
// e do TikTok (`total_value` | `time_series`). O `metric_type` antigo era ignorado lá e a
// leitura voltava sempre o total, nunca a série por dia; fica na lista por compatibilidade.

export const ANALYTICS_PARAMS = new Set([
  'postId',
  'platform',
  'accountId',
  'accountIds',
  'fromDate',
  'toDate',
  'limit',
  'page',
  'sortBy',
  'order',
  'granularity',
  'metrics',
  'since',
  'until',
  'metricType',
  'metric_type',
  'breakdown',
  'period',
  'days',
  'timezone',
]);

/**
 * Só pares da allowlist, com valor escalar curto, viram query (nada de path
 * traversal/objetos; chave fora da lista é descartada em silêncio).
 */
export function queryDosParametros(params: unknown): Record<string, string> {
  const query: Record<string, string> = {};
  if (typeof params !== 'object' || params === null || Array.isArray(params)) return query;
  for (const [k, v] of Object.entries(params as Record<string, unknown>)) {
    if (!ANALYTICS_PARAMS.has(k)) continue;
    if (typeof v !== 'string' && typeof v !== 'number') continue;
    const value = String(v).trim();
    if (!value || value.length > 200) continue;
    query[k] = value;
  }
  return query;
}
