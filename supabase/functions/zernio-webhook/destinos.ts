// Evento do Zernio num post com vários destinos (o Feed e os stories, ou o Reel e o
// Story, 30/11/2026). Separado do index.ts para os testes (supabase/tests/zernio-webhook/).

import { statusDosDestinos, type EstadoDoDestino } from '../_shared/instagram-destinos.ts';

/**
 * O status do envio quando o evento é de um destino só (post.platform.*) e o post tem
 * mais de um: o de todos os destinos juntos ('publishing' enquanto algum espera). null =
 * vale a regra de sempre (post com um destino, ou evento do post inteiro).
 */
export function statusDoEventoComDestinos(
  event: string,
  destinos: readonly EstadoDoDestino[],
): string | null {
  if (destinos.length < 2) return null;
  if (event !== 'post.platform.published' && event !== 'post.platform.failed') return null;
  return statusDosDestinos(destinos);
}
