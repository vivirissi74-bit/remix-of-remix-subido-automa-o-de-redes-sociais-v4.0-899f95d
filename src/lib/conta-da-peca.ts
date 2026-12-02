// "Para qual conta?" (F2 de docs/plano-multicontas.md, 22/11/2026): a conta escolhida
// no Criar dá o @ e o nome que o slide desenha. Mora em `adapted_content.conta` da
// peça (o servidor grava; espelho de supabase/functions/_shared/conta-da-peca.ts).
// Sem conta, a peça sai sem @ e sem nome.

import type { ZernioAccount } from "@/hooks/use-zernio";

export interface ContaDaPeca {
  accountId: string;
  username: string | null;
  name: string | null;
}

/** Lê a conta de um jsonb; inválida = null. */
export function lerConta(raw: unknown): ContaDaPeca | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const accountId = typeof r.accountId === "string" ? r.accountId.trim() : "";
  if (!accountId) return null;
  const username =
    typeof r.username === "string" && r.username.trim()
      ? r.username.trim().replace(/^@+/, "")
      : null;
  const name = typeof r.name === "string" && r.name.trim() ? r.name.trim() : null;
  if (!username && !name) return null;
  return { accountId, username, name };
}

/** A conta da peça (`adapted_content.conta`). */
export function contaDaPeca(
  piece: { adapted_content?: unknown } | null | undefined,
): ContaDaPeca | null {
  const adapted = piece?.adapted_content;
  if (!adapted || typeof adapted !== "object") return null;
  return lerConta((adapted as Record<string, unknown>).conta);
}

/** A conta do Zernio no formato gravado na peça. */
export function contaDe(
  account: Pick<ZernioAccount, "accountId" | "username" | "name">,
): ContaDaPeca {
  return {
    accountId: account.accountId,
    username: account.username ? account.username.replace(/^@+/, "") : null,
    name: account.name || null,
  };
}
