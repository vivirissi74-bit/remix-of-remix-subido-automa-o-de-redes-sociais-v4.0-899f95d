import { formatDistanceToNowStrict } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Check, Copy, Trash2, Unplug } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { BrandIcon } from "@/components/brand-icon";
import {
  AtalhoDaJanelaAnonima,
  ContaCertaDialog,
  CopiarLinkDaJanelaAnonima,
} from "@/components/conectar-claude";
import { MontarVideosNoComputador } from "@/components/settings/montar-videos";
import { ConnectorTutorialButton } from "@/components/key-tutorial";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SuccessBurst, SuccessCheck } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useConfirmarRedeDoClaude, useRedeDoClaude } from "@/hooks/use-conexao-do-claude";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  rememberAppOrigin,
  useEnderecoDoConector,
  useDesconectarClaude,
  useMcpTokens,
  useRevokeMcpToken,
  type McpToken,
} from "@/hooks/use-mcp-tokens";
import { useVoltaDoClaude } from "@/hooks/use-volta-do-claude";
import { CONECTOR_SEM_ENDERECO } from "@/lib/endereco-da-instancia";
import {
  AVISO_NAO_TERMINOU,
  AVISO_REMOVER_NO_CLAUDE,
  AVISO_REMOVER_NO_CLAUDE_SEM_ADMIN,
  CAMINHO_DO_CONECTOR,
  CAMINHO_DOS_SITES_PERMITIDOS,
  etapaDoClaude,
  linkDaJanelaAnonima,
  NOTA_CONTA_DE_EQUIPE,
  PLUGINS_DO_CLAUDE,
  RECURSOS_DO_CLAUDE,
} from "@/lib/conexao-do-claude";
import { humanizeError } from "@/lib/humanize-error";
import { connectorState, type ConnectorState } from "@/lib/mcp-connector-state";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Conectores: o Claude da sua conta dentro do Content Engine. Sem caixa em volta:
// o logo no poço, o estado ao lado e os acessos numa lista com filetes.
//
// ESCOPO DECIDIDO, e dito na tela: o modelo lê, cria rascunhos e edita vídeos.
// Aprovar, agendar e publicar continuam só aqui dentro.
//
// O token é gerado no navegador; o banco guarda só o hash. Ele aparece uma vez.
// ---------------------------------------------------------------------------

const ABILITIES = ["Criar peças", "Editar vídeos"];

const STATE_LABEL: Record<ConnectorState, string> = {
  off: "Não conectado",
  waiting: "Aguardando instalação",
  on: "Conectado",
  live: "Conectado agora",
};

const quando = (date: Date) => formatDistanceToNowStrict(date, { locale: ptBR, addSuffix: true });

/** Âncora do bloco: `/config?aba=integracoes#conector-claude` abre e rola até aqui. */
export const CONNECTOR_ANCHOR = "conector-claude";

/**
 * true quando `valor` passa de false a true com a tela aberta (a primeira leitura não
 * conta: quem já estava conectado não vê a comemoração de novo). null = ainda lendo.
 */
export function useVirouVerdade(valor: boolean | null): boolean {
  const antes = useRef<boolean | null>(null);
  const [virou, setVirou] = useState(false);
  useEffect(() => {
    if (valor === null) return;
    if (antes.current === false && valor) setVirou(true);
    if (!valor) setVirou(false);
    antes.current = valor;
  }, [valor]);
  return virou;
}

/**
 * Os 2 passos de conectar o Claude: (1) o conector e (2) o endereço da instância nos
 * Sites permitidos do Claude. "Conectado" só depois dos dois (relato do Samuel, 22/11).
 *
 * `compact`: só conectar (onboarding e modal). Acessos e o guia de montar vídeo ficam em Ajustes.
 * `highlight`: borda fina por um instante, quando a pessoa chega pelo link da âncora.
 * `celebrar`: o próprio cartão mostra a conclusão; o modal da peça faz a dele.
 */
