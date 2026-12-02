import { redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

/** Destino seguro pós-login: só paths internos (nunca URL absoluta de fora). */
export function safeRedirectPath(raw: string | undefined): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

/** Rotas da área logada que abrem mesmo com o onboarding por fazer. */
const ONBOARDING_EXEMPT_PATHS = ["/autorizar-claude", "/conectar-claude"];

/**
 * A rota fica fora do redirecionamento para o onboarding? Só o caminho exato
 * (com ou sem barra final): nada de prefixo, para não abrir outras telas.
 */
export function skipsOnboardingGuard(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return ONBOARDING_EXEMPT_PATHS.includes(path);
}

/**
 * Guard 1 — sessão. Sem sessão → /login (preservando o deep link em ?redirect=).
 * Usado no `beforeLoad` do layout `_app` (e de `/onboarding`).
 *
 * No hard reload o supabase-js pode responder null enquanto ainda restaura/
 * refresca o token do localStorage — sem o retry, F5 em qualquer página
 * jogava usuário logado pro /login (e o deep link se perdia).
 */
export async function requireSession(from?: string) {
  let { data } = await supabase.auth.getSession();
  if (!data.session && typeof window !== "undefined") {
    // hard reload no client: dá tempo do supabase-js restaurar/refrescar o token
    await new Promise((resolve) => setTimeout(resolve, 300));
    ({ data } = await supabase.auth.getSession());
  }
  if (!data.session) {
    // No SSR nunca há sessão (localStorage é do client) — o redirect leva o
    // deep link junto e o /login devolve o usuário pro destino após hidratar.
    const here =
      from ??
      (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/");
    throw redirect({ to: "/login", search: !here || here === "/" ? {} : { redirect: here } });
  }
  return data.session;
}

/** Guard do `/login` — já autenticado → home (ou o deep link preservado). */
export async function redirectIfAuthenticated(redirectTo?: string) {
  const { data } = await supabase.auth.getSession();
  if (data.session) {
    throw redirect({ to: safeRedirectPath(redirectTo) });
  }
}

/**
 * Checagem "signup aberto?" do primeiro acesso pós-Remix.
 * `true` somente quando a RPC `has_any_admin()` responde `false`
 * (ainda não existe admin → o primeiro signUp cria o admin).
 * RPC ausente/erro → assumir que há admin (signup fechado).
 */
export async function fetchSignupOpen(): Promise<boolean> {
  try {
    // Já existe admin: a instância foi preparada antes da primeira conta, e o
    // login não espera o preparo (lentidão L4: com o banco engasgado, a tela
    // ficava em "Conferindo o seu acesso…" por 24 s ou mais só por ele).
    const primeira = await perguntarSeHaAdmin();
    if (primeira === true) return false;
    // Sem admin, ou sem resposta (remix recém-criado pode nascer sem o privilégio
    // da função): repõe o que a cópia não traz ANTES de existir conta (os
    // privilégios do cofre fecham aqui) e pergunta de novo.
    await prepareInstance();
    return (await perguntarSeHaAdmin()) === false;
  } catch {
    return false;
  }
}

/** `has_any_admin()`: true/false, ou null quando a função não respondeu. */
async function perguntarSeHaAdmin(): Promise<boolean | null> {
  const { data, error } = await supabase.rpc("has_any_admin");
  if (error || typeof data !== "boolean") return null;
  return data;
}

let instancePrepared: Promise<string | null> | null = null;

/**
 * Instância nova se prepara sozinha (migration 0047). O Remix do Lovable copia
 * tabelas e funções, mas não as linhas semeadas (canais, modelos de vídeo), os
 * privilégios, o Realtime nem o gatilho de cadastro; em 11/11/2026 um remix
 * nasceu sem canal e toda geração falhava. `preparar_instancia()` repõe tudo e,
 * numa instância pronta, só responde "pronta". Uma chamada por aba; falha aqui
 * nunca impede o login (instância antiga sem a função segue como estava).
 */
export function prepareInstance(): Promise<string | null> {
  if (instancePrepared) return instancePrepared;
  const attempt = (async () => {
    try {
      // "preparando" = outro acesso está preparando agora (dois /login ao mesmo
      // tempo num remix novo). Espera e pergunta de novo: seguir adiante mostraria
      // "Crie a conta" ou "Entrar" com a instância pela metade.
      for (let tentativa = 0; ; tentativa++) {
        const { data, error } = await supabase.rpc("preparar_instancia");
        if (error) return null;
        const result = typeof data === "string" ? data : null;
        if (isInstancePreparing(result) && tentativa < PREPARO_ESPERAS) {
          await new Promise((resolve) => setTimeout(resolve, PREPARO_ESPERA_MS));
          continue;
        }
        if (result?.startsWith("incompleta")) console.warn("[instância]", result);
        return result;
      }
    } catch {
      return null;
    }
  })();
  instancePrepared = attempt;
  // Só "pronta" e "preparada" contam como feito. Falha, "sem_permissao" e
  // "incompleta" não ficam guardadas: o próximo acesso nesta aba tenta de novo
  // (antes, uma falha de rede no primeiro acesso valia pela aba inteira).
  void attempt.then((result) => {
    if (!isInstancePrepared(result) && instancePrepared === attempt) instancePrepared = null;
  });
  return attempt;
}

/** Outro acesso está preparando a instância agora: espere e pergunte de novo. */
export function isInstancePreparing(result: string | null): boolean {
  return result === "preparando";
}

/** Espera entre duas perguntas e quantas vezes (o preparo tem limite de 120 s). */
const PREPARO_ESPERA_MS = 3000;
const PREPARO_ESPERAS = 45;

/** O preparo da instância terminou de verdade? */
export function isInstancePrepared(result: string | null): boolean {
  return result === "pronta" || result === "preparada";
}

/** Contas que já pediram o primeiro acesso nesta aba e seguiram sem papel. */
const firstAccessDenied = new Set<string>();

/**
 * Conta logada sem papel: pede ao banco o que o gatilho de cadastro daria.
 * Acontece na instância recém-criada por Remix, que nasce sem o gatilho — a
 * primeira conta entrava sem papel e o início nunca abria. A regra fica no
 * banco (`ensure_profile`, migration 0045): sem admin, vira admin; com admin,
 * só quem tem convite. Sem papel concedido, não pergunta de novo nesta aba.
 */
async function claimFirstAccess(userId: string): Promise<string | null> {
  if (firstAccessDenied.has(userId)) return null;
  const { data, error } = await supabase.rpc("ensure_profile");
  if (error) return null;
  if (typeof data === "string" && data) return data;
  firstAccessDenied.add(userId);
  return null;
}

/**
 * Roles do usuário logado (RLS restringe às próprias linhas).
 * Tabela ainda inexistente ou erro → lista vazia (esconde recursos de admin).
 */
export async function fetchUserRoles(esperado?: string): Promise<string[]> {
  try {
    let { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session && typeof window !== "undefined") {
      // mesma corrida do requireSession: sem esta espera, um admin que abre a
      // página antes do token restaurar vira "sem role" — e o guard o expulsa
      await new Promise((resolve) => setTimeout(resolve, 300));
      ({ data: sessionData } = await supabase.auth.getSession());
    }
    const userId = sessionData.session?.user.id;
    if (!userId) return [];
    // quem pediu esperava outra conta (a sessão trocou no meio): o papel desta
    // não pode cair na chave daquela
    if (esperado && esperado !== userId) return [];

    const { data, error } = await supabase.from("user_roles").select("role").eq("user_id", userId);
    if (error) return [];
    const roles = (data ?? []).map((row) => row.role);
    if (roles.length > 0) return roles;

    const claimed = await claimFirstAccess(userId);
    return claimed ? [claimed] : [];
  } catch {
    return [];
  }
}

/** Conveniência sobre `fetchUserRoles` — controla item Config e guard de `/config`. */
export async function fetchIsAdmin(esperado?: string): Promise<boolean> {
  const roles = await fetchUserRoles(typeof esperado === "string" ? esperado : undefined);
  const admin = roles.includes("admin");
  // instância que ganhou admin antes de ser preparada (remix antigo) se conserta
  // aqui, em segundo plano (L5): numa instância pronta o preparo só responde
  // "pronta", e a abertura não espera por ele
  if (admin) prepararDepois();
  return admin;
}

/** Evento da janela: o preparo em segundo plano mudou a instância. */
export const INSTANCIA_PREPARADA = "ce:instancia-preparada";

/** Roda o preparo quando o navegador estiver ocioso (uma vez por aba, como antes). */
function prepararDepois(): void {
  if (typeof window === "undefined") return;
  const ocioso = window.requestIdleCallback ?? ((fn: () => void) => window.setTimeout(fn, 3000));
  ocioso(
    () =>
      void prepareInstance().then((resultado) => {
        // fez trabalho de verdade (remix antigo, correção de catálogo): a abertura
        // leu o estado de antes, então as telas relêem (layout da área logada)
        if (resultado === "preparada") window.dispatchEvent(new Event(INSTANCIA_PREPARADA));
      }),
    { timeout: 8000 },
  );
}
