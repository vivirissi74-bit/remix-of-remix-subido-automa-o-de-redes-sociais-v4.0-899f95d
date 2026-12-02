interface AssistantTransport {
  getAccessToken: () => Promise<string | null>;
  invoke: (options: {
    body: Record<string, unknown>;
    headers: { Authorization: string };
  }) => Promise<{ data: unknown; error: unknown }>;
}

/** Check again at dispatch time: sign-out can occur after a query is enabled. */
export async function requestAssistant(
  body: Record<string, unknown>,
  transport: AssistantTransport,
) {
  const accessToken = await transport.getAccessToken();
  if (!accessToken) return { status: "signed_out" } as const;

  const response = await transport.invoke({
    body,
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  return { status: "completed", ...response } as const;
}

// ---------------------------------------------------------------------------
// Chave colada no chat: a mensagem vai ao provedor de IA e fica no histórico da
// aba, então o texto com cara de chave é trocado antes de sair do navegador.
// Os formatos são os dos provedores do app: OpenAI e Anthropic (sk-), ElevenLabs,
// Zernio e HeyGen (sk_), Replicate (r8_), xAI, Tavily, Firecrawl, Apify, Google,
// JWT e hexadecimal longo.
// ---------------------------------------------------------------------------

export const CHAVE_ESCONDIDA = "[chave escondida]";

const PADROES_DE_CHAVE: RegExp[] = [
  /\bsk[-_][A-Za-z0-9_-]{16,}/g,
  /\br8_[A-Za-z0-9]{20,}/g,
  /\b(?:xai|tvly|fc)-[A-Za-z0-9_-]{16,}/g,
  /\bapify_api_[A-Za-z0-9]{16,}/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  /(?<![A-Za-z0-9])[A-Fa-f0-9]{32,}(?![A-Za-z0-9])/g,
];

/** Troca por {@link CHAVE_ESCONDIDA} todo trecho com formato de chave de API. */
export function mascararChaves(texto: string): string {
  return PADROES_DE_CHAVE.reduce((acc, re) => acc.replace(re, CHAVE_ESCONDIDA), texto);
}

// ---------------------------------------------------------------------------
// Histórico do assistente: uma conversa por pessoa. A chave antiga era uma só
// para a aba inteira; quem entrava depois na mesma aba via a conversa da pessoa
// anterior, e ela ainda era reenviada como histórico da nova.
// ---------------------------------------------------------------------------

interface HistoryStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Prefixo de toda chave do histórico (a chave antiga, sem usuário, é o próprio prefixo). */
export const ASSISTANT_HISTORY_PREFIX = "ce.assistant.history";

export function assistantHistoryKey(userId: string): string {
  return `${ASSISTANT_HISTORY_PREFIX}.${userId}`;
}

/** Conversa guardada desta pessoa; sem pessoa ou sem armazenamento, vazia. */
export function readAssistantHistory<T>(storage: HistoryStorage, userId: string | null): T[] {
  if (!userId) return [];
  try {
    const raw = storage.getItem(assistantHistoryKey(userId));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function writeAssistantHistory<T>(
  storage: HistoryStorage,
  userId: string | null,
  messages: T[],
  keep: number,
): void {
  if (!userId) return;
  try {
    storage.setItem(assistantHistoryKey(userId), JSON.stringify(messages.slice(-keep)));
  } catch {
    // sem armazenamento (modo privado): a conversa vive só em memória
  }
}

/** No "Sair": apaga a conversa de todo mundo nesta aba, inclusive a chave antiga. */
export function clearAssistantHistory(storage: HistoryStorage): void {
  try {
    const keys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const key = storage.key(i);
      if (key && key.startsWith(ASSISTANT_HISTORY_PREFIX)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // nada a apagar
  }
}
