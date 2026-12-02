import { textoEmReal } from "@/lib/custo-em-real";
import { formatDistanceToNowStrict } from "date-fns";
import { ptBR } from "date-fns/locale";
import { RefreshCw, Trash2 } from "lucide-react";
import { SuccessCheck } from "@/components/ui/feedback";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatCount,
  useAddCompetitor,
  useCompetitors,
  useRemoveCompetitor,
  type Competitor,
  type MarketSummary,
  type SyncProgress,
} from "@/hooks/use-market";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useSecretStatus } from "@/hooks/use-app-settings";
import {
  confirmacaoDeAdicionarConcorrente,
  confirmacaoDeAtualizarConcorrentes,
  dataDaLeitura,
  type LeitorDeConcorrentes,
  type TextoDaConfirmacao,
} from "@/lib/confirmar-gasto";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { humanizeError } from "@/lib/humanize-error";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Modal "Concorrentes" (padrão ladrilho + modal da integration-grid): um
// ladrilho por @ com avatar/iniciais, seguidores, posts lidos e o estado da
// última leitura. Adicionar pelo @, remover no ladrilho, "Atualizar" no rodapé.
// ---------------------------------------------------------------------------

/**
 * Quem lê os perfis, na ordem do servidor (`competitor-sync`): o Treg; sem ele, o
 * Apify. `undefined` enquanto as chaves carregam: sem saber, não dá para dizer o custo.
 */
function useLeitorDeConcorrentes(): LeitorDeConcorrentes | undefined {
  const secrets = useSecretStatus();
  if (secrets.isLoading) return undefined;
  // sem a lista de chaves, supõe o Treg: confirmar a mais é melhor que gastar sem perguntar
  if (!secrets.data) return "treg";
  const chaves = secrets.data;
  return chaves.includes("TREG_API_TOKEN")
    ? "treg"
    : chaves.includes("APIFY_TOKEN")
      ? "apify"
      : null;
}

export interface CompetitorsDialogProps {
  open: boolean;
  onClose: () => void;
  summary: MarketSummary | null | undefined;
  progress: SyncProgress;
  /** Sincroniza todos (sem id) ou um concorrente recém-adicionado. */
  onSync: (competitorId?: string) => Promise<void>;
}

