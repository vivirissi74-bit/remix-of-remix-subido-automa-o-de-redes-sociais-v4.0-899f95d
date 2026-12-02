import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { desempenhoKeys } from "@/queries/desempenho";
import { decisaoDoDiario } from "@/lib/desempenho-contas";

import { supabase } from "@/integrations/supabase/client";
import { REDES_ATIVAS, REDES_DO_FORMATO } from "@/hooks/use-channels";
import { getFunctionError } from "@/lib/edge-functions";
import { esperaDoLimite, LimiteDeLeitura, type LeituraNaTela } from "@/lib/limite-de-leitura";
import { viaValor } from "@/lib/via";
import {
  coversRange,
  FOLLOWER_STATS_MAX_DAYS,
  dailyFromRows,
  dateRange,
  dedupeFollowerSeries,
  dedupePosts,
  joinSameAccount,
  pagesOf,
  onlyConnectedAccounts,
  followerSeriesFromRows,
  comTeto,
  lerPerfilLinkedin,
  PERFIL_TETO_MS,
  normalizeBestTime,
  periodoDoPerfil,
  normalizeDaily,
  normalizeFollowerStats,
  normalizeOverview,
  normalizePosts,
  normalizeTimeline,
  type AccountMetricsRow,
  type BestTimeSlot,
  type DailyPoint,
  type FollowerSeries,
  type FonteDoDiario,
  type Overview,
  type PerfilLinkedin,
  type TimelinePoint,
  type ZernioPost,
} from "@/lib/zernio-analytics";
import {
  INSTAGRAM_DIAS_RESERVA,
  INSTAGRAM_MAX_DIAS,
  leituraDoInstagram,
  leituraDoLinkedin,
  leituraDoTiktok,
  METRICAS_IG_SERIE,
  METRICAS_IG_TOTAL,
  METRICAS_TIKTOK,
  periodoDaConta,
  redeDaLeitura,
  TIKTOK_MAX_DIAS,
  tipoDoErro,
  type LeituraDaConta,
  type PeriodoDaConta,
  type RedeDaLeitura,
} from "@/lib/insights-da-conta";

// ---------------------------------------------------------------------------
// Hooks da publicação real via Zernio (Eixo 1 — docs/10-plano-integracoes.md).
// Todo tráfego passa pela edge function zernio-proxy; a key NUNCA chega aqui.
// ---------------------------------------------------------------------------

/**
 * Redes que o Zernio conecta e que o app sabe ler (rótulo, ícone, conta antiga).
 * Para CONECTAR, a tela usa só REDES_PARA_CONECTAR (as redes do app).
 */
export const ZERNIO_PLATFORMS = [
  "instagram",
  "twitter",
  "threads",
  "linkedin",
  "facebook",
  "tiktok",
] as const;
export type ZernioPlatform = (typeof ZERNIO_PLATFORMS)[number];

/** As redes que a tela oferece para conectar (23/11/2026): Instagram, LinkedIn e TikTok. */
export const REDES_PARA_CONECTAR: readonly ZernioPlatform[] = REDES_ATIVAS;

export const ZERNIO_PLATFORM_LABELS: Record<ZernioPlatform, string> = {
  instagram: "Instagram",
  twitter: "X (Twitter)",
  threads: "Threads",
  linkedin: "LinkedIn",
  facebook: "Facebook",
  tiktok: "TikTok",
};

/**
 * channel_type → rede de ORIGEM do formato no Zernio (espelho de _shared/zernio.ts).
 * O carrossel também sai no LinkedIn: para saber TODAS as redes de um formato, use
 * `redesDoFormato` (use-channels.ts); a rede do envio é a da conta escolhida.
 */
export const CHANNEL_TO_ZERNIO_PLATFORM: Record<string, ZernioPlatform> = Object.fromEntries(
  Object.entries(REDES_DO_FORMATO).map(([type, redes]) => [type, redes[0] as ZernioPlatform]),
);

export interface ZernioAccount {
  accountId: string;
  platform: string;
  name: string;
  username: string | null;
  avatar: string | null;
  /**
   * ok · reconnect (permissão venceu: não publica até reconectar) ·
   * over_limit (passou do limite do plano no Zernio: não publica nem mede).
   * Ausente em respostas antigas do proxy = ok.
   */
  status?: "ok" | "reconnect" | "over_limit";
  /**
   * Perfil pessoal do LinkedIn ("maria-s", o /in/ do endereço) quando o Zernio diz;
   * null quando não diz (ou outra rede). Ausente em respostas antigas do proxy.
   */
  perfil?: string | null;
}

/** A conta pode receber peças agora? */
export const accountUsable = (a: ZernioAccount) => (a.status ?? "ok") === "ok";

