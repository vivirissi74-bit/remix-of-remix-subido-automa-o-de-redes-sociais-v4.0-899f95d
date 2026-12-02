import { textoEmReal } from "@/lib/custo-em-real";
import { ArrowUpRight, Check } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "@/lib/toast";

import { BrandIcon } from "@/components/brand-icon";
import { StatusDot, type ConnectionStatus } from "@/components/status-dot";
import { chaveRecusadaNoStatus, estadoDaChaveSalva } from "@/lib/chave-recusada";
import { ConnectedCelebration } from "@/components/ui/feedback";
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
import { useAppSetting, useSecretStatus } from "@/hooks/use-app-settings";
import { useChavesRecusadas } from "@/hooks/use-chaves-recusadas";
import { useDisconnectSecrets, useSaveSecret } from "@/hooks/use-secrets";
import {
  higgsfieldExchange,
  useHiggsfieldConnect,
  useHiggsfieldDisconnect,
  useHiggsfieldStatus,
} from "@/hooks/use-higgsfield";
import {
  useSetupReplicateWebhook,
  useValidateVideoCatalog,
  type ValidateCatalogResult,
} from "@/hooks/use-replicate-admin";
import { useSetupWebhook } from "@/hooks/use-zernio";
import { CatalogReport } from "@/components/replicate-integration";
import { KeyTutorialButton } from "@/components/key-tutorial";
import { abreTutorialSozinho, KEY_TUTORIALS } from "@/lib/key-tutorials";
import {
  INTEGRATION_BY_ID,
  INTEGRATION_GROUPS,
  resumoDasIntegracoes,
  statusDoHiggsfield,
  type Integration,
  type IntegrationId,
} from "@/lib/integrations";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  notificarConexaoConcluida,
  openIntegration,
  subscribeIntegrationModal,
} from "@/lib/integration-modal";
import { useGlowOn, useShake } from "@/hooks/use-feedback";
import { invalidateConnectionQueries } from "@/hooks/use-connection-refresh";
import { humanizeError } from "@/lib/humanize-error";
import { mensagemDaFalhaDoAviso, NOME_DO_AVISO, proximoPassoDoAviso } from "@/lib/aviso-da-chave";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";
import { Skeleton } from "@/components/ui/skeleton";
import { fraseDoCarimbo, provedorDoSegredo } from "../../supabase/functions/_shared/chave-recusada";

// ---------------------------------------------------------------------------
// Grade de integrações: um ladrilho por serviço (ícone da marca, estado e o
// que ele faz). Clicar abre um modal pequeno só com o que aquele serviço pede.
// É o mesmo componente no onboarding, em Ajustes › IA e em Ajustes › Integrações
// — o que o usuário conecta num lugar é o que a produção lê em todos.
// ---------------------------------------------------------------------------

type Status = ConnectionStatus;

export function useIntegrationStatus() {
  const secrets = useSecretStatus();
  const higgsfield = useHiggsfieldStatus();
  const recusadas = useChavesRecusadas();

  const statusOf = (item: Integration): Status => {
    if (item.kind === "builtin") return "builtin";
    if (item.kind === "oauth") {
      if (higgsfield.isLoading) return "loading";
      if (higgsfield.isError) return "unknown";
      return higgsfield.data?.connected ? "on" : "off";
    }
    // o Higgsfield lê o mesmo status de Vídeos › Novo: a chave da API ou o login antigo
    if (item.id === "higgsfield") {
      const segredos = (item.fields ?? []).filter((f) => !f.optional).map((f) => f.name);
      return statusDoHiggsfield(higgsfield, estadoDaChaveSalva(segredos, recusadas.carimboDe));
    }
    if (secrets.isLoading) return "loading";
    if (secrets.isError) return "unknown";
    const required = (item.fields ?? []).filter((field) => !field.optional);
    if (!required.every((field) => secrets.data?.includes(field.name))) return "off";
    // chave salva que o provedor recusou (venceu ou não vale): não é "Conectado"
    const recusada = estadoDaChaveSalva(
      required.map((field) => field.name),
      recusadas.carimboDe,
    );
    if (recusada) return recusada;
    // pronto só com as dependências ligadas (o editor precisa do Higgsfield)
    for (const dep of item.requires ?? []) {
      const s = statusOf(INTEGRATION_BY_ID[dep]);
      if (s !== "on" && s !== "builtin") return s;
    }
    return "on";
  };
  return statusOf;
}

export interface IntegrationGridProps {
  ids: IntegrationId[];
  className?: string;
}

