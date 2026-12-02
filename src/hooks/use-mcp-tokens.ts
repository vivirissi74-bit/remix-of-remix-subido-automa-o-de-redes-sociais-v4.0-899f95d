import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { invalidateConnectionQueries } from "@/hooks/use-connection-refresh";
import { supabase } from "@/integrations/supabase/client";
import {
  enderecoAnunciado,
  enderecoDoConector,
  enderecoParaTela,
} from "@/lib/endereco-da-instancia";

// `mcp_tokens` ainda fora dos types gerados (o Lovable os regenera depois da
// migration) — client não-tipado só neste módulo, mesmo padrão do use-rss.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

// ---------------------------------------------------------------------------
// Tokens do conector MCP (ponto 6 do plano docs/14).
//
// O token é GERADO NO NAVEGADOR e só o hash sha256 vai para o banco. O valor em
// claro aparece uma única vez, na tela de quem criou: nunca trafega para o
// servidor, e não há o que vazar do nosso lado.
// ---------------------------------------------------------------------------

export interface McpToken {
  id: string;
  name: string;
  hint: string;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

async function sha256(texto: string): Promise<string> {
  const bytes = new TextEncoder().encode(texto);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function gerarToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** A chave da leitura dos acessos (a mesma em CONNECTION_QUERY_KEYS). */
const CHAVE_DOS_ACESSOS = ["mcp-tokens"] as const;
/** "Claude conectado?" de toda tela (RPC claude_conectado; a mesma em CONNECTION_QUERY_KEYS). */
const CHAVE_CLAUDE_CONECTADO = ["claude-conectado"] as const;

export function useMcpTokens(opcoes: { acompanhar?: boolean; enabled?: boolean } = {}) {
  return useQuery({
    queryKey: CHAVE_DOS_ACESSOS,
    enabled: opcoes.enabled ?? true,
    // "conectado agora" acompanha o uso real só na tela do conector (L4); nos
    // cartões e selos, a leitura não se repete sozinha
    refetchInterval: opcoes.acompanhar ? 30_000 : false,
    queryFn: async (): Promise<McpToken[]> => {
      const { data, error } = await supabase
        .from("mcp_tokens")
        .select("id, name, hint, last_used_at, revoked_at, created_at")
        .is("revoked_at", null)
        .order("created_at", { ascending: false });
      if (error) throw new Error(error.message);
      return (data ?? []) as McpToken[];
    },
  });
}

/** Devolve o token em CLARO uma única vez — a UI mostra e não guarda. */
export function useCreateMcpToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (name: string): Promise<string> => {
      const token = gerarToken();
      const { data: sessionData } = await supabase.auth.getSession();
      const { error } = await supabase.from("mcp_tokens").insert({
        name: name.trim() || "Conector",
        token_hash: await sha256(token),
        hint: token.slice(-4),
        created_by: sessionData.session?.user.id ?? null,
      });
      if (error) throw new Error(error.message);
      return token;
    },
    // "Claude conectado" é lido em várias telas (Criar, Vídeos, Ajustes): relê tudo
    onSettled: () => invalidateConnectionQueries(queryClient),
  });
}

export function useRevokeMcpToken() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      const { error } = await supabase
        .from("mcp_tokens")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", id);
      if (error) throw new Error(error.message);
    },
    // "Claude conectado" é lido em várias telas (Criar, Vídeos, Ajustes): relê tudo
    onSettled: () => invalidateConnectionQueries(queryClient),
  });
}

/**
 * "Desconectar o Claude": revoga de uma vez todos os acessos ainda não revogados
 * (23/11/2026, pedido do Samuel). Remover o conector só no claude.ai não avisa o app:
 * é aqui que o acesso é cortado. Só admin (o gatilho mcp_tokens_guarda recusa os outros).
 * Resolve depois de reler os acessos e o "Claude conectado?", para o diálogo só fechar
 * com a tela já no passo 1; o resto das conexões relê em seguida.
 */
