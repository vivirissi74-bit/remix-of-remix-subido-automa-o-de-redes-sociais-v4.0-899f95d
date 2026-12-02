// _shared/conta-da-peca.ts — "Para qual conta?" (F2 de docs/plano-multicontas.md, 22/11/2026).
//
// A conta escolhida no Criar (opcional) dá o @ e o nome que o slide desenha. Vai no
// job (`generation_jobs.timings.conta`, gravado só pelo servidor) e na peça
// (`content_pieces.adapted_content.conta`). Campos jsonb que já existem: sem
// migration. Sem conta, a peça sai sem @. É dado de exibição: o publicar escolhe a
// conta de novo na tela.

export interface ContaDaPeca {
  accountId: string;
  username: string | null;
  name: string | null;
}

const MAX = 120;

function texto(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().replace(/^@+/, '').slice(0, MAX);
  return t ? t : null;
}

/** Lê a conta de um corpo de requisição ou de um jsonb; inválida = null. */
export function lerConta(raw: unknown): ContaDaPeca | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const accountId = typeof r.accountId === 'string' ? r.accountId.trim().slice(0, MAX) : '';
  if (!accountId || !/^[\w.:-]+$/.test(accountId)) return null;
  const username = texto(r.username);
  const name = typeof r.name === 'string' && r.name.trim() ? r.name.trim().slice(0, MAX) : null;
  if (!username && !name) return null;
  return { accountId, username, name };
}

/** A conta gravada no job (`timings.conta`). */
export function contaDoJob(timings: unknown): ContaDaPeca | null {
  if (!timings || typeof timings !== 'object') return null;
  return lerConta((timings as Record<string, unknown>).conta);
}
