import { ArrowRight, ChevronDown, RefreshCw } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { CardLink, InsightsBento } from "@/components/analytics/insights-bento";
import { ChartFrame } from "@/components/analytics/chart-frame";
import { ConnectedAccounts } from "@/components/analytics/connected-accounts";
import { STAGGER_CLASS, staggerStyle } from "@/components/analytics/motion";
import { NetworkCluster } from "@/components/analytics/network-cluster";
import { LinkedinPostsTreg } from "@/components/analytics/linkedin-posts-treg";
import { PostSheet } from "@/components/analytics/post-sheet";
import { PostsTable } from "@/components/analytics/posts-table";
import { StateLine } from "@/components/analytics/shared";
import { AtualizarConcorrentes, CompetitorsDialog } from "@/components/market/competitors-dialog";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SuccessBurst } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { useConnectAccount } from "@/hooks/use-connect-account";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { usePostsDoLinkedin } from "@/hooks/use-linkedin-posts";
import {
  useApifyConfigured,
  useCompetitorPosts,
  useCompetitors,
  useMarketSummary,
  useSyncMarket,
} from "@/hooks/use-market";
import {
  ANALYTICS_RANGE_LABELS,
  CHANNEL_TO_ZERNIO_PLATFORM,
  useAnalyticsRanges,
  useAccountFollowerStats,
  perfilLinkedinQuery,
  useDiarioDaConta,
  useZernioAccounts,
  useZernioBestTime,
  useInsightsDaConta,
  useZernioPosts,
  type AnalyticsRange,
} from "@/hooks/use-zernio";
import type { MarketInput } from "@/lib/desempenho-insights";
import {
  juntarPublicacoes,
  publicacoesPorInteracoes,
  temPublicacaoDoTreg,
} from "@/lib/posts-lidos-do-linkedin";
import { redeDaLeitura, seguidoresDoTiktok } from "@/lib/insights-da-conta";
import { humanizeError } from "@/lib/humanize-error";
import {
  avisoDoLimite,
  ehLimiteDeLeitura,
  limiteNaTela,
  mensagemDoLimite,
  type LeituraNaTela,
} from "@/lib/limite-de-leitura";
import { openIntegration } from "@/lib/integration-modal";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import {
  hasAnalytics,
  mergeFollowerSeries,
  postsOfAccount,
  seriesOfAccount,
  type FonteDoDiario,
  type PerfilLinkedin,
  type ZernioPost,
} from "@/lib/zernio-analytics";
import { releituras, type ContaDaLista } from "@/lib/zernio-return";

import { desempenhoKeys } from "@/queries/desempenho";
import {
  avisoDaConta,
  avisoDoPerfil,
  CONFERINDO_O_PERFIL,
  CONFERIR_DE_NOVO,
  contaDoEscopo,
  diarioDaFonte,
  escopoDosNumeros,
  fimNaConta,
  LINKEDIN_RECONECTADO,
  naOrdemDeContas,
  publicacoesComPublico,
  reconexaoSemNumeros,
  redeDaConta,
  releituraTerminou,
  type FimDaReconexao,
} from "@/lib/desempenho-contas";

import "@/components/analytics/analytics.css";

// ---------------------------------------------------------------------------
// Desempenho das redes como BI: o título, a descrição e o seletor de período
// ficam no cabeçalho da página; aqui, as conclusões (InsightsBento) e, sob
// pedido, a lista de publicações. Sem Zernio: nada de número zerado — só o
// próximo passo, UMA ação: conectar as redes.
// ---------------------------------------------------------------------------

export function PerformanceSection({
  range,
  account = null,
}: {
  range: AnalyticsRange;
  /** conta pedida pelo link (Contas › Ver no Desempenho) */
  account?: string | null;
}) {
  const secretStatus = useSecretStatus();
  const keyConfigured = secretStatus.data?.includes("ZERNIO_API_KEY") ?? false;

  return (
    <section className="space-y-7" aria-label="Desempenho das redes">
      {secretStatus.isLoading ? (
        <LoadingBlocks />
      ) : keyConfigured ? (
        <PerformanceModule range={range} initialAccount={account} />
      ) : (
        <NotConnected />
      )}
    </section>
  );
}