export function IntegrationGrid({ ids, className }: IntegrationGridProps) {
  const statusOf = useIntegrationStatus();
  const [open, setOpen] = useState<IntegrationId | null>(null);

  return (
    <>
      <ul className={cn("grid gap-3 sm:grid-cols-2 2xl:grid-cols-3", className)}>
        {ids.map((id) => {
          const item = INTEGRATION_BY_ID[id];
          return (
            <li key={id}>
              <IntegrationTile item={item} status={statusOf(item)} onOpen={() => setOpen(id)} />
            </li>
          );
        })}
      </ul>
      {open ? (
        <IntegrationDialog
          // outra integração = modal do zero (campo, aviso e o vídeo que abre sozinho)
          key={open}
          item={INTEGRATION_BY_ID[open]}
          status={statusOf(INTEGRATION_BY_ID[open])}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Abrir o modal de uma integração de QUALQUER lugar ("Conectar redes sociais"
// no Dashboard, ações do assistente, ?integracao= no Config). Regra do produto:
// clicar numa ação abre a ação ali mesmo, nunca manda o usuário para uma
// página descobrir o que fazer. O host é montado uma vez no layout logado.
// ---------------------------------------------------------------------------

export function IntegrationModalHost() {
  const [open, setOpen] = useState<IntegrationId | null>(null);
  useEffect(() => subscribeIntegrationModal((id) => setOpen(id)), []);
  // fechado, o host não lê nada: ele fica em toda tela, e as leituras de conexão
  // (funções do servidor) só valem com o modal aberto (lentidão, 21/11/2026)
  if (!open) return null;
  return <IntegrationModalHostDialog id={open} onClose={() => setOpen(null)} />;
}

function IntegrationModalHostDialog({ id, onClose }: { id: IntegrationId; onClose: () => void }) {
  const statusOf = useIntegrationStatus();
  const { isAdmin, isLoading } = useIsAdmin();
  if (isLoading) return null;
  const item = INTEGRATION_BY_ID[id];
  // conectar grava chave no cofre: só admin. Quem gera vídeo (todos, D3) vê a quem pedir.
  if (!isAdmin) {
    return (
      <Dialog open onOpenChange={(v) => !v && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <BrandIcon name={item.brand} />
              {item.name} não está conectado
            </DialogTitle>
            <DialogDescription>
              Quem conecta as integrações é um administrador. Peça para ele conectar o {item.name}{" "}
              em Ajustes › Integrações.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>
              Entendi
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }
  return <IntegrationDialog key={item.id} item={item} status={statusOf(item)} onClose={onClose} />;
}

/** Todos os grupos, com título — onboarding e Ajustes › Integrações. */
export function IntegrationGroups() {
  const statusOf = useIntegrationStatus();
  // enquanto as conexões carregam, a contagem esperava e mostrava só as inclusas prontas
  const { prontas, total, carregando } = resumoDasIntegracoes(statusOf);
  return (
    <div className="space-y-8">
      {carregando ? (
        <div aria-busy="true" data-testid="integracoes-resumo-carregando">
          <Skeleton className="h-5 w-72" />
          <span role="status" className="sr-only">
            Conferindo as conexões…
          </span>
        </div>
      ) : (
        <p className="text-sm text-[var(--via-text-muted)]" data-testid="integracoes-resumo">
          <span className="font-medium tabular-nums text-[var(--via-text-primary)]">
            {prontas} de {total}
          </span>{" "}
          prontas. Só as que você usa precisam estar ligadas.
        </p>
      )}
      {INTEGRATION_GROUPS.map((group) => (
        <section key={group.title} className="space-y-3">
          <h3 className="text-sm font-medium text-[var(--via-text-primary)]">{group.title}</h3>
          <IntegrationGrid ids={group.ids} />
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Ladrilho
// ---------------------------------------------------------------------------

function IntegrationTile({
  item,
  status,
  onOpen,
}: {
  item: Integration;
  status: Status;
  onOpen: () => void;
}) {
  // acabou de conectar: o ladrilho acende e o status desenha o check
  const glow = useGlowOn(status, isConnected);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      data-testid={`integration-${item.id}`}
      className={cn(
        glow,
        "via-tile via-tile--lift ce-tile group flex h-full w-full items-start gap-3 rounded-[var(--via-radius-lg)] p-4 text-left hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-02,var(--via-navy-03))] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
      )}
    >
      <span className="ce-tile-well">
        <BrandIcon name={item.brand} className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        {/* selo embaixo do nome (kit): na mesma linha ele comia a largura e o nome sumia */}
        <span className="block text-sm font-medium text-[var(--via-text-primary)]">
          {item.name}
        </span>
        <span className="mt-0.5 block text-xs leading-snug text-[var(--via-text-muted)]">
          {item.purpose}
        </span>
        <StatusDot status={status} fresh={Boolean(glow)} className="mt-2" />
      </span>
    </button>
  );
}

const isConnected = (status: Status) => status === "on";

// ---------------------------------------------------------------------------
// Modal
// ---------------------------------------------------------------------------

function IntegrationDialog({
  item,
  status,
  onClose,
}: {
  item: Integration;
  status: Status;
  onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-[10px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)]">
              <BrandIcon name={item.brand} className="size-4" />
            </span>
            {item.name}
            {status === "on" ? <StatusDot status="on" fresh className="ml-auto mr-6" /> : null}
            {chaveRecusadaNoStatus(status) ? (
              <StatusDot status={status} className="ml-auto mr-6" />
            ) : null}
          </DialogTitle>
          <DialogDescription>{textoEmReal(item.when)}</DialogDescription>
        </DialogHeader>

        {item.kind === "builtin" ? (
          <DialogFooter>
            <Button onClick={onClose}>Entendi</Button>
          </DialogFooter>
        ) : item.kind === "oauth" ? (
          <OauthBody status={status} onDone={onClose} />
        ) : (
          <KeyBody item={item} status={status} onDone={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Integrações cujo modal segue aberto depois da chave: a ação continua nele. */
// O Zernio saiu daqui em 11/11/2026: conectou, o aviso de publicação liga
// sozinho e o modal fecha (pedido do Samuel: nada de instrução depois do "ok").
// O Replicate também saiu (11/11/2026): o aviso de conclusão liga sozinho com a
// chave, e a manutenção (reconfigurar o aviso, conferir modelos) fica recolhida.
const KEEP_OPEN_AFTER_KEY: readonly IntegrationId[] = [];

/**
 * Chave(s) coladas → store-secret. Zernio ganha as contas e o webhook logo
 * depois da chave; Replicate, o aviso de conclusão e a verificação dos modelos.
 */
function KeyBody({
  item,
  status,
  onDone,
}: {
  item: Integration;
  status: Status;
  onDone: () => void;
}) {
  const fields = item.fields ?? [];
  const secrets = useSecretStatus();
  const recusadas = useChavesRecusadas();
  const storeSecret = useSaveSecret();
  const disconnect = useDisconnectSecrets();
  const { isAdmin } = useIsAdmin();
  const statusOf = useIntegrationStatus();
  const higgsfield = useHiggsfieldStatus(item.id === "higgsfield");
  const zernioWebhook = useSetupWebhook();
  const replicateWebhook = useSetupReplicateWebhook();
  const zernioSettings = useAppSetting<{ webhook_id: string | null }>("zernio");
  const [values, setValues] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<{ message: string } | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const [aviso, setAviso] = useState<{ texto: string; link: "vozes" | "avatares" | null } | null>(
    null,
  );
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  // a chave foi salva, mas o aviso (webhook) que liga junto com ela falhou:
  // sem "tudo certo"; o modal diz o que houve e oferece a nova tentativa
  const [avisoFalhou, setAvisoFalhou] = useState<{ message: string } | null>(null);
  const queryClient = useQueryClient();
  const ativandoAviso = zernioWebhook.isPending || replicateWebhook.isPending;
  // o que ficou pendente do salvar, para a nova tentativa seguir de onde parou
  const pendenteRef = useRef<{ texto: string; link: "vozes" | "avatares" | null } | null>(null);
  // o fechamento sozinho depois do "tudo certo" morre com o modal: sem isto,
  // abrir outra integração nesse intervalo fazia o modal novo fechar sozinho
  const closeTimer = useRef<number | null>(null);
  // o aviso pode terminar de ligar com este modal já fechado (e outro aberto):
  // desmontado, nada de "tudo certo" nem de fechamento agendado, que fecharia o outro
  const montado = useRef(true);
  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    };
  }, []);
  const shake = useShake(saveError);
  const filled = fields.filter((field) => values[field.name]?.trim());
  const keySaved = fields
    .filter((field) => !field.optional)
    .every((field) => secrets.data?.includes(field.name));
  // a chave salva foi recusada pelo provedor (venceu ou não vale): o modal diz o
  // porquê e o botão é "Trocar a chave"
  const recusada = chaveRecusadaNoStatus(status)
    ? fields
        .map((field) => {
          const carimbo = recusadas.carimboDe(field.name);
          const provedor = provedorDoSegredo(field.name);
          return carimbo && provedor ? fraseDoCarimbo(provedor, carimbo) : null;
        })
        .find(Boolean)
    : null;
  // conectado só pelo login antigo do Higgsfield, sem a chave: o detalhe diz por onde
  const peloLogin =
    item.id === "higgsfield" && !keySaved && status === "on" && higgsfield.data?.via === "login";
  // chaves desta integração que estão salvas agora: é o que "Desconectar" remove
  const savedNames = fields
    .map((field) => field.name)
    .filter((name) => secrets.data?.includes(name));

  const handleDisconnect = async () => {
    try {
      await disconnect.mutateAsync(savedNames);
      toast.success(`${item.name} desconectado`, {
        description: "Para voltar a usar, cole a chave de novo.",
      });
      onDone();
    } catch (error) {
      toast.error(`Não deu para desconectar o ${item.name}`, {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  // Zernio e Replicate têm um aviso (webhook) preso à conta da chave: ele é
  // refeito a cada chave salva, inclusive na troca por outra conta.
  const avisoDaChave = item.id === "zernio" || item.id === "replicate" ? item.id : null;
  const nomeDoAviso = avisoDaChave ? NOME_DO_AVISO[avisoDaChave] : null;

  /**
   * Liga o aviso e espera a resposta. `false` = falhou (a chave segue salva) ou
   * o modal fechou no meio: em nenhum dos dois o fluxo do modal continua.
   */
  const ativarAviso = async (): Promise<boolean> => {
    if (!avisoDaChave) return true;
    try {
      if (avisoDaChave === "zernio") await zernioWebhook.mutateAsync();
      else await replicateWebhook.mutateAsync();
      if (!montado.current) return false;
      setAvisoFalhou(null);
      return true;
    } catch (error) {
      const message = mensagemDaFalhaDoAviso(error);
      if (montado.current) setAvisoFalhou({ message });
      else {
        // o modal fechou: a falha não pode ficar muda
        toast.error(`O ${NOME_DO_AVISO[avisoDaChave]} do ${item.name} não foi ativado`, {
          description: `${message} ${proximoPassoDoAviso(avisoDaChave)}`,
        });
      }
      return false;
    } finally {
      // deu certo ou não, a tela relê o estado de agora (aviso, contas, formatos)
      invalidateConnectionQueries(queryClient);
    }
  };

  /** Depois da chave salva e do aviso ligado: pendência, dependência ou "tudo certo". */
  const concluir = (pendente: { texto: string; link: "vozes" | "avatares" | null } | null) => {
    // a chave está salva (e o aviso, quando há, ligado): a tela que pediu a
    // conexão relê o que depende dela (useAoConectar). Nada é disparado daqui.
    notificarConexaoConcluida(item.id);
    // salvou, mas falta um passo: o modal fica aberto com o aviso
    if (pendente) {
      setAviso(pendente);
      return;
    }
    // falta uma dependência: o modal fica, com o atalho para ela
    const missingDep = (item.requires ?? []).some(
      (dep) => statusOf(INTEGRATION_BY_ID[dep]) !== "on",
    );
    if (!KEEP_OPEN_AFTER_KEY.includes(item.id) && !missingDep) {
      // conectou: o modal mostra o "tudo certo" e fecha sozinho (pedido do Samuel, 11/11/2026)
      setCelebrating(true);
      closeTimer.current = window.setTimeout(onDone, 1600);
    } else {
      toast.success(`${item.name} conectado`, { description: item.note });
    }
  };

  const handleRetryAviso = async () => {
    if (ativandoAviso) return;
    if (await ativarAviso()) concluir(pendenteRef.current);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (filled.length === 0 || storeSecret.isPending || ativandoAviso) return;
    setSaveError(null);
    setAviso(null);
    setAvisoFalhou(null);
    let pendente: { texto: string; link: "vozes" | "avatares" | null } | null = null;
    try {
      for (const field of filled) {
        const { aviso, avisoLink, naoConferida } = await storeSecret.mutateAsync({
          name: field.name,
          value: values[field.name].trim(),
        });
        if (aviso) pendente = { texto: aviso, link: avisoLink };
        // salva, mas o provedor não respondeu ao teste: sem "tudo certo", com o aviso
        else if (naoConferida && !pendente) pendente = { texto: naoConferida, link: null };
      }
      setValues({});
    } catch (error) {
      // o erro fica junto do campo que precisa ser corrigido, não num canto da tela
      setSaveError({
        message:
          error instanceof Error
            ? humanizeError(error.message)
            : `Não foi possível salvar a chave do ${item.name}.`,
      });
      return;
    }
    if (!montado.current) return;
    pendenteRef.current = pendente;
    // o aviso liga junto com a chave e a tela espera a resposta: se falhar,
    // nada de "tudo certo" (a chave nova ficaria sem aviso, sem ninguém saber)
    if (!(await ativarAviso())) {
      if (pendente && montado.current) setAviso(pendente);
      return;
    }
    concluir(pendente);
  };

  if (celebrating) return <ConnectedCelebration name={item.name} />;

  return (
    <form onSubmit={handleSubmit} className={cn("space-y-4", shake)}>
      {/* a chave salva não vale mais: o motivo antes do campo, o botão vira "Trocar a chave" */}
      {recusada && !saveError ? (
        <p
          role="status"
          className="text-sm text-[var(--via-text-primary)]"
          data-testid={`integration-recusada-${item.id}`}
        >
          {recusada}
        </p>
      ) : null}
      {peloLogin ? (
        <p
          role="status"
          className="text-sm text-[var(--via-text-body)]"
          data-testid="higgsfield-via-login"
        >
          Conectado pelo login do Higgsfield: as cenas saem pelos créditos da sua conta de lá. Se
          colar a chave da API, ela passa a valer no lugar do login.
        </p>
      ) : null}
      {fields.map((field) => {
        const configured = secrets.data?.includes(field.name) ?? false;
        const carimbo = recusadas.carimboDe(field.name);
        return (
          <div key={field.name} className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={`integration-${field.name}`}>{field.label}</Label>
              {configured && carimbo ? (
                <span className="text-xs font-medium text-[var(--via-text-primary)]">
                  {carimbo.motivo === "chave_expirada" ? "expirada" : "recusada"}
                </span>
              ) : configured ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--via-text-primary)]">
                  <Check className="size-3" aria-hidden="true" />
                  salva
                </span>
              ) : null}
            </div>
            <Input
              id={`integration-${field.name}`}
              type={field.secret ? "password" : "text"}
              value={values[field.name] ?? ""}
              onChange={(event) =>
                setValues((prev) => ({ ...prev, [field.name]: event.target.value }))
              }
              placeholder={
                configured && carimbo
                  ? "Cole aqui a chave nova"
                  : configured
                    ? "•••••••• (cole para substituir)"
                    : field.placeholder
              }
              // o Chrome ignora "off": sem isto, preenche e-mail e senha salvos no lugar da chave
              autoComplete={field.secret ? "new-password" : "off"}
              data-1p-ignore
              data-lpignore="true"
            />
            {field.help ? (
              <p className="text-sm text-[var(--via-text-muted)]">{field.help}</p>
            ) : null}
          </div>
        );
      })}

      {saveError ? (
        <p role="alert" className="text-sm text-[var(--via-coral-dark)]">
          {saveError.message}
        </p>
      ) : null}
      {avisoFalhou && nomeDoAviso ? (
        <div
          role="alert"
          aria-busy={ativandoAviso}
          className="space-y-2 border-t border-[var(--via-border-soft)] pt-4"
        >
          <p className="text-sm font-medium text-[var(--via-text-primary)]">
            A chave foi salva, mas o {nomeDoAviso} não foi ativado.
          </p>
          {ativandoAviso ? (
            <p role="status" className="text-sm text-[var(--via-text-muted)]">
              Ativando o {nomeDoAviso}…
            </p>
          ) : (
            <p className="text-sm text-[var(--via-coral-dark)]">{avisoFalhou.message}</p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleRetryAviso()}
            disabled={ativandoAviso}
            data-testid={`integration-retry-aviso-${item.id}`}
          >
            {ativandoAviso ? <Spinner /> : null}
            {ativandoAviso ? "Ativando…" : "Tentar de novo"}
          </Button>
        </div>
      ) : null}
      {aviso && !saveError ? (
        <p role="status" className="text-sm font-medium text-[var(--via-text-primary)]">
          {aviso.texto}{" "}
          {aviso.link ? (
            <Link
              to={aviso.link === "avatares" ? "/marca/avatares" : "/marca/vozes"}
              className="underline underline-offset-4"
              onClick={onDone}
            >
              {aviso.link === "avatares" ? "Abrir Apresentadores" : "Abrir Vozes"}
            </Link>
          ) : null}
        </p>
      ) : null}

      {KEY_TUTORIALS[item.id] ? (
        <KeyTutorialButton
          item={item}
          abrirSozinho={abreTutorialSozinho({
            temVideo: true,
            // sem dado ainda (a consulta espera a sessão): decide quando chegar
            carregando: secrets.data === undefined && !secrets.isError,
            erro: secrets.isError,
            chaveSalva: keySaved,
            digitou: filled.length > 0,
          })}
          focoAoFechar={() => document.getElementById(`integration-${fields[0]?.name}`)?.focus()}
        />
      ) : item.keyUrl ? (
        <a
          href={item.keyUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-sm text-[var(--via-text-muted)] underline-offset-4 hover:text-[var(--via-text-primary)] hover:underline"
        >
          Onde pego a chave?
          <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </a>
      ) : null}

      {item.id === "zernio" &&
      status === "on" &&
      !avisoFalhou &&
      !ativandoAviso &&
      !zernioSettings.isLoading &&
      !zernioSettings.data?.webhook_id ? (
        <ZernioWebhookRow />
      ) : null}

      {item.id === "replicate" && status === "on" ? (
        <details className="border-t border-[var(--via-border-soft)] pt-3">
          <summary className="cursor-pointer text-sm text-[var(--via-text-muted)] hover:text-[var(--via-text-primary)]">
            Manutenção
          </summary>
          <ReplicateToolsRows />
        </details>
      ) : null}

      {keySaved && status === "off"
        ? (item.requires ?? []).map((dep) => (
            <MissingDependencyRow key={dep} id={dep} onOpen={onDone} />
          ))
        : null}

      <DialogFooter className={savedNames.length > 0 && isAdmin ? "sm:justify-between" : undefined}>
        {savedNames.length > 0 && isAdmin ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setConfirmDisconnect(true)}
            disabled={storeSecret.isPending || ativandoAviso || disconnect.isPending}
            data-testid={`integration-disconnect-${item.id}`}
          >
            Desconectar
          </Button>
        ) : null}
        <Button
          type="submit"
          disabled={
            filled.length === 0 || storeSecret.isPending || ativandoAviso || disconnect.isPending
          }
        >
          {storeSecret.isPending || (ativandoAviso && !avisoFalhou) ? <Spinner /> : null}
          {storeSecret.isPending
            ? "Conferindo a chave…"
            : ativandoAviso && !avisoFalhou
              ? "Ativando o aviso…"
              : recusada
                ? "Trocar a chave"
                : keySaved
                  ? "Substituir"
                  : "Conectar"}
        </Button>
      </DialogFooter>

      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title={`Desconectar ${item.name}?`}
        description={
          <div className="space-y-2">
            <p>{item.whenOff ?? `O app deixa de usar o ${item.name}.`}</p>
            <p>
              A chave salva é apagada daqui. O que já foi criado continua no app. Para voltar a
              usar, cole a chave de novo.
            </p>
          </div>
        }
        confirmLabel={`Desconectar ${item.name}`}
        busyLabel="Desconectando…"
        onConfirm={handleDisconnect}
      />
    </form>
  );
}

/** A chave está salva, mas falta outra integração para ficar pronto: abre ela ali. */
function MissingDependencyRow({ id, onOpen }: { id: IntegrationId; onOpen: () => void }) {
  const dep = INTEGRATION_BY_ID[id];
  return (
    <div className="flex items-center justify-between gap-3 border-t border-[var(--via-border-soft)] pt-4">
      <p className="text-sm text-[var(--via-text-primary)]">Falta conectar o {dep.name}.</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          onOpen();
          openIntegration(id);
        }}
      >
        <BrandIcon name={dep.brand} />
        Conectar {dep.name}
      </Button>
    </div>
  );
}

function ZernioWebhookRow() {
  const settings = useAppSetting<{ webhook_id: string | null }>("zernio");
  const setupWebhook = useSetupWebhook();
  const active = Boolean(settings.data?.webhook_id);

  const handleSetup = () => {
    setupWebhook.mutate(undefined, {
      onSuccess: () => {
        void settings.refetch();
        toast.success("Aviso de publicação ativado", {
          description: "Cada peça publicada passa a mostrar o status e o link do post.",
        });
      },
      onError: (error) => {
        toast.error("Não foi possível ativar o aviso de publicação", {
          description: error.message,
        });
      },
    });
  };

  return (
    <div className="flex items-center justify-between gap-3 border-t border-[var(--via-border-soft)] pt-4">
      <div className="min-w-0">
        <p className="text-sm text-[var(--via-text-primary)]">Aviso de publicação</p>
        <p className="text-xs text-[var(--via-text-muted)]">
          {active
            ? "Ativo: cada post publicado mostra o link aqui."
            : "Sem ele, abra a peça e clique em “Atualizar status”."}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={handleSetup}
        disabled={setupWebhook.isPending || settings.isLoading}
      >
        {setupWebhook.isPending ? <Spinner /> : null}
        {setupWebhook.isPending ? "Ativando…" : active ? "Ativar de novo" : "Ativar"}
      </Button>
    </div>
  );
}

/**
 * Replicate com chave salva: o aviso de conclusão (webhook) e a verificação dos
 * modelos ficam no modal, para a ação completa acontecer onde o usuário clicou
 * (Vídeos → Novo sem modelo ativo abre este modal).
 */
function ReplicateToolsRows() {
  const setupWebhook = useSetupReplicateWebhook();
  const validateCatalog = useValidateVideoCatalog();
  const [report, setReport] = useState<ValidateCatalogResult | null>(null);

  const handleSetup = () => {
    setupWebhook.mutate(undefined, {
      onSuccess: () => {
        toast.success("Aviso de conclusão configurado", {
          description: "O sistema passa a saber sozinho quando cada etapa do vídeo termina.",
        });
      },
      onError: (error) => {
        toast.error("Não foi possível configurar o aviso", { description: error.message });
      },
    });
  };

  const handleValidate = () => {
    validateCatalog.mutate(undefined, {
      onSuccess: (result) => {
        setReport(result);
        if (result.broken === 0) {
          toast.success(`${result.checked} modelos verificados, nenhum problema`);
        } else {
          toast.warning(`${result.broken} de ${result.checked} modelos com problema`, {
            description: "Veja a lista abaixo. Vídeos que usam esses modelos podem falhar.",
          });
        }
      },
      onError: (error) => {
        toast.error("Não foi possível verificar os modelos", { description: error.message });
      },
    });
  };

  return (
    <div className="space-y-3 pt-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-[var(--via-text-primary)]">Aviso de conclusão</p>
          <p className="text-xs text-[var(--via-text-muted)]">
            Avisa quando cada etapa do vídeo termina.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleSetup}
          disabled={setupWebhook.isPending}
        >
          {setupWebhook.isPending ? <Spinner /> : null}
          Reconfigurar aviso
        </Button>
      </div>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-[var(--via-text-primary)]">Modelos de vídeo</p>
          <p className="text-xs text-[var(--via-text-muted)]">
            Confere se os modelos ativos ainda existem.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleValidate}
          disabled={validateCatalog.isPending}
        >
          {validateCatalog.isPending ? <Spinner /> : null}
          Verificar modelos
        </Button>
      </div>
      {report ? <CatalogReport report={report} /> : null}
    </div>
  );
}

/**
 * Higgsfield: autoriza no site, volta e confirma. O estado é o do login guardado
 * (higgsfield-oauth → status), o mesmo que o servidor usa para gerar: nunca
 * "Conectado" só porque uma chave foi salva.
 */
function OauthBody({ status, onDone }: { status: Status; onDone: () => void }) {
  const hfStatus = useHiggsfieldStatus();
  // login que o Higgsfield recusou de vez: a edge manda o motivo junto
  const motivo = (hfStatus.data as { reason?: string } | undefined)?.reason ?? null;
  const connect = useHiggsfieldConnect();
  const disconnect = useHiggsfieldDisconnect();
  const queryClient = useQueryClient();
  const [waiting, setWaiting] = useState(false);
  // site publicado: o Higgsfield volta para o endereço local e a pessoa cola o endereço da aba
  const [colar, setColar] = useState(false);
  const [endereco, setEndereco] = useState("");
  const [trocando, setTrocando] = useState(false);
  // a falha fica no modal, com o motivo e a saída — não só num toast que some
  const [failure, setFailure] = useState<string | null>(null);
  const failureShake = useShake(failure);

  const handleConnect = () => {
    setFailure(null);
    const tab = window.open("about:blank", "_blank");
    connect.mutate(undefined, {
      onSuccess: ({ authorize_url, colar: precisaColar }) => {
        if (tab) tab.location.href = authorize_url;
        else window.open(authorize_url, "_blank", "noopener");
        setWaiting(true);
        setColar(Boolean(precisaColar));
      },
      onError: (error) => {
        tab?.close();
        setFailure(humanizeError(error.message));
      },
    });
  };

  const handlePaste = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFailure(null);
    let params: URLSearchParams;
    try {
      params = new URL(endereco.trim()).searchParams;
    } catch {
      setFailure("Cole o endereço inteiro da aba, começando por http://127.0.0.1.");
      return;
    }
    const code = params.get("code") ?? undefined;
    const state = params.get("state") ?? undefined;
    const error = params.get("error") ?? undefined;
    if (!code && !error) {
      setFailure(
        "Esse endereço não tem a autorização. Autorize no Higgsfield e copie o endereço da aba que abriu depois.",
      );
      return;
    }
    setTrocando(true);
    try {
      const { outcome } = await higgsfieldExchange({ code, state, error });
      if (outcome === "conectado") {
        invalidateConnectionQueries(queryClient);
        toast.success("Higgsfield conectado");
        onDone();
        return;
      }
      setFailure(
        outcome === "recusado"
          ? "O Higgsfield não liberou o acesso. Clique em Entrar no Higgsfield e autorize de novo."
          : outcome === "expirado"
            ? "Passou o tempo da autorização. Clique em Entrar no Higgsfield de novo."
            : outcome === "sessao"
              ? "Esse endereço é de outra tentativa. Clique em Entrar no Higgsfield e use a aba nova."
              : "O Higgsfield não confirmou a conexão. Tente de novo.",
      );
    } catch (err) {
      setFailure(err instanceof Error ? humanizeError(err.message) : "Não foi possível conectar.");
    } finally {
      setTrocando(false);
    }
  };

  const handleCheck = async () => {
    const { data } = await hfStatus.refetch();
    if (data?.connected) {
      toast.success("Higgsfield conectado");
      onDone();
    } else {
      toast.info("Ainda não conectado", {
        description: "Termine a autorização na aba do Higgsfield e clique em “Já autorizei”.",
      });
    }
  };

  const handleDisconnect = () => {
    disconnect.mutate(undefined, {
      onSuccess: () => toast.success("Higgsfield desconectado"),
      onError: (error) =>
        toast.error("Não foi possível desconectar", { description: error.message }),
    });
  };

  if (status === "on") {
    return (
      <div className="space-y-4">
        <p className="text-sm text-[var(--via-text-body)]" data-testid="higgsfield-login">
          Login válido. As cenas no Cinema Studio e a montagem saem pelo Higgsfield.
        </p>
        <DialogFooter className="sm:justify-between">
          <Button variant="outline" onClick={handleDisconnect} disabled={disconnect.isPending}>
            Desconectar
          </Button>
          <Button onClick={onDone}>Fechar</Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {colar ? (
        <form id="higgsfield-colar" onSubmit={(e) => void handlePaste(e)} className="space-y-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-[var(--via-text-body)]">
            <li>Autorize com a sua conta na aba do Higgsfield.</li>
            <li>A aba vai para um endereço que não abre. É assim mesmo: copie o endereço dela.</li>
            <li>Cole aqui e clique em Conectar.</li>
          </ol>
          <div className="space-y-1.5">
            <Label htmlFor="higgsfield-endereco">Endereço da aba</Label>
            <Input
              id="higgsfield-endereco"
              value={endereco}
              onChange={(e) => setEndereco(e.target.value)}
              placeholder="http://127.0.0.1/higgsfield?code=…"
              autoComplete="off"
              data-1p-ignore
              autoFocus
            />
          </div>
        </form>
      ) : (
        <p className="text-sm text-[var(--via-text-muted)]" data-testid="higgsfield-login">
          {!waiting && motivo ? `${motivo} ` : null}
          {waiting
            ? "Autorize na aba que abriu e volte aqui."
            : "Vai abrir o site do Higgsfield para você autorizar com a sua conta."}
        </p>
      )}
      {failure ? (
        <p
          role="alert"
          className={cn("text-sm font-medium text-[var(--via-coral-dark)]", failureShake)}
        >
          {failure}
        </p>
      ) : null}
      <DialogFooter className={failure ? "sm:justify-between" : undefined}>
        {failure ? (
          <Button variant="ghost" onClick={onDone}>
            Deixar para depois
          </Button>
        ) : null}
        {colar ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={handleConnect} disabled={connect.isPending}>
              Entrar no Higgsfield de novo
            </Button>
            <Button type="submit" form="higgsfield-colar" disabled={!endereco.trim() || trocando}>
              {trocando ? <Spinner /> : null}
              Conectar
            </Button>
          </div>
        ) : waiting ? (
          <Button onClick={() => void handleCheck()} disabled={hfStatus.isFetching}>
            {hfStatus.isFetching ? <Spinner /> : null}
            Já autorizei
          </Button>
        ) : (
          <Button onClick={handleConnect} disabled={connect.isPending}>
            {connect.isPending ? <Spinner /> : null}
            {failure ? "Tentar de novo" : "Conectar"}
          </Button>
        )}
      </DialogFooter>
    </div>
  );
}
