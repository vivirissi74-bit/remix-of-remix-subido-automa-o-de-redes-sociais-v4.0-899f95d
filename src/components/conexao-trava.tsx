import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Copy, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState, type FocusEvent } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { FeedbackLabel } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { useCofreAberto, useConexao, useConexoes } from "@/hooks/use-conexao";
import { invalidateConnectionQueries } from "@/hooks/use-connection-refresh";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  decidirTrava,
  decidirUmaDas,
  faltamParaUrl,
  faltas,
  listaDeAlternativas,
  listaDeNomes,
  nomeComArtigo,
  textoDoPedidoAoAdmin,
  textoDoPedidoDeVarias,
  textoDoPedidoUmaDas,
} from "@/lib/conexao";
import { openIntegration } from "@/lib/integration-modal";
import { INTEGRATION_BY_ID, type IntegrationId } from "@/lib/integrations";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Trava de conexão (docs/jornada-conexoes.md §5.1 A): aparece no lugar da ação
// quando falta o provedor, antes de qualquer clique que custe algo. O botão
// principal vira "Conectar o {provedor}" (admin) ou "Copiar pedido ao
// administrador" (usuário comum). Ligado, não desenha nada: a tela mostra a
// ação normal. Não é card dentro de card: só a tinta leve, sem borda.
// ---------------------------------------------------------------------------

export interface ConexaoTravaProps {
  integracao: IntegrationId;
  /** verbo + objeto, no infinitivo: "publicar esta peça" */
  acao: string;
  /** nome do objeto para o pedido ao admin: 'o carrossel "Dia das Mães"' */
  objeto?: string;
  /** uma frase do que a pessoa ganha (opcional; padrão = item.purpose) */
  ganho?: string;
  /** alternativa que NÃO contorna regra (opcional): { label, onClick } em outline */
  alternativa?: { label: string; onClick: () => void };
  /**
   * ação opcional da tela (ex.: as fotos, sem as quais a peça segue só com o
   * texto): o botão principal fica em outline, porque o navy da tela é outro
   * (Aprovar, Publicar). Uma ação navy por tela.
   */
  secundaria?: boolean;
  /**
   * anuncia a troca de estado (aria-live). false quando a trava está dentro de um
   * contêiner que já anuncia (ConexaoTravas): um anúncio só, não um por trava
   */
  anunciar?: boolean;
  className?: string;
  testId?: string;
}

/** Quanto tempo o "Pedido copiado" fica no botão. */
const COPIADO_MS = 2500;

/**
 * Copiar o pedido pronto ao administrador: "Pedido copiado" no botão por um
 * instante; se a área de transferência recusar, o texto aparece na faixa para
 * copiar à mão (`pedidoVisivel`) e um toast diz isso.
 */
function useCopiarPedido(pedido: string): {
  copiado: boolean;
  pedidoVisivel: boolean;
  copiar: () => Promise<void>;
} {
  const [copiado, setCopiado] = useState(false);
  const [pedidoVisivel, setPedidoVisivel] = useState(false);
  const copiadoTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (copiadoTimer.current !== null) window.clearTimeout(copiadoTimer.current);
    },
    [],
  );
  const copiar = async () => {
    try {
      if (!navigator.clipboard) throw new Error("sem área de transferência");
      await navigator.clipboard.writeText(pedido);
      setPedidoVisivel(false);
      setCopiado(true);
      if (copiadoTimer.current !== null) window.clearTimeout(copiadoTimer.current);
      copiadoTimer.current = window.setTimeout(() => setCopiado(false), COPIADO_MS);
    } catch {
      setPedidoVisivel(true);
      toast.error("Não deu para copiar o pedido", {
        description: "O texto apareceu abaixo do botão: selecione e copie.",
      });
    }
  };
  return { copiado, pedidoVisivel, copiar };
}

/**
 * A face de quem não é administrador numa trava: só "Copiar pedido ao
 * administrador" (nenhum link para Ajustes, nenhum modal de chave). Se a área de
 * transferência recusar, o texto aparece embaixo para copiar à mão.
 */
