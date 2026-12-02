import { Link } from "@tanstack/react-router";
import { CalendarClock, ExternalLink, RefreshCw, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { modelShortLabel, prettyModel } from "@/components/ai-role-grid";
import { AiCostLine } from "@/components/biblioteca/ai-cost-line";
import { BrandIcon } from "@/components/brand-icon";
import { DestinosDoEnvio, EscolhaDoDestino } from "@/components/destino-instagram";
import { AccountTile } from "@/components/publish-block";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FeedbackLabel, SuccessBurst } from "@/components/ui/feedback";
import { DateTimeInput } from "@/components/ui/date-time-input";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import {
  usePublishDirectorVideo,
  useRetryDirectorInstagram,
  useSyncDirectorPublish,
  type DirectorJob,
} from "@/hooks/use-director-jobs";
import { AI_DRIVERS, useAppSetting, type AiDriver } from "@/hooks/use-app-settings";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  PromptAssistError,
  useSugerirLegenda,
  type LegendaSugerida,
} from "@/hooks/use-prompt-assist";
import { useZernioAccounts, type ZernioAccount } from "@/hooks/use-zernio";
import { LEGENDA_INSTRUCAO_MAX } from "@/lib/caption-edit";
import { humanizeError } from "@/lib/humanize-error";
import { openIntegration } from "@/lib/integration-modal";
import type { IntegrationId } from "@/lib/integrations";
import {
  COMO_SAI,
  LIMITE_DA_LEGENDA,
  comoSaiNoInstagram,
  destinoDoVideo,
  NOME_DA_REDE,
  REDES_DO_VIDEO,
  conclusaoDoEnvio,
  contaDoEnvio,
  contagemDasHashtags,
  contasDaRede,
  dataEHora,
  estadoDaRede,
  fraseDoAgendamentoLiberado,
  fraseDoGancho,
  horaDoAgendamento,
  horaSugerida,
  linhaDoGancho,
  motivoParaNaoPublicar,
  nomeDaConta,
  oQueFazerAoAbrir,
  paraCampoDeHora,
  pendenciasNoTexto,
  precisaConferir,
  publicaReel,
  redeLivre,
  tituloDaConfirmacao,
  versaoParaPublicar,
  type EstadoDaEdicao,
  type EstadoDaRede,
  type FormatosPorConta,
  type RedeDoVideo,
  type VersaoDaTela,
} from "@/lib/publicar-video";
import { toast } from "@/lib/toast";
import { fraseDoDestino, resumoDoQueSaiu, type DestinoInstagram } from "@/lib/destino-instagram";

// ---------------------------------------------------------------------------
// "Publicar" e "Agendar" do vídeo de cenas, ao lado do Baixar. Reaproveita a
// publicação do vídeo pronto (zernio-proxy publish-director, usePublishDirectorVideo):
// Instagram (como Reel), TikTok e LinkedIn, só nas contas conectadas no Zernio. Vai
// a versão que está na tela. Só admin publica; os demais veem o motivo. O estado de
// cada rede (director_jobs.artifacts.<rede>) chega pelo Realtime, e o efeito de
// conclusão com o próximo passo aparece em PublicacoesDoVideo, sob o cabeçalho.
// ---------------------------------------------------------------------------

type Modo = "agora" | "agendar";

export interface Concluido {
  modo: Modo;
  rede: RedeDoVideo;
  quando: string | null;
  /** Instagram: Reel, Story ou os dois */
  destino?: DestinoInstagram;
}

/**
 * A legenda do Instagram guardada na página, por vídeo (fechar e reabrir o modal não pede de
 * novo; recarregar a página, sim): o texto do campo, a última sugestão e o último erro.
 */
interface LegendaGuardada {
  texto: string;
  /** o texto que a tela pôs no campo (a sugestão ou, sem ela, as falas): diferente = editado */
  inicial: string;
  /** assinaturaDoVideo quando a legenda foi pedida: se mudou, a legenda pode ter ficado velha */
  assinatura: string;
  sugestao: LegendaSugerida | null;
  erro: string | null;
  /** a falha foi por falta de IA conectada (412 not_connected): a integração a conectar */
  connect: IntegrationId | null;
}