export function McpConnectorCard({
  compact = false,
  highlight = false,
  abrirVideoSozinho = false,
  celebrar = true,
  enderecoAberto = false,
}: {
  compact?: boolean;
  highlight?: boolean;
  /** o vídeo de como conectar abre sozinho, como no modal da chave (modal "Conectar o Claude") */
  abrirVideoSozinho?: boolean;
  celebrar?: boolean;
  /** abre já com o endereço do conector à mostra ("Conectar de novo" da peça) */
  enderecoAberto?: boolean;
} = {}) {
  const tokens = useMcpTokens({ acompanhar: true });
  const revogar = useRevokeMcpToken();
  const confirmar = useConfirmarRedeDoClaude();
  const [copiado, setCopiado] = useState<string | null>(null);
  const [revogando, setRevogando] = useState<McpToken | null>(null);
  // "Conectar de novo": o endereço do conector fica à mão mesmo com o passo 1 feito.
  // O claude.ai não avisa o app quando a pessoa remove o conector: quem apagou por
  // engano reconecta ali mesmo (23/11/2026, pedido do Samuel).
  const [reconectar, setReconectar] = useState(enderecoAberto);
  // "Desconectar o Claude": corta o acesso aqui (remover só no claude.ai não desliga o app)
  const desconectar = useDesconectarClaude();
  const [desconectando, setDesconectando] = useState(false);
  const { isAdmin } = useIsAdmin();
  // "Conectar ao Claude" passa antes pelo aviso da conta certa (Lote 67)
  const [contaCerta, setContaCerta] = useState(false);
  // a última autorização terminou? (só admin autoriza; relida ao voltar à aba)
  const volta = useVoltaDoClaude(isAdmin);
  const linkAnonimo = linkDaJanelaAnonima(
    volta.data?.app,
    typeof window === "undefined" ? "" : window.location.origin,
  );

  useEffect(rememberAppOrigin, []);

  const lista = tokens.data ?? [];
  const { state, lastUsed } = connectorState(lista);
  // passo 1 feito = acesso vivo, usado ou não: a mesma regra de claude_conectado(),
  // que a faixa da peça e as outras telas leem
  const conectado = state !== "off";

  const copiar = async (texto: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(texto);
      setTimeout(() => setCopiado(null), 2000);
    } catch {
      toast.error("Não foi possível copiar. Selecione o texto e copie manualmente.");
    }
  };

  // o endereço que o próprio servidor anuncia ao Claude (nunca o lovable.cloud do app)
  const { endereco, conferindo } = useEnderecoDoConector();
  // passo 2: o mesmo servidor, de onde saem os links de baixar e de devolver arquivos
  const { dominio, liberada } = useRedeDoClaude();
  const etapa = etapaDoClaude(tokens.isLoading ? null : conectado, liberada);
  const pronto = etapa === "pronto";
  // a conclusão aparece quando os 2 passos ficam prontos ou quando o Claude acaba de
  // trocar o código com a tela aberta (passo 1 feito agora)
  const voltouConectado = useVirouVerdade(volta.data ? volta.data.estado === "conectado" : null);
  const ficouPronto = useVirouVerdade(etapa === "conferindo" ? null : pronto);
  // só com o cartão já no estado novo (acessos relidos): nada de "Conectar ao Claude" ao lado
  const comemorar = (ficouPronto || (voltouConectado && conectado)) && celebrar;
  const naoTerminou = volta.data?.estado === "nao_terminou";
  // o passo 1 terminou com a tela aberta e falta o 2: avisa e diz o próximo
  const passo1Agora = useVirouVerdade(tokens.isLoading ? null : conectado);
  useEffect(() => {
    if (passo1Agora && liberada === false)
      toast.success("Conector ligado", { description: "Próximo: libere o endereço (passo 2)." });
  }, [passo1Agora, liberada]);
  // depois de confirmar, o caminho continua à mão (a entrega recusada manda para cá)
  const [verCaminho, setVerCaminho] = useState(false);

  const conectarNoClaude = async () => {
    if (!endereco) return;
    await copiar(endereco);
    window.open(PLUGINS_DO_CLAUDE, "_blank", "noopener,noreferrer");
  };

  const abrirRecursos = async () => {
    if (!dominio) return;
    await copiar(dominio);
    window.open(RECURSOS_DO_CLAUDE, "_blank", "noopener,noreferrer");
  };

  const confirmarRede = () => {
    if (!dominio) return;
    confirmar.mutate(dominio, {
      onSuccess: () => {
        setVerCaminho(false);
        if (!conectado)
          toast.success("Endereço confirmado", {
            description: "Próximo: conecte o conector (passo 1).",
          });
      },
      onError: (error) =>
        toast.error("Não deu para salvar", { description: humanizeError(error.message) }),
    });
  };

  const estado = tokens.isLoading
    ? "Conferindo…"
    : etapa === "liberar"
      ? "Falta 1 passo: liberar o endereço no Claude"
      : conectado && !pronto
        ? "Conferindo…"
        : pronto && state === "waiting"
          ? STATE_LABEL.on
          : STATE_LABEL[state];

  return (
    <section
      id={compact ? undefined : CONNECTOR_ANCHOR}
      className={cn(
        "scroll-mt-24 space-y-5 rounded-[var(--via-radius-lg)] border border-transparent transition-colors duration-700",
        highlight && "border-[var(--via-navy-20)] bg-[var(--via-navy-03)] p-4",
      )}
      aria-labelledby="conectores-title"
      data-testid="mcp-card"
    >
      <div className="flex flex-wrap items-center gap-4">
        <span className="relative inline-flex size-14 shrink-0 items-center justify-center rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)]">
          <BrandIcon name="claude" label="Claude" className="size-8" />
          {pronto ? (
            <span
              className="absolute -bottom-1 -right-1 size-3.5 rounded-full border-2 border-white bg-[var(--via-navy)]"
              aria-hidden="true"
            />
          ) : null}
        </span>

        <div className="min-w-0 flex-1 basis-[14rem] space-y-0.5">
          <h2
            id="conectores-title"
            // foco por script ("Conectar o seu Claude" do "Conecte o essencial"), fora do Tab
            tabIndex={-1}
            className="text-lg font-medium tracking-[-0.02em] text-[var(--via-text-primary)] focus-visible:outline-none"
          >
            Claude · conector personalizado
          </h2>
          <p className="text-sm text-[var(--via-text-muted)]" data-testid="mcp-state" role="status">
            {estado}
            {lastUsed && pronto ? ` · usado ${quando(lastUsed)}` : ""}
          </p>
        </div>
      </div>

      <p className="max-w-2xl text-sm text-[var(--via-text-body)]">
        Crie e edite qualquer material e vídeo com a sua assinatura do Claude, sem chave de API.
        Aprovar e publicar continuam só por aqui.
      </p>

      {comemorar ? (
        <SuccessBurst
          compacto
          title="Claude conectado"
          detail={
            pronto
              ? "Próximo: copie o código de uma peça ou de um vídeo e peça ao seu Claude."
              : "Próximo: libere o endereço no Claude (passo 2)."
          }
        />
      ) : null}

      <ol className="space-y-4" aria-label="Os 2 passos para conectar o Claude">
        <Passo numero={1} titulo="Conecte o conector no Claude" feito={conectado}>
          {conectado ? (
            <div className="space-y-1">
              <p className="text-sm text-[var(--via-text-muted)]">
                Feito: o conector está na sua conta do Claude.
              </p>
              <p className="text-[13px] text-[var(--via-text-muted)]">
                {isAdmin ? AVISO_REMOVER_NO_CLAUDE : AVISO_REMOVER_NO_CLAUDE_SEM_ADMIN}
              </p>
              <div className="-ml-2 flex flex-wrap gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  aria-expanded={reconectar}
                  aria-controls="mcp-endereco-do-conector"
                  onClick={() => setReconectar((v) => !v)}
                  data-testid="mcp-ver-endereco"
                >
                  {reconectar ? "Esconder o endereço do conector" : "Ver o endereço do conector"}
                </Button>
                {isAdmin ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive"
                    onClick={() => setDesconectando(true)}
                    data-testid="mcp-desconectar"
                  >
                    <Unplug aria-hidden="true" />
                    Desconectar o Claude
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
          {!conectado || reconectar ? (
            <div className="space-y-2" id="mcp-endereco-do-conector">
              <div className="flex flex-wrap gap-2">
                <Button
                  // a ação principal só enquanto conectar é o que falta (uma navy por tela)
                  variant={conectado ? "outline" : "default"}
                  onClick={() => setContaCerta(true)}
                  disabled={!endereco}
                  data-foco-conector
                >
                  <BrandIcon name="claude" className="size-4" />
                  Conectar ao Claude
                  <span className="sr-only">(copia o endereço e abre o Claude em nova aba)</span>
                </Button>
                <ConnectorTutorialButton
                  conectar={() => setContaCerta(true)}
                  podeConectar={!!endereco}
                  conferindo={conferindo}
                  // só enquanto não conectou; null espera a leitura dos acessos (como a chave salva)
                  abrirSozinho={abrirVideoSozinho ? (tokens.isLoading ? null : !conectado) : false}
                />
              </div>
              {naoTerminou ? (
                <div
                  className="space-y-2 rounded-[var(--via-radius-md)] border border-[var(--via-border-soft)] bg-[var(--via-navy-03)] p-3"
                  role="status"
                  data-testid="mcp-nao-terminou"
                >
                  <p className="text-sm text-[var(--via-text-primary)]">{AVISO_NAO_TERMINOU}</p>
                  <AtalhoDaJanelaAnonima />
                  <div className="flex flex-wrap gap-2">
                    <CopiarLinkDaJanelaAnonima link={linkAnonimo} />
                  </div>
                </div>
              ) : null}
              {conferindo ? (
                <Skeleton
                  className="h-10 w-full"
                  role="status"
                  aria-busy="true"
                  aria-label="Conferindo o endereço do conector"
                />
              ) : endereco ? (
                <>
                  <p className="text-sm text-[var(--via-text-body)]">
                    Conectar ao Claude mostra o aviso da conta; Abrir no Claude copia o endereço e
                    abre os Plugins do Claude.
                  </p>
                  <ol className="list-decimal space-y-1 pl-5 text-sm text-[var(--via-text-body)]">
                    {CAMINHO_DO_CONECTOR.map((linha) => (
                      <li key={linha}>{linha}</li>
                    ))}
                  </ol>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 basis-[16rem] break-all rounded-[var(--via-radius-sm)] bg-[var(--via-navy-04)] p-2.5 font-mono text-[13px] text-[var(--via-text-body)]">
                      {endereco}
                    </code>
                    <Button size="sm" variant="outline" onClick={() => void copiar(endereco)}>
                      {copiado === endereco ? <SuccessCheck /> : <Copy aria-hidden="true" />}
                      {copiado === endereco ? "Copiado" : "Copiar endereço"}
                    </Button>
                  </div>
                  <p className="text-[13px] text-[var(--via-text-muted)]">
                    O Claude abre a tela de autorização. Sem colar senha nenhuma.
                  </p>
                </>
              ) : (
                // sem a referência do projeto não há endereço que o Claude aceite: avisa, não oferece um errado
                <p
                  className="text-sm text-[var(--via-text-body)]"
                  role="status"
                  data-testid="mcp-sem-endereco"
                >
                  {CONECTOR_SEM_ENDERECO}
                </p>
              )}
            </div>
          ) : null}
        </Passo>

        {conferindo || dominio ? (
          // sem isso, o Claude abre o pedido mas não baixa nem devolve arquivo
          <Passo
            numero={2}
            titulo="Libere este endereço no Claude"
            feito={liberada === true}
            testid="mcp-acesso-a-rede"
          >
            <div className="space-y-3">
              {dominio ? (
                <div className="flex flex-wrap items-center gap-2">
                  <code className="min-w-0 flex-1 basis-[16rem] break-all rounded-[var(--via-radius-sm)] bg-[var(--via-navy-04)] p-2.5 font-mono text-[13px] text-[var(--via-text-body)]">
                    {dominio}
                  </code>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void copiar(dominio)}
                    aria-label="Copiar o endereço a liberar no Claude"
                  >
                    {copiado === dominio ? <SuccessCheck /> : <Copy aria-hidden="true" />}
                    {copiado === dominio ? "Copiado" : "Copiar"}
                  </Button>
                </div>
              ) : (
                <Skeleton className="h-10 w-full" aria-hidden="true" />
              )}
              {liberada === true && !verCaminho ? (
                <div className="space-y-1">
                  <p className="text-sm text-[var(--via-text-muted)]">
                    Feito: o seu Claude baixa e devolve os arquivos por este endereço.
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-ml-2"
                    onClick={() => setVerCaminho(true)}
                    data-testid="mcp-ver-caminho"
                  >
                    Ver como liberar de novo
                  </Button>
                </div>
              ) : (
                <>
                  <p className="text-sm text-[var(--via-text-body)]">
                    Sem isso, o Claude abre a peça ou o vídeo, mas não consegue baixar nem devolver
                    a versão editada.
                  </p>
                  <ol className="list-decimal space-y-1 pl-5 text-sm text-[var(--via-text-body)]">
                    {CAMINHO_DOS_SITES_PERMITIDOS.map((linha) => (
                      <li key={linha}>{linha}</li>
                    ))}
                  </ol>
                  <p className="text-[13px] text-[var(--via-text-muted)]">{NOTA_CONTA_DE_EQUIPE}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      onClick={() => void abrirRecursos()}
                      disabled={!dominio}
                    >
                      <BrandIcon name="claude" className="size-4" />
                      Abrir os Recursos do Claude
                      <span className="sr-only">
                        (copia o endereço e abre o Claude em nova aba)
                      </span>
                    </Button>
                    <Button
                      // a ação principal da tela só quando o passo 1 já foi feito
                      variant={conectado ? "default" : "outline"}
                      onClick={confirmarRede}
                      disabled={!dominio || confirmar.isPending}
                      aria-busy={confirmar.isPending || undefined}
                      data-testid="mcp-confirmar-rede"
                    >
                      {confirmar.isPending ? <Spinner /> : <Check aria-hidden="true" />}
                      {confirmar.isPending ? "Salvando…" : "Já adicionei o endereço"}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </Passo>
        ) : null}
      </ol>

      <ul className="flex flex-wrap gap-1.5" aria-label="O que o Claude pode fazer">
        {ABILITIES.map((ability) => (
          <li key={ability} className="via-meta-chip">
            {ability}
          </li>
        ))}
      </ul>

      {compact ? null : tokens.isLoading ? (
        <Skeleton className="h-12 w-full" />
      ) : lista.length ? (
        <ul className="divide-y divide-[var(--via-border-soft)]" aria-label="Acessos ativos">
          {lista.map((token) => (
            <li key={token.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="min-w-0 break-words text-sm text-[var(--via-text-primary)]">
                {token.name}
              </span>
              <span className="font-mono text-[13px] text-[var(--via-text-muted)]">
                ····{token.hint}
              </span>
              <span
                className={cn(
                  "text-[13px] text-[var(--via-text-muted)]",
                  !token.last_used_at && "italic",
                )}
              >
                {token.last_used_at
                  ? `usado ${quando(new Date(token.last_used_at))}`
                  : "ainda não usado"}
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="ml-auto text-destructive"
                onClick={() => setRevogando(token)}
                aria-label={`Revogar acesso ${token.name}`}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}

      {compact ? null : <MontarVideosNoComputador />}

      <ContaCertaDialog
        open={contaCerta}
        onOpenChange={setContaCerta}
        onAbrir={conectarNoClaude}
        link={linkAnonimo}
        podeAbrir={!!endereco}
      />

      <ConfirmDialog
        open={desconectando}
        onOpenChange={setDesconectando}
        title="Desconectar o Claude?"
        description={
          <div className="space-y-2">
            <p>
              O Claude conectado a este app para de criar e editar peças e vídeos na hora, para todo
              o time. Os pedidos em espera ficam parados até conectar de novo.
            </p>
            <p>
              O passo 2 continua feito. Para voltar, clique em Conectar ao Claude e siga o passo 1.
            </p>
          </div>
        }
        confirmLabel="Desconectar o Claude"
        busyLabel="Desconectando…"
        onConfirm={async () => {
          try {
            await desconectar.mutateAsync();
            setReconectar(false);
            // o botão que abriu o diálogo saiu da tela: o foco vai ao próximo passo
            requestAnimationFrame(() =>
              document.querySelector<HTMLElement>("[data-foco-conector]")?.focus(),
            );
            toast.success("Claude desconectado", {
              description: "Próximo: para voltar, clique em Conectar ao Claude.",
            });
          } catch (error) {
            toast.error("Não deu para desconectar", {
              description: humanizeError(error instanceof Error ? error.message : String(error)),
            });
          }
        }}
      />

      <ConfirmDialog
        open={revogando !== null}
        onOpenChange={(open) => !open && setRevogando(null)}
        title="Revogar este acesso do Claude?"
        description={
          <div className="space-y-2">
            <p>
              O Claude conectado por “{revogando?.name}” para de funcionar na hora: pedidos em
              espera no Criar e em Vídeos ficam parados até você conectar de novo.
            </p>
            <p>
              Não dá para desfazer. Para voltar, clique em Conectar ao Claude e autorize outra vez.
            </p>
          </div>
        }
        confirmLabel="Revogar acesso"
        busyLabel="Revogando…"
        onConfirm={async () => {
          if (!revogando) return;
          try {
            await revogar.mutateAsync(revogando.id);
            toast.success("Acesso revogado");
          } catch (error) {
            toast.error("Não foi possível revogar", {
              description: humanizeError(error instanceof Error ? error.message : String(error)),
            });
          }
        }}
      />
    </section>
  );
}

/** Um passo da conexão: número (ou check quando feito), título e o que fazer. */
function Passo({
  numero,
  titulo,
  feito,
  testid,
  children,
}: {
  numero: number;
  titulo: string;
  feito: boolean;
  testid?: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3 border-t border-[var(--via-border-soft)] pt-4" data-testid={testid}>
      <span
        className={cn(
          "mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-[13px] font-medium",
          feito
            ? "border-[var(--via-navy)] bg-[var(--via-navy)] text-white"
            : "border-[var(--via-border-strong)] text-[var(--via-text-primary)]",
        )}
        aria-hidden="true"
      >
        {feito ? <Check className="size-3.5" /> : numero}
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-medium text-[var(--via-text-primary)]">
          <span className="sr-only">{`Passo ${numero}${feito ? ", feito" : ""}: `}</span>
          {titulo}
        </p>
        {children}
      </div>
    </li>
  );
}