export function CopiarPedidoAoAdmin({
  pedido,
  secundaria = false,
}: {
  pedido: string;
  secundaria?: boolean;
}) {
  const { copiado, pedidoVisivel, copiar } = useCopiarPedido(pedido);
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant={secundaria ? "outline" : "default"}
        onClick={() => void copiar()}
      >
        <FeedbackLabel done={copiado} doneLabel="Pedido copiado">
          <Copy aria-hidden="true" />
          Copiar pedido ao administrador
        </FeedbackLabel>
      </Button>
      {pedidoVisivel ? (
        <p className="select-all text-sm text-[var(--via-text-body)]">{pedido}</p>
      ) : null}
    </div>
  );
}

/**
 * Cofre aberto (instância antes do preparo): "Conferir de novo" não resolve.
 * Admin vai a Ajustes › Instância; os demais pedem a um administrador.
 */
function CofreAbertoAviso({ isAdmin }: { isAdmin: boolean }) {
  return (
    <p className="text-sm text-[var(--via-text-body)]">
      {isAdmin ? (
        <>
          Esta instância ainda está terminando a preparação. Abra{" "}
          <Link
            to="/config"
            search={{ aba: "instancia" }}
            className="font-medium text-[var(--via-text-primary)] underline underline-offset-4"
          >
            Ajustes › Instância
          </Link>{" "}
          e volte aqui.
        </>
      ) : (
        "Esta instância ainda está terminando a preparação. Peça a um administrador para abrir Ajustes."
      )}
    </p>
  );
}

