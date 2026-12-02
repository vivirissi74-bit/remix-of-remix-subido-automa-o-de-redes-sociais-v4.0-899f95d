import { Check, Copy, Film, FileText, Undo2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { McpConnectorCard, useVirouVerdade } from "@/components/mcp-connector";
import { PrimeiroUsoDialog } from "@/components/primeiro-uso-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ConnectedCelebration, FeedbackLabel, SuccessBurst } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useConexaoDoClaude, useRedeDoClaude } from "@/hooks/use-conexao-do-claude";
import { useNow } from "@/hooks/use-context-stuck";
import { useFlash } from "@/hooks/use-feedback";
import { invalidateConnectionQueries } from "@/hooks/use-connection-refresh";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useMcpTokens } from "@/hooks/use-mcp-tokens";
import { useUsarVersao, useVideoEditarPeca } from "@/hooks/use-editar-peca-claude";
import { humanizeError } from "@/lib/humanize-error";
import { quandoDaVersao } from "@/lib/linha-da-tela";
import { etapaDoClaude } from "@/lib/conexao-do-claude";
import { connectorState } from "@/lib/mcp-connector-state";
import { mostrarConectarDeNovo, oQuePedir, travaDoClaude } from "@/lib/editar-peca-claude";
import { pecaCode } from "@/lib/peca-code";
import { ROTEIRO_EDITAR_PECA } from "@/lib/primeiro-uso-roteiros";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { tituloDaVersao, versoesDaPeca, type VersaoDaPeca } from "@/lib/versoes-da-peca";

// ---------------------------------------------------------------------------
// Editar a peça com o Claude da pessoa (22/11/2026, decisão do Samuel; desenho
// aprovado em docs/prototipos/editar-peca-claude.html, v3.2).
// - No topo da peça, ao lado de Ajustar / Aprovar: com o Claude conectado, o
//   código P-3F9A (copiar) e a frase do que pedir. Sem o Claude, só o botão
//   "Conectar o Claude", que abre ali mesmo o cartão do conector (o mesmo do
//   onboarding) com o vídeo de conectar abrindo sozinho, como no modal da chave.
// - Primeira conexão feita por aqui: aparece uma vez o vídeo de como pedir a
//   edição (player dos vídeos de primeiro uso). Depois, ele fica só no assistente.
// - Versões da peça: como as do vídeo. A Original nunca muda; a em uso é a que
//   aparece, exporta, aprova e publica; usar outra não custa nada.
// ---------------------------------------------------------------------------

/** O código da peça, visível, com um toque para copiar. */
export function PecaCodeChip({ pieceId, onCopiar }: { pieceId: string; onCopiar?: () => void }) {
  const code = pecaCode(pieceId);
  const [copiado, marcarCopiado] = useFlash(2000);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(code);
      marcarCopiado();
      onCopiar?.();
    } catch {
      toast.error(`Não deu para copiar. O código é ${code}.`);
    }
  };
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-7 gap-1.5 px-2 font-mono text-[13px]"
      aria-label={`Copiar o código da peça, ${code}`}
      title="Copiar o código da peça"
      data-testid="peca-code"
      onClick={() => void copiar()}
    >
      <FeedbackLabel done={copiado} doneLabel="Copiado">
        {code}
        <Copy aria-hidden="true" className="!size-3.5" />
      </FeedbackLabel>
    </Button>
  );
}

