// Origem de uma edição aberta para o Claude da pessoa e o que um pedido novo
// reaproveita de uma análise anterior. Puro, sem rede (testado em origem_test.ts).

/** Quem abriu a edição: o botão "Abrir editor" da tela ou o Claude pelo conector (video_abrir). */
export type OrigemDaEdicao = 'tela' | 'conector';

/**
 * O conector diz `origem: 'conector'`. Sem isso, quem tem sessão de usuário é a
 * tela; chamada de servidor sem usuário (conector antigo, sem o campo) é conector.
 */
export function origemDaAbertura(pedida: unknown, userId: string | null): OrigemDaEdicao {
  if (pedida === 'conector') return 'conector';
  if (pedida === 'tela') return 'tela';
  return userId ? 'tela' : 'conector';
}

/**
 * Da análise anterior, só o que é do vídeo (transcrição, quadros, duração).
 * O que é de um pedido (texto, plano, reserva, conversa, origem, entrega recusada)
 * nunca passa para o próximo: senão uma pergunta antiga do Claude reapareceria no
 * pedido novo.
 */
export function analiseReaproveitavel<T extends Record<string, unknown>>(analysis: T | undefined): Record<string, unknown> {
  const {
    suggestions: _s, draft: _d, sources: _f, request: _r, pedido: _pd, claim: _c, plano: _p,
    conversa: _m, aguardando_pessoa: _a, retomado_em: _t, acordou: _w, origem: _o, ultima_recusa: _u,
    ...known
  } = (analysis ?? {}) as Record<string, unknown>;
  return known;
}