async function invokeZernio<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke("zernio-proxy", { body });
  if (error) {
    const falha = await getFunctionError(error, fallback);
    // a cota de leituras acabou: a tela mantém os números que tem (limite-de-leitura.ts)
    if (falha.code === "rate_limited") {
      throw new LimiteDeLeitura(falha.message, esperaDoLimite(falha.details));
    }
    throw new Error(falha.message);
  }
  return data as T;
}

/**
 * Leituras do Desempenho: frescas por 5 minutos (trocar de conta ou de período e voltar
 * não lê de novo) e guardadas por 30 (voltar depois mostra os números de antes enquanto
 * relê; se a releitura bater na cota, eles ficam, com o aviso).
 */
const LEITURA_DAS_REDES = { staleTime: 5 * 60 * 1000, gcTime: 30 * 60 * 1000 } as const;

/**
 * Contas sociais conectadas no Zernio. `enabled` evita a chamada antes da key
 * estar configurada (a proxy responderia 400 zernio_not_configured).
 */
export function useZernioAccounts(enabled = true) {
  return useQuery({
    queryKey: ["zernio-accounts"],
    enabled,
    retry: false,
    queryFn: async (): Promise<ZernioAccount[]> => {
      const data = await invokeZernio<{ accounts: ZernioAccount[] }>(
        { action: "list-accounts" },
        "Não foi possível listar as contas conectadas.",
      );
      return dedupeAccounts(data.accounts ?? []);
    },
  });
}

/**
 * O Zernio devolve a MESMA conta duas vezes quando ela foi autorizada mais de
 * uma vez (ids diferentes, mesmo @ na mesma rede). Na tela isso vira "@marca ·
 * 34 seguidores" em dobro e um pedido de escolha de conta ao publicar. Fica a
 * primeira; sem @, o id é o que distingue.
 */
