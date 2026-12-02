import { Link, useNavigate } from "@tanstack/react-router";
import {
  ChartLine,
  Check,
  Info,
  Link2,
  MessageCircle,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Unlink,
} from "lucide-react";
import { useMemo, useState } from "react";

import { PlatformMark } from "@/components/analytics/shared";
import { PageHeader } from "@/components/page-header";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatsOfPlatform,
  useAccountFormats,
  useCarryOverFormats,
  useScheduledCount,
  useToggleAccountFormat,
} from "@/hooks/use-account-formats";
import { useSecretStatus } from "@/hooks/use-app-settings";
import {
  CHANNEL_TYPE_LABELS,
  REDES_COM_VIDEO_SEMPRE,
  redeAtiva,
  type ChannelType,
} from "@/hooks/use-channels";
import { useConnectAccount } from "@/hooks/use-connect-account";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  REDES_PARA_CONECTAR,
  ZERNIO_PLATFORM_LABELS,
  useAccountFollowerStats,
  useDisconnectAccount,
  type ZernioAccount,
  type ZernioPlatform,
} from "@/hooks/use-zernio";
import { channelBrand } from "@/lib/brands";
import { humanizeError } from "@/lib/humanize-error";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { formatNumber, hasAnalytics, isOfAccount, latestFollowers } from "@/lib/zernio-analytics";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Identidade › Contas (docs/contas-casos-de-uso.md). Uma lista: cada conta com
// o @, a rede, os seguidores e o que ela publica. Uma ação navy (Adicionar
// conta). Formatos marcados na própria linha; desconectar no menu ⋯, com o
// impacto dito antes. Sem moldura de card: a lista é a superfície.
// ---------------------------------------------------------------------------

/** Ordem de leitura dos chips: do mais comum ao mais efêmero (no LinkedIn: Post, Carrossel). */
const FORMAT_ORDER: ChannelType[] = [
  "linkedin_post",
  "instagram_post",
  "instagram_carousel",
  "instagram_reel",
  "instagram_stories",
];
/** Na linha da conta a rede já está dita: o chip diz só o formato. */
const SHORT: Partial<Record<ChannelType, string>> = {
  instagram_post: "Post",
  instagram_carousel: "Carrossel",
  instagram_reel: "Reel",
  instagram_stories: "Stories",
};
const shortLabel = (type: ChannelType) => SHORT[type] ?? "Post";

/**
 * Formatos que a rede da conta comporta (chip impossível nem aparece; rede fora do app,
 * nenhum). No LinkedIn, post e carrossel (que sai lá como documento PDF, 23/11/2026).
 */
const formatsOf = (platform: string) =>
  formatsOfPlatform(platform).sort((a, b) => FORMAT_ORDER.indexOf(a) - FORMAT_ORDER.indexOf(b));

/**
 * Redes que se conectam por aqui: as do app (Instagram, LinkedIn e TikTok, 23/11/2026).
 * O TikTok conecta pelo Zernio como o Instagram (D8) e recebe os vídeos prontos de
 * Vídeos. Conta antiga de X, Threads ou Facebook continua na lista (para desconectar
 * e para a peça antiga dela publicar), mas a rede não é oferecida para conectar.
 */
const CONNECTABLE = REDES_PARA_CONECTAR;
const isConnectable = (platform: string): platform is ZernioPlatform =>
  (CONNECTABLE as readonly string[]).includes(platform);

const platformName = (platform: string) =>
  ZERNIO_PLATFORM_LABELS[platform as ZernioPlatform] ??
  (platform === "whatsapp" ? "WhatsApp" : platform.charAt(0).toUpperCase() + platform.slice(1));

/** @ da conta; telefone (WhatsApp) e nome sem @ ficam como vieram. */
const handleOf = (a: ZernioAccount) => {
  const user = a.username?.replace(/^@/, "").trim();
  if (!user) return a.name || a.accountId;
  return /^[+\d][\d\s()-]*$/.test(user) || user.includes(" ") ? user : `@${user}`;
};

