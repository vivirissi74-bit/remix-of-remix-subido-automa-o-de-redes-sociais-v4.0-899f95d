// _shared/claude-rotina.ts — estados dos pedidos que o Claude da assinatura atende.
//
// O produto não chama o Claude: o pedido fica na fila (conteudo_pedidos,
// slide_pedidos, roteiro_pedidos, montagem_pedidos) e a pessoa abre o Claude com
// "Abrir no Claude"; ele atende pelo conector. A rotina que acordava o Claude por
// API da Anthropic saiu (decisão D2, 07/11/2026): nada aqui faz chamada de rede.

/** Status do job do Criar em que o pedido ao Claude ainda está aberto. */
export const STATUS_DO_PEDIDO = ['created', 'generating'];