function dedupeAccounts(accounts: ZernioAccount[]): ZernioAccount[] {
  const seen = new Set<string>();
  return accounts.filter((account) => {
    const key = account.username
      ? `${account.platform}:${account.username.toLowerCase()}`
      : `${account.platform}:${account.accountId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * A conta cuja foto de perfil pode virar o logo da marca: o Instagram conectado
 * e utilizável que tem foto. Sem ela, a tela não oferece a opção.
 */
export function contaParaLogo(accounts: ZernioAccount[] | undefined): ZernioAccount | null {
  return (
    (accounts ?? []).find(
      (a) => a.platform === "instagram" && accountUsable(a) && Boolean(a.avatar),
    ) ?? null
  );
}

/** O logo atual já é a foto de perfil desta conta? (zernio-proxy grava logo/instagram-<conta>-<ts>) */
export function logoEhDaConta(logoPath: string | null, accountId: string): boolean {
  return Boolean(logoPath?.startsWith(`logo/instagram-${accountId}-`));
}

/**
 * Copia a foto de perfil da conta conectada para o armazenamento da marca e
 * devolve o caminho, que vai para o rascunho do Brand kit (admin). Sem custo:
 * a foto vem do Zernio, que já lista as contas.
 */
export function useLogoDoPerfil() {
  return useMutation({
    mutationFn: async (accountId: string) =>
      invokeZernio<{ path: string }>(
        { action: "avatar-para-logo", account_id: accountId },
        "Não foi possível usar a foto do perfil como logo.",
      ),
  });
}

/** URL OAuth para conectar uma conta da plataforma (admin). Abrir em nova aba. */
export function useConnectUrl() {
  return useMutation({
    mutationFn: async (input: { platform: ZernioPlatform; redirectUrl?: string }) => {
      const data = await invokeZernio<{ url: string }>(
        {
          action: "connect-url",
          platform: input.platform,
          ...(input.redirectUrl ? { redirect_url: input.redirectUrl } : {}),
        },
        "Não foi possível gerar a URL de conexão.",
      );
      return data.url;
    },
  });
}

/**
 * Desconecta a conta no Zernio (admin). A edge cancela os agendamentos dela e
 * tira a conta dos formatos; o histórico do Desempenho fica no banco.
 */
export function useDisconnectAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (accountId: string) =>
      invokeZernio<{ ok: boolean; canceled: number }>(
        { action: "disconnect-account", account_id: accountId },
        "Não foi possível desconectar a conta.",
      ),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["zernio-accounts"] });
      void queryClient.invalidateQueries({ queryKey: ["app-settings", "zernio_account_formats"] });
    },
  });
}

/** Registra (ou re-registra) o webhook de status no Zernio (admin). */
export function useSetupWebhook() {
  return useMutation({
    mutationFn: async () =>
      invokeZernio<{ ok: boolean; webhook_id: string | null }>(
        { action: "setup-webhook" },
        "Não foi possível ativar o aviso de status do Zernio.",
      ),
  });
}

// ---------------------------------------------------------------------------
// Publicação da peça
// ---------------------------------------------------------------------------

export type PublishStatus =
  | "pending"
  | "scheduled"
  | "publishing"
  | "published"
  | "partial"
  | "failed"
  | "cancelled";

export interface PublishedPost {
  id: string;
  piece_id: string;
  request_id: string;
  zernio_post_id: string | null;
  platform: string;
  account_id: string;
  status: PublishStatus;
  scheduled_for: string | null;
  published_at: string | null;
  public_url: string | null;
  error: string | null;
  /** o post como o Zernio devolveu: o estado de cada destino (Feed e stories) */
  raw?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export const PUBLISH_STATUS_LABELS: Record<PublishStatus, string> = {
  pending: "Enviando",
  scheduled: "Agendada",
  publishing: "Publicando",
  published: "Publicada",
  partial: "Publicada em parte",
  failed: "Falha ao publicar",
  cancelled: "Cancelada",
};

function invalidatePublishState(queryClient: ReturnType<typeof useQueryClient>, pieceId?: string) {
  if (pieceId) {
    void queryClient.invalidateQueries({ queryKey: ["published-post", pieceId] });
    void queryClient.invalidateQueries({ queryKey: ["piece", pieceId] });
  }
  void queryClient.invalidateQueries({ queryKey: ["published-posts"] });
  void queryClient.invalidateQueries({ queryKey: ["pieces"] });
}

/** Publica agora ou agenda no Zernio (mode 'schedule' usa o scheduled_at da peça). */
export function usePublishPiece() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      pieceId: string;
      mode: "now" | "schedule";
      /** Obrigatória quando mais de uma conta aceita o formato da peça. */
      accountId?: string;
      /** Slide com movimento que vai como vídeo (o carrossel aceita 1 por post). */
      slideAnimado?: number;
      /** Rede da conta escolhida (o carrossel sai no Instagram e no LinkedIn). */
      platform?: string;
      /** Carrossel no LinkedIn: o PDF montado no navegador (renders/<peça>/linkedin-documento-<ms>.pdf). */
      documentoPath?: string;
      /** Instagram: Feed ('principal'), Story ou os dois ('ambos') */
      instagramDestino?: "principal" | "story" | "ambos";
    }) => {
      const data = await invokeZernio<{ published_post: PublishedPost }>(
        {
          action: "publish",
          piece_id: input.pieceId,
          mode: input.mode,
          ...(input.accountId ? { account_id: input.accountId } : {}),
          ...(input.slideAnimado !== undefined ? { slide_animado: input.slideAnimado } : {}),
          ...(input.platform ? { platform: input.platform } : {}),
          ...(input.documentoPath ? { documento_path: input.documentoPath } : {}),
          ...(input.instagramDestino ? { instagram_destino: input.instagramDestino } : {}),
        },
        "Não foi possível publicar a peça.",
      );
      return data.published_post;
    },
    onSuccess: (_data, input) => {
      viaValor("conteudo_publicado", { tipo: "peca", agendado: input.mode === "schedule" });
      return invalidatePublishState(queryClient, input.pieceId);
    },
  });
}

/** Reconciliação on-demand com o Zernio (1 chamada — ex.: ao abrir a peça). */
export function useSyncPublishStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (pieceId: string) => {
      const data = await invokeZernio<{ published_post: PublishedPost | null }>(
        { action: "get-status", piece_id: pieceId },
        "Não foi possível atualizar o status da publicação.",
      );
      return data.published_post;
    },
    onSuccess: (_data, pieceId) => invalidatePublishState(queryClient, pieceId),
  });
}

/** Retry de publicação com falha que JÁ existe no Zernio. */
export function useRetryPublish() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { publishedPostId: string; pieceId: string }) => {
      const data = await invokeZernio<{ published_post: PublishedPost }>(
        { action: "retry", published_post_id: input.publishedPostId },
        "Não foi possível tentar publicar de novo.",
      );
      return data.published_post;
    },
    onSuccess: (_data, input) => invalidatePublishState(queryClient, input.pieceId),
  });
}

/** Propaga o reagendamento ao Zernio (chamado junto do update de scheduled_at). */
export function useUpdateZernioSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      publishedPostId: string;
      pieceId: string;
      scheduledFor: string;
    }) => {
      const data = await invokeZernio<{ published_post: PublishedPost }>(
        {
          action: "update-schedule",
          published_post_id: input.publishedPostId,
          scheduled_for: input.scheduledFor,
        },
        "Não foi possível reagendar no Zernio.",
      );
      return data.published_post;
    },
    onSuccess: (_data, input) => invalidatePublishState(queryClient, input.pieceId),
  });
}

/** Cancela um agendamento pendente no Zernio. */
export function useCancelPublish() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { publishedPostId: string; pieceId: string }) => {
      const data = await invokeZernio<{ published_post: PublishedPost }>(
        { action: "cancel", published_post_id: input.publishedPostId },
        "Não foi possível cancelar o agendamento.",
      );
      return data.published_post;
    },
    onSuccess: (_data, input) => invalidatePublishState(queryClient, input.pieceId),
  });
}

// ---------------------------------------------------------------------------
// Analytics (Dashboard → Desempenho)
// ---------------------------------------------------------------------------

export type ZernioReport =
  | "overview"
  | "daily-metrics"
  | "follower-stats"
  | "best-time"
  | "post-timeline"
  | "posting-frequency"
  | "content-decay"
  | "ig-insights"
  | "ig-follower-history"
  | "demographics"
  | "tiktok-insights"
  | "youtube-insights"
  // perfil pessoal do LinkedIn inteiro (useLinkedinPerfil)
  | "linkedin-aggregate";

export type AnalyticsRange = 7 | 30 | 90 | 365;

export const ANALYTICS_RANGE_LABELS: Record<AnalyticsRange, string> = {
  7: "7 dias",
  30: "30 dias",
  90: "90 dias",
  365: "1 ano",
};

/** Título do bloco Desempenho para o período. */
export function analyticsRangeTitle(range: AnalyticsRange): string {
  return range === 365 ? "Último ano" : `Últimos ${range} dias`;
}

// Leituras diárias gravadas pela metrics-sync (supabase/sql/analytics.sql).
// `account_metrics_daily` ainda não está nos types gerados — client não-tipado
// só neste módulo; erro de leitura (tabela ausente) vale como "sem histórico".
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const METRICS_COLUMNS =
  "account_id, platform, username, day, followers, followers_gained, followers_lost, impressions, reach, views, likes, comments, shares, saves, clicks";

async function readAccountRows(
  filter: { accountId: string } | { followers: true },
  fromDate: string,
): Promise<AccountMetricsRow[] | null> {
  let query = db.from("account_metrics_daily").select(METRICS_COLUMNS).gte("day", fromDate);
  query =
    "accountId" in filter
      ? query.eq("account_id", filter.accountId)
      : query.not("followers", "is", null);
  const { data, error } = await query.order("day", { ascending: true }).limit(5000);
  if (error) return null;
  return (data ?? []) as AccountMetricsRow[];
}

/**
 * Primeiro dia com leitura no banco (null = metrics-sync ainda não rodou ou a
 * tabela não existe). Decide se o período "1 ano" aparece.
 */
export function useMetricsHistory(enabled = true) {
  return useQuery({
    queryKey: ["metrics-history"],
    enabled,
    retry: false,
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<{ firstDay: string | null }> => {
      const { data, error } = await db
        .from("account_metrics_daily")
        .select("day")
        .order("day", { ascending: true })
        .limit(1);
      if (error) return { firstDay: null };
      const first = (data as Array<{ day: string }> | null)?.[0]?.day ?? null;
      return { firstDay: first };
    },
  });
}

/** Períodos disponíveis: 7/30/90 sempre; "1 ano" só com histórico no banco. */
export function useAnalyticsRanges(enabled = true): AnalyticsRange[] {
  const history = useMetricsHistory(enabled);
  return history.data?.firstDay ? [7, 30, 90, 365] : [7, 30, 90];
}

/**
 * Relatório de analytics do Zernio (passthrough com allowlist na proxy).
 * `enabled=false` enquanto a key/contas não existem — o Dashboard mostra
 * EmptyState em vez de disparar chamadas que falham.
 */
export function useZernioAnalytics<T = Record<string, unknown>>(
  report: ZernioReport,
  params: Record<string, string | number> = {},
  enabled = true,
) {
  return useQuery({
    queryKey: ["zernio-analytics", report, params],
    enabled,
    retry: false,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<T> =>
      invokeZernio<T>(
        { action: "analytics", report, params },
        "Não foi possível carregar o relatório.",
      ),
  });
}

/** Teto de páginas de publicações por leitura (500 posts no período). */
const POSTS_MAX_PAGES = 5;

/** Publicações com métricas (GET /v1/analytics) nos últimos `days` dias. */
export function useZernioPosts(days: AnalyticsRange | number, enabled = true) {
  const range = dateRange(days);
  return useQuery({
    queryKey: desempenhoKeys.posts(range),
    enabled,
    retry: false,
    ...LEITURA_DAS_REDES,
    queryFn: async (): Promise<{ posts: ZernioPost[]; overview: Overview }> => {
      // Página de 100 (o máximo do Zernio). Até 23/11 só a primeira entrava: no
      // "1 ano" de uma conta ativa os posts depois do centésimo sumiam da tela.
      const page = (n: number) =>
        invokeZernio<Record<string, unknown>>(
          {
            action: "analytics",
            report: "overview",
            params: { ...range, limit: 100, page: n, sortBy: "date", order: "desc" },
          },
          "Não foi possível carregar as publicações com métricas.",
        );
      const first = await page(1);
      const pages = Math.min(pagesOf(first) ?? 1, POSTS_MAX_PAGES);
      // uma página seguinte que falhe não derruba a tela: fica o que chegou
      const rest = await Promise.allSettled(
        Array.from({ length: Math.max(0, pages - 1) }, (_, i) => page(i + 2)),
      );
      const ok = rest.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
      const posts = dedupePosts([first, ...ok].flatMap(normalizePosts));
      return { posts, overview: normalizeOverview(first) };
    },
  });
}

/** Um post específico do Zernio (peça publicada) — GET /v1/analytics?postId=. */
export function useZernioPost(zernioPostId: string | null | undefined) {
  return useQuery({
    queryKey: ["zernio-analytics", "post", zernioPostId],
    enabled: Boolean(zernioPostId),
    retry: false,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<ZernioPost | null> => {
      const raw = await invokeZernio<Record<string, unknown>>(
        { action: "analytics", report: "overview", params: { postId: zernioPostId as string } },
        "Não foi possível carregar as métricas desta peça.",
      );
      const posts = normalizePosts(raw);
      return (
        posts.find((p) => p.id === zernioPostId || p.latePostId === zernioPostId) ??
        posts[0] ??
        null
      );
    },
  });
}

/**
 * Métricas somadas por dia. Banco primeiro (linha `_all` da metrics-sync) quando
 * ele cobre o período; senão GET /v1/analytics/daily-metrics, com o banco como
 * reserva se o Zernio falhar. Tabela vazia = comportamento de sempre.
 */
export function useZernioDaily(
  days: AnalyticsRange | number,
  enabled = true,
  /** uma conta só (Desempenho com 2+ contas); o banco guarda só a soma */
  accountId: string | null = null,
) {
  const range = dateRange(days);
  return useQuery({
    queryKey: desempenhoKeys.diario(range, accountId),
    enabled,
    retry: false,
    ...LEITURA_DAS_REDES,
    // o metrics-sync relê o Zernio a cada 15 min; a tela acompanha
    refetchInterval: 15 * 60 * 1000,
    queryFn: async (): Promise<DailyPoint[]> => {
      if (accountId) {
        // o Zernio filtra por conta; o banco não tem alcance por conta
        return normalizeDaily(
          await invokeZernio<Record<string, unknown>>(
            {
              action: "analytics",
              report: "daily-metrics",
              params: { ...(days > 90 ? dateRange(90) : range), accountId },
            },
            "Não foi possível carregar as métricas diárias.",
          ),
        );
      }
      const rows = await readAccountRows({ accountId: "_all" }, range.fromDate);
      const stored = rows ? dailyFromRows(rows) : [];
      // Acima de 90 dias o Zernio responde pelos 90 mais recentes e o banco pelo
      // resto; antes o banco valia sozinho e o alcance anterior à 1ª leitura sumia.
      const recent = days > 90 ? dateRange(90) : range;
      if (coversRange(stored[0]?.date ?? null, recent.fromDate)) return stored;
      try {
        const fresh = normalizeDaily(
          await invokeZernio<Record<string, unknown>>(
            { action: "analytics", report: "daily-metrics", params: recent },
            "Não foi possível carregar as métricas diárias.",
          ),
        );
        if (recent === range) return fresh;
        return [...stored.filter((p) => p.date < recent.fromDate), ...fresh];
      } catch (err) {
        if (stored.length) return stored;
        throw err;
      }
    },
  });
}

/**
 * Perfil pessoal do LinkedIn inteiro, por dia: todas as publicações do membro, feitas
 * por aqui ou não (zernio-proxy, report "linkedin-aggregate", DAILY). O daily-metrics por
 * conta só traz as publicações feitas pelo Zernio, e o perfil pessoal ficava quase vazio.
 * Sem alcance por dia: o público é das impressões. Falta de permissão e plano chegam como
 * estado (reconnect, plan); conta que não é perfil pessoal vira "sem-perfil". Passou do
 * teto (PERFIL_TETO_MS) ou deu erro: a consulta falha e a tela fica com a leitura de sempre.
 * A mesma consulta serve à releitura depois de reconectar (fetchQuery).
 */
export function perfilLinkedinQuery(days: AnalyticsRange | number, accountId: string | null) {
  const periodo = periodoDoPerfil(days);
  return queryOptions({
    queryKey: desempenhoKeys.perfilLinkedin(periodo, accountId),
    retry: false,
    ...LEITURA_DAS_REDES,
    queryFn: async (): Promise<PerfilLinkedin> =>
      lerPerfilLinkedin(
        await comTeto(
          invokeZernio<Record<string, unknown>>(
            {
              action: "analytics",
              report: "linkedin-aggregate",
              params: { accountId: accountId as string, aggregation: "DAILY", ...periodo },
            },
            "Não foi possível carregar os números do perfil.",
          ),
          PERFIL_TETO_MS,
          "Os números do perfil demoraram para chegar.",
        ),
        periodo,
      ),
  });
}

export function useLinkedinPerfil(
  days: AnalyticsRange | number,
  enabled: boolean,
  accountId: string | null,
) {
  return useQuery({
    ...perfilLinkedinQuery(days, accountId),
    enabled: enabled && Boolean(accountId),
    refetchInterval: 15 * 60 * 1000,
  });
}

/** Diário vazio estável: um [] novo a cada render refazia as conclusões do bento à toa. */
const SEM_DIAS: DailyPoint[] = [];

/**
 * O diário da conta que o Desempenho mede. Conta do LinkedIn: o perfil inteiro primeiro
 * (useLinkedinPerfil); a leitura de sempre (useZernioDaily) só quando ele não serve
 * (página de empresa, falta permissão ou plano, erro), e só depois da resposta dele.
 * `fonte` diz de onde vieram os números: "perfil", o que falta ("reconnect", "plan"),
 * ou null (a leitura de sempre). A decisão é pura (decisaoDoDiario, com teste).
 */
export function useDiarioDaConta(
  days: AnalyticsRange | number,
  enabled: boolean,
  conta: { accountId: string; platform: string } | null,
  /** filtra a leitura de sempre pela conta (com 2+ contas); com uma só, vai a soma do banco */
  porConta: boolean,
): {
  daily: DailyPoint[];
  isLoading: boolean;
  fonte: FonteDoDiario | null;
  /** as duas consultas (perfil e a de sempre), para o aviso da cota de leituras */
  leituras: readonly LeituraNaTela[];
} {
  const linkedin = conta?.platform.toLowerCase() === "linkedin" ? conta.accountId : null;
  const perfil = useLinkedinPerfil(days, enabled && linkedin !== null, linkedin);
  const decisao = decisaoDoDiario({
    habilitado: enabled,
    linkedin: linkedin !== null,
    perfil: perfil.data,
    perfilCarregando: perfil.isLoading,
  });
  const deSempre = useZernioDaily(
    days,
    decisao.pedirDeSempre,
    porConta ? (conta?.accountId ?? null) : null,
  );
  return {
    daily: decisao.doPerfil ?? deSempre.data ?? SEM_DIAS,
    isLoading: decisao.esperandoPerfil || (decisao.doPerfil === null && deSempre.isLoading),
    fonte: decisao.fonte,
    leituras: [perfil, deSempre],
  };
}

/**
 * Seguidores por dia e por conta. Banco primeiro (leitura diária da
 * metrics-sync) quando ele cobre o período; senão GET /v1/accounts/follower-stats,
 * com o banco como reserva se o Zernio falhar.
 */
export function useFollowerStats(days: AnalyticsRange | number, enabled = true) {
  const range = dateRange(days);
  return useQuery({
    queryKey: desempenhoKeys.seguidores(range),
    enabled,
    retry: false,
    ...LEITURA_DAS_REDES,
    staleTime: 15 * 60 * 1000,
    refetchInterval: 15 * 60 * 1000,
    queryFn: async (): Promise<FollowerSeries[]> => {
      const rows = await readAccountRows({ followers: true }, range.fromDate);
      const stored = rows ? dedupeFollowerSeries(followerSeriesFromRows(rows)) : [];
      const firstDay =
        stored
          .map((s) => s.points[0]?.date ?? null)
          .filter((d): d is string => d !== null)
          .sort()[0] ?? null;
      if (coversRange(firstDay, range.fromDate)) return stored;
      // o Zernio aceita até 1 ano por pedido: acima disso, o ano mais recente
      const asked = days > FOLLOWER_STATS_MAX_DAYS ? dateRange(FOLLOWER_STATS_MAX_DAYS) : range;
      try {
        const fresh = dedupeFollowerSeries(
          normalizeFollowerStats(
            await invokeZernio<Record<string, unknown>>(
              {
                action: "analytics",
                report: "follower-stats",
                params: { ...asked, granularity: "daily" },
              },
              "Não foi possível carregar os seguidores.",
            ),
          ),
        );
        // o Zernio só conhece a autorização de agora; as leituras gravadas das
        // anteriores (mesmo @) seguem junto, e useAccountFollowerStats as une
        // na série da conta conectada — reconectar não zera o histórico
        return joinSameAccount([...fresh, ...stored]);
      } catch (err) {
        if (stored.length) return stored;
        throw err;
      }
    },
  });
}

/**
 * Seguidores das contas conectadas: a série de cada conta uma vez só. Use esta
 * em toda soma de seguidores (Início, Desempenho); a useFollowerStats crua
 * pode trazer a mesma conta duas vezes.
 */
export function useAccountFollowerStats(days: AnalyticsRange | number, enabled = true) {
  const accounts = useZernioAccounts(enabled);
  const stats = useFollowerStats(days, enabled);
  const data = useMemo(
    () => onlyConnectedAccounts(stats.data, accounts.data),
    [stats.data, accounts.data],
  );
  return { ...stats, data };
}

/** Evolução de um post ao longo dos dias (GET /v1/analytics/post-timeline). */
export function useZernioPostTimeline(postId: string | null | undefined) {
  return useQuery({
    queryKey: ["zernio-analytics", "post-timeline", postId],
    enabled: Boolean(postId),
    retry: false,
    staleTime: 5 * 60 * 1000,
    queryFn: async (): Promise<TimelinePoint[]> =>
      normalizeTimeline(
        await invokeZernio<Record<string, unknown>>(
          { action: "analytics", report: "post-timeline", params: { postId: postId as string } },
          "Não foi possível carregar a linha do tempo da publicação.",
        ),
      ),
  });
}

/**
 * Melhor horário para publicar, já calculado pelo Zernio. Com `accountId`, só
 * as publicações daquela conta: o Desempenho mede uma conta por vez, e o
 * horário não pode misturar o público de outra.
 */
export function useZernioBestTime(enabled = true, accountId: string | null = null) {
  return useQuery({
    queryKey: desempenhoKeys.melhorHorario(accountId),
    enabled,
    retry: false,
    ...LEITURA_DAS_REDES,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<BestTimeSlot[]> =>
      normalizeBestTime(
        await invokeZernio<Record<string, unknown>>(
          {
            action: "analytics",
            report: "best-time",
            params: accountId ? { accountId } : {},
          },
          "Não foi possível calcular o melhor horário.",
        ),
      ),
  });
}

/** Recusa da zernio-proxy com o status e a mensagem crua (a leitura da conta decide por eles). */
class ErroDoZernio extends Error {
  constructor(
    readonly status: number | null,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

async function invokeZernioComStatus(body: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.functions.invoke("zernio-proxy", { body });
  if (!error) return data;
  const ctx = (error as { context?: { status?: unknown; json?: () => Promise<unknown> } }).context;
  const status = typeof ctx?.status === "number" ? ctx.status : null;
  let mensagem = (error as { message?: string }).message ?? "";
  try {
    const corpo = (await ctx?.json?.()) as
      | { error?: { message?: string; code?: string; details?: unknown } }
      | null
      | undefined;
    if (corpo?.error?.message) mensagem = corpo.error.message;
    // a cota de leituras acabou: a tela mantém os números que tem (limite-de-leitura.ts)
    if (corpo?.error?.code === "rate_limited") {
      throw new LimiteDeLeitura(mensagem, esperaDoLimite(corpo.error.details));
    }
  } catch (err) {
    if (err instanceof LimiteDeLeitura) throw err;
    // corpo já lido ou não-JSON: fica a mensagem do erro
  }
  throw new ErroDoZernio(status, mensagem);
}

const statusDe = (err: unknown) => (err instanceof ErroDoZernio ? err.status : null);
const mensagemDe = (err: unknown) => (err instanceof Error ? err.message : "");

async function lerInstagram(accountId: string, periodo: PeriodoDaConta, encurtado: boolean) {
  const pedir = (metrics: string, metricType: string) =>
    invokeZernioComStatus({
      action: "analytics",
      report: "ig-insights",
      params: {
        accountId,
        metrics,
        metricType,
        fromDate: periodo.fromDate,
        toDate: periodo.toDate,
      },
    });
  const [serie, totais] = await Promise.all([
    pedir(METRICAS_IG_SERIE, "time_series"),
    pedir(METRICAS_IG_TOTAL, "total_value"),
  ]);
  return leituraDoInstagram(serie, totais, periodo, encurtado);
}

async function lerTiktok(accountId: string, periodo: PeriodoDaConta): Promise<LeituraDaConta> {
  try {
    const raw = await invokeZernioComStatus({
      action: "analytics",
      report: "tiktok-insights",
      params: {
        accountId,
        metrics: METRICAS_TIKTOK,
        metricType: "time_series",
        fromDate: periodo.fromDate,
        toDate: periodo.toDate,
      },
    });
    return leituraDoTiktok(raw, periodo);
  } catch (err) {
    if (tipoDoErro(statusDe(err), mensagemDe(err)) === "sem-permissao") {
      return { rede: "tiktok", estado: "sem-permissao" };
    }
    throw err;
  }
}

/** O período que a leitura da conta pede, por rede (o do LinkedIn tem `toDate` exclusivo). */
function periodoDaLeitura(rede: RedeDaLeitura | null, days: number) {
  if (rede === "linkedin") return periodoDoPerfil(days);
  return periodoDaConta(days, rede === "tiktok" ? TIKTOK_MAX_DIAS : INSTAGRAM_MAX_DIAS);
}

/**
 * Os números da CONTA escolhida, não das publicações (lib/insights-da-conta.ts):
 * - Instagram: contas alcançadas por dia e no período (2 pedidos em paralelo), até
 *   90 dias; se a rede recusar o período, uma vez com os últimos 30;
 * - TikTok: visualizações e seguidores por dia (1 pedido), até 89 dias; sem a
 *   permissão de estatísticas, o estado "sem-permissao" (não um erro);
 * - LinkedIn: pessoas alcançadas no total do período (1 pedido, TOTAL).
 * Erro ou demora acima do teto: a consulta falha e a tela fica com os números das
 * publicações, como antes. Só lê com a conta de uma dessas redes escolhida.
 */
export function useInsightsDaConta(
  days: AnalyticsRange | number,
  conta: { accountId: string; platform: string } | null,
  enabled: boolean,
) {
  const rede = redeDaLeitura(conta?.platform);
  const accountId = conta?.accountId ?? null;
  const periodo = periodoDaLeitura(rede, days);
  return useQuery({
    queryKey: desempenhoKeys.insightsDaConta(
      rede,
      { fromDate: periodo.fromDate, toDate: periodo.toDate },
      accountId,
    ),
    enabled: enabled && rede !== null && accountId !== null,
    retry: false,
    ...LEITURA_DAS_REDES,
    staleTime: 15 * 60 * 1000,
    queryFn: async (): Promise<LeituraDaConta | null> => {
      const id = accountId as string;
      const ler = async (): Promise<LeituraDaConta | null> => {
        if (rede === "linkedin") {
          return leituraDoLinkedin(
            await invokeZernioComStatus({
              action: "analytics",
              report: "linkedin-aggregate",
              params: { accountId: id, aggregation: "TOTAL", ...periodoDoPerfil(days) },
            }),
          );
        }
        if (rede === "tiktok") return lerTiktok(id, periodo as PeriodoDaConta);
        try {
          return await lerInstagram(id, periodo as PeriodoDaConta, false);
        } catch (err) {
          const p = periodo as PeriodoDaConta;
          if (p.dias <= INSTAGRAM_DIAS_RESERVA) throw err;
          if (tipoDoErro(statusDe(err), mensagemDe(err)) !== "limite") throw err;
          // conta do login do Facebook: a rede aceita só os últimos 30 dias
          return lerInstagram(
            id,
            periodoDaConta(INSTAGRAM_DIAS_RESERVA, INSTAGRAM_DIAS_RESERVA),
            true,
          );
        }
      };
      return comTeto(ler(), PERFIL_TETO_MS, "Os números da conta demoraram para chegar.");
    },
  });
}

// ---------------------------------------------------------------------------
// Vídeo do Diretor → Reel no Instagram. O estado volta em
// director_jobs.artifacts.instagram (Realtime de director_jobs atualiza o card).
// ---------------------------------------------------------------------------

export function usePublishDirectorInstagram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { jobId: string; caption: string; accountId?: string | null }) =>
      invokeZernio(
        {
          action: "publish-director",
          job_id: input.jobId,
          caption: input.caption,
          // com 2+ contas marcadas para Reel, a edge recusa sem saber qual
          ...(input.accountId ? { account_id: input.accountId } : {}),
        },
        "Não foi possível publicar o vídeo no Instagram.",
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["director-jobs"] }),
  });
}

export function useSyncDirectorInstagram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) =>
      invokeZernio(
        { action: "director-status", job_id: jobId },
        "Não foi possível consultar o status no Instagram.",
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["director-jobs"] }),
  });
}
