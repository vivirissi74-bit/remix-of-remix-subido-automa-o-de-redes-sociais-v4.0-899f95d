/**
 * O que aconteceu com a última autorização do Claude feita por este admin (POST
 * /status do mcp-server): conectado, esperando, não terminou ou nada. Relida com
 * as conexões ao voltar à aba (CONNECTION_QUERY_KEYS): é ao voltar do claude.ai
 * que a pessoa precisa saber se deu certo.
 */
export const conectorClaudeKeys = {
  volta: () => ["claude-volta"] as const,
};