export function ConexaoTrava({
  integracao,
  acao,
  objeto,
  ganho,
  alternativa,
  secundaria = false,
  anunciar = true,
  className,
  testId,
}: ConexaoTravaProps) {
  const estado = useConexao(integracao);
  // cofre aberto (instância antes do preparo): "Conferir de novo" não resolve
  const cofreAberto = useCofreAberto();
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const queryClient = useQueryClient();
  const item = INTEGRATION_BY_ID[integracao];
  const nome = nomeComArtigo(item);
  const pedido = textoDoPedidoAoAdmin({ integracao: item, acao, objeto });
  // a área de transferência recusou: o pedido aparece na faixa para copiar à mão
  const { copiado, pedidoVisivel, copiar: copiarPedido } = useCopiarPedido(pedido);

  const blocoRef = useRef<HTMLDivElement>(null);
  const principalRef = useRef<HTMLButtonElement>(null);
  // o foco estava dentro da faixa (ex.: clicou em "Conferir de novo")? Só então
  // ele volta ao botão principal quando o carregamento termina; ao montar, nunca.
  const tinhaFoco = useRef(false);
  const carregando = estado === "conferindo" || (estado !== "on" && adminLoading);

  useEffect(() => {
    if (carregando || !tinhaFoco.current) return;
    const ativo = document.activeElement;
    // a pessoa já pôs o foco em outro lugar da tela: não rouba
    if (ativo && ativo !== document.body && !blocoRef.current?.contains(ativo)) return;
    principalRef.current?.focus();
  }, [carregando, estado]);

  if (estado === "on") return null;

  const aoFocar = () => {
    tinhaFoco.current = true;
  };
  const aoDesfocar = (event: FocusEvent<HTMLDivElement>) => {
    const destino = event.relatedTarget;
    // foco foi para outro elemento fora da faixa; sem destino (o botão sumiu no
    // carregamento) continua valendo, para devolver o foco ao terminar
    if (destino instanceof Node && !event.currentTarget.contains(destino)) {
      tinhaFoco.current = false;
    }
  };

  return (
    <div
      ref={blocoRef}
      className={cn(
        !carregando && "rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)] p-4",
        className,
      )}
      aria-busy={carregando || undefined}
      // persiste entre os ramos: a troca de estado é anunciada sem roubar o foco
      aria-live={anunciar ? "polite" : undefined}
      data-testid={testId}
      onFocus={aoFocar}
      onBlur={aoDesfocar}
    >
      {carregando ? (
        <div className="space-y-3">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-9 w-48 rounded-full" />
          <span className="sr-only">Conferindo as conexões…</span>
        </div>
      ) : estado === "sem_verificacao" && cofreAberto ? (
        <CofreAbertoAviso isAdmin={isAdmin} />
      ) : estado === "sem_verificacao" ? (
        <div className="space-y-3">
          <p className="text-sm text-[var(--via-text-body)]">
            Não deu para conferir a conexão com {nome}.
          </p>
          <Button
            ref={principalRef}
            type="button"
            variant="outline"
            onClick={() => invalidateConnectionQueries(queryClient)}
          >
            Conferir de novo
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
          <BrandIcon name={item.brand} className="mt-0.5 size-5" />
          <div className="space-y-1">
            <p className="text-sm font-medium text-[var(--via-text-primary)]">
              {isAdmin ? `Para ${acao}, conecte ${nome}` : `Para ${acao}, falta conectar ${nome}`}
            </p>
            <p className="text-sm text-[var(--via-text-body)]">
              {isAdmin
                ? (ganho ?? item.purpose)
                : "Só um administrador conecta. Copie o pedido e envie a ele; quando ele conectar, volte a esta tela para continuar."}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {isAdmin ? (
                <Button
                  ref={principalRef}
                  type="button"
                  variant={secundaria ? "outline" : "default"}
                  onClick={() => openIntegration(integracao)}
                >
                  Conectar {nome}
                </Button>
              ) : (
                <Button
                  ref={principalRef}
                  type="button"
                  variant={secundaria ? "outline" : "default"}
                  onClick={() => void copiarPedido()}
                >
                  <FeedbackLabel done={copiado} doneLabel="Pedido copiado">
                    <Copy aria-hidden="true" />
                    Copiar pedido ao administrador
                  </FeedbackLabel>
                </Button>
              )}
              {alternativa ? (
                <Button type="button" variant="outline" onClick={alternativa.onClick}>
                  {alternativa.label}
                </Button>
              ) : null}
            </div>
            {!isAdmin && pedidoVisivel ? (
              <p className="select-all pt-2 text-sm text-[var(--via-text-body)]">{pedido}</p>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * As conexões ainda estão sendo lidas: o lugar da ação espera (nem libera, nem
 * trava), no tamanho de um botão.
 */
export function ConferindoConexoes({ className }: { className?: string }) {
  return (
    <div className={className} aria-busy="true" data-testid="conferindo-conexoes">
      <Skeleton className="h-9 w-40 rounded-full" />
      <span role="status" className="sr-only">
        Conferindo as conexões…
      </span>
    </div>
  );
}

export interface ConexaoTravasProps {
  /** o que a ação precisa ligado, na ordem do fluxo: a primeira que falta é a navy */
  ids: readonly IntegrationId[];
  /** verbo + objeto, no infinitivo: "gerar este vídeo" */
  acao: string;
  /** a ação de uma integração, quando é outra ("gerar a narração deste vídeo") */
  acoes?: Partial<Record<IntegrationId, string>>;
  objeto?: string;
  /** todas em outline: o navy da tela é outro */
  secundaria?: boolean;
  /** false quando o contêiner de fora já anuncia (com o bloco da montagem junto) */
  anunciar?: boolean;
  /**
   * o conector do Claude também falta (crítico, mas não é IntegrationId). Sozinho,
   * quem chama desenha o bloco dele (modo "conector"); com mais uma crítica, ele
   * entra na faixa de Ajustes e quem chama NÃO desenha o bloco
   */
  claudeFalta?: boolean;
  /** onde a faixa de várias leva, no lugar de Ajustes (onboarding: o passo Conexões) */
  abrirAjustes?: ConexoesNoAjustesProps["abrir"];
  className?: string;
  testId?: string;
}

/**
 * Ação que depende de várias conexões (vídeo: cenas, narração). Lendo: o
 * skeleton no lugar da ação. Leitura falhando: uma trava "Conferir de novo" só
 * (uma releitura confere todas). Faltando, pela regra de decidirTrava: UMA
 * crítica, a trava dela (modal ali mesmo); DUAS ou mais (o Claude conta), uma
 * faixa que leva a Ajustes › Integrações; as não críticas, uma trava cada, em
 * outline depois da faixa. Tudo ligado: não desenha nada.
 */
export function ConexaoTravas({
  ids,
  acao,
  acoes,
  objeto,
  secundaria = false,
  anunciar = true,
  claudeFalta = false,
  abrirAjustes,
  className,
  testId,
}: ConexaoTravasProps) {
  const { estadoDe } = useConexoes({ precisaHiggsfield: ids.includes("higgsfield") });
  const { faltam, conferindo, semVerificacao } = faltas(ids, estadoDe);
  if (conferindo) return <ConferindoConexoes className={className} />;
  const semVerificar = semVerificacao
    ? ids.find((id) => estadoDe(id) === "sem_verificacao")
    : undefined;
  const decisao = decidirTrava({ faltam, claudeFalta });
  const faixa = decisao.modo === "ajustes";
  // na faixa (e no "conector", cujo bloco quem chama desenha), só as não críticas
  // ganham trava própria; nos outros modos, cada uma que falta
  const travas = faixa || decisao.modo === "conector" ? decisao.outras : faltam;
  if (!semVerificar && !faixa && travas.length === 0) return null;
  // "Conferir de novo" (outline) vem primeiro; depois, a primeira ação é a navy
  const jaHaPrimeira = secundaria || Boolean(semVerificar);
  return (
    // um anúncio só para o grupo: as travas filhas não anunciam cada uma
    <div
      className={cn("space-y-2", className)}
      aria-live={anunciar ? "polite" : undefined}
      data-testid={testId}
    >
      {semVerificar ? (
        <ConexaoTrava
          integracao={semVerificar}
          acao={acoes?.[semVerificar] ?? acao}
          objeto={objeto}
          anunciar={false}
          testId={testId ? `${testId}-${semVerificar}` : undefined}
        />
      ) : null}
      {faixa ? (
        <ConexoesNoAjustes
          acao={acao}
          criticas={decisao.criticas}
          comClaude={claudeFalta}
          abrir={abrirAjustes}
          secundaria={jaHaPrimeira}
          anunciar={false}
          testId={testId ? `${testId}-ajustes` : undefined}
        />
      ) : null}
      {travas.map((id, index) => (
        <ConexaoTrava
          key={id}
          integracao={id}
          acao={acoes?.[id] ?? acao}
          objeto={objeto}
          secundaria={jaHaPrimeira || faixa || index > 0}
          anunciar={false}
          testId={testId ? `${testId}-${id}` : undefined}
        />
      ))}
    </div>
  );
}

export interface ConexaoUmaDasProps {
  /** as opções, na ordem de preferência: a primeira é o botão navy */
  ids: readonly IntegrationId[];
  /** verbo + objeto, no infinitivo: "criar uma voz" */
  acao: string;
  /** uma frase do que a pessoa ganha (opcional) */
  ganho?: string;
  /** todos os botões em outline: o navy da tela é outro */
  secundaria?: boolean;
  /** false dentro de um contêiner que já anuncia */
  anunciar?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Ação que sai com UMA de várias conexões (voz: a ElevenLabs ou a HeyGen). Não é
 * "faltam 2": alguma ligada, não desenha nada. Todas desligadas: uma faixa com
 * um botão "Conectar …" por opção (admin; a primeira navy) ou um "Copiar pedido
 * ao administrador" só (quem não é admin). Lendo: skeleton. Alguma leitura
 * falhando e nenhuma ligada: "Conferir de novo".
 */
export function ConexaoUmaDas({
  ids,
  acao,
  ganho,
  secundaria = false,
  anunciar = true,
  className,
  testId,
}: ConexaoUmaDasProps) {
  const { estadoDe } = useConexoes({ precisaHiggsfield: ids.includes("higgsfield") });
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const queryClient = useQueryClient();
  // cofre aberto (instância antes do preparo): "Conferir de novo" não resolve
  const cofreAberto = useCofreAberto();
  const decisao = decidirUmaDas(ids.map((id) => estadoDe(id)));
  if (decisao === "liberado") return null;
  const carregando = decisao === "conferindo" || adminLoading;
  const lista = listaDeAlternativas(ids);
  const pedido = textoDoPedidoUmaDas({ acao, ids });

  return (
    <div
      className={cn(
        !carregando && "rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)] p-4",
        className,
      )}
      aria-busy={carregando || undefined}
      aria-live={anunciar ? "polite" : undefined}
      data-testid={testId}
    >
      {carregando ? (
        <div className="space-y-3">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-9 w-48 rounded-full" />
          <span className="sr-only">Conferindo as conexões…</span>
        </div>
      ) : decisao === "sem_verificacao" && cofreAberto ? (
        <CofreAbertoAviso isAdmin={isAdmin} />
      ) : decisao === "sem_verificacao" ? (
        <div className="space-y-3">
          <p className="text-sm text-[var(--via-text-body)]">
            Não deu para conferir a conexão com {lista}.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => invalidateConnectionQueries(queryClient)}
          >
            Conferir de novo
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
          <div className="mt-0.5 flex flex-col items-center gap-1.5" aria-hidden="true">
            {ids.map((id) => (
              <BrandIcon key={id} name={INTEGRATION_BY_ID[id].brand} className="size-5" />
            ))}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-[var(--via-text-primary)]">
              {isAdmin ? `Para ${acao}, conecte ${lista}` : `Para ${acao}, falta conectar ${lista}`}
            </p>
            <p className="text-sm text-[var(--via-text-body)]">
              {isAdmin
                ? (ganho ??
                  `Basta conectar ${ids.length === 2 ? "uma das duas" : "uma delas"}. A conta é sua, e o uso é cobrado nela.`)
                : "Só um administrador conecta. Copie o pedido e envie a ele; quando ele conectar, volte a esta tela para continuar."}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {isAdmin ? (
                ids.map((id, index) => (
                  <Button
                    key={id}
                    type="button"
                    variant={secundaria || index > 0 ? "outline" : "default"}
                    onClick={() => openIntegration(id)}
                  >
                    Conectar {nomeComArtigo(INTEGRATION_BY_ID[id])}
                  </Button>
                ))
              ) : (
                <CopiarPedidoAoAdmin pedido={pedido} secundaria={secundaria} />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export interface ConexoesNoAjustesProps {
  /** verbo + objeto, no infinitivo: "gerar este vídeo" */
  acao: string;
  /** as críticas que faltam, na ordem do fluxo */
  criticas: readonly IntegrationId[];
  /** o conector do Claude também falta */
  comClaude: boolean;
  /**
   * no lugar do link para Ajustes (onboarding, onde a guarda não deixa sair: o
   * passo Conexões é o equivalente); `descricao` troca o texto de apoio
   */
  abrir?: { label: string; onClick: () => void; descricao?: string };
  /** o navy da tela é outro (ou "Conferir de novo" vem antes) */
  secundaria?: boolean;
  /** como na ConexaoTrava: false dentro de um contêiner que já anuncia */
  anunciar?: boolean;
  className?: string;
  testId?: string;
}

/**
 * Faltam duas ou mais conexões críticas (regra do Samuel, 20/11): uma faixa só,
 * que leva a Ajustes › Integrações (aba nova, para nada se perder aqui; a volta
 * para esta aba relê as conexões). Lá, "Conecte o essencial" lista o que falta e
 * explica como conectar. Mesma tinta da ConexaoTrava, sem borda; quem não é
 * administrador copia um pedido pronto com a lista.
 */
export function ConexoesNoAjustes({
  acao,
  criticas,
  comClaude,
  abrir,
  secundaria = false,
  anunciar = true,
  className,
  testId,
}: ConexoesNoAjustesProps) {
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const total = criticas.length + (comClaude ? 1 : 0);
  // para quem não é admin, o Claude que falta é o do administrador; o pedido copiado,
  // que vai para o administrador, continua dizendo "o seu Claude"
  const lista = listaDeNomes(
    criticas,
    comClaude,
    isAdmin ? "o seu Claude" : "o Claude do administrador",
  );
  const pedido = textoDoPedidoDeVarias({ acao, criticas, comClaude });
  const variante = secundaria ? "outline" : "default";

  return (
    <div
      className={cn(
        !adminLoading && "rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)] p-4",
        className,
      )}
      aria-busy={adminLoading || undefined}
      aria-live={anunciar ? "polite" : undefined}
      data-testid={testId}
    >
      {adminLoading ? (
        <div className="space-y-3">
          <Skeleton className="h-5 w-3/4" />
          <Skeleton className="h-9 w-48 rounded-full" />
          <span className="sr-only">Conferindo as conexões…</span>
        </div>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
          {/* o logo de cada serviço citado, na coluna da esquerda (o nome já está na frase) */}
          <div className="mt-0.5 flex flex-col items-center gap-1.5" aria-hidden="true">
            {criticas.map((id) => (
              <BrandIcon key={id} name={INTEGRATION_BY_ID[id].brand} className="size-5" />
            ))}
            {comClaude ? <BrandIcon name="claude" className="size-5" /> : null}
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-[var(--via-text-primary)]">
              Para {acao}, faltam {total} conexões: {lista}.
            </p>
            <p className="text-sm text-[var(--via-text-body)]">
              {!isAdmin
                ? "Só um administrador conecta. Copie o pedido e envie a ele; quando ele conectar, volte a esta tela para continuar."
                : abrir
                  ? (abrir.descricao ??
                    "Lá, cada serviço mostra como conectar. Depois, volte a esta tela para continuar.")
                  : "Em Ajustes › Integrações, você vê o que falta e como conectar cada serviço. Ao voltar para esta tela, as conexões são conferidas sozinhas."}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {/* quem não é admin não abre Ajustes nem o modal: só copia o pedido */}
              {!isAdmin ? (
                <CopiarPedidoAoAdmin pedido={pedido} secundaria={secundaria} />
              ) : abrir ? (
                <Button type="button" variant={variante} onClick={abrir.onClick}>
                  {abrir.label}
                </Button>
              ) : (
                <Button asChild variant={variante}>
                  {/* a lista vai junto: em Ajustes, o quadro mostra só o que esta tela pediu */}
                  <Link
                    to="/config"
                    search={{ aba: "integracoes", faltam: faltamParaUrl(criticas, comClaude) }}
                    target="_blank"
                    rel="noopener"
                  >
                    Abrir Ajustes › Integrações
                    <ExternalLink aria-hidden="true" />
                    <span className="sr-only"> (abre em outra aba)</span>
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Não deu para conferir o conector do Claude (ou o status do Higgsfield, que diz
 * se há o login que monta): a mesma face "sem verificação" da ConexaoTrava, com
 * "Conferir de novo" relendo as duas consultas. Nunca vira "faltando" por engano.
 */
export function ClaudeSemVerificacao({
  className,
  testId,
}: {
  className?: string;
  testId?: string;
}) {
  const queryClient = useQueryClient();
  const conferir = () => {
    void queryClient.invalidateQueries({ queryKey: ["claude-conectado"] });
    void queryClient.invalidateQueries({ queryKey: ["higgsfield"] });
  };
  return (
    <div
      className={cn(
        "space-y-3 rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)] p-4",
        className,
      )}
      data-testid={testId}
    >
      <p className="text-sm text-[var(--via-text-body)]">
        Não deu para conferir a conexão com o seu Claude.
      </p>
      <Button type="button" variant="outline" onClick={conferir}>
        Conferir de novo
      </Button>
    </div>
  );
}
