/**
 * Chaves de cache do Desempenho num lugar só (docs/plano-multicontas.md;
 * camada de dados, docs/camada-de-dados.md). As leituras do Zernio (posts, diário,
 * seguidores, melhor horário) e do mercado. O filtro por conta é `select` no cliente
 * sobre a mesma leitura (src/lib/desempenho-contas.ts): uma leitura por tabela por tela.
 * As chaves são as mesmas de antes (nada muda no cache, só o lugar onde moram).
 */
import { queryOptions, type Query } from "@tanstack/react-query";

import { lerAppSetting } from "@/hooks/use-app-settings";
import {
  chaveDosPostsDoLinkedin,
  lerPostsGuardados,
  type PostsDoLinkedinGuardados,
} from "../../supabase/functions/_shared/treg-linkedin";

/** Período da leitura: dias ou o intervalo de datas que o Zernio recebe. */
type Periodo = number | { fromDate: string; toDate: string };

export const desempenhoKeys = {
  /** prefixo de tudo que vem do Zernio para o Desempenho */
  zernio: () => ["zernio-analytics"] as const,
  posts: (range: Periodo) => ["zernio-analytics", "overview", range] as const,
  diario: (range: Periodo, accountId: string | null) =>
    ["zernio-analytics", "daily-metrics", range, accountId] as const,
  /** prefixo do perfil pessoal do LinkedIn inteiro (relido ao voltar para a aba: reconectar muda) */
  perfilLinkedinTodos: () => ["zernio-analytics", "linkedin-aggregate"] as const,
  perfilLinkedin: (range: Periodo, accountId: string | null) =>
    ["zernio-analytics", "linkedin-aggregate", range, accountId] as const,
  /**
   * números da conta escolhida (contas alcançadas e visualizações por dia, pessoas
   * alcançadas no total): Instagram, TikTok ou o perfil do LinkedIn
   */
  insightsDaConta: (rede: string | null, range: Periodo, accountId: string | null) =>
    ["zernio-analytics", "account-insights", rede, range, accountId] as const,
  /** prefixo dos seguidores (relido quando uma conta chega ou é reconectada) */
  seguidoresTodos: () => ["zernio-analytics", "follower-stats"] as const,
  seguidores: (range: Periodo) => ["zernio-analytics", "follower-stats", range] as const,
  melhorHorario: (accountId: string | null) =>
    ["zernio-analytics", "best-time", accountId] as const,
  /** posts e seguidores dos concorrentes (prefixos, para reler depois de "Atualizar") */
  postsDosConcorrentes: () => ["competitor-posts"] as const,
  seguidoresDosConcorrentes: () => ["competitor-followers"] as const,
  /**
   * todos os posts do perfil pessoal do LinkedIn lidos pelo Treg (app_settings
   * `linkedin_posts:<conta>`): mudam só pelo "Ler meus posts", que grava o resultado
   */
  postsDoLinkedin: (accountId: string | null) => ["linkedin-posts-lidos", accountId] as const,
};

/** Os posts do LinkedIn lidos pelo Treg para a conta (null: ainda não lidos). */
export const postsDoLinkedinOpcoes = (accountId: string | null, enabled = true) =>
  queryOptions({
    queryKey: desempenhoKeys.postsDoLinkedin(accountId),
    enabled: enabled && Boolean(accountId),
    // muda só pela leitura (que grava aqui) ou por outro administrador: 5 min sem reler
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<PostsDoLinkedinGuardados | null> =>
      lerPostsGuardados(await lerAppSetting(chaveDosPostsDoLinkedin(accountId as string))),
  });

/**
 * Voltar à aba relê o perfil do LinkedIn só quando ele ainda não serve (pede para
 * reconectar, falta o plano, não respondeu): é aí que a pessoa pode ter resolvido em
 * outra aba. Com os números do perfil na tela, a volta não gasta uma leitura do Zernio
 * (a cota de leituras do Desempenho acabava com idas e voltas entre abas, 30/11/2026).
 */
export function perfilLinkedinPrecisaConferir(query: Query): boolean {
  const dado = query.state.data as { estado?: unknown } | undefined;
  return dado?.estado !== "perfil";
}