export function AccountsPage() {
  const secrets = useSecretStatus();
  const hasKey = secrets.data?.includes("ZERNIO_API_KEY") ?? false;
  const { isAdmin } = useIsAdmin();
  const { connect, reconnect, connecting, arrived, accountsQuery } = useConnectAccount();
  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  useCarryOverFormats(accountsQuery.data, isAdmin);
  // a conta cujo "Reconectar" foi clicado: o "Abrindo…" aparece só na linha dela
  const [reconectando, setReconectando] = useState<string | null>(null);

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <PageHeader
        title="Contas"
        description="Onde as peças saem e de onde vêm os números do Desempenho. Marque o que cada conta publica: vira o padrão do Criar."
      >
        {hasKey && isAdmin ? (
          <AddAccount
            accounts={accounts}
            onPick={(platform) => {
              setReconectando(null);
              connect(platform);
            }}
            busy={connecting && reconectando === null}
            disabled={connecting}
          />
        ) : null}
      </PageHeader>

      {secrets.isLoading ? (
        <ListSkeleton />
      ) : !hasKey ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          {isAdmin ? (
            <>
              Conecte o Zernio em{" "}
              <Link to="/config" search={{ aba: "integracoes" }} className="underline">
                Ajustes › Integrações
              </Link>{" "}
              para adicionar as contas.
            </>
          ) : (
            "As redes ainda não estão conectadas. Peça a um administrador para conectar o Zernio e adicionar as contas aqui."
          )}
        </p>
      ) : accountsQuery.isLoading ? (
        <ListSkeleton />
      ) : accountsQuery.isError && !accounts.length ? (
        <div className="space-y-3">
          <p className="text-sm text-[var(--via-text-muted)]">
            Não deu para falar com o Zernio agora.{" "}
            {humanizeError(accountsQuery.error instanceof Error ? accountsQuery.error.message : "")}
          </p>
          <Button variant="outline" size="sm" onClick={() => void accountsQuery.refetch()}>
            <RefreshCw aria-hidden="true" /> Tentar de novo
          </Button>
        </div>
      ) : accounts.length === 0 ? (
        <p className="border-y border-[var(--via-border-soft)] py-6 text-sm text-[var(--via-text-muted)]">
          {isAdmin
            ? "Conecte a conta onde as peças vão sair. Clique em Adicionar conta."
            : "Ainda não há contas. Peça a um administrador para adicionar."}
        </p>
      ) : (
        <AccountList
          accounts={accounts}
          arrived={arrived}
          isAdmin={isAdmin}
          // enquanto o endereço da autorização é pedido, a linha clicada diz "Abrindo…"
          // e nenhum Reconectar aceita outro clique
          connecting={connecting}
          reconectando={connecting ? reconectando : null}
          // reconectar: a mesma conta voltar é o sucesso ("@x reconectada")
          onReconnect={(account) => {
            setReconectando(account.accountId);
            reconnect(account.platform as ZernioPlatform, { conta: account });
          }}
        />
      )}

      {/* Ajustes é só de admin: para os outros o link caía no Início sem explicar */}
      {hasKey && isAdmin ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          A chave do Zernio fica em{" "}
          <Link to="/config" search={{ aba: "integracoes" }} className="underline">
            Ajustes › Integrações
          </Link>
          .
        </p>
      ) : null}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Carregando contas">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-16 w-full rounded-[var(--via-radius-md)]" />
      ))}
    </div>
  );
}

// ── Adicionar conta ─────────────────────────────────────────────────────────