/** Período no cabeçalho da página: abas segmentadas do kit (2–4 vistas da mesma coisa). */
export function PeriodSelect({
  value,
  onChange,
}: {
  value: AnalyticsRange;
  onChange: (range: AnalyticsRange) => void;
}) {
  const secretStatus = useSecretStatus();
  const keyConfigured = secretStatus.data?.includes("ZERNIO_API_KEY") ?? false;
  // "1 ano" só aparece quando a metrics-sync já gravou leituras no banco.
  const ranges = useAnalyticsRanges(keyConfigured);
  // sem redes conectadas não há o que filtrar: o próximo passo é a única ação
  if (!keyConfigured) return null;
  return (
    <Tabs value={String(value)} onValueChange={(v) => onChange(Number(v) as AnalyticsRange)}>
      <TabsList aria-label="Período">
        {ranges.map((days) => (
          <TabsTrigger key={days} value={String(days)}>
            {ANALYTICS_RANGE_LABELS[days]}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}

/** Sem Zernio: sem fileira de indicadores zerados (regra do kit), uma ação. */
function NotConnected() {
  const { isAdmin } = useIsAdmin();
  return (
    <div className={STAGGER_CLASS} style={staggerStyle(0)}>
      <ChartFrame>
        <NetworkCluster />
        <p className="mt-2 max-w-sm text-sm text-[var(--via-text-muted)]">
          {isAdmin
            ? "Conecte suas redes sociais para acompanhar alcance, views, salvamentos e seguidores aqui."
            : "Peça a um administrador para conectar as redes sociais em Ajustes › Integrações."}
        </p>
        {isAdmin ? (
          <Button onClick={() => openIntegration("zernio")}>
            Conectar redes sociais
            <ArrowRight aria-hidden="true" />
          </Button>
        ) : null}
      </ChartFrame>
    </div>
  );
}

/**
 * Redes ligadas, nenhuma conta autorizada: o BI nunca se forma sozinho. O passo
 * que falta é adicionar a conta, em Contas.
 */
function NoAccounts() {
  const { isAdmin, isLoading } = useIsAdmin();
  return (
    <div className={STAGGER_CLASS} style={staggerStyle(0)} data-testid="desempenho-sem-conta">
      <ChartFrame>
        <NetworkCluster />
        <p className="mt-2 max-w-sm text-sm text-[var(--via-text-muted)]">
          <span className="font-medium text-[var(--via-text-primary)]">Adicione a conta.</span> As
          redes estão ligadas, mas nenhuma conta foi autorizada.{" "}
          {isAdmin || isLoading
            ? "Os números começam a chegar depois que você adicionar uma conta."
            : "Peça a um administrador para adicionar uma conta."}
        </p>
        {isAdmin ? (
          <Button asChild>
            <Link to="/contas">
              Adicionar conta
              <ArrowRight aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </ChartFrame>
    </div>
  );
}

/** Última conta escolhida no Desempenho (conveniência deste navegador). */
const PICKED_KEY = "desempenho:conta";
const readPicked = () => {
  try {
    return window.localStorage.getItem(PICKED_KEY);
  } catch {
    return null;
  }
};

function PerformanceModule({
  range,
  initialAccount,
}: {
  range: AnalyticsRange;
  initialAccount: string | null;
}) {
  const [selected, setSelected] = useState<ZernioPost | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const { isAdmin } = useIsAdmin();

  // As conclusões comparam com o período anterior do mesmo tamanho: busca o dobro.
  const window = range * 2;
  const accounts = useZernioAccounts();
  const postsQuery = useZernioPosts(range);
  const followersQuery = useAccountFollowerStats(window);
  // Uma conta por vez (decisão 4 do Samuel, revista em 23/11/2026): o seletor abre na
  // primeira conta da lista (a ordem de Contas); a escolha fica salva neste navegador e
  // o link de Contas abre na conta pedida. Sem visão somada.
  const metricAccounts = useMemo(
    // acima do limite do plano o Zernio não mede: fica fora do seletor
    () =>
      naOrdemDeContas(
        (accounts.data ?? []).filter((a) => hasAnalytics(a.platform) && a.status !== "over_limit"),
        Object.values(CHANNEL_TO_ZERNIO_PLATFORM),
      ),
    [accounts.data],
  );
  const [pickedId, setPickedIdState] = useState<string | null>(
    () => initialAccount ?? readPicked(),
  );
  // o link de Contas manda na escolha, mesmo com a tela já aberta
  useEffect(() => {
    if (initialAccount) setPickedIdState(initialAccount);
  }, [initialAccount]);
  const setPickedId = (id: string) => {
    setPickedIdState(id);
    try {
      globalThis.localStorage.setItem(PICKED_KEY, id);
    } catch {
      // navegador sem armazenamento: a escolha vale só nesta visita
    }
  };
  // a conta que a tela mede: a escolhida, se ainda é medida; senão a primeira
  const account = useMemo(
    () => contaDoEscopo(metricAccounts, pickedId),
    [metricAccounts, pickedId],
  );
  // Com uma conta só, o diário vai sem id: o caminho do banco guarda o histórico (90 e
  // 365 dias com o período anterior); o filtro por conta só serve quando há o que escolher.
  // Conta do LinkedIn: o perfil inteiro primeiro (todas as publicações, feitas por aqui ou
  // não). Espera a lista de contas para não pedir duas vezes.
  const dailyQuery = useDiarioDaConta(
    window,
    !accounts.isLoading,
    account,
    metricAccounts.length > 1,
  );
  const apify = useApifyConfigured();
  const competitors = useCompetitors();
  const marketSummary = useMarketSummary();
  const competitorPosts = useCompetitorPosts(range, apify.configured);
  const { start: startSync, progress } = useSyncMarket();
  const queryClient = useQueryClient();
  // Reconectou e a conta voltou com outro id (o Zernio pode recriar): a tela passa a
  // medir a de agora, não a antiga. A conta vem da lista que a reconexão acabou de reler;
  // só vira a escolhida quando é medida (fora do plano, o Zernio não mede).
  const aoReconectar = (conta: ContaDaLista) => {
    if (hasAnalytics(conta.platform) && conta.status !== "over_limit") setPickedId(conta.accountId);
  };
  // aqui, e não no aviso: trocar o período desmonta a área dos cards no carregamento, e
  // a volta da autorização e o fim não podem se perder com isso
  const reconexao = useReconexaoDoLinkedin({
    days: window,
    escolha: pickedId,
    onReconectada: aoReconectar,
  });
  // estado atual depois da leitura: os posts e os seguidores dos concorrentes
  // também mudam, não só a lista e o resumo
  const start = useCallback(
    async (competitorId?: string) => {
      try {
        await startSync(competitorId);
      } finally {
        void queryClient.invalidateQueries({ queryKey: desempenhoKeys.postsDosConcorrentes() });
        void queryClient.invalidateQueries({
          queryKey: desempenhoKeys.seguidoresDosConcorrentes(),
        });
      }
    },
    [startSync, queryClient],
  );

  // Sem leitura automática dos concorrentes (L0, 20/11): ler gasta o Treg ou o
  // Apify, e todo gasto passa pela confirmação com o custo. Para ler de novo, o
  // botão "Atualizar" do card do Mercado (decisão do Samuel, 20/11).

  const market = useMemo<MarketInput | null>(
    () =>
      apify.configured && marketSummary.data
        ? { summary: marketSummary.data, posts: competitorPosts.data ?? [], days: range }
        : null,
    [apify.configured, marketSummary.data, competitorPosts.data, range],
  );

  // a conta que a tela mede. Sem isso o WhatsApp (0 seguidores, lido só desde hoje)
  // encurtava a série. Sem conta medida, a leitura segue sem filtro.
  const scope = account;
  // o horário da conta que a tela mede (posts e alcance já são filtrados por ela)
  // espera a lista de contas (para saber o escopo); se ela falhar, segue sem escopo
  const bestTimeQuery = useZernioBestTime(!accounts.isLoading, scope?.accountId ?? null);
  // Conta do LinkedIn: os posts do perfil lidos pelo Treg (o LinkedIn só informa ao
  // Zernio os de perfil pessoal feitos por aqui), guardados a cada "Ler meus posts"
  const linkedin = scope?.platform.toLowerCase() === "linkedin";
  const lidosQuery = usePostsDoLinkedin(scope?.accountId ?? null, linkedin);
  const lidos = linkedin ? (lidosQuery.data ?? null) : null;
  const posts = useMemo(() => {
    const all = postsQuery.data?.posts ?? [];
    const daConta = scope ? postsOfAccount(all, scope) : all;
    // as do Zernio ficam (têm impressões); as lidas entram sem repetir
    return juntarPublicacoes(daConta, lidos, scope, range);
  }, [postsQuery.data, scope, lidos, range]);
  // com posts lidos pelo Treg (sem alcance), os cards por publicação medem por interações
  const porInteracoes = linkedin && temPublicacaoDoTreg(posts);
  // só o BI usa o "alcance" que a rede tem (impressões ou visualizações onde não há
  // alcance); a tabela e a ficha da publicação mostram os números com o nome certo
  const postsDoBi = useMemo(
    () =>
      porInteracoes
        ? publicacoesPorInteracoes(posts)
        : publicacoesComPublico(posts, scope?.platform ?? null),
    [posts, scope, porInteracoes],
  );
  // no perfil do LinkedIn inteiro o público é das impressões (sem alcance por dia)
  const fonte = dailyQuery.fonte;
  const daily = useMemo(
    () => diarioDaFonte(dailyQuery.daily, scope?.platform ?? null, fonte),
    [dailyQuery.daily, scope, fonte],
  );
  const escopo = useMemo(() => escopoDosNumeros(fonte), [fonte]);
  const seriesDoEscopo = useMemo(() => {
    const all = followersQuery.data ?? [];
    return scope ? seriesOfAccount(all, scope) : all;
  }, [followersQuery.data, scope]);
  // Os números da conta (não das publicações): contas alcançadas do Instagram,
  // visualizações do TikTok, pessoas alcançadas do perfil do LinkedIn (este só depois
  // que o perfil respondeu: página de empresa não tem). Falhou: os números das publicações.
  const insightsConta = useInsightsDaConta(
    range,
    account,
    !accounts.isLoading && (redeDaLeitura(account?.platform) !== "linkedin" || fonte === "perfil"),
  );
  const leituraConta = insightsConta.data ?? null;
  // a mesma conta pode ter mais de uma série (outra autorização): junta numa linha. Sem
  // contagem de seguidores do TikTok, a do próprio TikTok por dia
  const followersAll = useMemo(() => {
    const juntos = mergeFollowerSeries(seriesDoEscopo);
    if (juntos.length || leituraConta?.rede !== "tiktok" || leituraConta.estado !== "ok") {
      return juntos;
    }
    return seguidoresDoTiktok(leituraConta.seguidoresPorDia);
  }, [seriesDoEscopo, leituraConta]);
  // os concorrentes são lidos no Instagram: a comparação usa só os seguidores de lá
  const followersInstagram = useMemo(
    () =>
      mergeFollowerSeries(seriesDoEscopo.filter((s) => !s.platform || s.platform === "instagram")),
    [seriesDoEscopo],
  );
  const [tableOpen, setTableOpen] = useState(false);

  const loading = postsQuery.isLoading || followersQuery.isLoading;
  const bentoLoading =
    dailyQuery.isLoading ||
    bestTimeQuery.isLoading ||
    insightsConta.isLoading ||
    (linkedin && lidosQuery.isLoading);
  const aviso = avisoDaConta(scope, posts.length, followersAll.length > 0, fonte);
  const overview = postsQuery.data?.overview;
  // a cota de leituras das redes acabou numa releitura: os números ficam, com o aviso
  const avisoDoLimiteNaTela = useAvisoDoLimite([
    accounts,
    postsQuery,
    followersQuery,
    ...dailyQuery.leituras,
    bestTimeQuery,
    insightsConta,
  ]);

  // chave salva e nenhuma conta autorizada: vem antes do erro e do "BI em
  // formação", porque sem conta nenhum dos dois se resolve sozinho
  if (accounts.isLoading) return <LoadingBlocks />;
  if (accounts.isSuccess && accounts.data.length === 0) return <NoAccounts />;
  // só sem nenhum dado a área vira o erro; com dado na tela, a releitura que falhou deixa
  // os números de antes (e o aviso da cota, quando foi ela)
  if (postsQuery.isError && postsQuery.data === undefined) {
    return (
      <StateLine>
        {ehLimiteDeLeitura(postsQuery.error)
          ? mensagemDoLimite(postsQuery.error, postsQuery.errorUpdatedAt, Date.now())
          : humanizeError(postsQuery.error.message)}{" "}
        <button
          type="button"
          className="font-medium text-[var(--via-text-primary)] underline underline-offset-4"
          onClick={() => void postsQuery.refetch()}
        >
          Tentar de novo
        </button>
      </StateLine>
    );
  }
  if (loading) return <LoadingBlocks />;

  const competitorCount = (competitors.data ?? []).filter((c) => c.enabled).length;
  // O card Mercado diz por que ainda não compara e oferece UMA saída.
  const marketEmpty = !apify.configured ? (
    <p className="text-sm text-[var(--via-text-muted)]">
      {isAdmin
        ? "Conecte o Treg AI para ler os posts públicos dos concorrentes e comparar com os seus."
        : "Peça a um administrador para conectar o Treg AI em Ajustes › Integrações."}
    </p>
  ) : competitorCount === 0 ? (
    <p className="text-sm text-[var(--via-text-muted)]">
      {isAdmin
        ? "Adicione os perfis que disputam o mesmo público para ver onde você está."
        : "Nenhum concorrente cadastrado. Peça a um administrador para adicionar os perfis que disputam o mesmo público."}
    </p>
  ) : progress.running ? (
    <p className="text-sm text-[var(--via-text-muted)]" role="status">
      Lendo os concorrentes. A comparação aparece em instantes.
    </p>
  ) : !marketSummary.data ? (
    // sem leitura automática: ninguém está lendo até alguém clicar em Atualizar
    <p className="text-sm text-[var(--via-text-muted)]" role="status">
      {isAdmin
        ? "Os concorrentes ainda não foram lidos. Clique em Atualizar."
        : "Os concorrentes ainda não foram lidos. Peça a um administrador para atualizar."}
    </p>
  ) : // tudo ligado e lido: o card diz o motivo real (pendingReasons.volume)
  null;
  const marketAction = !apify.configured ? (
    isAdmin ? (
      <CardLink onClick={() => openIntegration("treg")}>Conectar Treg AI</CardLink>
    ) : null
  ) : competitorCount ? (
    // usuário comum abre a lista só para ver; adicionar, remover e atualizar é do admin
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <CardLink onClick={() => setManageOpen(true)}>Concorrentes ({competitorCount})</CardLink>
      {isAdmin ? (
        <AtualizarConcorrentes
          summary={marketSummary.data ?? null}
          progress={progress}
          onSync={start}
        />
      ) : null}
    </div>
  ) : isAdmin ? (
    <CardLink onClick={() => setManageOpen(true)}>Adicionar concorrentes</CardLink>
  ) : null;

  return (
    <>
      {metricAccounts.length ? (
        <ConnectedAccounts
          accounts={metricAccounts}
          followers={followersQuery.data ?? []}
          selectedId={account?.accountId ?? null}
          onSelect={setPickedId}
        />
      ) : null}

      {overview?.syncTriggered || (overview?.staleAccountCount ?? 0) > 0 ? (
        <StateLine>
          O Zernio ainda está atualizando as métricas. Os números podem mudar nos próximos minutos.
        </StateLine>
      ) : null}

      {avisoDoLimiteNaTela ? (
        <StateLine>
          <span data-testid="desempenho-limite-de-leitura">{avisoDoLimiteNaTela}</span>
        </StateLine>
      ) : null}

      {aviso ? <StateLine>{aviso}</StateLine> : null}

      {account?.platform.toLowerCase() === "linkedin" ? (
        <PerfilDoLinkedin
          fonte={fonte}
          fim={fimNaConta(reconexao.fim, account.accountId, fonte)}
          connecting={reconexao.connecting}
          onReconectar={() => reconexao.reconectar(account)}
          onConferirDeNovo={() => reconexao.conferirDeNovo(account)}
        />
      ) : null}

      {account && linkedin && (fonte !== null || lidos) ? (
        // perfil pessoal (o Zernio tem os números do perfil ou pede para reconectar) ou
        // já lido: ler todos os posts do perfil pelo Treg
        <LinkedinPostsTreg
          // outra conta, outra confirmação: a recusa de uma não vale para a outra
          key={account.accountId}
          accountId={account.accountId}
          username={account.username}
          perfilDaConta={account.perfil}
          guardado={lidos}
        />
      ) : null}

      {bentoLoading ? (
        // trocou de conta ou de período: o diário e o horário chegam depois dos posts.
        // Sem isto os cards diziam "nenhum alcance medido" enquanto liam.
        <BentoLoading />
      ) : (
        <div className={STAGGER_CLASS} style={staggerStyle(1)}>
          <InsightsBento
            posts={postsDoBi}
            followers={followersAll}
            daily={daily}
            bestTime={bestTimeQuery.data ?? []}
            market={market}
            days={range}
            marketEmpty={marketEmpty}
            marketAction={marketAction}
            marketFollowers={followersInstagram}
            podeAtualizar={isAdmin}
            escopo={escopo}
            // Bluesky, Reddit: a rede não informa alcance; os cards dizem isso
            redeSemAlcance={scope ? redeDaConta(scope.platform).publico === null : false}
            porInteracoes={porInteracoes}
            conta={leituraConta}
            onOpenPost={setSelected}
          />
        </div>
      )}

      {posts.length ? (
        // a lista completa só quando a pessoa pede: o BI fica com as conclusões
        <Collapsible open={tableOpen} onOpenChange={setTableOpen} className="space-y-4">
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="-ml-2 text-[var(--via-text-muted)]">
              <ChevronDown
                className={cn(
                  "transition-transform duration-[var(--via-dur)]",
                  tableOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
              {tableOpen ? "Esconder as publicações" : `Ver todas as publicações (${posts.length})`}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <PostsTable posts={posts} onOpen={setSelected} />
          </CollapsibleContent>
        </Collapsible>
      ) : null}

      <PostSheet post={selected} onClose={() => setSelected(null)} />
      <CompetitorsDialog
        open={manageOpen}
        onClose={() => setManageOpen(false)}
        summary={marketSummary.data ?? null}
        progress={progress}
        onSync={start}
      />
    </>
  );
}

/**
 * O aviso da cota de leituras das redes (limite-de-leitura.ts): de quando são os números
 * que ficaram na tela e quando ela lê de novo. Na hora em que a cota libera, relê só as
 * consultas que bateram no limite (uma vez; nada de releitura em laço).
 */
function useAvisoDoLimite(leituras: readonly LeituraNaTela[]): string | null {
  const queryClient = useQueryClient();
  const limite = limiteNaTela(leituras);
  const liberaEm = limite?.liberaEm ?? null;
  // "atualiza de novo em N min" acompanha o relógio enquanto o aviso está na tela
  const [, setTique] = useState(0);
  useEffect(() => {
    if (liberaEm === null) return;
    const tique = setInterval(() => setTique((n) => n + 1), 30_000);
    const reler = setTimeout(
      () =>
        void queryClient.refetchQueries({
          type: "active",
          predicate: (q) => ehLimiteDeLeitura(q.state.error),
        }),
      Math.max(1000, liberaEm - Date.now() + 1000),
    );
    return () => {
      clearInterval(tique);
      clearTimeout(reler);
    };
  }, [liberaEm, queryClient]);
  return limite ? avisoDoLimite(limite, Date.now()) : null;
}

/** "Quando terminar…" do aviso de início da reconexão no Desempenho. */
const AVISO_DA_RECONEXAO =
  "Quando terminar, ela fecha sozinha e os números do perfil aparecem aqui.";

/**
 * Reconectar o LinkedIn no Desempenho e conferir os números do perfil depois. Mora no
 * PerformanceModule, não no aviso: trocar o período desmonta a área dos cards enquanto
 * carrega, e a volta da autorização (useConnectAccount, modo reconectar) e o fim não
 * podem se perder com isso.
 *
 * Na volta, a consulta do perfil guarda o bloqueio por 5 minutos e o foco da aba pode
 * chegar antes de o Zernio gravar a permissão: relê o perfil até 4 vezes e só diz
 * "reconectado" quando os números chegam. "Conferir de novo" é a mesma releitura, sem
 * autorizar outra vez. O fim guarda as contas a que pertence (fimNaConta). Saiu do
 * Desempenho no meio: a sequência termina calada, sem trocar a conta escolhida nem
 * soltar aviso; escolheu outra conta no meio: a tela não a puxa de volta.
 */
function useReconexaoDoLinkedin({
  days,
  escolha,
  onReconectada,
}: {
  days: number;
  /** a conta escolhida no seletor (null = a primeira da lista) */
  escolha: string | null;
  /** a conta voltou com outro id: a tela passa a medir a de agora */
  onReconectada: (conta: ContaDaLista) => void;
}) {
  const queryClient = useQueryClient();
  const { reconnect, connecting } = useConnectAccount({ formatos: false });
  const [fim, setFim] = useState<FimDaReconexao | null>(null);
  const montado = useRef(false);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);
  // a volta chega segundos depois do clique: a releitura usa o período e a escolha de agora
  const atual = useRef({ days, escolha, onReconectada });
  useEffect(() => {
    atual.current = { days, escolha, onReconectada };
  });

  // o efeito de conclusão fica um instante; depois, os cards cheios são o estado
  useEffect(() => {
    if (fim?.tipo !== "ok") return;
    const timer = setTimeout(() => setFim(null), 10000);
    return () => clearTimeout(timer);
  }, [fim]);

  /** Tira o fim destas contas (o de outra conta fica). */
  const limpar = (contas: readonly string[]) =>
    setFim((f) => (f && f.contas.some((id) => contas.includes(id)) ? null : f));

  const conferir = async (
    alvo: ContaDaLista,
    voltou: ContaDaLista,
    { deNovo, escolhaNoClique }: { deNovo: boolean; escolhaNoClique?: string | null },
  ) => {
    if (!montado.current) return;
    const contas =
      voltou.accountId === alvo.accountId ? [alvo.accountId] : [alvo.accountId, voltou.accountId];
    setFim({ tipo: "conferindo", contas, deNovo });
    // id novo: a tela passa a medir a conta de agora, se a pessoa não escolheu outra no meio
    if (voltou.accountId !== alvo.accountId && atual.current.escolha === escolhaNoClique) {
      atual.current.onReconectada(voltou);
    }
    const estado = await releituras<PerfilLinkedin["estado"] | "erro">(
      async () => {
        await queryClient.invalidateQueries({
          queryKey: desempenhoKeys.perfilLinkedinTodos(),
          refetchType: "none",
        });
        try {
          const consulta = perfilLinkedinQuery(atual.current.days, voltou.accountId);
          return (await queryClient.fetchQuery(consulta)).estado;
        } catch {
          return "erro";
        }
      },
      // saiu do Desempenho: para de reler
      (e) => !montado.current || releituraTerminou(e),
    );
    if (!montado.current) return;
    if (estado === "perfil") {
      setFim({ tipo: "ok", contas });
    } else if (estado === "reconnect" || estado === "erro") {
      setFim({ tipo: "sem-numeros", contas, ultimo: estado });
    } else {
      // plano (o aviso do plano assume) ou não é perfil pessoal (a leitura de sempre)
      limpar(contas);
      toast.success(
        LINKEDIN_RECONECTADO.titulo,
        estado === "sem-perfil"
          ? { description: LINKEDIN_RECONECTADO.semPerfilInteiro }
          : undefined,
      );
    }
  };

  const reconectar = (conta: ContaDaLista) => {
    const escolhaNoClique = atual.current.escolha;
    reconnect("linkedin", {
      conta,
      aviso: AVISO_DA_RECONEXAO,
      // da volta da aba até os números: "Conferindo…" no lugar do aviso
      aoVoltar: () => {
        if (montado.current) {
          setFim({ tipo: "conferindo", contas: [conta.accountId], deNovo: false });
        }
      },
      aoReconectar: (voltou) => conferir(conta, voltou, { deNovo: false, escolhaNoClique }),
      // a conta não voltou na lista: o aviso de antes (o hook já disse a causa)
      aoFalhar: () => limpar([conta.accountId]),
    });
  };

  /** Só relê o perfil (autorizou, a leitura falhou ou a permissão demorou). */
  const conferirDeNovo = (conta: ContaDaLista) => void conferir(conta, conta, { deNovo: true });

  return { fim, connecting, reconectar, conferirDeNovo };
}

/**
 * O aviso do perfil do LinkedIn e o fim da reconexão, no mesmo lugar (o estado mora em
 * useReconexaoDoLinkedin). O fim vem antes da fonte: com id novo e a leitura do perfil
 * dando erro, a fonte é null e o "sem números" tem de aparecer mesmo assim.
 *
 * Sem os números do perfil inteiro: o que falta, o que a tela mostra enquanto isso e o
 * próximo passo, com a ação ali mesmo.
 */
function PerfilDoLinkedin({
  fonte,
  fim,
  connecting,
  onReconectar,
  onConferirDeNovo,
}: {
  fonte: FonteDoDiario | null;
  /** o fim da reconexão desta conta (fimNaConta) */
  fim: FimDaReconexao | null;
  connecting: boolean;
  onReconectar: () => void;
  onConferirDeNovo: () => void;
}) {
  const { isAdmin, isLoading } = useIsAdmin();

  const moldura =
    "flex flex-wrap items-center justify-between gap-3 rounded-[var(--via-radius-lg)] border border-dashed border-[var(--via-border)] px-5 py-3.5 text-sm";

  const botaoReconectar = (
    <Button variant="outline" size="sm" disabled={connecting} onClick={onReconectar}>
      {connecting ? <Spinner /> : <RefreshCw aria-hidden="true" />}
      {connecting ? "Abrindo o LinkedIn…" : "Reconectar o LinkedIn"}
    </Button>
  );

  if (fim?.tipo === "conferindo") {
    return (
      <div
        className={cn(moldura, "text-[var(--via-text-body)]")}
        role="status"
        aria-busy="true"
        data-testid="desempenho-perfil-linkedin"
      >
        {fim.deNovo ? (
          <>
            <span>{CONFERINDO_O_PERFIL}</span>
            {/* quem clicou em Conferir de novo vê o próprio botão trabalhando */}
            <Button variant="outline" size="sm" disabled>
              <Spinner />
              {CONFERIR_DE_NOVO.ocupado}
            </Button>
          </>
        ) : (
          <span className="flex items-start gap-3">
            <Spinner className="mt-0.5" />
            {CONFERINDO_O_PERFIL}
          </span>
        )}
      </div>
    );
  }
  if (fim?.tipo === "ok") {
    return (
      <div className={moldura} data-testid="desempenho-perfil-linkedin">
        <SuccessBurst
          compacto
          title={LINKEDIN_RECONECTADO.titulo}
          detail={LINKEDIN_RECONECTADO.detalhe}
        />
      </div>
    );
  }
  if (fim?.tipo === "sem-numeros") {
    // autorizou e os números não vieram: a verdade, e o botão para o que a frase diz
    return (
      <div className={moldura} role="status" data-testid="desempenho-perfil-linkedin">
        <span className="text-[var(--via-text-body)]">{reconexaoSemNumeros(fim.ultimo)}</span>
        <span className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" disabled={connecting} onClick={onConferirDeNovo}>
            {CONFERIR_DE_NOVO.rotulo}
          </Button>
          {/* a permissão não chegou: autorizar de novo segue como a outra saída */}
          {fim.ultimo === "reconnect" && isAdmin ? botaoReconectar : null}
        </span>
      </div>
    );
  }
  if (fonte !== "reconnect" && fonte !== "plan") return null;

  // enquanto o papel carrega, o texto não manda pedir ao administrador
  const aviso = avisoDoPerfil(fonte, isAdmin || isLoading);
  return (
    <div className={moldura} role="status" data-testid="desempenho-perfil-linkedin">
      <span className="text-[var(--via-text-body)]">
        <span className="font-medium text-[var(--via-text-primary)]">{aviso.titulo}</span>{" "}
        {aviso.texto}
      </span>
      {fonte === "reconnect" && isAdmin ? botaoReconectar : null}
    </div>
  );
}

function BentoLoading() {
  return (
    <div className="space-y-4" aria-busy="true" role="status">
      <span className="sr-only">Carregando as conclusões…</span>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[8.5rem] rounded-[var(--via-radius-lg)]" />
        ))}
      </div>
      <Skeleton className="h-[260px] w-full rounded-[var(--via-radius-lg)]" />
    </div>
  );
}

function LoadingBlocks() {
  return (
    <div className="space-y-7" aria-busy="true" role="status">
      <span className="sr-only">Carregando o desempenho…</span>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-[8.5rem] rounded-[var(--via-radius-lg)]" />
        ))}
      </div>
      <Skeleton className="h-[260px] w-full rounded-[var(--via-radius-lg)]" />
      <Skeleton className="h-6 w-2/3" />
    </div>
  );
}