/** A faixa do topo da peça. */
export function EditarComClaude({
  pieceId,
  canal,
  status,
  agendada,
  publicando = false,
  editando,
  onCopiar,
  adapted,
}: {
  pieceId: string;
  canal: string;
  status: string;
  agendada: boolean;
  /** o envio está saindo agora (publicar agora): o selo diz "Publicando" */
  publicando?: boolean;
  /** o Claude abriu a peça e ainda não entregou (claude_editando) */
  editando: boolean;
  /** a pessoa copiou o código: a página salva as artes de agora para o Claude ver */
  onCopiar?: () => void;
  /** a peça viva: as versões do Claude e o pedido ao Claude dizem se o conector está em uso */
  adapted?: Record<string, unknown>;
}) {
  // os 2 passos: o conector e o endereço liberado no Claude
  const { etapa } = useConexaoDoClaude();
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  // o último uso do conector (mcp_tokens.last_used_at, só admin lê): sinal de que ele caiu
  const acessos = useMcpTokens({ enabled: isAdmin && etapa === "pronto" });
  const estadoDosAcessos = acessos.isSuccess ? connectorState(acessos.data ?? []) : null;
  const ultimoUso =
    !estadoDosAcessos || estadoDosAcessos.state === "off"
      ? undefined
      : (estadoDosAcessos.lastUsed?.toISOString() ?? null);
  const { lista: versoes } = versoesDaPeca(adapted ?? {});
  const ultimaVersaoDoClaude =
    versoes
      .filter((v) => v.tipo === "claude" && v.em)
      .map((v) => v.em)
      .sort()
      .at(-1) ?? null;
  const pedidoAoClaude = (adapted?.pedido_claude ?? null) as {
    pedido_em?: unknown;
    claim?: unknown;
    erro?: unknown;
  } | null;
  const pedido =
    pedidoAoClaude && typeof pedidoAoClaude === "object" && !pedidoAoClaude.erro
      ? {
          em: typeof pedidoAoClaude.pedido_em === "string" ? pedidoAoClaude.pedido_em : null,
          pego: Boolean(pedidoAoClaude.claim),
        }
      : null;
  // com pedido esperando, o relógio anda: os 10 min sem resposta valem sem recarregar
  const agora = useNow(Boolean(isAdmin && pedido && !pedido.pego), 60_000);
  const conectarDeNovo = mostrarConectarDeNovo({
    ultimoUso,
    editando,
    ultimaVersaoDoClaude,
    pedido,
    agora,
  });
  const [conectar, setConectar] = useState(false);
  // "Conectar de novo" com o Claude já conectado: o modal abre com o endereço à mostra
  const [deNovo, setDeNovo] = useState(false);
  const [video, setVideo] = useState(false);
  const { jaViu, marcarVisto } = useVideoEditarPeca();
  const queryClient = useQueryClient();
  const code = pecaCode(pieceId);

  if (etapa === "conferindo" || adminLoading) {
    return <Skeleton className="h-8 w-80 max-w-full" aria-busy="true" />;
  }

  const trava = travaDoClaude(status, agendada, publicando);
  const classe =
    "flex flex-wrap items-center justify-end gap-x-2 gap-y-1.5 text-sm text-[var(--via-text-muted)]";

  return (
    <>
      {etapa !== "pronto" ? (
        isAdmin ? (
          <div className={classe}>
            {etapa === "liberar" ? (
              <span className="min-w-0" role="status">
                Falta 1 passo para editar com o Claude.
              </span>
            ) : null}
            <Button
              variant="outline"
              onClick={() => setConectar(true)}
              data-testid="conectar-claude-peca"
            >
              <BrandIcon name="claude" className="size-4" />
              {etapa === "liberar" ? "Liberar o endereço no Claude" : "Conectar o Claude"}
            </Button>
          </div>
        ) : (
          <p className={classe} data-testid="editar-com-claude">
            <BrandIcon name="claude" className="size-4 shrink-0" />
            {etapa === "liberar"
              ? "Para editar com o Claude, falta um administrador liberar o endereço no Claude."
              : "Para editar com o Claude, peça a um administrador para conectar o Claude."}
          </p>
        )
      ) : (
        <div
          className={classe}
          data-testid="editar-com-claude"
          role="group"
          aria-label="Editar com o seu Claude"
        >
          {editando && isAdmin && !trava ? (
            <span className="inline-flex items-center gap-2" role="status">
              <Spinner />
              <span className="font-medium text-[var(--via-text-primary)]">
                O seu Claude está editando esta peça.
              </span>
            </span>
          ) : (
            <>
              <BrandIcon name="claude" className="size-4 shrink-0" />
              <span className="min-w-0">
                {!isAdmin ? (
                  "Quem pede ao Claude é um administrador. Passe a ele o código:"
                ) : trava ? (
                  `${trava}: o Claude não muda esta peça.`
                ) : (
                  <>
                    Peça ao seu Claude:{" "}
                    <span className="font-medium text-[var(--via-text-primary)]">
                      edite a peça {code}
                    </span>{" "}
                    e {oQuePedir(canal)}.
                  </>
                )}
              </span>
            </>
          )}
          <PecaCodeChip pieceId={pieceId} onCopiar={onCopiar} />
          {isAdmin && conectarDeNovo ? (
            // o claude.ai não avisa o app quando a pessoa remove o conector: o botão
            // aparece só com sinal de que ele caiu (mostrarConectarDeNovo); com o
            // conector em uso, some (relato do Samuel, 24/11/2026)
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDeNovo(true);
                setConectar(true);
              }}
              data-testid="conectar-de-novo-peca"
            >
              O Claude não respondeu? Conectar de novo
            </Button>
          ) : null}
        </div>
      )}

      <ConectarClaudeDialog
        open={conectar}
        onOpenChange={(aberto) => {
          setConectar(aberto);
          if (!aberto) setDeNovo(false);
        }}
        enderecoAberto={deNovo}
        onConectou={() => {
          setConectar(false);
          setDeNovo(false);
          // a faixa lê "conectado?": relê já, sem esperar a volta à aba
          invalidateConnectionQueries(queryClient);
          // primeira conexão completa por este caminho: o vídeo de como pedir, uma vez só
          void jaViu().then((viu) => {
            if (!viu) setVideo(true);
          });
        }}
      />
      {video ? (
        <PrimeiroUsoDialog
          roteiro={ROTEIRO_EDITAR_PECA}
          onFechar={(como) => {
            setVideo(false);
            void marcarVisto(como);
          }}
          onProximo={() => undefined}
        />
      ) : null}
    </>
  );
}

