// O endereço pelo qual o servidor desta instância se apresenta a quem é de fora
// (o Claude da pessoa): https://<ref>.supabase.co.
//
// Por quê: desde 18/11/2026 o Lovable dá aos remixes novos
// VITE_SUPABASE_URL = https://c--<id>-prod.lovable.cloud (um intermediário do
// Lovable), mas as funções continuam se conhecendo pelo SUPABASE_URL do runtime,
// https://<ref>.supabase.co: é esse o endereço que o mcp-server anuncia no login
// do Claude e nas URLs assinadas dos vídeos. Se a tela mostra o endereço do
// Lovable, o Claude recusa o conector ("Não foi possível registrar no serviço de
// login").
//
// Só para o que vai para fora (endereço do conector, domínio a liberar no Claude,
// referência do projeto). O cliente do Supabase e as chamadas do próprio app
// continuam no VITE_SUPABASE_URL.

type EnvDaInstancia = {
  VITE_SUPABASE_PROJECT_ID?: string | null;
  VITE_SUPABASE_URL?: string | null;
};

// leitura estática: o Vite só troca import.meta.env.VITE_* escrito por extenso
const ENV_DO_APP: EnvDaInstancia = {
  VITE_SUPABASE_PROJECT_ID: import.meta.env.VITE_SUPABASE_PROJECT_ID,
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
};

/** Referência de projeto do Supabase: letras minúsculas e números. */
const FORMATO_DO_REF = /^[a-z0-9]+$/;

/**
 * A referência do projeto Supabase desta instância ("ubwesesnnsxnpzeeaswo").
 * Host <ref>.supabase.co no VITE_SUPABASE_URL vence: é o projeto com que o app
 * fala, e a instância antiga fica exatamente como antes. Com outro host (o
 * lovable.cloud do remix novo), vem do VITE_SUPABASE_PROJECT_ID. Sem nenhum dos
 * dois, null.
 */
export function refDaInstancia(env: EnvDaInstancia = ENV_DO_APP): string | null {
  const doHost = refDoHost(env.VITE_SUPABASE_URL);
  if (doHost) return doHost;

  const id = env.VITE_SUPABASE_PROJECT_ID?.trim();
  return id && FORMATO_DO_REF.test(id) ? id : null;
}

/** "https://<ref>.supabase.co/..." → ref; qualquer outro host ou endereço inválido, null. */
function refDoHost(url: string | null | undefined): string | null {
  const limpo = url?.trim();
  if (!limpo) return null;
  try {
    const host = new URL(limpo).hostname;
    return /^([a-z0-9]+)\.supabase\.co$/.exec(host)?.[1] ?? null;
  } catch {
    return null;
  }
}

/** "https://<ref>.supabase.co", sem barra no fim; null sem referência. */
export function enderecoDaInstancia(env: EnvDaInstancia = ENV_DO_APP): string | null {
  const ref = refDaInstancia(env);
  return ref ? `https://${ref}.supabase.co` : null;
}

/**
 * O endereço do conector CALCULADO pelo env: reserva para quando o servidor não
 * responde (ver enderecoAnunciado). Sem referência, null: a tela avisa em vez de
 * oferecer o endereço lovable.cloud, que o Claude recusa.
 */
export function enderecoDoConector(env: EnvDaInstancia = ENV_DO_APP): string | null {
  const endereco = enderecoDaInstancia(env);
  return endereco ? `${endereco}/functions/v1/mcp-server` : null;
}

/** O caminho do conector, igual em toda instância. */
const CAMINHO_DO_CONECTOR = "/functions/v1/mcp-server";

/**
 * O endereço do conector como o próprio mcp-server se apresenta ao Claude: o
 * `resource` de GET <conector>/.well-known/oauth-protected-resource. É a fonte da
 * verdade: o Claude recusa qualquer endereço diferente desse, então a tela mostra
 * este, seja qual for o domínio que o Lovable der ao app ou ao servidor.
 * Só aceita https e o caminho do conector; qualquer outra coisa, null (a tela usa
 * a reserva calculada).
 */
export function enderecoAnunciado(metadados: unknown): string | null {
  if (!metadados || typeof metadados !== "object") return null;
  const resource = (metadados as { resource?: unknown }).resource;
  if (typeof resource !== "string") return null;
  try {
    const url = new URL(resource.trim());
    const caminho = url.pathname.replace(/\/+$/, "");
    if (url.protocol !== "https:" || url.search || url.hash || url.username) return null;
    if (caminho !== CAMINHO_DO_CONECTOR) return null;
    return `${url.origin}${caminho}`;
  } catch {
    return null;
  }
}

/**
 * O endereço que a tela usa, a partir da leitura do servidor: o anunciado vence;
 * servidor sem resposta (erro) ou fora do formato (null), a reserva calculada.
 * Enquanto a primeira resposta não chega, null com `conferindo` (nada para copiar).
 */
export function enderecoParaTela(
  leitura: { data?: string | null; isPending: boolean },
  calculado: string | null,
): { endereco: string | null; conferindo: boolean } {
  if (leitura.isPending) return { endereco: null, conferindo: true };
  return { endereco: leitura.data ?? calculado, conferindo: false };
}

/** O que a tela mostra no lugar do endereço do conector quando ele não pode ser montado. */
export const CONECTOR_SEM_ENDERECO =
  "Não deu para montar o endereço do conector desta instância. Fale com quem instalou o app.";