export function BotoesDePublicar({
  job,
  edicao,
  versao,
  arquivoEmDia,
  legenda,
  assinatura,
  onConcluido,
}: {
  job: DirectorJob;
  edicao: EstadoDaEdicao;
  versao: VersaoDaTela;
  arquivoEmDia: boolean;
  /** a legenda que já vem escrita (as falas das cenas): a reserva quando não há sugestão */
  legenda: string;
  /** assinaturaDoVideo das cenas no vídeo: marca a legenda sugerida que ficou velha */
  assinatura: string;
  onConcluido: (c: Concluido) => void;
}) {
  const { isAdmin, isLoading: carregandoPapel } = useIsAdmin();
  const motivo = motivoParaNaoPublicar({ isAdmin, status: job.status, arquivoEmDia });
  const contasQuery = useZernioAccounts(isAdmin);
  const contas = contasQuery.data ?? [];
  // F10: todas as contas da rede, as marcadas para Reel primeiro no Instagram
  const formatosQuery = useAppSetting<FormatosPorConta>("zernio_account_formats");
  const formatos = formatosQuery.data;
  const qual = versaoParaPublicar(edicao, versao);
  const publicar = usePublishDirectorVideo();

  const [pedido, setPedido] = useState<{ modo: Modo; rede: RedeDoVideo } | null>(null);
  const [contaId, setContaId] = useState<string | null>(null);
  // Instagram (30/11/2026): Reel, Story ou os dois; o padrão é o Reel
  const [destino, setDestino] = useState<DestinoInstagram>("principal");
  const [texto, setTexto] = useState("");
  const [hora, setHora] = useState("");
  // legenda sugerida (só Instagram): guardada por `${job.id}:instagram`
  const sugerir = useSugerirLegenda();
  const [legendas, setLegendas] = useState<Record<string, LegendaGuardada>>({});
  const chaveDoInstagram = `${job.id}:instagram`;
  // o pedido que a tela espera; "Escrever eu mesmo" solta a espera, e a resposta que chegar
  // depois é descartada (ultimoPedido mudou)
  const [esperando, setEsperando] = useState<{ n: number; jobId: string } | null>(null);
  const ultimoPedido = useRef(0);
  const sugerindo = esperando?.jobId === job.id;

  if (carregandoPapel) return null;

  const bloqueio = motivo ?? ("bloqueio" in qual ? qual.bloqueio : null);
  const algumaConta = REDES_DO_VIDEO.some((r) => contasDaRede(contas, r).length > 0);

  if (isAdmin && !contasQuery.isLoading && !algumaConta) {
    // nenhuma rede conectada (ou o Zernio sem chave): o caminho é conectar, dentro do produto
    return (
      <Button asChild variant="outline" size="sm" data-testid="linha-publicar-conectar">
        <Link to="/config" search={{ aba: "integracoes" }}>
          <Send aria-hidden="true" />
          Conectar uma rede para publicar
        </Link>
      </Button>
    );
  }

  /** Pede a legenda ao servidor e guarda a resposta (ou o erro) na chave do vídeo. */
  const pedirLegenda = (
    vars: { instrucao?: string; legenda_atual?: string },
    onFeito?: () => void,
  ) => {
    const chave = chaveDoInstagram;
    // o vídeo de agora: se mudar depois, a legenda guardada fica marcada como velha
    const doVideo = assinatura;
    const falas = legenda;
    const n = ++ultimoPedido.current;
    const vale = () => ultimoPedido.current === n;
    setEsperando({ n, jobId: job.id });
    sugerir.mutate(
      { job_id: job.id, rede: "instagram", ...vars },
      {
        onSuccess: (r) => {
          if (!vale()) return;
          setLegendas((m) => ({
            ...m,
            [chave]: {
              texto: r.legenda,
              inicial: r.legenda,
              assinatura: doVideo,
              sugestao: r,
              erro: null,
              connect: null,
            },
          }));
          onFeito?.();
        },
        // falhou: o campo fica com o que tinha (na primeira vez, as falas)
        onError: (err) => {
          if (!vale()) return;
          setLegendas((m) => ({
            ...m,
            [chave]: {
              texto: m[chave]?.texto ?? falas,
              inicial: m[chave]?.inicial ?? falas,
              assinatura: m[chave]?.assinatura ?? doVideo,
              sugestao: m[chave]?.sugestao ?? null,
              erro: err instanceof Error ? err.message : String(err),
              connect: err instanceof PromptAssistError ? err.connect : null,
            },
          }));
        },
        onSettled: () => {
          if (vale()) setEsperando(null);
        },
      },
    );
  };

  /**
   * "Escrever eu mesmo" / "Manter a legenda atual": solta o campo e descarta a resposta. O erro
   * de antes sai junto: a pessoa escolheu seguir sem a IA.
   */
  const soltarEspera = () => {
    ultimoPedido.current += 1;
    setEsperando(null);
    setLegendas((m) => {
      const atual = m[chaveDoInstagram];
      return {
        ...m,
        [chaveDoInstagram]: atual
          ? { ...atual, erro: null, connect: null }
          : {
              texto: legenda,
              inicial: legenda,
              assinatura,
              sugestao: null,
              erro: null,
              connect: null,
            },
      };
    });
  };

  const abrir = (modo: Modo, rede: RedeDoVideo) => {
    const daRede = contasDaRede(contas, rede, formatos);
    setContaId(daRede.length === 1 ? daRede[0].accountId : null);
    // TikTok e LinkedIn como antes: as falas, ou o que a pessoa já escreveu nelas
    if (rede !== "instagram") setTexto((t) => t || legenda);
    // Instagram: a legenda sugerida, uma vez por vídeo; de novo se o vídeo mudou e o campo
    // não foi editado, ou se faltava conectar a IA (oQueFazerAoAbrir)
    else if (!sugerindo && oQueFazerAoAbrir(legendas[chaveDoInstagram], assinatura) === "pedir") {
      pedirLegenda({});
    }
    setHora(horaSugerida(Date.now()));
    setDestino("principal");
    setPedido({ modo, rede });
  };

  const noInstagram = pedido?.rede === "instagram";
  // só Story: sai sem legenda, o campo não aparece
  const comLegenda = !(noInstagram && destino === "story");
  const guardada = legendas[chaveDoInstagram];
  // o campo do Instagram lê a legenda guardada; as outras redes, o texto de sempre
  const valor = noInstagram ? (guardada?.texto ?? legenda) : texto;
  const mudarValor = (v: string) => {
    if (!noInstagram) return setTexto(v);
    setLegendas((m) => ({
      ...m,
      [chaveDoInstagram]: {
        inicial: m[chaveDoInstagram]?.inicial ?? legenda,
        assinatura: m[chaveDoInstagram]?.assinatura ?? assinatura,
        sugestao: m[chaveDoInstagram]?.sugestao ?? null,
        erro: m[chaveDoInstagram]?.erro ?? null,
        connect: m[chaveDoInstagram]?.connect ?? null,
        texto: v,
      },
    }));
  };
  /**
   * "Reescrever" / "Tentar de novo": pedido vazio = do zero. O campo vai como está (o servidor
   * separa as hashtags do fim) quando a pessoa já tem uma legenda.
   */
  const reescrever = (instrucao: string, onFeito: () => void) => {
    const pedidoLimpo = instrucao.trim();
    const temLegenda = Boolean(guardada?.sugestao) || valor.trim() !== legenda.trim();
    pedirLegenda(
      {
        ...(pedidoLimpo ? { instrucao: pedidoLimpo } : {}),
        ...(temLegenda && valor.trim() ? { legenda_atual: valor } : {}),
      },
      onFeito,
    );
  };
  /** Sem IA de Texto conectada: abre a integração (como o "Melhorar prompt"); ao voltar, pede de novo. */
  const conectarIa = () => {
    const integracao = guardada?.connect;
    setPedido(null);
    if (integracao) openIntegration(integracao);
  };

  const daRede = pedido ? contasDaRede(contas, pedido.rede, formatos) : [];
  const conta = daRede.find((c) => c.accountId === contaId) ?? null;
  const horario = pedido?.modo === "agendar" ? horaDoAgendamento(hora, Date.now()) : null;
  const horarioErro = horario && "erro" in horario ? horario.erro : null;
  // com a legenda chegando, o campo vai mudar: espera
  const podeConfirmar =
    Boolean(conta) &&
    !horarioErro &&
    "version" in qual &&
    !(noInstagram && comLegenda && sugerindo);

  const enviar = async () => {
    if (!pedido || !conta || !("version" in qual)) return;
    const nome = NOME_DA_REDE[pedido.rede];
    const quando = horario && "iso" in horario ? horario.iso : null;
    try {
      await publicar.mutateAsync({
        jobId: job.id,
        platform: pedido.rede,
        caption: valor,
        version: qual.version,
        accountId: conta.accountId,
        scheduledFor: quando,
        ...(pedido.rede === "instagram" ? { instagramDestino: destino } : {}),
      });
      onConcluido({
        modo: pedido.modo,
        rede: pedido.rede,
        quando,
        ...(pedido.rede === "instagram" ? { destino } : {}),
      });
    } catch (err) {
      toast.error(
        pedido.modo === "agendar"
          ? `Não foi possível agendar no ${nome}`
          : `Não foi possível publicar no ${nome}`,
        {
          description: `${humanizeError(err instanceof Error ? err.message : String(err))} Próximo: confira a conta em Ajustes › Integrações e tente de novo.`,
        },
      );
    }
  };

  const menu = (modo: Modo) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={Boolean(bloqueio) || contasQuery.isLoading}
          aria-describedby={bloqueio ? "linha-publicar-motivo" : undefined}
          data-testid={modo === "agora" ? "linha-publicar" : "linha-agendar"}
          data-via-event="publicar_ou_agendar_video"
        >
          {contasQuery.isLoading ? (
            <Spinner />
          ) : modo === "agora" ? (
            <Send aria-hidden="true" />
          ) : (
            <CalendarClock aria-hidden="true" />
          )}
          {modo === "agora" ? "Publicar" : "Agendar"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel className="text-sm font-normal text-[var(--via-text-muted)]">
          {modo === "agora" ? "Publicar agora em" : "Agendar em"}
        </DropdownMenuLabel>
        {REDES_DO_VIDEO.map((rede) => (
          <ItemDaRede
            key={rede}
            rede={rede}
            contas={contasDaRede(contas, rede, formatos)}
            estado={estadoDaRede(job.artifacts, rede, job.updated_at, Date.now())}
            onEscolher={() => abrir(modo, rede)}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <>
      {menu("agora")}
      {menu("agendar")}
      {bloqueio ? (
        <span
          id="linha-publicar-motivo"
          className="basis-full text-right text-sm text-[var(--via-text-muted)]"
          data-testid="linha-publicar-motivo"
        >
          {bloqueio}
        </span>
      ) : null}
      {pedido ? (
        <ConfirmDialog
          open
          onOpenChange={(aberto) => {
            if (!aberto) setPedido(null);
          }}
          title={tituloDaConfirmacao(pedido.modo, pedido.rede)}
          confirmLabel={
            pedido.modo === "agora"
              ? `Publicar no ${NOME_DA_REDE[pedido.rede]}`
              : `Agendar no ${NOME_DA_REDE[pedido.rede]}`
          }
          busyLabel={pedido.modo === "agora" ? "Publicando…" : "Agendando…"}
          confirmDisabled={!podeConfirmar}
          onConfirm={enviar}
          description={
            <div className="space-y-4 text-left" data-testid="linha-publicar-dialogo">
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-[var(--via-text-primary)]">
                  {daRede.length > 1 ? "Escolha a conta" : "Conta"}
                </p>
                <ul
                  className={`grid gap-2${daRede.length > 5 ? " max-h-[22rem] overflow-y-auto p-0.5" : ""}`}
                  aria-label="Conta de destino"
                >
                  {daRede.map((c) => (
                    <li key={c.accountId}>
                      <AccountTile
                        conta={c}
                        selected={contaId === c.accountId}
                        onSelect={daRede.length > 1 ? () => setContaId(c.accountId) : null}
                        foraDoPadrao={
                          pedido.rede === "instagram" &&
                          formatos !== undefined &&
                          !publicaReel(c, formatos)
                        }
                      />
                    </li>
                  ))}
                </ul>
              </div>
              {pedido.modo === "agendar" ? (
                <div className="space-y-1.5">
                  <Label htmlFor="linha-agendar-hora">Dia e hora</Label>
                  <DateTimeInput
                    id="linha-agendar-hora"
                    value={hora}
                    min={paraCampoDeHora(Date.now() + 10 * 60_000)}
                    onChange={(e) => setHora(e.target.value)}
                    aria-invalid={Boolean(horarioErro)}
                    aria-describedby="linha-agendar-hora-ajuda"
                  />
                  <p
                    id="linha-agendar-hora-ajuda"
                    className="text-sm text-[var(--via-text-muted)]"
                    role={horarioErro ? "alert" : undefined}
                  >
                    {horarioErro ??
                      `Sai em ${dataEHora(horario && "iso" in horario ? horario.iso : null)}, no horário deste computador.`}
                  </p>
                </div>
              ) : null}
              {noInstagram ? (
                <EscolhaDoDestino
                  valor={destino}
                  onChange={setDestino}
                  tipo="video"
                  quadros={1}
                  id="linha-destino-instagram"
                />
              ) : null}
              {!comLegenda ? null : noInstagram ? (
                <LegendaDoInstagram
                  valor={valor}
                  onChange={mudarValor}
                  guardada={guardada}
                  sugerindo={sugerindo}
                  videoMudou={Boolean(guardada) && guardada.assinatura !== assinatura}
                  onReescrever={reescrever}
                  onSoltar={soltarEspera}
                  onConectar={conectarIa}
                />
              ) : (
                <div className="space-y-1.5">
                  <Label htmlFor="linha-publicar-legenda">Legenda</Label>
                  <Textarea
                    id="linha-publicar-legenda"
                    value={texto}
                    maxLength={LIMITE_DA_LEGENDA}
                    rows={5}
                    onChange={(e) => setTexto(e.target.value)}
                  />
                </div>
              )}
              <div className="space-y-1 text-sm">
                <p className="font-medium text-[var(--via-text-primary)]">
                  {"version" in qual ? qual.frase : null}
                </p>
                <p>
                  {pedido.modo === "agora"
                    ? `Sai na hora, pelo Zernio, em ${nomeDaConta(conta)}.`
                    : `O Zernio publica sozinho na hora marcada, em ${nomeDaConta(conta)}.`}{" "}
                  {noInstagram ? comoSaiNoInstagram(destino) : COMO_SAI[pedido.rede]}
                </p>
                <p>
                  {pedido.modo === "agora"
                    ? `Não dá para desfazer por aqui: depois, só apagando direto no ${NOME_DA_REDE[pedido.rede]}.`
                    : "Depois de agendado, o horário muda ou cancela no Zernio; esta página confere o estado de lá ao abrir."}
                </p>
              </div>
            </div>
          }
        />
      ) : null}
    </>
  );
}

/** "Gemini 3.8 Flash": o nome do modelo como a tela de Ajustes mostra. */
function nomeDoModelo(s: LegendaSugerida): string {
  return (AI_DRIVERS as readonly string[]).includes(s.provider)
    ? modelShortLabel({ driver: s.provider as AiDriver, model: s.model }, "generator")
    : prettyModel(s.model);
}

/**
 * O bloco Legenda do modal no Instagram (20/11/2026; docs/legenda-sugerida-publicar.md): a
 * legenda que a IA de Texto sugeriu, a conferência da primeira linha e das hashtags, os
 * números para conferir e um campo só para pedir outra versão.
 */
function LegendaDoInstagram({
  valor,
  onChange,
  guardada,
  sugerindo,
  videoMudou,
  onReescrever,
  onSoltar,
  onConectar,
}: {
  valor: string;
  onChange: (v: string) => void;
  guardada: LegendaGuardada | undefined;
  sugerindo: boolean;
  /** as falas mudaram depois que esta legenda foi pedida */
  videoMudou: boolean;
  onReescrever: (instrucao: string, onFeito: () => void) => void;
  /** "Escrever eu mesmo" / "Manter a legenda atual": solta o campo e descarta a resposta */
  onSoltar: () => void;
  /** sem IA de Texto conectada: abre a integração */
  onConectar: () => void;
}) {
  const [instrucao, setInstrucao] = useState("");
  const sugestao = guardada?.sugestao ?? null;
  const primeira = sugerindo && !sugestao;
  const erro = sugerindo ? null : (guardada?.erro ?? null);
  const semIa = Boolean(erro && guardada?.connect);
  // sem IA e sem sugestão: o botão de conectar fica no lugar do "Tentar de novo"; com sugestão
  // (falhou a reescrita), fica ao lado e o "Reescrever" continua valendo
  const soConectar = semIa && !sugestao;
  const fraseDoErro = erro ? humanizeError(erro) : "";
  // a mensagem já traz o próximo passo: não repete
  const jaTemProximo = /Próximo:/.test(fraseDoErro) || /Tente de novo\.\s*$/i.test(fraseDoErro);
  // as linhas valem para o texto de agora: recalculam enquanto a pessoa edita
  const comTexto = Boolean(valor.trim());
  const gancho = linhaDoGancho(valor);
  const hashtagsDaSugestao = sugestao && contagemDasHashtags(valor) === sugestao.hashtags.length;
  const pendentes = sugestao ? pendenciasNoTexto(sugestao.pendencias, valor) : [];
  const pedir = () => onReescrever(instrucao, () => setInstrucao(""));

  return (
    <div className="space-y-2" aria-busy={sugerindo || undefined}>
      <Label htmlFor="linha-publicar-legenda">Legenda</Label>
      {primeira ? (
        <div className="space-y-2">
          <div className="space-y-1.5" aria-hidden="true">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-11/12" />
            <Skeleton className="h-3.5 w-2/3" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <p
              role="status"
              className="min-w-0 flex-1 text-[13px] text-[var(--via-text-muted)]"
              data-testid="linha-publicar-legenda-status"
            >
              Sugerindo a legenda a partir das falas do vídeo… costuma levar menos de um minuto.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={onSoltar}>
              Escrever eu mesmo
            </Button>
          </div>
        </div>
      ) : null}
      <Textarea
        id="linha-publicar-legenda"
        value={valor}
        maxLength={LIMITE_DA_LEGENDA}
        rows={6}
        disabled={sugerindo}
        aria-busy={sugerindo || undefined}
        aria-describedby={comTexto && !primeira ? "linha-publicar-legenda-gancho" : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {sugerindo && sugestao ? (
        <div className="flex flex-wrap items-center gap-2">
          <p
            role="status"
            className="min-w-0 flex-1 text-[13px] text-[var(--via-text-muted)]"
            data-testid="linha-publicar-legenda-status"
          >
            Reescrevendo a legenda…
          </p>
          <Button type="button" variant="outline" size="sm" onClick={onSoltar}>
            Manter a legenda atual
          </Button>
        </div>
      ) : sugestao && !erro ? (
        <p
          className="text-[13px] text-[var(--via-text-primary)]"
          data-testid="linha-publicar-legenda-status"
        >
          <FeedbackLabel done doneLabel={`Sugerida pela IA · ${nomeDoModelo(sugestao)}`}>
            {null}
          </FeedbackLabel>
        </p>
      ) : null}
      {erro ? (
        <p
          role="alert"
          className="text-[13px] text-[var(--via-coral-dark)]"
          data-testid="linha-publicar-legenda-status"
        >
          {semIa
            ? "Conecte a IA de Texto em Ajustes › IA para sugerir a legenda, ou escreva a legenda aqui."
            : `${sugestao ? "Não deu para reescrever a legenda: " : "Não deu para sugerir a legenda: "}${fraseDoErro}${jaTemProximo ? "" : " Próximo: escreva a legenda ou tente de novo."}`}
        </p>
      ) : null}
      {videoMudou && !sugerindo ? (
        <p role="status" className="text-[13px] text-[var(--via-text-primary)]">
          O vídeo mudou depois desta legenda. Reescreva ou confira o texto antes de publicar.
        </p>
      ) : null}
      {comTexto && !primeira ? (
        <div className="space-y-0.5 text-[13px] text-[var(--via-text-muted)]">
          <p id="linha-publicar-legenda-gancho" data-testid="linha-publicar-legenda-gancho">
            {fraseDoGancho(gancho)}
          </p>
          {hashtagsDaSugestao ? <p>{sugestao.motivo_hashtags}</p> : null}
        </div>
      ) : null}
      {pendentes.length ? (
        <p role="status" className="text-[13px] text-[var(--via-text-primary)]">
          Confira: a legenda cita {pendentes.join(", ")} que não{" "}
          {pendentes.length > 1 ? "estão" : "está"} no vídeo.
        </p>
      ) : null}
      <div className="space-y-1.5 pt-1">
        <Label htmlFor="linha-publicar-legenda-pedido">O que mudar nesta legenda</Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id="linha-publicar-legenda-pedido"
            className="min-w-0 flex-1"
            value={instrucao}
            maxLength={LEGENDA_INSTRUCAO_MAX}
            disabled={sugerindo || soConectar}
            placeholder="Ex.: mais curta, termina chamando para o direct"
            onChange={(e) => setInstrucao(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !sugerindo && !soConectar) {
                e.preventDefault();
                pedir();
              }
            }}
          />
          {soConectar ? null : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sugerindo}
              onClick={pedir}
              data-testid="linha-publicar-legenda-reescrever"
            >
              {sugerindo ? <Spinner /> : null}
              {sugerindo
                ? sugestao
                  ? "Reescrevendo…"
                  : "Sugerindo…"
                : erro && !semIa
                  ? "Tentar de novo"
                  : "Reescrever"}
            </Button>
          )}
          {semIa ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onConectar}
              data-testid="linha-publicar-legenda-conectar"
            >
              Conectar a IA de Texto
            </Button>
          ) : null}
        </div>
        <AiCostLine role="generator" />
      </div>
    </div>
  );
}