export function CompetitorsDialog({
  open,
  onClose,
  summary,
  progress,
  onSync,
}: CompetitorsDialogProps) {
  const competitors = useCompetitors();
  const list = competitors.data ?? [];
  const { isAdmin } = useIsAdmin();

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Concorrentes</DialogTitle>
          <DialogDescription>
            {isAdmin
              ? textoEmReal(
                  "Perfis públicos do Instagram que você quer comparar. Cada leitura custa cerca de US$ 0,003 do saldo do seu Treg AI.",
                )
              : "Perfis públicos do Instagram para comparar com os números da sua conta."}
          </DialogDescription>
        </DialogHeader>

        <CompetitorsList summary={summary} progress={progress} onSync={onSync} />

        <DialogFooter className={isAdmin ? "sm:justify-between" : undefined}>
          {isAdmin && list.length > 0 ? (
            <AtualizarConcorrentes summary={summary} progress={progress} onSync={onSync} />
          ) : (
            <span />
          )}
          <Button type="button" onClick={onClose}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface AtualizarConcorrentesProps {
  summary: MarketSummary | null | undefined;
  progress: SyncProgress;
  onSync: (competitorId?: string) => Promise<void>;
}

/**
 * Botão pequeno "Atualizar" (decisão do Samuel, 20/11): lê de novo os perfis
 * ligados depois da confirmação com quantos perfis, o custo e a última leitura.
 * Fica no card do Mercado e na janela Concorrentes; só admin (quem chama confere).
 */
export function AtualizarConcorrentes({ summary, progress, onSync }: AtualizarConcorrentesProps) {
  const competitors = useCompetitors();
  const ligados = (competitors.data ?? []).filter((c) => c.enabled);
  const perfis = ligados.length;
  const leitor = useLeitorDeConcorrentes();
  const [confirmando, setConfirmando] = useState(false);
  // a data é da leitura dos perfis, não do resumo (que é recalculado até ao remover
  // um perfil): a mais antiga entre os ligados; algum nunca lido = sem data
  const ultimaLeitura =
    perfis && ligados.every((c) => c.last_sync_at)
      ? ligados.map((c) => c.last_sync_at as string).sort()[0]
      : null;
  const confirmacao = confirmacaoDeAtualizarConcorrentes({
    perfis,
    leitor: leitor ?? null,
    ultimaLeitura,
  });

  // terminou sem erro: o símbolo de conclusão ao lado da data, por um instante
  const [concluiu, setConcluiu] = useState(false);
  const rodava = useRef(false);
  useEffect(() => {
    if (progress.running) {
      rodava.current = true;
      return;
    }
    if (!rodava.current) return;
    rodava.current = false;
    if (progress.error) return;
    setConcluiu(true);
    const t = window.setTimeout(() => setConcluiu(false), 4000);
    return () => window.clearTimeout(t);
  }, [progress.running, progress.error]);

  const atualizar = () => {
    void onSync().catch((error: unknown) => {
      toast.retry("Não foi possível atualizar os concorrentes", {
        description: error instanceof Error ? humanizeError(error.message) : undefined,
        onRetry: atualizar,
      });
    });
  };

  // sem Treg nem Apify não há quem leia: a tela já diz para conectar
  if (leitor === null) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => (confirmacao ? setConfirmando(true) : atualizar())}
        disabled={progress.running || perfis === 0 || leitor === undefined}
        data-testid="concorrentes-atualizar"
      >
        {progress.running ? <Spinner /> : <RefreshCw aria-hidden="true" />}
        {progress.running
          ? progress.total > 1
            ? `Atualizando ${Math.min(progress.done + 1, progress.total)} de ${progress.total}…`
            : "Atualizando…"
          : "Atualizar"}
      </Button>
      {progress.error && !progress.running ? (
        <span className="text-[13px] text-[var(--via-coral-dark)]" role="status">
          {humanizeError(progress.error)}
        </span>
      ) : ultimaLeitura && !progress.running ? (
        <span
          className="inline-flex items-center gap-1.5 text-[13px] text-[var(--via-text-muted)]"
          role="status"
        >
          {concluiu ? <SuccessCheck className="text-[var(--via-navy)]" /> : null}
          Atualizado em {dataDaLeitura(ultimaLeitura)}
        </span>
      ) : null}
      {confirmando && confirmacao ? (
        <ConfirmDialog
          open
          onOpenChange={setConfirmando}
          {...confirmacao}
          // a leitura segue em segundo plano, com o andamento no botão: o diálogo só a começa
          onConfirm={async () => atualizar()}
        />
      ) : null}
    </div>
  );
}

export interface CompetitorsListProps {
  summary: MarketSummary | null | undefined;
  progress: SyncProgress;
  /** Sincroniza todos (sem id) ou um concorrente recém-adicionado. */
  onSync: (competitorId?: string) => Promise<void>;
  /** Limite de perfis cadastráveis (o padrão é o teto da leitura, 12). */
  max?: number;
}

/**
 * Campo "@perfil" + Adicionar e os ladrilhos dos concorrentes. Sem Dialog em
 * volta: o modal do Dashboard e o passo "Mercado" do fluxo de configuração
 * usam a mesma lista.
 */
