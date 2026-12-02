import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useLocation, useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import { Info, Mail, Server, UserPlus, Users } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "@/lib/toast";

import { EmptyState } from "@/components/empty-state";
import { AiRoleGrid } from "@/components/ai-role-grid";
import { IntegrationGrid, IntegrationGroups } from "@/components/integration-grid";
import { openIntegration } from "@/lib/integration-modal";
import { AI_INTEGRATION_IDS, INTEGRATION_BY_ID, type IntegrationId } from "@/lib/integrations";
import { CONNECTOR_ANCHOR, McpConnectorCard } from "@/components/mcp-connector";
import { ReplicateIntegrationCard } from "@/components/replicate-integration";
import { ZernioIntegrationSection } from "@/components/zernio-integration";
import { AjustesLayout } from "@/components/settings/ajustes-layout";
import { ConectarOEssencial } from "@/components/settings/conectar-o-essencial";
import { lerFaltam, validarFaltam } from "@/lib/conexao";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { InstancePanel } from "@/components/instance-panel";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Spinner } from "@/components/ui/spinner";
import { useSession } from "@/hooks/use-session";
import { useBrandAutopilot } from "@/hooks/use-brand-autopilot";
import {
  AI_DRIVERS,
  AI_ROLES,
  AI_ROLE_LABELS,
  MODEL_CUSTOM,
  MODEL_DEFAULT,
  modelsFor,
  WEB_SEARCH_PROVIDERS,
  WEB_SEARCH_PROVIDER_LABELS,
  webSearchProviderNaTela,
  useAppSetting,
  useUpdateAppSetting,
  type AiDriver,
  type AiProviders,
  type AiRole,
  type WebSearchProviderSetting,
  type WebSearchSetting,
} from "@/hooks/use-app-settings";
import {
  APP_ROLES,
  APP_ROLE_LABELS,
  useInviteUser,
  useMembers,
  useRemoveAccess,
  useSetRole,
  type AppRole,
  type Member,
} from "@/hooks/use-users-admin";
import { fetchIsAdmin } from "@/lib/auth";
import { adminConfirmado, esquecerLiberacao } from "@/lib/guarda-do-app";
import { higgsfieldExchange } from "@/hooks/use-higgsfield";
import { humanizeError } from "@/lib/humanize-error";

const CONFIG_TABS = ["usuarios", "ia", "integracoes", "instancia"] as const;
type ConfigTab = (typeof CONFIG_TABS)[number];

export const Route = createFileRoute("/_app/config")({
  // ?code&state (ou ?error) é a volta do OAuth do Higgsfield; depois da troca
  // vira ?higgsfield=<desfecho>, que mostra o aviso
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    aba?: ConfigTab;
    higgsfield?: string;
    integracao?: string;
    code?: string;
    state?: string;
    error?: string;
    faltam?: string;
  } => ({
    // `?aba=`: o menu lateral (Ajustes → Usuários/IA/Integrações) abre a aba direto
    ...(CONFIG_TABS.includes(search.aba as ConfigTab) ? { aba: search.aba as ConfigTab } : {}),
    ...(typeof search.higgsfield === "string" ? { higgsfield: search.higgsfield } : {}),
    ...(typeof search.code === "string" ? { code: search.code } : {}),
    ...(typeof search.state === "string" ? { state: search.state } : {}),
    ...(typeof search.error === "string" ? { error: search.error } : {}),
    // `?integracao=<id>`: o assistente e os avisos "Conectar X" abrem direto a aba Integrações
    ...(typeof search.integracao === "string" ? { integracao: search.integracao } : {}),
    // `?faltam=`: as conexões críticas que uma tela pediu (faixa "Abrir Ajustes ›
    // Integrações"); só críticas e "claude" passam, o resto é descartado
    ...(validarFaltam(search.faltam) ? { faltam: validarFaltam(search.faltam) } : {}),
  }),
  beforeLoad: async ({ location, context }) => {
    // Guard de role admin: sem role — ou erro ao ler user_roles — → home. O papel
    // que o menu já leu vale (troca de aba e passar o mouse não relêem o banco).
    const isAdmin = await adminConfirmado(
      context.queryClient,
      context.session.user.id,
      fetchIsAdmin,
    );
    if (!isAdmin) {
      throw redirect({ to: "/" });
    }
    // Automação é uma rota própria (/automacao) dentro de Ajustes; um link velho
    // ou digitado com ?aba=automacao abria Ajustes com a seção vazia
    if (/[?&]aba=automacao(&|$)/.test(location.searchStr ?? "")) {
      throw redirect({ to: "/automacao" });
    }
  },
  component: ConfigPage,
});

