// Estado do conector de IA, sem React: o token vira uma frase que a pessoa entende.

const LIVE_MINUTES = 10;

export type ConnectorState = "off" | "waiting" | "on" | "live";

/** O acesso do conector vence em 90 dias (mesma regra do mcp-server). */
export const ACESSO_VALIDADE_MS = 90 * 24 * 3600_000;

/** Os acessos vivos de um Claude (claude.ai, Claude Code): não revogados e dentro dos 90 dias. */
export function acessosDoClaude<
  T extends { name?: string; revoked_at?: string | null; created_at?: string | null },
>(tokens: readonly T[], now = Date.now()): T[] {
  return tokens.filter(
    (t) =>
      !t.revoked_at &&
      !(t.created_at && now - new Date(t.created_at).getTime() > ACESSO_VALIDADE_MS),
  );
}

export function connectorState(
  all: readonly {
    name?: string;
    last_used_at: string | null;
    revoked_at?: string | null;
    created_at?: string | null;
  }[],
  now = Date.now(),
): { state: ConnectorState; lastUsed: Date | null } {
  const tokens = acessosDoClaude(all, now);
  if (!tokens.length) return { state: "off", lastUsed: null };
  const times = tokens.flatMap((t) => (t.last_used_at ? [new Date(t.last_used_at).getTime()] : []));
  if (!times.length) return { state: "waiting", lastUsed: null };
  const last = Math.max(...times);
  return {
    state: now - last < LIVE_MINUTES * 60_000 ? "live" : "on",
    lastUsed: new Date(last),
  };
}
