// _shared/teto-padrao.ts — o teto de uma cota nova chega a toda instância pelo código.
//
// `consume_rate_limit` (SQL) lê o teto em `app_settings.rate_limits[ação]` e, sem a
// chave, usa 30 por 60 minutos. Uma cota nova precisaria de dado novo no banco, e a
// ferramenta de migration do Lovable recusa migration só de dado (regra 4 do AGENTS.md);
// o preparo não roda dado do seed em instância que já tem dados. Aqui o código grava o
// teto padrão da ação quando a chave falta, uma vez por instância da função, antes da
// primeira cobrança: a instância de hoje e o remix novo nascem com o mesmo teto, sem
// migration. Só ACRESCENTA a chave: o valor que um administrador gravou nunca é trocado.
//
// Fica fora do rate-limit.ts de propósito: ele é importado por 20 funções, e mexer nele
// pediria o deploy de todas (fecho de imports).

export interface TetoDeUso {
  max: number;
  window_minutes: number;
}

type Json = Record<string, unknown>;

const rec = (v: unknown): Json =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : {};

/**
 * O valor novo de `rate_limits` com o teto padrão da ação, ou null quando a ação já tem
 * teto (o de agora fica, seja qual for).
 */
export function comTetoPadrao(atual: unknown, acao: string, padrao: TetoDeUso): Json | null {
  const tetos = rec(atual);
  if (acao in tetos) return null;
  return { ...tetos, [acao]: { max: padrao.max, window_minutes: padrao.window_minutes } };
}

export interface DepsDoTeto {
  /** o valor de app_settings.rate_limits (null quando a linha não existe) */
  ler: () => Promise<unknown>;
  gravar: (valor: Json) => Promise<void>;
}

/** Ações já conferidas nesta instância da função (o teto não some sozinho). */
const conferidas = new Set<string>();

/**
 * Garante o teto da ação em app_settings.rate_limits. Falha de leitura ou gravação não
 * derruba o pedido (a cota segue pelo SQL, com o teto que houver) e é tentada de novo
 * no próximo.
 */
export async function garantirTetoPadrao(
  deps: DepsDoTeto,
  acao: string,
  padrao: TetoDeUso,
): Promise<void> {
  if (conferidas.has(acao)) return;
  try {
    const novo = comTetoPadrao(await deps.ler(), acao, padrao);
    if (novo) await deps.gravar(novo);
    conferidas.add(acao);
  } catch (error) {
    console.warn(
      `[teto-padrao] não deu para gravar o teto de ${acao}:`,
      error instanceof Error ? error.message : error,
    );
  }
}

/** Só para os testes: esquece as ações conferidas. */
export function esquecerTetosConferidos(): void {
  conferidas.clear();
}