/** Uma rede no menu: a conta, ou o caminho para conectar, ou o que já aconteceu nela. */
function ItemDaRede({
  rede,
  contas,
  estado,
  onEscolher,
}: {
  rede: RedeDoVideo;
  contas: ZernioAccount[];
  estado: EstadoDaRede;
  onEscolher: () => void;
}) {
  const nome = NOME_DA_REDE[rede];
  const corpo = (detalhe: string) => (
    <>
      <BrandIcon name={rede} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-[var(--via-text-primary)]">{nome}</span>
        <span className="block truncate text-[13px] text-[var(--via-text-muted)]">{detalhe}</span>
      </span>
    </>
  );
  if (!contas.length) {
    return (
      <DropdownMenuItem asChild>
        <Link
          to="/config"
          search={{ aba: "integracoes" }}
          data-testid={`linha-publicar-conectar-${rede}`}
        >
          {corpo(`Sem conta conectada: conectar em Ajustes › Integrações`)}
        </Link>
      </DropdownMenuItem>
    );
  }
  if (!redeLivre(estado)) {
    const detalhe =
      estado.tipo === "publicado"
        ? "Já publicado"
        : estado.tipo === "em_parte"
          ? "Publicado em parte"
          : estado.tipo === "agendado"
            ? `Agendado${estado.quando ? ` para ${dataEHora(estado.quando)}` : ""}`
            : "Publicando agora";
    return <DropdownMenuItem disabled>{corpo(detalhe)}</DropdownMenuItem>;
  }
  return (
    <DropdownMenuItem onSelect={onEscolher} data-testid={`linha-publicar-${rede}`}>
      {corpo(contas.length === 1 ? nomeDaConta(contas[0]) : `${contas.length} contas conectadas`)}
    </DropdownMenuItem>
  );
}