/**
 * "Conectar o Claude" ali mesmo: o cartão do conector que já existe (os 2 passos:
 * conector e endereço liberado), com o vídeo de conectar abrindo sozinho por cima
 * (igual ao modal da chave). Quando os 2 passos terminam com o modal aberto, mostra
 * a comemoração; o Continuar fecha e, na primeira vez, abre o vídeo de como pedir.
 */
export function ConectarClaudeDialog({
  open,
  onOpenChange,
  onConectou,
  enderecoAberto = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConectou: () => void;
  /** já conectado: abre com o endereço do conector à mostra, para conectar de novo */
  enderecoAberto?: boolean;
}) {
  // concluiu com o modal aberto: fechar pelo X faz o mesmo que o Continuar
  const concluiu = useRef(false);
  // a comemoração já tem o Continuar: o rodapé de reconectar sai da frente
  const [comemorando, setComemorando] = useState(false);
  const marcarConcluiu = useCallback((v: boolean) => {
    concluiu.current = v;
    setComemorando(v);
  }, []);
  return (
    <Dialog
      open={open}
      onOpenChange={(aberto) => {
        if (!aberto && concluiu.current) {
          concluiu.current = false;
          onConectou();
          return;
        }
        onOpenChange(aberto);
      }}
    >
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {enderecoAberto ? "Conectar o Claude de novo" : "Conectar o Claude"}
          </DialogTitle>
          <DialogDescription>
            {enderecoAberto
              ? "Removeu o conector no Claude? Adicione de novo com o endereço abaixo. O endereço liberado continua valendo."
              : "Dois passos, uma vez só: conecte o conector e libere o endereço no Claude. Depois, peça ao seu Claude para editar as suas peças. Usa a sua assinatura do Claude, sem chave de API."}
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <ConectorNoModal
            onConectou={onConectou}
            onConcluiu={marcarConcluiu}
            enderecoAberto={enderecoAberto}
          />
        ) : null}
        {open && enderecoAberto && !comemorando ? (
          // reconectar não muda o estado (já estava conectado): o próximo passo fica dito
          <div className="space-y-2 border-t border-[var(--via-border-soft)] pt-4">
            <p className="text-sm text-[var(--via-text-body)]">
              Próximo: depois de autorizar no Claude, volte e peça ao seu Claude para editar a peça
              pelo código dela.
            </p>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Pronto
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function ConectorNoModal({
  onConectou,
  onConcluiu,
  enderecoAberto,
}: {
  onConectou: () => void;
  /** avisa o modal: fechar pelo X também segue para o vídeo de como pedir */
  onConcluiu: (concluiu: boolean) => void;
  enderecoAberto: boolean;
}) {
  // a mesma leitura do cartão (acompanha a cada 30 s e na volta à aba)
  const tokens = useMcpTokens({ acompanhar: true });
  const { state } = connectorState(tokens.data ?? []);
  // a mesma regra do cartão e de claude_conectado(): acesso vivo, usado ou não
  const conectado = state !== "off";
  const { liberada } = useRedeDoClaude();
  const etapa = etapaDoClaude(tokens.isLoading ? null : conectado, liberada);
  // só os 2 passos concluídos com o modal aberto contam (quem já tinha tudo não vê o vídeo)
  const concluiu = useVirouVerdade(etapa === "conferindo" ? null : etapa === "pronto");
  useEffect(() => onConcluiu(concluiu), [concluiu, onConcluiu]);
  if (concluiu) {
    return (
      <div className="space-y-4" data-testid="claude-conectado">
        <ConnectedCelebration name="Claude" />
        <p className="text-center text-sm text-[var(--via-text-body)]">
          Próximo: copie o código da peça e peça ao seu Claude para editar.
        </p>
        <div className="flex justify-center">
          <Button onClick={onConectou} data-testid="claude-conectado-continuar">
            Continuar
          </Button>
        </div>
      </div>
    );
  }
  return (
    <McpConnectorCard compact abrirVideoSozinho celebrar={false} enderecoAberto={enderecoAberto} />
  );
}

// ── Versões da peça ─────────────────────────────────────────────────────────

const iconeDaVersao = (v: VersaoDaPeca) =>
  v.tipo === "claude" ? (
    v.movimento ? (
      <Film className="size-4" aria-hidden="true" />
    ) : (
      <BrandIcon name="claude" />
    )
  ) : (
    <FileText className="size-4" aria-hidden="true" />
  );

export function VersoesDaPeca({
  pieceId,
  adapted,
  vendo,
  onVer,
  podeUsar,
  travado,
  verTravado = null,
}: {
  pieceId: string;
  adapted: Record<string, unknown>;
  /** a versão na prévia (null = a em uso) */
  vendo: string | null;
  onVer: (id: string | null) => void;
  /** quem pode trocar a versão em uso (peça aprovada: só admin) */
  podeUsar: boolean;
  /** por que não dá para trocar agora; null = pode */
  travado: string | null;
  /**
   * por que não dá nem para VER outra versão agora (ajuste à mão sem salvar: ver
   * outra versão remonta a prévia e o ajuste se perderia); null = pode
   */
  verTravado?: string | null;
}) {
  const { lista, emUso } = versoesDaPeca(adapted);
  const usar = useUsarVersao(pieceId);
  const [usando, setUsando] = useState<string | null>(null);
  // o Desfazer do toast é clicado depois: ele lê a trava de agora, não a do clique de antes
  const travadoAgora = useRef(travado);
  travadoAgora.current = travado;
  // a versão que o Claude entregou com a peça aberta: efeito de conclusão e o próximo passo
  const ultimaDoClaude = [...lista].reverse().find((v) => v.tipo === "claude")?.id ?? null;
  const vista = useRef<string | null | undefined>(undefined);
  const [chegou, setChegou] = useState<string | null>(null);
  useEffect(() => {
    if (vista.current === undefined) {
      vista.current = ultimaDoClaude;
      return;
    }
    if (ultimaDoClaude && ultimaDoClaude !== vista.current) {
      vista.current = ultimaDoClaude;
      setChegou(ultimaDoClaude);
    }
  }, [ultimaDoClaude]);
  if (lista.length < 2) return null;
  const numero = (id: string | null) => lista.findIndex((v) => v.id === id) + 1;
  const naTela = lista.find((v) => v.id === (vendo ?? emUso)) ?? lista[lista.length - 1];
  const outra = vendo && vendo !== emUso ? naTela : null;
  const atual = lista.find((v) => v.id === emUso) ?? null;
  const anterior = atual ? (lista[lista.indexOf(atual) - 1] ?? null) : null;

  const trocar = (alvo: VersaoDaPeca, comDesfazer: boolean, doToast = false) => {
    const antes = emUso;
    setUsando(alvo.id);
    // o Desfazer do toast não tem botão na tela: o andamento vai num toast que vira o resultado
    // prazo próprio: se a pessoa sair da peça no meio, o toast não fica girando
    const andamento = doToast
      ? toast.loading(`Voltando à versão ${numero(alvo.id)}…`, { duration: 15_000 })
      : undefined;
    usar.mutate(alvo.id, {
      onSuccess: () => {
        onVer(null);
        toast.success(`Versão ${numero(alvo.id)} em uso`, {
          ...(andamento !== undefined ? { id: andamento } : {}),
          description: "A outra versão continua na lista.",
          ...(comDesfazer && antes
            ? {
                action: {
                  label: "Desfazer",
                  onClick: () => {
                    if (travadoAgora.current) {
                      toast.error("Não deu para desfazer agora", {
                        description: travadoAgora.current,
                      });
                      return;
                    }
                    const volta = lista.find((v) => v.id === antes);
                    if (volta) trocar(volta, false, true);
                  },
                },
              }
            : {}),
        });
      },
      onError: (err) =>
        toast.error("Não deu para trocar a versão", {
          ...(andamento !== undefined ? { id: andamento } : {}),
          description: humanizeError(err.message),
        }),
      onSettled: () => setUsando(null),
    });
  };

  return (
    <section
      className="rounded-[20px] border border-[var(--via-border-soft)] bg-white px-5 py-4"
      aria-labelledby="versoes-da-peca"
      data-testid="versoes-da-peca"
    >
      <h2 id="versoes-da-peca" className="text-base font-medium text-[var(--via-text-primary)]">
        Versões da peça
      </h2>
      {verTravado ? (
        <p
          className="mt-0.5 text-sm text-[var(--via-text-body)]"
          role="status"
          data-testid="versoes-travadas"
        >
          {verTravado}
        </p>
      ) : (
        <p className="mt-0.5 text-sm text-[var(--via-text-muted)]">
          Toque numa versão para ver. A versão em uso é a que você exporta, aprova e publica.
        </p>
      )}

      {chegou && lista.some((v) => v.id === chegou) ? (
        <div className="mt-3" data-testid="versao-chegou">
          <SuccessBurst
            compacto
            title={`O seu Claude entregou a versão ${numero(chegou)}`}
            detail={
              chegou === emUso
                ? "Ela já está em uso. Próximo: confira a peça e aprove."
                : "Toque nela para ver e use se gostar."
            }
          />
        </div>
      ) : null}

      {outra ? (
        <div
          className="mt-3 rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-navy-06)] px-4 py-3"
          data-testid="versao-vendo"
        >
          <p className="text-sm text-[var(--via-text-body)]" role="status">
            Você está vendo a versão {numero(outra.id)}. A versão em uso continua a {numero(emUso)}.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {podeUsar ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(travado) || usando !== null}
                aria-busy={usando === outra.id || undefined}
                onClick={() => trocar(outra, true)}
                data-testid="usar-versao"
              >
                {usando === outra.id ? <Spinner /> : <Check aria-hidden="true" />}
                {usando === outra.id ? "Pondo em uso…" : `Usar a versão ${numero(outra.id)}`}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={usando !== null}
              onClick={() => onVer(null)}
            >
              Voltar à versão em uso
            </Button>
          </div>
          <p className="mt-2 text-sm text-[var(--via-text-muted)]">
            {travado ??
              (podeUsar
                ? "Usar não gera nada de novo e não custa nada. A outra versão fica na lista."
                : "Esta peça está aprovada: só um administrador troca a versão em uso.")}
          </p>
        </div>
      ) : null}

      <ul className="mt-3 flex flex-col gap-1.5" aria-busy={usando !== null}>
        {[...lista].reverse().map((v) => {
          const quando = quandoDaVersao(v.em);
          const naTelaAgora = v.id === naTela.id;
          const emUsoAgora = v.id === emUso;
          return (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => onVer(emUsoAgora ? null : v.id)}
                // trocando a versão em uso: a lista espera a troca terminar; com ajuste à mão
                // sem salvar, ver outra versão o apagaria (o motivo aparece acima da lista)
                disabled={usando !== null || Boolean(verTravado)}
                aria-pressed={naTelaAgora}
                className={cn(
                  "flex w-full items-start gap-3 rounded-[14px] border px-3 py-2.5 text-left transition-colors hover:bg-[var(--via-navy-06)] disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-transparent",
                  emUsoAgora
                    ? "border-[var(--via-navy)] bg-[var(--via-navy-06)]"
                    : naTelaAgora
                      ? "border-[var(--via-border-strong)]"
                      : "border-[var(--via-border-soft)]",
                )}
                data-testid="versao-item"
              >
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full border border-[var(--via-border-soft)] bg-white">
                  {iconeDaVersao(v)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-[var(--via-text-primary)]">
                    Versão {numero(v.id)} · {tituloDaVersao(v)}
                    {emUsoAgora ? (
                      <span className="rounded-full border border-[var(--via-navy)] px-2 text-[11px] font-medium tracking-[0.08em] uppercase">
                        Em uso
                      </span>
                    ) : naTelaAgora ? (
                      <span className="rounded-full border border-[var(--via-border-soft)] px-2 text-[11px] font-medium tracking-[0.08em] text-[var(--via-text-muted)] uppercase">
                        Vendo
                      </span>
                    ) : null}
                  </span>
                  {v.o_que ? (
                    <span className="block text-sm text-[var(--via-text-muted)]">{v.o_que}</span>
                  ) : null}
                  {quando ? (
                    <span className="block text-sm text-[var(--via-text-muted)]">{quando}</span>
                  ) : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>

      {!outra && atual && atual.tipo !== "original" && anterior && podeUsar ? (
        <div className="mt-3 space-y-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={Boolean(travado) || usando !== null}
            aria-busy={usando === anterior.id || undefined}
            onClick={() => trocar(anterior, false)}
            data-testid="desfazer-edicao"
          >
            {usando === anterior.id ? <Spinner /> : <Undo2 aria-hidden="true" />}
            {usando === anterior.id ? "Voltando…" : "Desfazer esta edição"}
          </Button>
          <p className="text-sm text-[var(--via-text-muted)]">
            {travado ?? `Volta à versão ${numero(anterior.id)}. Esta edição fica na lista.`}
          </p>
        </div>
      ) : null}
    </section>
  );
}