export function CompetitorsList({ summary, progress, onSync, max = 12 }: CompetitorsListProps) {
  const competitors = useCompetitors();
  const add = useAddCompetitor();
  const remove = useRemoveCompetitor();
  const [handle, setHandle] = useState("");
  const [removing, setRemoving] = useState<Competitor | null>(null);
  const leitor = useLeitorDeConcorrentes();
  // adicionar já lê o perfil: confirma com o custo antes (L0, 20/11)
  const [confirmandoAdicionar, setConfirmandoAdicionar] = useState<{
    perfil: string;
    texto: TextoDaConfirmacao;
  } | null>(null);
  const queryClient = useQueryClient();
  // adicionar, remover e ler são só de admin (o servidor recusa os outros):
  // usuário comum vê a lista e a quem pedir, sem botão que não funciona
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const canManage = isAdmin && !adminLoading;

  const list = competitors.data ?? [];
  const postsByHandle = new Map((summary?.competitors ?? []).map((c) => [c.handle, c.posts]));
  const full = list.length >= max;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = handle.trim();
    if (!value || add.isPending || leitor === undefined) return;
    // o texto fica guardado: reler as chaves com o diálogo aberto não o esvazia
    const texto = confirmacaoDeAdicionarConcorrente({ perfil: value, leitor });
    if (texto) setConfirmandoAdicionar({ perfil: value, texto });
    else void handleAdd(value);
  };

  const handleAdd = async (value: string) => {
    try {
      const created = await add.mutateAsync(value);
      setHandle("");
      toast.success(`@${created.handle} adicionado`, { description: "Lendo os posts do perfil…" });
      void onSync(created.id).catch(() => undefined);
    } catch (error) {
      toast.error("Não foi possível adicionar o concorrente", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  const handleRemove = async (item: Competitor) => {
    try {
      await remove.mutateAsync(item.id);
      // o contador, a lista e a comparação do Mercado leem destas consultas
      void queryClient.invalidateQueries({ queryKey: ["competitor-posts"] });
      void queryClient.invalidateQueries({ queryKey: ["competitor-followers"] });
      toast.success(`@${item.handle} removido`);
    } catch (error) {
      toast.error("Não foi possível remover", {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <div className="space-y-4">
      {adminLoading ? null : !canManage ? (
        <p className="text-sm text-[var(--via-text-muted)]" data-testid="concorrentes-so-admin">
          Peça a um administrador para adicionar, remover ou ler concorrentes.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="flex items-end gap-2">
          <div className="flex-1 space-y-1.5">
            <Label htmlFor="competitor-handle">Perfil</Label>
            <Input
              id="competitor-handle"
              value={handle}
              onChange={(event) => setHandle(event.target.value)}
              placeholder="@perfil ou link do Instagram"
              autoComplete="off"
              disabled={add.isPending || full}
            />
          </div>
          <Button
            type="submit"
            disabled={!handle.trim() || add.isPending || full || leitor === undefined}
          >
            {add.isPending ? <Spinner /> : null}
            {add.isPending ? "Adicionando…" : "Adicionar"}
          </Button>
        </form>
      )}

      {competitors.isLoading ? (
        <div className="grid gap-2">
          <Skeleton className="h-[76px] rounded-[var(--via-radius-lg)]" />
          <Skeleton className="h-[76px] rounded-[var(--via-radius-lg)]" />
        </div>
      ) : list.length === 0 ? (
        <p className="text-sm text-[var(--via-text-muted)]" role="status">
          {canManage
            ? "Nenhum concorrente ainda. Comece pelos 3 perfis que mais disputam a sua audiência."
            : "Nenhum concorrente cadastrado ainda."}
        </p>
      ) : (
        <ul className="grid gap-2" aria-label="Concorrentes">
          {list.map((item) => (
            <li key={item.id}>
              <CompetitorTile
                item={item}
                posts={postsByHandle.get(item.handle) ?? 0}
                syncing={progress.running}
                removing={remove.isPending && remove.variables === item.id}
                onRemove={canManage ? () => setRemoving(item) : undefined}
              />
            </li>
          ))}
        </ul>
      )}

      {progress.warning ? (
        <p className="text-xs text-[var(--via-text-muted)]" role="status">
          {progress.warning}
        </p>
      ) : null}

      {confirmandoAdicionar ? (
        <ConfirmDialog
          open
          onOpenChange={(next) => !next && setConfirmandoAdicionar(null)}
          {...confirmandoAdicionar.texto}
          onConfirm={() => handleAdd(confirmandoAdicionar.perfil)}
        />
      ) : null}
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(next) => !next && setRemoving(null)}
        title={removing ? `Remover @${removing.handle}?` : "Remover concorrente?"}
        description="O perfil sai da comparação do Mercado e os posts lidos dele deixam de contar. Para voltar, adicione o perfil de novo: a nova leitura usa o saldo do seu Treg AI."
        confirmLabel="Remover concorrente"
        busyLabel="Removendo…"
        onConfirm={() => (removing ? handleRemove(removing) : Promise.resolve())}
      />
    </div>
  );
}

function CompetitorTile({
  item,
  posts,
  syncing,
  removing,
  onRemove,
}: {
  item: Competitor;
  posts: number;
  syncing: boolean;
  removing: boolean;
  /** sem a função, o ladrilho é só leitura (usuário comum) */
  onRemove?: () => void;
}) {
  const pending = !item.last_sync_at;
  const failed = Boolean(item.last_error);
  const status =
    pending && syncing
      ? "Lendo…"
      : pending
        ? "Sem leitura"
        : failed
          ? "Falhou"
          : `Atualizado ${formatDistanceToNowStrict(new Date(item.last_sync_at as string), { locale: ptBR, addSuffix: true })}`;
  const ok = !pending && !failed;

  return (
    <div
      className="flex h-full items-start gap-3 rounded-[var(--via-radius-lg)] border border-[var(--via-border-soft)] bg-[var(--via-surface)] p-3.5"
      data-testid={`competitor-${item.handle}`}
    >
      <Avatar item={item} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-sm font-medium text-[var(--via-text-primary)]">
            <BrandIcon name="instagram" className="size-3.5" />
            <span className="truncate">@{item.handle}</span>
          </span>
          <span
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 text-xs font-medium",
              ok ? "text-[var(--via-text-primary)]" : "text-[var(--via-text-faint)]",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 rounded-full",
                ok ? "bg-[var(--via-navy)]" : "border border-[var(--via-border)]",
              )}
            />
            {status}
          </span>
        </div>
        <p className="mt-0.5 truncate text-xs text-[var(--via-text-muted)]">
          {item.followers !== null ? `${formatCount(item.followers)} seguidores` : "Seguidores —"} ·{" "}
          {posts} {posts === 1 ? "post" : "posts"}
        </p>
        {failed ? (
          <p className="mt-1 text-xs text-[var(--via-text-faint)]">
            {humanizeError(item.last_error)}
          </p>
        ) : null}
      </div>
      {onRemove ? (
        <button
          type="button"
          onClick={onRemove}
          disabled={removing}
          aria-label={`Excluir @${item.handle}`}
          title={`Excluir @${item.handle}`}
          className="-mr-1 -mt-1 inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[var(--via-text-faint)] transition-colors hover:bg-[var(--via-navy-06)] hover:text-[var(--via-text-primary)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] disabled:opacity-50"
        >
          {removing ? (
            <Spinner className="size-3.5" />
          ) : (
            <Trash2 className="size-3.5" aria-hidden="true" />
          )}
        </button>
      ) : null}
    </div>
  );
}

function Avatar({ item }: { item: Competitor }) {
  const [broken, setBroken] = useState(false);
  const show = Boolean(item.avatar_url) && !broken;
  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--via-border-soft)] bg-[var(--via-navy-04)] font-mono text-xs font-medium text-[var(--via-text-muted)]"
    >
      {show ? (
        <img
          src={item.avatar_url ?? undefined}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="size-full object-cover"
        />
      ) : (
        item.handle.slice(0, 2).toUpperCase()
      )}
    </span>
  );
}