/**
 * Sob o cabeçalho: o efeito de conclusão do envio que acabou de sair e o estado de
 * cada rede (publicado com o link, agendado com a data, saindo, cancelado ou hora
 * passada sem confirmação, recusado com o motivo e o próximo passo). Ao abrir, confere
 * no Zernio as redes que ainda esperam (agendado ou saindo) e grava o estado de agora:
 * o "Agendado" nunca trava a rede. Nada a mostrar: null.
 */
export function PublicacoesDoVideo({
  job,
  concluido,
}: {
  job: DirectorJob;
  concluido: Concluido | null;
}) {
  const sync = useSyncDirectorPublish();
  const tentarDeNovo = useRetryDirectorInstagram();
  const { isAdmin } = useIsAdmin();
  const agora = Date.now();
  const linhas = REDES_DO_VIDEO.map((rede) => ({
    rede,
    estado: estadoDaRede(job.artifacts, rede, job.updated_at, agora),
  })).filter((l) => l.estado.tipo !== "livre");
  // o estado diz a conta (F10): "Publicado no Instagram em @B". Lê as contas só quando
  // há envio publicado ou agendado com conta gravada (a consulta é a mesma do Publicar)
  const comConta = linhas.some(
    (l) =>
      (l.estado.tipo === "publicado" || l.estado.tipo === "agendado") &&
      contaDoEnvio(job.artifacts, l.rede),
  );
  const contasDoEnvio = useZernioAccounts(comConta);
  const emConta = (rede: RedeDoVideo) => {
    const id = contaDoEnvio(job.artifacts, rede);
    const conta = id ? contasDoEnvio.data?.find((c) => c.accountId === id) : undefined;
    return conta ? ` em ${nomeDaConta(conta)}` : "";
  };

  // ao abrir a página: uma conferência por rede que ainda espera, sem aviso de erro
  // (o "Atualizar" continua na linha para tentar de novo)
  const conferido = useRef<string | null>(null);
  const { mutateAsync: conferir } = sync;
  useEffect(() => {
    if (conferido.current === job.id) return;
    conferido.current = job.id;
    const esperando = REDES_DO_VIDEO.filter((rede) =>
      precisaConferir(estadoDaRede(job.artifacts, rede, job.updated_at, Date.now())),
    );
    void (async () => {
      for (const rede of esperando) {
        await conferir({ jobId: job.id, platform: rede }).catch(() => null);
      }
    })();
  }, [job.id, job.artifacts, job.updated_at, conferir]);

  if (!concluido && !linhas.length) return null;
  const fim = concluido
    ? conclusaoDoEnvio(concluido.modo, concluido.rede, concluido.quando, concluido.destino)
    : null;
  // Instagram: onde o vídeo sai (Reel, Story ou os dois) e o estado de cada destino
  const doInstagram = destinoDoVideo(job.artifacts);
  const saiuNoInstagram = resumoDoQueSaiu(doInstagram.destinos, "video");

  const atualizar = (rede: RedeDoVideo) => {
    const atualizando = sync.isPending && sync.variables?.platform === rede;
    return (
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={sync.isPending}
        onClick={() =>
          sync.mutate(
            { jobId: job.id, platform: rede },
            {
              onError: (err) =>
                toast.error("Não deu para ver o status", {
                  description: `${humanizeError(err.message)} Próximo: tente “Atualizar” de novo em instantes.`,
                }),
            },
          )
        }
      >
        {atualizando ? <Spinner /> : <RefreshCw aria-hidden="true" />}
        {atualizando ? "Atualizando…" : "Atualizar"}
      </Button>
    );
  };

  return (
    <div
      className="space-y-3 rounded-[14px] border border-[var(--via-border-soft)] bg-white px-4 py-3"
      data-testid="linha-publicacoes"
    >
      {fim ? <SuccessBurst compacto title={fim.titulo} detail={fim.detalhe} /> : null}
      {linhas.length ? (
        <ul className="space-y-2">
          {linhas.map(({ rede, estado }) => {
            const nome = NOME_DA_REDE[rede];
            const liberado = fraseDoAgendamentoLiberado(estado, rede);
            return (
              <li
                key={rede}
                className="flex flex-wrap items-center gap-2 text-sm text-[var(--via-text-body)]"
                aria-busy={estado.tipo === "enviando" || undefined}
                data-testid={`linha-publicacao-${rede}`}
              >
                <BrandIcon name={rede} />
                {estado.tipo === "publicado" || estado.tipo === "em_parte" ? (
                  <>
                    <span>
                      {estado.tipo === "em_parte"
                        ? `Publicado em parte no ${nome}`
                        : rede === "instagram" && saiuNoInstagram
                          ? `${saiuNoInstagram} do ${nome}`
                          : `Publicado no ${nome}`}
                      {emConta(rede)}.
                    </span>
                    {estado.url ? (
                      <a
                        href={estado.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 underline"
                      >
                        Abrir no {nome} <ExternalLink className="size-3.5" aria-hidden="true" />
                      </a>
                    ) : null}
                  </>
                ) : estado.tipo === "agendado" ? (
                  <>
                    <span>
                      Agendado no {nome}
                      {emConta(rede)}
                      {estado.quando ? ` para ${dataEHora(estado.quando)}` : ""}. O Zernio publica
                      sozinho.
                      {rede === "instagram" && doInstagram.destino !== "principal"
                        ? ` ${fraseDoDestino(doInstagram.destino, "video", 1)}`
                        : ""}
                    </span>
                    {atualizar(rede)}
                  </>
                ) : estado.tipo === "enviando" ? (
                  <>
                    <Spinner className="size-4 text-[var(--via-navy)]" />
                    <span role="status">Publicando no {nome}. Leva alguns minutos.</span>
                    {atualizar(rede)}
                  </>
                ) : liberado ? (
                  <>
                    <span role="status" className="break-words">
                      {liberado} Próximo: publique ou agende de novo em “Publicar” ou “Agendar”.
                    </span>
                    {estado.tipo === "passou" ? atualizar(rede) : null}
                  </>
                ) : estado.tipo === "falhou" ? (
                  <span className="break-words">
                    O {nome} recusou o envio: {humanizeError(estado.erro)} Próximo: tente de novo em
                    “Publicar”.
                  </span>
                ) : (
                  <span>
                    O envio ao {nome} parou no meio. Próximo: tente de novo em “Publicar”; se o post
                    já tiver sido criado, ele não é duplicado.
                  </span>
                )}
                {rede === "instagram" &&
                estado.tipo !== "agendado" &&
                doInstagram.destinos.length > 1 ? (
                  <div className="basis-full space-y-2 pl-7">
                    <DestinosDoEnvio destinos={doInstagram.destinos} tipo="video" />
                    {estado.tipo === "em_parte" ? (
                      isAdmin ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[13px] text-[var(--via-text-muted)]">
                            Próximo: mande de novo só o que não saiu.
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={tentarDeNovo.isPending}
                            data-testid="linha-publicacao-tentar-de-novo"
                            onClick={() =>
                              tentarDeNovo.mutate(job.id, {
                                onError: (err) =>
                                  toast.error("Não deu para tentar de novo", {
                                    description: humanizeError(err.message),
                                  }),
                              })
                            }
                          >
                            {tentarDeNovo.isPending ? (
                              <Spinner />
                            ) : (
                              <RefreshCw aria-hidden="true" />
                            )}
                            {tentarDeNovo.isPending ? "Tentando de novo…" : "Tentar de novo"}
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[13px] text-[var(--via-text-muted)]">
                          Peça a um administrador para tentar de novo o que não saiu.
                        </span>
                      )
                    ) : null}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
