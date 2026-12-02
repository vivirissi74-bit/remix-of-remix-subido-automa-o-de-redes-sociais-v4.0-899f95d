// Cotas de uso das ações do zernio-proxy (_shared/rate-limit.ts → consume_rate_limit).
// Fora do index.ts para ser testado sem rede (supabase/tests/zernio-proxy/cotas_test.ts).
//
// - 'zernio-publish': publicar e publicar vídeo (caro e sem volta), cobrada no case.
// - 'zernio-analytics': os relatórios do Desempenho ('analytics'). A tela lê de 3 a 6
//   relatórios por troca de conta ou de período; dividir os 120 por hora de
//   'zernio-read' com contas, status e reenvio derrubava o Desempenho num uso normal
//   (relato do Samuel, 30/11/2026). Teto padrão gravado pelo código quando a chave falta
//   (_shared/teto-padrao.ts): chega à instância de hoje e ao remix sem migration.
// - 'zernio-read': as outras leituras que batem na API do Zernio.

import type { TetoDeUso } from '../_shared/teto-padrao.ts';

export const COTA_DO_DESEMPENHO = 'zernio-analytics';
/** 600 por hora: 10 por minuto em média, folga para várias contas e períodos. */
export const TETO_DO_DESEMPENHO: TetoDeUso = { max: 600, window_minutes: 60 };

const LEITURAS = new Set([
  'list-accounts',
  'avatar-para-logo',
  'get-status',
  'retry',
  'director-status',
  'director-retry',
]);

/** A cota que a ação gasta antes de chamar o Zernio; null quando não há (ou é a de publicar). */
export function cotaDaLeitura(action: unknown): string | null {
  if (action === 'analytics') return COTA_DO_DESEMPENHO;
  return typeof action === 'string' && LEITURAS.has(action) ? 'zernio-read' : null;
}
