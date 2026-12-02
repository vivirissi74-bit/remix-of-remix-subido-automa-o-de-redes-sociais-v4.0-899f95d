// Link de senha: o mesmo endereço (/nova-senha) atende a recuperação e o
// convite. O Supabase devolve a pessoa com `#access_token=...&type=recovery`
// ou `type=invite` e, depois de criar a sessão, APAGA o hash. Quem lê o tipo
// depois disso não acha nada: por isso o tipo é capturado cedo (antes da tela
// montar) e guardado na aba por alguns minutos.

export type PasswordLinkType = "recovery" | "invite";

export const PASSWORD_LINK_KEY = "ce-password-link";
/** Tempo em que o tipo capturado ainda vale (recarregar a tela no meio). */
export const PASSWORD_LINK_MAX_AGE_MS = 30 * 60 * 1000;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function typeOf(params: URLSearchParams): PasswordLinkType | null {
  const type = params.get("type");
  return type === "recovery" || type === "invite" ? type : null;
}

/** Tipo do link que está no endereço (hash ou query); null se não é link de senha. */
export function readLinkType(hash: string, search: string): PasswordLinkType | null {
  return (
    typeOf(new URLSearchParams(hash.replace(/^#/, ""))) ??
    typeOf(new URLSearchParams(search.replace(/^\?/, "")))
  );
}

/** O Supabase recusou o link (usado ou vencido): volta `error=...` no endereço. */
export function linkHasError(hash: string, search: string): boolean {
  const inHash = new URLSearchParams(hash.replace(/^#/, ""));
  const inSearch = new URLSearchParams(search.replace(/^\?/, ""));
  return Boolean(
    inHash.get("error") ||
    inHash.get("error_code") ||
    inSearch.get("error") ||
    inSearch.get("error_code"),
  );
}

export function rememberLinkType(type: PasswordLinkType, storage: StorageLike, now: number): void {
  try {
    storage.setItem(PASSWORD_LINK_KEY, JSON.stringify({ type, at: now }));
  } catch {
    // aba sem armazenamento: a leitura direta do endereço ainda vale
  }
}

export function recallLinkType(storage: StorageLike, now: number): PasswordLinkType | null {
  try {
    const raw = storage.getItem(PASSWORD_LINK_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { type?: unknown; at?: unknown };
    if (saved.type !== "recovery" && saved.type !== "invite") return null;
    if (typeof saved.at !== "number" || now - saved.at > PASSWORD_LINK_MAX_AGE_MS || now < saved.at)
      return null;
    return saved.type;
  } catch {
    return null;
  }
}

export function forgetLinkType(storage: StorageLike): void {
  try {
    storage.removeItem(PASSWORD_LINK_KEY);
  } catch {
    // nada a esquecer
  }
}

/**
 * Lê o endereço de agora e guarda o tipo. Link recusado apaga o que estava
 * guardado (um link vencido não herda a permissão de um anterior). Devolve o
 * tipo que vale neste momento.
 */
export function capturePasswordLink(
  location: { hash: string; search: string },
  storage: StorageLike,
  now: number,
): PasswordLinkType | null {
  if (linkHasError(location.hash, location.search)) {
    forgetLinkType(storage);
    return null;
  }
  const type = readLinkType(location.hash, location.search);
  if (type) {
    rememberLinkType(type, storage, now);
    return type;
  }
  return recallLinkType(storage, now);
}

export interface PasswordLinkDecision {
  state: "ready" | "invalid";
  /** que tela mostrar: "Crie sua senha" (convite) ou "Defina sua nova senha" */
  mode: PasswordLinkType;
}

/** Conta criada pelo convite que ainda não criou a senha (marca do invite-user). */
export function contaDeConvite(userMetadata: Record<string, unknown> | null | undefined): boolean {
  return userMetadata?.convite === true;
}

/**
 * Libera o formulário só com sessão E prova de que a pessoa veio de um link de
 * senha (o tipo capturado ou o evento PASSWORD_RECOVERY do Auth). Sessão comum,
 * sem link, não troca senha por aqui.
 *
 * Desde 30/11/2026 o convite chega como link de recuperação (a conta nasce
 * ativa); a marca `convite` da conta é o que mostra "Crie sua senha".
 */
export function resolvePasswordLink(input: {
  hasSession: boolean;
  linkType: PasswordLinkType | null;
  recoveryEvent: boolean;
  conviteNaConta?: boolean;
}): PasswordLinkDecision {
  const mode: PasswordLinkType = input.conviteNaConta ? "invite" : (input.linkType ?? "recovery");
  const proof = input.linkType !== null || input.recoveryEvent;
  return { state: input.hasSession && proof ? "ready" : "invalid", mode };
}