/**
 * Mensagens da volta do OAuth do Higgsfield. A edge manda só o código do
 * desfecho — o texto é daqui, nunca do provedor.
 */
const RETORNO_HIGGSFIELD: Record<string, { ok: boolean; titulo: string; detalhe: string }> = {
  conectado: {
    ok: true,
    titulo: "Higgsfield conectado",
    detalhe: "A tela Vídeos já pode gerar imagens e vídeos.",
  },
  recusado: {
    ok: false,
    titulo: "Autorização recusada",
    detalhe: "O Higgsfield não liberou o acesso. Clique em Conectar Higgsfield e autorize de novo.",
  },
  sessao: {
    ok: false,
    titulo: "Conexão não confirmada",
    detalhe:
      "A autorização não corresponde à conexão aberta aqui. Clique em Conectar Higgsfield para recomeçar.",
  },
  expirado: {
    ok: false,
    titulo: "Tempo esgotado",
    detalhe: "A autorização passou de 15 minutos. Clique em Conectar Higgsfield para recomeçar.",
  },
  falhou: {
    ok: false,
    titulo: "Conexão não concluída",
    detalhe: "O Higgsfield não confirmou a conexão. Clique em Conectar Higgsfield e tente de novo.",
  },
};

function ConfigPage() {
  const { aba: abaUrl, higgsfield, integracao, code, state, error, faltam } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const tratado = useRef<string | null>(null);
  const trocado = useRef(false);
  const voltaOauth = Boolean((code && state) || error);
  // `#conector-claude`: quem manda a pessoa conectar o Claude chega por aqui
  const { hash } = useLocation();
  // (`#conectores-title` é a âncora antiga, ainda usada por links de outras telas)
  const anchor = hash.replace(/^#/, "");
  const toConnector = anchor === CONNECTOR_ANCHOR || anchor === "conectores-title";
  const [connectorHighlight, setConnectorHighlight] = useState(false);
  // "Conectar o seu Claude" do "Conecte o essencial": rola até o bloco do conector,
  // destaca por um instante (como a chegada pela âncora) e põe o foco no botão dele
  const destaqueTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (destaqueTimer.current !== null) window.clearTimeout(destaqueTimer.current);
    },
    [],
  );
  const irAoConector = () => {
    const alvo = document.getElementById(CONNECTOR_ANCHOR);
    if (!alvo) return;
    const reduzido = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    alvo.scrollIntoView({ behavior: reduzido ? "auto" : "smooth", block: "start" });
    // o foco vai para "Conectar ao Claude"; desabilitado (endereço ainda chegando), para o
    // título do bloco, que aceita foco por script
    const botao = alvo.querySelector<HTMLButtonElement>("[data-foco-conector]");
    const destino = botao && !botao.disabled ? botao : document.getElementById("conectores-title");
    destino?.focus({ preventScroll: true });
    setConnectorHighlight(true);
    if (destaqueTimer.current !== null) window.clearTimeout(destaqueTimer.current);
    destaqueTimer.current = window.setTimeout(() => setConnectorHighlight(false), 2400);
  };
  // o quadro "Conecte o essencial" terminou de conferir e mudou a altura do topo: quem
  // chegou por #conector-claude volta a ver o bloco do conector
  const reassentarNoConector = () => {
    if (!toConnector) return;
    document.getElementById(CONNECTOR_ANCHOR)?.scrollIntoView({ block: "start" });
  };
  // tudo da lista ligado: tira `faltam` da URL, para o quadro não voltar ao recarregar
  const limparFaltam = () => {
    void navigate({
      to: "/config",
      search: ({ faltam: _faltam, ...resto }) => resto,
      hash: true,
      replace: true,
    });
  };
  // A aba vive na URL (?aba=): o menu lateral e as abas escrevem no mesmo
  // lugar. Volta do OAuth sem ?aba cai direto em Integrações, senão parece
  // que nada aconteceu.
  const aba: ConfigTab =
    // a âncora do conector manda: o bloco só existe em Integrações
    toConnector
      ? "integracoes"
      : (abaUrl ?? (higgsfield || integracao || voltaOauth ? "integracoes" : "usuarios"));
  // A URL sempre carrega a aba resolvida: o menu lateral acende o subitem
  // certo e o topo mostra o nome dela sem caso especial.
  useEffect(() => {
    if (abaUrl === aba) return;
    void navigate({
      to: "/config",
      search: (prev) => ({ ...prev, aba }),
      // a âncora segue na URL: sem isto, completar o ?aba apagava o #conector-claude
      hash: toConnector ? CONNECTOR_ANCHOR : undefined,
      replace: true,
    });
  }, [abaUrl, aba, navigate, toConnector]);

  // Chegou pela âncora: rola até "Conectar ao Claude" e marca o bloco com uma
  // borda fina por um instante. Espera a seção Integrações estar na tela.
  useEffect(() => {
    if (!toConnector || aba !== "integracoes") return;
    let off = 0;
    let again = 0;
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(CONNECTOR_ANCHOR);
      if (!target) return;
      target.scrollIntoView({ behavior: "smooth", block: "start" });
      setConnectorHighlight(true);
      off = window.setTimeout(() => setConnectorHighlight(false), 2400);
      // os ladrilhos acima mudam de altura quando o estado das chaves chega: confere de novo
      again = window.setTimeout(
        () => target.scrollIntoView({ behavior: "smooth", block: "start" }),
        700,
      );
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(off);
      window.clearTimeout(again);
    };
  }, [toConnector, aba]);

  useEffect(() => {
    // o code vale uma vez só: o ref segura o segundo disparo do efeito
    if (!voltaOauth || trocado.current) return;
    trocado.current = true;
    higgsfieldExchange({ code, state, error })
      .then(({ outcome }) => outcome)
      .catch(() => "falhou")
      .then((desfecho) =>
        navigate({ to: "/config", search: { higgsfield: desfecho }, replace: true }),
      );
  }, [voltaOauth, code, state, error, navigate]);

  useEffect(() => {
    if (integracao && integracao in INTEGRATION_BY_ID) openIntegration(integracao as IntegrationId);
  }, [integracao]);

  useEffect(() => {
    if (!higgsfield || tratado.current === higgsfield) return;
    tratado.current = higgsfield;
    const desfecho = RETORNO_HIGGSFIELD[higgsfield];
    if (desfecho?.ok) {
      queryClient.invalidateQueries({ queryKey: ["higgsfield"] });
      toast.success(desfecho.titulo, { description: desfecho.detalhe });
    } else if (desfecho) {
      toast.error(desfecho.titulo, { description: desfecho.detalhe });
    }
    // limpa a URL (recarregar não pode repetir o aviso) sem sair da aba
    navigate({
      to: "/config",
      search: (prev) => ({ aba: prev.aba ?? "integracoes" }),
      replace: true,
    });
  }, [higgsfield, navigate, queryClient]);

  return (
    <AjustesLayout ativa={aba}>
      {aba === "usuarios" ? <UsersCard /> : null}

      {aba === "ia" ? (
        <div className="space-y-6">
          <section className="space-y-3">
            <div>
              <h3 className="text-base font-medium text-[var(--via-text-primary)]">
                Quem faz cada etapa
              </h3>
              <p className="mt-1 text-sm text-[var(--via-text-muted)]">
                Clique em uma etapa para trocar o provedor ou o modelo. Sem escolha, o Extrator de
                voz usa o mesmo do Gerador.
              </p>
            </div>
            <AiRoleGrid />
          </section>
          {/* Cartão "Pesquisa web" (WebSearchCard) escondido até a pesquisa web
              ser refeita (decisão do Samuel, 20/11/2026): o Criar e o onboarding
              não ligam mais a pesquisa, e o cartão configuraria algo que nada usa.
              O componente e o app_settings.web_search ficam para a volta. */}
          <section className="space-y-3">
            <div>
              <h3 className="text-base font-medium text-[var(--via-text-primary)]">
                Suas chaves de IA
              </h3>
              <p className="mt-1 text-sm text-[var(--via-text-muted)]">
                Clique em um serviço para colar a chave. Ela fica guardada com segurança e não
                aparece de novo depois de salva.
              </p>
            </div>
            <IntegrationGrid ids={AI_INTEGRATION_IDS} />
          </section>
        </div>
      ) : null}

      {aba === "integracoes" ? (
        <div className="space-y-8">
          {/* faltam conexões críticas: o que falta e como conectar, antes da grade */}
          <ConectarOEssencial
            faltam={lerFaltam(faltam)}
            onConectarClaude={irAoConector}
            onLimpar={limparFaltam}
            aoAssentar={reassentarNoConector}
          />
          <IntegrationGroups />
          <ZernioIntegrationSection />
          <ReplicateIntegrationCard />
          <McpConnectorCard highlight={connectorHighlight} />
        </div>
      ) : null}

      {aba === "instancia" ? (
        <div className="space-y-8">
          <InstancePanel />
          <DemoSection />
        </div>
      ) : null}
    </AjustesLayout>
  );
}

