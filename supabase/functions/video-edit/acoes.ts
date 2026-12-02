// Quem pode chamar cada ação do video-edit. Puro, sem rede (testado em acoes_test.ts).
//
// Todo usuário logado edita vídeo pela tela (decisão D3, 07/11/2026). O que o
// Claude entrega pelo conector continua sendo de servidor: um usuário comum
// nunca entrega nem aplica no lugar do Claude.

/**
 * Ações que só o conector (mcp-server, com a chave de serviço), o cron ou um
 * admin chamam: entregar e aplicar o trabalho do Claude e conferir o teto. Um
 * usuário comum pede pela tela (suggest, plan, external_open, apply…); ele nunca
 * entrega no lugar do Claude. `tick` sem edit_id varre a fila inteira: também é
 * de servidor (com edit_id é o bastão da própria edição, que pode voltar com o
 * JWT da pessoa).
 */
const ACOES_DE_SERVIDOR = new Set(['external_apply', 'external_render', 'external_deliver', 'external_budget']);

/**
 * O campo "O que mudar neste vídeo" (plan sem `via`) é escrito pela IA do
 * servidor (Gemini incluso), como o resto da edição: todo usuário pede
 * (decisões de 07/11 e 12/11/2026). Pedir ao Claude da pessoa (plan com
 * `via: 'connector'`) segue só do admin: o Claude que atende é o do admin, com
 * ferramentas de serviço.
 */
export function acaoDeUsuario(action: unknown, editId: unknown, via?: unknown): boolean {
  return motivoDaRecusa(action, editId, via) === null;
}

/** Frase da recusa para um usuário comum, ou null quando a ação é dele. */
export function motivoDaRecusa(action: unknown, editId: unknown, via?: unknown): string | null {
  if (typeof action !== 'string') return null; // cai em "Ação desconhecida"
  if (action === 'tick') return typeof editId === 'string' ? null : 'Esta ação é do motor de vídeo.';
  if (ACOES_DE_SERVIDOR.has(action)) return 'Esta ação é do seu Claude pelo conector, não da tela.';
  if (action === 'plan' && via === 'connector') return 'Pedir ao Claude é do administrador. Peça a um administrador.';
  return null;
}