function AddAccount({
  accounts,
  onPick,
  busy,
  disabled,
}: {
  accounts: ZernioAccount[];
  onPick: (platform: ZernioPlatform) => void;
  /** abrindo a autorização de uma conta nova: o spinner fica neste botão */
  busy: boolean;
  /** uma autorização (nova ou Reconectar) está abrindo: sem outro clique */
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const next = accounts.length + 1;
  const hasInstagram = accounts.some((a) => a.platform === "instagram");
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button disabled={disabled}>
          {busy ? <Spinner /> : <Plus aria-hidden="true" />}
          Adicionar conta
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-4">
        <p className="mb-2 text-sm text-[var(--via-text-muted)]">Qual rede?</p>
        <ul className="grid grid-cols-2 gap-1" aria-label="Redes">
          {CONNECTABLE.map((platform) => (
            <li key={platform}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onPick(platform);
                }}
                className="flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-sm transition-colors hover:bg-[var(--via-navy-06)] focus-visible:bg-[var(--via-navy-06)] focus-visible:outline-none"
              >
                <PlatformMark platform={platform} className="size-[18px]" />
                {ZERNIO_PLATFORM_LABELS[platform]}
              </button>
            </li>
          ))}
        </ul>
        {hasInstagram ? (
          <p className="mt-3 flex gap-1.5 text-[13px] leading-snug text-[var(--via-text-muted)]">
            <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Para outro Instagram, troque de perfil no Instagram antes de autorizar.
          </p>
        ) : null}
        {next >= 3 ? (
          <p className="mt-3 border-t border-[var(--via-border-soft)] pt-3 text-[13px] text-[var(--via-text-muted)]">
            Esta será a {next}ª conta: o Zernio cobra por conta a partir da 3ª.
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

// ── Lista ───────────────────────────────────────────────────────────────────

function AccountList({
  accounts,
  arrived,
  isAdmin,
  connecting,
  reconectando,
  onReconnect,
}: {
  accounts: ZernioAccount[];
  arrived: string[];
  isAdmin: boolean;
  /** uma autorização está abrindo: nenhum Reconectar aceita clique */
  connecting: boolean;
  /** a conta cujo Reconectar está abrindo a autorização */
  reconectando: string | null;
  onReconnect: (account: ZernioAccount) => void;
}) {
  const formats = useAccountFormats();
  const toggle = useToggleAccountFormat();
  const followers = useAccountFollowerStats(30);
  const [leaving, setLeaving] = useState<ZernioAccount | null>(null);
  const map = formats.data ?? {};

  // as que chegaram agora primeiro; depois as que publicam; por fim o resto
  const ordered = [...accounts].sort((a, b) => {
    const rank = (x: ZernioAccount) =>
      arrived.includes(x.accountId) ? 0 : formatsOf(x.platform).length ? 1 : 2;
    return rank(a) - rank(b);
  });

  return (
    <>
      <ul
        className="border-t border-[var(--via-border-soft)]"
        aria-label="Contas conectadas"
        aria-busy={followers.isPending || undefined}
      >
        {ordered.map((account) => {
          const possible = formatsOf(account.platform);
          const marked = map[account.accountId]?.formats ?? [];
          const isNew = arrived.includes(account.accountId);
          const needsFormats = possible.length > 0 && marked.length === 0;
          const series = (followers.data ?? []).find((s) => isOfAccount(account, s));
          const total = series ? latestFollowers(series) : null;
          const status = account.status ?? "ok";
          const off = status === "over_limit";
          const meta =
            possible.length === 0
              ? account.platform === "whatsapp"
                ? "atendimento, não publica peças"
                : account.platform === "tiktok"
                  ? off
                    ? "fora do plano do Zernio: não publica nem mede"
                    : "publica os vídeos prontos de Vídeos"
                  : !redeAtiva(account.platform)
                    ? "rede fora do app: só as peças antigas saem nela"
                    : "não publica peças por aqui"
              : off
                ? "fora do plano do Zernio: não publica nem mede"
                : needsFormats && (isNew || isAdmin)
                  ? "marque o que esta conta publica"
                  : !hasAnalytics(account.platform)
                    ? null
                    : total !== null
                      ? `${formatNumber(total)} seguidores`
                      : // sem o número: a linha só promete "amanhã" quando a leitura veio, sem
                        // erro, e a conta tem acesso. Lendo: skeleton (abaixo). Leitura que
                        // falhou: diz isso. Conta que pede reconexão: o botão ao lado é o passo.
                        status === "reconnect" || followers.isPending
                        ? null
                        : followers.isError
                          ? "seguidores indisponíveis agora"
                          : "seguidores aparecem amanhã";
          // os seguidores desta linha ainda estão sendo lidos (primeira leitura)
          const lendoSeguidores =
            meta === null &&
            total === null &&
            followers.isPending &&
            status !== "reconnect" &&
            possible.length > 0 &&
            !off &&
            hasAnalytics(account.platform);
          return (
            <li
              key={account.accountId}
              className={cn(
                "grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-center gap-4 border-b border-[var(--via-border-soft)] px-1 py-4 sm:grid-cols-[2.75rem_minmax(0,1fr)_auto_2rem]",
                (isNew || (needsFormats && isAdmin && !off)) &&
                  "my-2 rounded-[var(--via-radius-md)] border border-[var(--via-navy-30)] bg-[var(--via-navy-04)] px-3",
                off && "opacity-60",
              )}
            >
              <span className="flex size-11 items-center justify-center rounded-[12px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)]">
                {account.platform === "whatsapp" ? (
                  <MessageCircle className="size-5" aria-hidden="true" />
                ) : channelBrand(account.platform === "twitter" ? "x_" : account.platform) ? (
                  <PlatformMark platform={account.platform} className="size-5" />
                ) : (
                  <Link2 className="size-5" aria-hidden="true" />
                )}
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-2">
                  <span className="truncate text-[15px] font-medium text-[var(--via-text-primary)]">
                    {handleOf(account)}
                  </span>
                  {isNew ? (
                    <span className="rounded-full border border-[var(--via-navy-30)] px-2 py-px text-[11px] font-medium uppercase tracking-[0.06em]">
                      Nova
                    </span>
                  ) : null}
                </span>
                <span className="block truncate text-[13px] text-[var(--via-text-muted)]">
                  {platformName(account.platform)}
                  {meta ? ` · ${meta}` : ""}
                  {lendoSeguidores ? (
                    <>
                      {" · "}
                      {/* span (o Skeleton do kit é div, inválido dentro de span); a lista leva o aria-busy */}
                      <span
                        aria-hidden="true"
                        className="ce-skeleton relative inline-block h-3 w-24 rounded-[10px] align-middle"
                      />
                    </>
                  ) : null}
                </span>
              </span>
              <span className="col-span-3 flex flex-wrap items-center gap-1.5 sm:col-span-1 sm:justify-end">
                {status === "reconnect" ? (
                  isAdmin && isConnectable(account.platform) ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 rounded-full px-3 text-[13px]"
                      disabled={connecting}
                      aria-busy={reconectando === account.accountId || undefined}
                      onClick={() => onReconnect(account)}
                    >
                      {reconectando === account.accountId ? (
                        <>
                          <Spinner /> Abrindo…
                        </>
                      ) : (
                        <>
                          <RefreshCw aria-hidden="true" /> Reconectar
                        </>
                      )}
                    </Button>
                  ) : (
                    // sem cara de botão: quem não é admin (ou rede sem reconexão por aqui) lê o que fazer
                    <span className="text-[13px] text-[var(--via-text-body)]">
                      {!redeAtiva(account.platform)
                        ? "Perdeu o acesso. Esta rede saiu do app: desconecte a conta."
                        : isAdmin
                          ? "Perdeu o acesso. Desconecte e adicione a conta de novo."
                          : "Perdeu o acesso. Peça a um administrador para reconectar."}
                    </span>
                  )
                ) : null}
                {possible.map((type) => (
                  <ChoiceChip
                    key={type}
                    selected={marked.includes(type)}
                    disabled={!isAdmin || off || toggle.isPending}
                    onClick={() => toggle.mutate({ accountId: account.accountId, type })}
                    title={isAdmin ? undefined : "Peça a um administrador para mudar"}
                  >
                    {shortLabel(type)}
                  </ChoiceChip>
                ))}
                {/* LinkedIn e TikTok recebem o vídeo pronto de Vídeos sem marcar nada (no Instagram é o Reel) */}
                {REDES_COM_VIDEO_SEMPRE.includes(account.platform) &&
                !off &&
                status !== "reconnect" ? (
                  // selo fixo (não é chip de marcar): marcado, com tinta leve, sem clique
                  <span className="inline-flex items-center gap-1 rounded-full border border-[var(--via-navy-30)] bg-[var(--via-navy-04)] px-3 py-1 text-[13px] text-[var(--via-text-primary)]">
                    <Check className="size-3.5" aria-hidden="true" />
                    Vídeo
                    <span className="sr-only">
                      : sempre ligado, recebe os vídeos prontos de Vídeos
                    </span>
                  </span>
                ) : null}
              </span>
              {/* no celular o menu sobe para a 1ª linha, ao lado do nome: sem ele não havia como desconectar */}
              <span className="col-start-3 row-start-1 flex justify-center sm:col-start-auto sm:row-start-auto">
                <AccountMenu
                  account={account}
                  isAdmin={isAdmin}
                  onDisconnect={() => setLeaving(account)}
                />
              </span>
            </li>
          );
        })}
      </ul>
      <DisconnectDialog account={leaving} accounts={accounts} onClose={() => setLeaving(null)} />
    </>
  );
}

function AccountMenu({
  account,
  isAdmin,
  onDisconnect,
}: {
  account: ZernioAccount;
  isAdmin: boolean;
  onDisconnect: () => void;
}) {
  const navigate = useNavigate();
  const measurable = hasAnalytics(account.platform) && account.status !== "over_limit";
  if (!measurable && !isAdmin) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          aria-label={`Mais opções de ${handleOf(account)}`}
        >
          <MoreHorizontal aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {measurable ? (
          <DropdownMenuItem
            onSelect={() =>
              void navigate({ to: "/desempenho", search: { conta: account.accountId } })
            }
          >
            <ChartLine aria-hidden="true" /> Ver no Desempenho
          </DropdownMenuItem>
        ) : null}
        {isAdmin ? (
          <DropdownMenuItem onSelect={onDisconnect}>
            <Unlink aria-hidden="true" /> Desconectar
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── Desconectar ─────────────────────────────────────────────────────────────

function DisconnectDialog({
  account,
  accounts,
  onClose,
}: {
  account: ZernioAccount | null;
  accounts: ZernioAccount[];
  onClose: () => void;
}) {
  const disconnect = useDisconnectAccount();
  const formats = useAccountFormats();
  const scheduled = useScheduledCount(account?.accountId ?? null);
  if (!account) return null;

  const map = formats.data ?? {};
  const mine = map[account.accountId]?.formats ?? [];
  // formatos que ficam sem conta nenhuma depois de sair esta
  const orphans = mine.filter(
    (type) =>
      !accounts.some(
        (other) =>
          other.accountId !== account.accountId &&
          (other.status ?? "ok") === "ok" &&
          (map[other.accountId]?.formats ?? []).includes(type),
      ),
  );
  const n = scheduled.data ?? 0;
  const where = platformName(account.platform);

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Desconectar {handleOf(account)}?</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>
                As peças já publicadas seguem no {where}.
                {scheduled.isLoading
                  ? ""
                  : n > 0
                    ? ` ${n === 1 ? "O agendamento" : `Os ${n} agendamentos`} desta conta ${n === 1 ? "será cancelado" : "serão cancelados"}.`
                    : " Ela não tem agendamentos."}
              </p>
              {orphans.length ? (
                <p>
                  Nenhuma outra conta publica{" "}
                  {orphans.map((type, i) => (
                    <span key={type}>
                      {i ? (i === orphans.length - 1 ? " e " : ", ") : ""}
                      {CHANNEL_TYPE_LABELS[type]}
                    </span>
                  ))}
                  : marque em outra conta para continuar publicando.
                </p>
              ) : null}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={disconnect.isPending || scheduled.isLoading}
            onClick={(event) => {
              event.preventDefault();
              disconnect.mutate(account.accountId, {
                onSuccess: ({ canceled }) => {
                  toast.success(`${handleOf(account)} desconectada`, {
                    description: canceled
                      ? `${canceled} ${canceled === 1 ? "agendamento cancelado" : "agendamentos cancelados"}.`
                      : undefined,
                  });
                  onClose();
                },
                onError: (error) =>
                  toast.error("Não foi possível desconectar", { description: error.message }),
              });
            }}
          >
            {disconnect.isPending ? <Spinner /> : null}
            Desconectar
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