// ---------------------------------------------------------------------------
// Demonstração — volta o onboarding ao início (conexões, primeira peça e
// publicação). Nada é apagado.
// ---------------------------------------------------------------------------

function DemoSection() {
  const navigate = useNavigate();
  const { reset } = useBrandAutopilot();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleReset = () =>
    reset
      .mutateAsync(undefined)
      .then(() => {
        // a área logada volta a conferir o onboarding a cada troca de tela
        esquecerLiberacao();
        toast.success("Configuração inicial reaberta", {
          description: "A configuração inicial abre do começo. Nada foi apagado.",
        });
        void navigate({ to: "/onboarding" });
      })
      .catch((error: unknown) => {
        toast.error("Não foi possível reabrir a configuração inicial", {
          description: error instanceof Error ? error.message : undefined,
        });
      });

  return (
    <section className="space-y-3 border-t border-border pt-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-medium text-[var(--via-text-primary)]">Demonstração</h3>
          <p className="mt-1 text-sm text-[var(--via-text-muted)]">
            Reabre a configuração inicial: conexões, primeira peça e publicação. Nada é apagado.
          </p>
        </div>
        <Button variant="outline" onClick={() => setConfirmOpen(true)} disabled={reset.isPending}>
          Recomeçar a configuração inicial
        </Button>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Recomeçar a configuração inicial?"
        description={
          <p>
            Todo administrador volta a ver a configuração inicial. Peças, contas e conexões
            continuam como estão.
          </p>
        }
        confirmLabel="Recomeçar configuração"
        busyLabel="Reabrindo…"
        onConfirm={handleReset}
      />
    </section>
  );
}