export function useDesconectarClaude() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<void> => {
      const { error } = await supabase
        .from("mcp_tokens")
        .update({ revoked_at: new Date().toISOString() })
        .is("revoked_at", null);
      if (error) throw new Error(error.message);
      // a RLS pode esconder um acesso (update com 0 linhas, sem erro): confere no
      // servidor que não sobrou nenhum, para a tela não dizer "desconectado" à toa
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- função fora dos types gerados
      const { data } = await (supabase as any).rpc("claude_conectado");
      if (data === true)
        throw new Error(
          "Ainda há um acesso do Claude ativo que você não pode desligar. Peça a outro administrador.",
        );
    },
    onSettled: async () => {
      // relê tudo o que diz "conectado ou não"; espera só os dois que esta tela mostra
      invalidateConnectionQueries(queryClient);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: CHAVE_DOS_ACESSOS }),
        queryClient.invalidateQueries({ queryKey: CHAVE_CLAUDE_CONECTADO }),
      ]);
    },
  });
}

/** Reserva calculada pelo env (o supabase.co da instância), para quando o servidor não responde. */
const MCP_URL_CALCULADO = enderecoDoConector();

/** As chamadas do próprio app ao conector seguem pelo endereço do app, como o cliente do Supabase. */
const MCP_DO_APP = `${import.meta.env.VITE_SUPABASE_URL ?? ""}/functions/v1/mcp-server`;

/**
 * O endereço do conector que a pessoa cola no Claude, lido do próprio mcp-server
 * (GET .well-known/oauth-protected-resource, pelo endereço do app). É exatamente o
 * que ele anuncia ao Claude no login, e o Claude recusa qualquer outro: assim a
 * tela acerta seja qual for o domínio que o Lovable der ao app (remix novo:
 * lovable.cloud) ou ao servidor. Servidor sem resposta ou fora do formato: vale a
 * reserva calculada; sem nenhum dos dois, null (a tela mostra CONECTOR_SEM_ENDERECO).
 * `conferindo`: a primeira resposta ainda não chegou (a tela não deixa copiar).
 */
export function useEnderecoDoConector(): { endereco: string | null; conferindo: boolean } {
  const anunciado = useQuery({
    queryKey: ["mcp-endereco-anunciado"],
    // o endereço não muda durante o uso: uma leitura por sessão
    staleTime: Infinity,
    gcTime: Infinity,
    retry: 1,
    // offline também tenta (e falha na hora): sem isso a leitura fica parada e a tela presa no skeleton
    networkMode: "always",
    queryFn: async (): Promise<string | null> => {
      const response = await fetch(`${MCP_DO_APP}/.well-known/oauth-protected-resource`, {
        // intermediário pendurado não segura a tela: depois do prazo, vale a reserva
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw new Error(`O conector respondeu ${response.status}.`);
      return enderecoAnunciado(await response.json());
    },
  });
  return enderecoParaTela(anunciado, MCP_URL_CALCULADO);
}

/**
 * Erro de uma chamada ao conector, com o status: 0 = a rede falhou (sem resposta),
 * 4xx = o servidor recusou o pedido. A tela de autorizar separa os dois.
 */
export class ErroDoConector extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function postConnector(path: string, body: unknown): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  let response: Response;
  try {
    response = await fetch(`${MCP_DO_APP}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${data.session?.access_token ?? ""}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ErroDoConector("Sem conexão com o servidor. Confira a internet e tente de novo.", 0);
  }
  const result = (await response.json().catch(() => ({}))) as Record<string, string>;
  if (!response.ok)
    throw new ErroDoConector(result.error_description ?? "Não deu para concluir.", response.status);
  return result;
}

/** O servidor confirma cliente e retorno antes de a tela oferecer qualquer botão. */
export function useConnectorRequest(request: {
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
}) {
  return useQuery({
    queryKey: ["mcp-oauth-check", request],
    retry: false,
    enabled: Boolean(request.client_id && request.redirect_uri && request.code_challenge),
    queryFn: async () => {
      await postConnector("/check", request);
      return true;
    },
  });
}

/** Autoriza o conector; devolve para onde voltar, já com o código. */
export async function approveConnector(request: {
  client_id?: string;
  redirect_uri?: string;
  state?: string;
  code_challenge?: string;
}): Promise<string> {
  return (await postConnector("/approve", request)).redirect_to;
}

/** Registra onde o app está: a autorização abre nesse endereço. */
export function rememberAppOrigin(): void {
  void postConnector("/app-origin", { origin: window.location.origin }).catch(() => {});
}

export function redirectHost(uri: string | undefined): string {
  try {
    return uri ? new URL(uri).hostname : "";
  } catch {
    return "";
  }
}