// ---------------------------------------------------------------------------
// Usuários — profiles + user_roles (leitura) e convite por e-mail (invite-user)
// ---------------------------------------------------------------------------

function UsersCard() {
  const membersQuery = useMembers();
  const setRole = useSetRole();
  const removeAccess = useRemoveAccess();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [paraRemover, setParaRemover] = useState<Member | null>(null);
  // o título não pisca "esta pessoa" enquanto o diálogo fecha
  const nomeParaRemover = useRef("esta pessoa");
  if (paraRemover) nomeParaRemover.current = paraRemover.displayName || "esta pessoa";
  const members = membersQuery.data ?? [];
  const admins = members.filter((m) => m.roles.includes("admin")).length;
  const { user } = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // trocar o papel muda o que a pessoa pode fazer na hora: pede confirmação
  const [roleChange, setRoleChange] = useState<{ member: Member; role: AppRole } | null>(null);
  const pedirTroca = (member: Member, role: AppRole) => {
    if (member.roles.includes(role) && member.roles.length === 1) return;
    setRoleChange({ member, role });
  };
  const trocarPapel = async () => {
    if (!roleChange) return;
    const { member, role } = roleChange;
    const self = member.userId === user?.id;
    try {
      await setRole.mutateAsync({ userId: member.userId, role });
      toast.success(
        `${member.displayName || "Pessoa"} agora é ${APP_ROLE_LABELS[role].toLowerCase()}.`,
      );
      if (self) {
        // o próprio papel mudou: o menu e os guards releem, e Ajustes deixa de ser dela
        await queryClient.invalidateQueries({ queryKey: ["roles"] });
        if (role !== "admin") void navigate({ to: "/" });
      }
    } catch (err) {
      toast.error("Não foi possível trocar o papel", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  const removerAcesso = async () => {
    if (!paraRemover) return;
    const nome = paraRemover.displayName || "Pessoa";
    try {
      await removeAccess.mutateAsync(paraRemover.userId);
      toast.success(`${nome} não tem mais acesso.`, {
        description: "Para devolver, convide o mesmo e-mail de novo.",
      });
    } catch (err) {
      toast.error("Não foi possível remover o acesso", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle className="text-base">Quem tem acesso</CardTitle>
          <CardDescription>Novas pessoas entram só por convite.</CardDescription>
        </div>
        <Button onClick={() => setInviteOpen(true)}>
          <UserPlus aria-hidden="true" />
          Convidar
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <Alert>
          <Info className="size-4" aria-hidden="true" />
          <AlertTitle>E-mails ficam ocultos</AlertTitle>
          <AlertDescription>
            Por privacidade, esta lista não mostra e-mails. Troque o papel na própria linha; a
            instância sempre mantém ao menos um administrador.
          </AlertDescription>
        </Alert>

        {membersQuery.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, index) => (
              <Skeleton key={index} className="h-12 w-full" />
            ))}
          </div>
        ) : membersQuery.isError ? (
          <p className="text-sm text-muted-foreground">
            Não foi possível carregar os usuários.{" "}
            {membersQuery.error instanceof Error
              ? humanizeError(membersQuery.error.message)
              : "Recarregue a página."}
          </p>
        ) : members.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Ninguém na lista ainda"
            description="Quem você convidar aparece aqui assim que o convite sai. Clique em Convidar para começar."
          />
        ) : (
          <div className="rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nome</TableHead>
                  <TableHead className="w-40">Papel</TableHead>
                  <TableHead className="w-36">Entrou em</TableHead>
                  <TableHead className="w-40">
                    <span className="sr-only">Ações</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody data-via-mask>
                {members.map((member) => (
                  <TableRow key={member.userId}>
                    <TableCell className="font-medium">
                      {member.displayName || "(sem nome)"}
                    </TableCell>
                    <TableCell>
                      {member.roles.length === 0 ? (
                        <span className="text-sm text-muted-foreground">Sem acesso</span>
                      ) : (
                        <Select
                          value={
                            member.roles.includes("admin") ? "admin" : (member.roles[0] ?? "user")
                          }
                          onValueChange={(value) => pedirTroca(member, value as AppRole)}
                          disabled={
                            setRole.isPending ||
                            // o último admin não rebaixa a si mesmo
                            (member.roles.includes("admin") && admins <= 1)
                          }
                        >
                          <SelectTrigger
                            className="h-8 w-36"
                            aria-label={`Papel de ${member.displayName || "pessoa"}`}
                            data-testid={`papel-${member.userId}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {APP_ROLES.map((role) => (
                              <SelectItem key={role} value={role}>
                                {APP_ROLE_LABELS[role]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {format(new Date(member.createdAt), "dd/MM/yyyy")}
                    </TableCell>
                    <TableCell className="text-right">
                      {member.roles.length > 0 &&
                      member.userId !== user?.id &&
                      !(member.roles.includes("admin") && admins <= 1) ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setParaRemover(member)}
                          disabled={removeAccess.isPending}
                          data-testid={`remover-${member.userId}`}
                        >
                          Remover acesso
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <InviteUserDialog open={inviteOpen} onOpenChange={setInviteOpen} />

      <ConfirmDialog
        open={paraRemover !== null}
        onOpenChange={(open) => !open && setParaRemover(null)}
        title={`Remover o acesso de ${nomeParaRemover.current}?`}
        description={
          <p>
            A pessoa não entra mais no app e perde o papel na hora; a sessão aberta dela termina em
            até 1 hora. O que ela criou e os gastos dela continuam aqui. Para devolver o acesso,
            convide o mesmo e-mail de novo.
          </p>
        }
        confirmLabel="Remover acesso"
        busyLabel="Removendo…"
        onConfirm={removerAcesso}
      />

      <ConfirmDialog
        open={roleChange !== null}
        onOpenChange={(open) => !open && setRoleChange(null)}
        title={
          roleChange?.role === "admin"
            ? `Tornar ${roleChange.member.displayName || "esta pessoa"} administrador?`
            : `Tirar ${roleChange?.member.displayName || "esta pessoa"} de administrador?`
        }
        description={
          roleChange?.role === "admin" ? (
            <p>
              Passa a ver e trocar as chaves das integrações, convidar pessoas, mudar papéis,
              publicar, agendar e excluir. Vale na hora.
            </p>
          ) : roleChange?.member.userId === user?.id ? (
            <p>
              Você perde Ajustes, as chaves, os convites, a publicação e o agendamento, e sai desta
              tela. Só outro administrador devolve o seu acesso.
            </p>
          ) : (
            <p>
              Deixa de ver Ajustes e as chaves, e não publica, agenda nem convida mais. Continua
              criando e revisando peças e gerando vídeos. Vale na hora.
            </p>
          )
        }
        confirmLabel={
          roleChange?.role === "admin" ? "Tornar administrador" : "Tirar de administrador"
        }
        busyLabel="Trocando o papel…"
        onConfirm={trocarPapel}
      />
    </Card>
  );
}

function InviteUserDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const inviteUser = useInviteUser();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<AppRole>("user");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inviteUser.isPending) return;
    const trimmed = email.trim();
    if (!trimmed) {
      toast.error("Informe o e-mail de quem você quer convidar.");
      return;
    }
    // O form usa noValidate, então type="email" não barra nada: "abc", "abc@" e
    // "a b@c.com" passavam e só falhavam no servidor, depois de a pessoa achar
    // que tinha convidado alguém.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) {
      toast.error("E-mail inválido", {
        description: "Confira o endereço — falta o @ ou o domínio.",
      });
      return;
    }
    inviteUser.mutate(
      { email: trimmed, role },
      {
        onSuccess: (result) => {
          setEmail("");
          setRole("user");
          onOpenChange(false);
          // a conta já existe; só o e-mail com o link não saiu (convidar de novo reenvia)
          const semEmail =
            "O e-mail com o link não saiu. Convide de novo daqui a alguns minutos, ou peça para a pessoa usar “Esqueci minha senha” na tela de entrada.";
          if (result.semSenha && !result.reativado) {
            toast.error(`O convite para ${trimmed} não saiu`, { description: semEmail });
            return;
          }
          toast.success(
            result.reativado ? `Acesso devolvido a ${trimmed}` : `Convite enviado para ${trimmed}`,
            {
              description: result.semSenha
                ? semEmail
                : result.reenviado
                  ? "Ela recebe o e-mail com o link de novo (chega como redefinição de senha), cria a senha e entra."
                  : result.reativado
                    ? "Avise a pessoa: ela entra com a senha que já tinha ou usa “Esqueci minha senha”."
                    : "A pessoa recebe um e-mail com o link (chega como redefinição de senha), cria a senha e entra. Ela já aparece na lista.",
            },
          );
        },
        onError: (error) => {
          toast.error("Não foi possível convidar", { description: error.message });
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>Convidar pessoa</DialogTitle>
            <DialogDescription>
              Ela recebe um e-mail com o link, cria a senha e entra. O papel vale assim que ela
              aceitar.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="invite-email">E-mail</Label>
              <Input
                id="invite-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="pessoa@empresa.com"
                autoComplete="off"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-role">Papel</Label>
              <Select value={role} onValueChange={(value) => setRole(value as AppRole)}>
                <SelectTrigger id="invite-role">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {APP_ROLES.map((item) => (
                    <SelectItem key={item} value={item}>
                      {APP_ROLE_LABELS[item]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Administrador configura marca, contas, IA e acessos, e publica. Usuário cria e
                revisa peças e gera vídeos.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={inviteUser.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={!email.trim() || inviteUser.isPending}>
              {inviteUser.isPending ? <Spinner /> : <Mail aria-hidden="true" />}
              {inviteUser.isPending ? "Enviando…" : "Enviar convite"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Pesquisa web — app_settings.web_search (etapa `researching` da saga)
// ---------------------------------------------------------------------------

const DEFAULT_WEB_SEARCH: WebSearchSetting = { enabled: true, provider: "auto", max_results: 5 };

function WebSearchCard() {
  const { data: setting, isLoading } = useAppSetting<WebSearchSetting>("web_search");
  const updateSetting = useUpdateAppSetting();

  const [edits, setEdits] = useState<WebSearchSetting | null>(null);
  const salvo = { ...DEFAULT_WEB_SEARCH, ...(setting ?? {}) };
  // "tavily"/"firecrawl" salvos numa instância antiga: o seletor cai no padrão, nunca vazio
  const saved: WebSearchSetting = { ...salvo, provider: webSearchProviderNaTela(salvo.provider) };
  const current: WebSearchSetting = edits ?? saved;
  const dirty = edits !== null && JSON.stringify(edits) !== JSON.stringify(saved);

  const patch = (partial: Partial<WebSearchSetting>) => {
    setEdits((prev) => ({ ...(prev ?? saved), ...partial }));
  };

  const handleSave = () => {
    if (!edits) return;
    updateSetting.mutate(
      { key: "web_search", value: edits },
      {
        onSuccess: () => {
          setEdits(null);
          toast.success("Pesquisa web salva");
        },
        onError: (error) => {
          toast.error("Não foi possível salvar", { description: error.message });
        },
      },
    );
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Pesquisa web</CardTitle>
        <CardDescription>
          Antes de gerar, busca notícias e dados recentes na internet. O que for encontrado fica
          salvo em Contexto, com a tag pesquisa-web.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isLoading ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="web-search-provider">Provedor</Label>
                <Select
                  value={current.provider}
                  onValueChange={(value) => patch({ provider: value as WebSearchProviderSetting })}
                >
                  <SelectTrigger id="web-search-provider" aria-label="Provedor da pesquisa web">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {WEB_SEARCH_PROVIDERS.map((provider) => (
                      <SelectItem key={provider} value={provider}>
                        {WEB_SEARCH_PROVIDER_LABELS[provider]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="web-search-max-results">Resultados por busca (1–10)</Label>
                <Input
                  id="web-search-max-results"
                  type="number"
                  min={1}
                  max={10}
                  value={current.max_results}
                  onChange={(event) => {
                    const n = Number(event.target.value);
                    if (Number.isFinite(n))
                      patch({ max_results: Math.min(10, Math.max(1, Math.trunc(n))) });
                  }}
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              “Automático” usa a primeira chave cadastrada em Suas chaves de IA, abaixo. Sem nenhuma
              chave, a geração segue sem pesquisa.
            </p>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setEdits(null)}
                disabled={!dirty || updateSetting.isPending}
              >
                Descartar
              </Button>
              <Button onClick={handleSave} disabled={!dirty || updateSetting.isPending}>
                {updateSetting.isPending ? "Salvando…" : "Salvar alterações"}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
