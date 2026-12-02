import { Link, useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import { contaDaPeca } from "@/lib/conta-da-peca";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ExternalLink,
  RefreshCw,
  Send,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";

import { PlatformMark, StateLine } from "@/components/analytics/shared";
import { ConexaoTrava } from "@/components/conexao-trava";
import { Button } from "@/components/ui/button";
import { DateTimeInput } from "@/components/ui/date-time-input";
import { Label } from "@/components/ui/label";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SuccessBurst } from "@/components/ui/feedback";
import { Skeleton } from "@/components/ui/skeleton";
import { useCarryOverFormats, useDefaultAccountFormats } from "@/hooks/use-account-formats";
import { useAppSetting } from "@/hooks/use-app-settings";
import {
  canalOculto,
  formatoSaiNaRede,
  redesDoFormato,
  saiComoDocumento,
} from "@/hooks/use-channels";
import { useMontarDocumentoDoLinkedin } from "@/hooks/use-documento-linkedin";
import { useSchedulePiece } from "@/hooks/use-content-pieces";
import { useAoConectar, useConexao } from "@/hooks/use-conexao";
import { usePublishedPost, usePublishedPostRealtime } from "@/hooks/use-published-posts";
import {
  CHANNEL_TO_ZERNIO_PLATFORM,
  PUBLISH_STATUS_LABELS,
  ZERNIO_PLATFORM_LABELS,
  type ZernioPlatform,
  accountUsable,
  type PublishedPost,
  type ZernioAccount,
  useCancelPublish,
  usePublishPiece,
  useRetryPublish,
  useSyncPublishStatus,
  useZernioAccounts,
} from "@/hooks/use-zernio";
import { horaInicialDoEnvio, precisaGravarData } from "@/lib/agendar-envio";
import {
  acaoPrincipal,
  envioAberto,
  envioAceito,
  estadoDaData,
  rotuloDoAgendar,
  textoDoEnvio,
} from "@/lib/publicar-peca";
import { humanizeError } from "@/lib/humanize-error";
import {
  AGENDAR_MIN_MS,
  dataEHora,
  horaDoAgendamento,
  paraCampoDeHora,
} from "@/lib/publicar-video";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { slidesComMovimento } from "@/lib/versoes-da-peca";
import { ehRecusaDoVerificar, recusaDoVerificar } from "@/lib/verificar-na-peca";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { DestinosDoEnvio, EscolhaDoDestino } from "@/components/destino-instagram";
import {
  destinoDosDestinos,
  destinoGravado,
  destinosDoPost,
  fraseDoDestino,
  resumoDoQueSaiu,
  type DestinoInstagram,
} from "@/lib/destino-instagram";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Publicação real via Zernio no detalhe da peça (Eixo 1 — docs/10 §Eixo 1), na
// linguagem do kit: contas conectadas como ladrilhos com o ícone da rede (check
// com mola), "Publicar agora"/"Agendar envio" em pílula, "Trocar conta" abre o
// modal do Zernio ali mesmo. Estados assíncronos (scheduled→published) chegam
// pelo zernio-webhook + Realtime; "Atualizar status" é reconciliação on-demand.
// ---------------------------------------------------------------------------

interface PublishBlockPiece {
  id: string;
  status: string;
  scheduled_at: string | null;
  /** Decide quais contas conectadas aceitam publicar esta peça. */
  channel_type: string;
  /** Slides com movimento (motion design do Claude) ficam em adapted_content.movimento. */
  adapted_content?: Record<string, unknown> | null;
}

/** Rede onde a peça sai, para a frase da trava do Zernio; null = formato sem rede fixa. */
function redeDaPeca(channelType: string): string | null {
  if (channelType.startsWith("instagram_")) return "Instagram";
  if (channelType === "linkedin_post") return "LinkedIn";
  if (channelType === "threads_post") return "Threads";
  if (channelType === "x_post") return "X";
  if (channelType === "facebook_post") return "Facebook";
  return null;
}

/** O que o Zernio faz por esta peça, em uma frase (todas as redes levam "no"/"do"). */
function ganhoDoZernio(channelType: string): string {
  const rede = redeDaPeca(channelType);
  return rede
    ? `Ele publica a peça no ${rede} e traz os resultados para o Desempenho. São dois passos: colar a chave e adicionar a conta do ${rede}.`
    : "Ele publica a peça na rede e traz os resultados para o Desempenho. São dois passos: colar a chave e adicionar a conta da rede.";
}

/**
 * Peça com [VERIFICAR] no que vai ao ar (IA2): o próximo passo é o aviso da página
 * da peça ("A confirmar antes de…"), com "Confirmei os dados" ou o campo do trecho.
 * Sem "Tentar de novo": repetir daria a mesma recusa e refaria artes e PDF.
 */
function avisarVerificar(mensagem: string, irParaOsDados: () => void) {
  toast.error(mensagem, {
    duration: 15000,
    action: { label: "Confirmar os dados", onClick: irParaOsDados },
  });
}

export function PublishBlock({
  piece,
  prepareArts,
}: {
  piece: PublishBlockPiece;
  /** Gera e salva as artes da peça antes de enviar (Instagram); lança com mensagem. */
  prepareArts?: () => Promise<void>;
}) {
  // sem a chave do Zernio, a trava entra no lugar de Publicar (antes, a peça
  // preparava e subia as artes e só no fim o servidor dizia que faltava o Zernio)
  const zernio = useConexao("zernio");
  // conectou no modal: o foco vai para "Publicar agora" quando ele puder ser
  // usado. Nada é publicado sozinho; a pessoa confirma como sempre. (A releitura
  // já vem do salvar a chave e do aviso do Zernio.) É estado, não ref: a chave
  // costuma ficar "on" antes de o modal concluir, e o efeito precisa rodar de novo.
  const [focarAoLigar, setFocarAoLigar] = useState(false);
  const publicarRef = useRef<HTMLButtonElement>(null);
  useAoConectar("zernio", () => setFocarAoLigar(true));
  const { data: post, isLoading, isError, refetch } = usePublishedPost(piece.id);
  const [preparing, setPreparing] = useState(false);
  usePublishedPostRealtime(piece.id);

  const publishPiece = usePublishPiece();
  const schedulePiece = useSchedulePiece();
  const navigate = useNavigate();
  // [VERIFICAR] no que vai ao ar: o aviso da página da peça (com "Confirmei os dados");
  // fora dela (Criar, onboarding), abre a peça
  const pendenteNoAr = recusaDoVerificar(piece.channel_type, piece.adapted_content, "now");
  const irParaOsDados = () => {
    const bloco = document.getElementById("trechos-a-verificar-bloco");
    if (!bloco) {
      void navigate({ to: "/biblioteca/$pieceId", params: { pieceId: piece.id } });
      return;
    }
    bloco.scrollIntoView({ behavior: "smooth", block: "center" });
    bloco
      .querySelector<HTMLButtonElement>("button:not([disabled])")
      ?.focus({ preventScroll: true });
  };
  // carrossel no LinkedIn: o PDF (uma página por slide) é montado aqui antes do envio
  const montarDocumento = useMontarDocumentoDoLinkedin();

  // Quando MAIS DE UMA conta aceita este formato, a edge recusa publicar sem
  // saber qual — e o cliente nunca mandava conta, então virava beco sem saída.
  // A escolha é feita aqui, com os mesmos dados que a matriz de Config usa.
  const formatosPorConta =
    useAppSetting<Record<string, { formats?: string[] }>>("zernio_account_formats");
  // só com a chave: sem ela, a consulta voltaria erro e ficaria no cache
  const contasZernio = useZernioAccounts(zernio === "on");
  // conta recém-conectada já publica os formatos da rede dela
  useDefaultAccountFormats(contasZernio.data);
  // F6b: conta reautorizada com id novo herda os formatos aqui também (antes só com
  // Contas aberta), para o publicar não ficar sem conta para o formato
  const { isAdmin: adminDaHeranca } = useIsAdmin();
  useCarryOverFormats(contasZernio.data, adminDaHeranca);
  // F7 (docs/plano-multicontas.md): a pessoa escolhe a conta. A lista mostra TODAS as
  // contas conectadas das redes em que o formato sai (o carrossel: Instagram e, como
  // documento PDF, LinkedIn); as que publicam o formato (marcadas em Contas, o padrão
  // da F5) vêm primeiro. Uma conta por publicação; a rede do envio é a dela.
  const redeDeOrigem = CHANNEL_TO_ZERNIO_PLATFORM[piece.channel_type] ?? null;
  const redesDaPeca = redesDoFormato(piece.channel_type);
  const publicaOFormato = (conta: ZernioAccount) =>
    (formatosPorConta.data?.[conta.accountId]?.formats ?? []).includes(piece.channel_type);
  const contasDaRede = (contasZernio.data ?? [])
    .filter((conta) => formatoSaiNaRede(piece.channel_type, conta.platform))
    .sort((a, b) => Number(publicaOFormato(b)) - Number(publicaOFormato(a)));
  // conta que precisa reconectar ou passou do plano não recebe peça (D4)
  const contasQueAceitam = contasDaRede.filter(accountUsable);
  const contasParadas = contasDaRede.filter((conta) => !accountUsable(conta));
  // nenhuma conta da rede da peça conectada: diz onde conectar
  const semConta =
    !formatosPorConta.isLoading &&
    !contasZernio.isLoading &&
    (contasZernio.data?.length ?? 0) > 0 &&
    contasDaRede.length === 0;
  const nomeDaRede = redesDaPeca.length
    ? redesDaPeca
        .map((rede) => `do ${ZERNIO_PLATFORM_LABELS[rede as ZernioPlatform] ?? rede}`)
        .join(" ou ")
    : "desta rede";
  // nenhuma conta de rede social autorizada: o próximo passo é em Contas
  const nenhumaConta = contasZernio.isSuccess && contasZernio.data.length === 0;
  // contas ou formatos chegando: skeleton no lugar dos ladrilhos e botões parados
  const contasCarregando = contasZernio.isLoading || formatosPorConta.isLoading;
  // publicar, agendar, tentar de novo e cancelar são só de admin (o servidor
  // recusa os outros): usuário comum vê a quem pedir, não um botão que falha
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  // a conta escolhida no Criar ("Para qual conta?", F2) já vem marcada; outra se escolhe aqui
  const [escolhaDaPessoa, setContaEscolhida] = useState<string | null>(null);
  const contaDoCriar = contaDaPeca(piece)?.accountId ?? null;
  // a conta do Criar não publica este formato: a tela diz isso, em vez de trocar calada
  const contaDaPecaInfo = contaDaPeca(piece);
  const contaDoCriarFora =
    contaDaPecaInfo &&
    !contasQueAceitam.some((conta) => conta.accountId === contaDaPecaInfo.accountId)
      ? contaDaPecaInfo.username
        ? `@${contaDaPecaInfo.username}`
        : contaDaPecaInfo.name
      : null;
  // F6b: a conta vai SEMPRE no pedido, mesmo quando é uma só na tela. Sem ela, o
  // servidor contava também conta parada ou id velho do mapa e respondia "escolha a
  // conta" com uma conta só na tela. Escolha que não está mais na lista (reautorizou
  // e o Zernio trocou o id) não vale.
  const naLista = (id: string | null) =>
    id && contasQueAceitam.some((conta) => conta.accountId === id) ? id : null;
  const contaEscolhida =
    naLista(escolhaDaPessoa) ??
    naLista(contaDoCriar) ??
    (contasQueAceitam.length === 1 ? contasQueAceitam[0].accountId : null);
  // a rede do envio é a da conta (o carrossel numa conta do LinkedIn sai como documento PDF)
  const redeDaConta = (id: string | null | undefined) =>
    (contasZernio.data ?? []).find((conta) => conta.accountId === id)?.platform ?? redeDeOrigem;
  const contaDoEnvio = contasQueAceitam.find((conta) => conta.accountId === contaEscolhida) ?? null;
  const redeDoEnvio = redeDaConta(contaEscolhida);
  const comoDocumento = saiComoDocumento(piece.channel_type, redeDoEnvio);
  const nomeDaRedeDoEnvio = redeDoEnvio
    ? (ZERNIO_PLATFORM_LABELS[redeDoEnvio as ZernioPlatform] ?? redeDoEnvio)
    : null;
  const nomeDaContaDoEnvio = contaDoEnvio
    ? contaDoEnvio.username
      ? `@${contaDoEnvio.username.replace(/^@/, "")}`
      : contaDoEnvio.name
    : null;
  // slides com movimento: o carrossel do Instagram leva 1 vídeo por post (Zernio).
  // A pessoa escolhe qual vai animado; o primeiro vem marcado; null = só fotos.
  // stories: cada tela é um post próprio, sem escolha (vão as fotos). No LinkedIn o
  // carrossel é um PDF: só fotos.
  const comMovimento =
    piece.channel_type === "instagram_carousel" && redeDoEnvio === "instagram"
      ? slidesComMovimento(piece.adapted_content ?? {})
      : [];
  const [slideAnimado, setSlideAnimado] = useState<number | null | undefined>(undefined);
  const animadoEscolhido =
    slideAnimado === undefined ? (comMovimento[0]?.index ?? null) : slideAnimado;
  const precisaEscolher = contasQueAceitam.length > 1;
  // Instagram (30/11/2026): o post e o carrossel saem no Feed, no Story ou nos dois; no
  // Story, cada slide vira um story, na ordem. O formato Stories sai sempre em stories.
  const [destino, setDestino] = useState<DestinoInstagram>("principal");
  const escolheDestino = (rede: string | null | undefined) =>
    rede === "instagram" &&
    (piece.channel_type === "instagram_post" || piece.channel_type === "instagram_carousel");
  const mostraDestino = escolheDestino(redeDoEnvio);
  const quadrosDaPeca = quadrosDoStory(piece);
  const fraseDoOnde = mostraDestino
    ? fraseDoDestino(destino, "peca", quadrosDaPeca)
    : piece.channel_type === "instagram_stories" && redeDoEnvio === "instagram"
      ? fraseDoDestino("story", "peca", quadrosDaPeca)
      : null;
  const retryPublish = useRetryPublish();
  const cancelPublish = useCancelPublish();
  const syncStatus = useSyncPublishStatus();

  // Enquanto a rede publica, a tela busca a confirmação sozinha (o aviso do
  // Zernio pode não estar ligado na instância). Para ao sair do "Publicando".
  const publishing = post?.status === "publishing" && Boolean(post.zernio_post_id);
  const syncMutate = syncStatus.mutate;
  useEffect(() => {
    if (!publishing) return;
    const timer = window.setInterval(() => syncMutate(piece.id), 8000);
    return () => window.clearInterval(timer);
  }, [publishing, piece.id, syncMutate]);

  const [confirmNow, setConfirmNow] = useState(false);
  const [confirmSchedule, setConfirmSchedule] = useState(false);
  // dia e hora escolhidos na confirmação do Agendar envio (lib/agendar-envio.ts)
  const [horaDoEnvio, setHoraDoEnvio] = useState("");
  // agendou agora: o fim aparece com a marca e o próximo passo (regra "Terminou, tem efeito")
  const [agendadoPara, setAgendadoPara] = useState<string | null>(null);
  useEffect(() => {
    if (!agendadoPara) return;
    const timer = window.setTimeout(() => setAgendadoPara(null), 4000);
    return () => window.clearTimeout(timer);
  }, [agendadoPara]);
  const [confirmCancel, setConfirmCancel] = useState(false);

  // Publicar agora (defeito de 30/11/2026): o zernio-proxy só responde quando a rede
  // termina de publicar (minutos), e o diálogo ficava em "Enviando…" esse tempo todo.
  // Ele fecha quando a linha desta tentativa aparece com o envio em curso (o Realtime
  // relê a linha); o acompanhamento segue no status do painel. Erro antes disso
  // (conta, [VERIFICAR], artes, recusa do servidor) segue no diálogo, como antes.
  const aceiteDoEnvio = useRef<{
    antes: { id: string; updated_at: string } | null;
    fechar: () => void;
  } | null>(null);
  useEffect(() => {
    const espera = aceiteDoEnvio.current;
    if (!espera || !envioAceito(espera.antes, post)) return;
    aceiteDoEnvio.current = null;
    espera.fechar();
  }, [post]);
  const publicarAgora = () =>
    new Promise<void>((resolve) => {
      aceiteDoEnvio.current = {
        antes: post ? { id: post.id, updated_at: post.updated_at } : null,
        fechar: resolve,
      };
      void publish("now").finally(() => {
        aceiteDoEnvio.current = null;
        resolve();
      });
    });

  const busy =
    preparing ||
    montarDocumento.isPending ||
    publishPiece.isPending ||
    schedulePiece.isPending ||
    retryPublish.isPending ||
    cancelPublish.isPending ||
    syncStatus.isPending;
  const publicarParado =
    busy ||
    semConta ||
    nenhumaConta ||
    contasCarregando ||
    contasZernio.isError ||
    // todas as contas da rede paradas: sem conta para mandar (a linha de baixo diz por quê)
    (contasDaRede.length > 0 && contasQueAceitam.length === 0);

  // Depois de conectar no modal: foca "Publicar agora" quando ele puder ser
  // usado e o modal já tiver fechado (o foco solto no body ou no contêiner da
  // tela). Se a pessoa já foi para outro lugar, ou o botão continua parado
  // (sem conta), desiste sem roubar o foco.
  useEffect(() => {
    if (!focarAoLigar || zernio !== "on" || contasCarregando) return;
    if (publicarParado) {
      setFocarAoLigar(false);
      return;
    }
    const inicio = Date.now();
    const timer = window.setInterval(() => {
      const botao = publicarRef.current;
      const ativo = document.activeElement;
      const focoSolto =
        !ativo || ativo === document.body || (botao ? ativo.contains(botao) : false);
      if (botao && focoSolto) botao.focus();
      if ((botao && focoSolto) || Date.now() - inicio > 5000) {
        window.clearInterval(timer);
        setFocarAoLigar(false);
      }
    }, 150);
    return () => window.clearInterval(timer);
  }, [focarAoLigar, zernio, contasCarregando, publicarParado]);

  /**
   * `artesProntas`: o Agendar envio já preparou as artes (e, no LinkedIn, o documento
   * em `documentoPath`) antes de gravar a data.
   */
  const publish = async (
    mode: "now" | "schedule",
    {
      artesProntas = false,
      dataGravada = false,
      conta = contaEscolhida,
      documentoPath,
      dataAnterior,
      destinoDaTentativa,
    }: {
      artesProntas?: boolean;
      dataGravada?: boolean;
      conta?: string | null;
      documentoPath?: string;
      /** "Tentar de novo": o destino gravado na tentativa que falhou, não o da tela */
      destinoDaTentativa?: DestinoInstagram | null;
      /** a data da peça antes do Agendar: volta se o servidor recusar pelo [VERIFICAR] */
      dataAnterior?: string | null;
    } = {},
  ): Promise<PublishedPost | null> => {
    const rede = redeDaConta(conta);
    const destinoUsado = destinoDaTentativa ?? destino;
    const fraseDoEnvio = escolheDestino(rede)
      ? fraseDoDestino(destinoUsado, "peca", quadrosDaPeca)
      : fraseDoOnde;
    if (precisaEscolher && !conta) {
      toast.error("Escolha a conta de destino", {
        description: "Clique em uma das contas acima e publique de novo.",
      });
      return null;
    }
    // [VERIFICAR] no que vai ao ar: o servidor recusaria; para antes de preparar artes e PDF
    const pendente = recusaDoVerificar(piece.channel_type, piece.adapted_content, mode);
    if (pendente) {
      avisarVerificar(pendente, irParaOsDados);
      return null;
    }
    if (prepareArts && !artesProntas) {
      setPreparing(true);
      try {
        await prepareArts();
      } catch (error) {
        toast.retry("Não foi possível preparar as artes", {
          description: error instanceof Error ? error.message : undefined,
          onRetry: () => void publish(mode, { conta }),
        });
        return null;
      } finally {
        setPreparing(false);
      }
    }
    // carrossel no LinkedIn: o PDF sai das artes que acabaram de ser salvas
    let documento = documentoPath;
    if (saiComoDocumento(piece.channel_type, rede) && !documento) {
      try {
        documento = await montarDocumento.mutateAsync(piece.id);
      } catch (error) {
        toast.retry("Não foi possível montar o documento do LinkedIn", {
          description: error instanceof Error ? error.message : undefined,
          onRetry: () => void publish(mode, { conta }),
        });
        return null;
      }
    }
    try {
      const row = await publishPiece.mutateAsync({
        pieceId: piece.id,
        mode,
        ...(conta ? { accountId: conta } : {}),
        ...(rede ? { platform: rede } : {}),
        ...(documento ? { documentoPath: documento } : {}),
        ...(animadoEscolhido !== null && rede === "instagram"
          ? { slideAnimado: animadoEscolhido }
          : {}),
        ...(escolheDestino(rede) ? { instagramDestino: destinoUsado } : {}),
      });
      // publicar agora que voltou em 'scheduled' (aviso do Zernio) não foi agendado
      const agendou = envioAberto(row) === "agendado";
      toast.success(
        row.status === "published"
          ? "Peça publicada"
          : agendou
            ? "Publicação agendada"
            : "Publicação enviada",
        {
          description:
            agendou && row.scheduled_for
              ? `Sai em ${format(new Date(row.scheduled_for), "dd/MM/yyyy 'às' HH:mm")}.${fraseDoEnvio ? ` ${fraseDoEnvio}` : ""}`
              : `${fraseDoEnvio ? `${fraseDoEnvio} ` : ""}O status aparece aqui assim que mudar.`,
        },
      );
      return row;
    } catch (error) {
      const motivo = error instanceof Error ? error.message : String(error);
      if (ehRecusaDoVerificar(motivo)) {
        // a data gravada para este envio volta: a peça não fica no Calendário sem envio
        let dataFicou = false;
        if (dataGravada) {
          await schedulePiece
            .mutateAsync({ pieceId: piece.id, scheduledAt: dataAnterior ?? null })
            .catch(() => {
              dataFicou = true;
            });
        }
        avisarVerificar(
          dataFicou
            ? `${motivo} A data nova ficou no Calendário sem envio: troque ou tire em Agendar.`
            : motivo,
          irParaOsDados,
        );
        return null;
      }
      toast.retry(mode === "schedule" ? "Não foi possível agendar" : "Não foi possível publicar", {
        description: dataGravada
          ? `${motivo} A data ficou no Calendário, mas nada foi enviado ao Zernio. Tente de novo.`
          : motivo,
        onRetry: () => void publish(mode, { conta }),
      });
      return null;
    }
  };

  // Agendar envio: o dia e a hora vêm da confirmação. A data nova é gravada na
  // peça antes (o servidor agenda pelo scheduled_at dela) e põe a peça no
  // Calendário nesse dia; depois o envio vai ao Zernio como antes.
  const horarioDoEnvio = confirmSchedule ? horaDoAgendamento(horaDoEnvio, Date.now()) : null;
  const erroDoHorario = horarioDoEnvio && "erro" in horarioDoEnvio ? horarioDoEnvio.erro : null;
  const abrirAgendamento = () => {
    // com o diálogo aberto não dá para clicar na conta: a escolha vem antes
    if (precisaEscolher && !contaEscolhida) {
      toast.error("Escolha a conta de destino", {
        description: "Clique em uma das contas acima e depois em Agendar envio.",
      });
      return;
    }
    setHoraDoEnvio(horaInicialDoEnvio(piece.scheduled_at, Date.now()));
    setConfirmSchedule(true);
  };
  const agendar = async (): Promise<void> => {
    // sem a conta escolhida, publish() pararia depois de a data já ter sido gravada
    if (precisaEscolher && !contaEscolhida) {
      toast.error("Escolha a conta de destino", {
        description: "Clique em uma das contas acima e agende de novo.",
      });
      return;
    }
    const horario = horaDoAgendamento(horaDoEnvio, Date.now());
    if ("erro" in horario) {
      toast.error("Escolha outro horário", { description: horario.erro });
      return;
    }
    // [VERIFICAR] no que vai ao ar: nada de artes, PDF nem data (o servidor recusaria)
    const pendente = recusaDoVerificar(piece.channel_type, piece.adapted_content, "schedule");
    if (pendente) {
      avisarVerificar(pendente, irParaOsDados);
      return;
    }
    // as artes saem antes da data: se falharem, a peça não fica no Calendário sem envio
    if (prepareArts) {
      setPreparing(true);
      try {
        await prepareArts();
      } catch (error) {
        toast.retry("Não foi possível preparar as artes", {
          description: `${error instanceof Error ? error.message : String(error)} Nada foi agendado.`,
          onRetry: abrirAgendamento,
        });
        return;
      } finally {
        setPreparing(false);
      }
    }
    // carrossel no LinkedIn: o documento também sai antes da data
    let documentoPath: string | undefined;
    if (comoDocumento) {
      try {
        documentoPath = await montarDocumento.mutateAsync(piece.id);
      } catch (error) {
        toast.retry("Não foi possível montar o documento do LinkedIn", {
          description: `${error instanceof Error ? error.message : String(error)} Nada foi agendado.`,
          onRetry: abrirAgendamento,
        });
        return;
      }
    }
    const gravar = precisaGravarData(piece.scheduled_at, horario.iso);
    const dataAnterior = piece.scheduled_at;
    if (gravar) {
      try {
        await schedulePiece.mutateAsync({ pieceId: piece.id, scheduledAt: horario.iso });
      } catch (error) {
        toast.error("Não foi possível marcar a data", {
          description: `${error instanceof Error ? error.message : String(error)} Nada foi enviado ao Zernio. Tente de novo.`,
        });
        return;
      }
    }
    const row = await publish("schedule", {
      artesProntas: true,
      dataGravada: gravar,
      documentoPath,
      dataAnterior,
    });
    if (row?.status === "scheduled") setAgendadoPara(row.scheduled_for ?? horario.iso);
  };

  const retry = () => {
    if (!post) return;
    if (!post.zernio_post_id) {
      // Falhou antes de chegar ao Zernio — o publish reaproveita a linha.
      // O mode sai da fonte de verdade ATUAL (scheduled_at da peça, no futuro),
      // não do scheduled_for congelado na linha: um horário que já passou
      // levaria a um 400 schedule_in_past sem saída.
      const scheduleValid =
        Boolean(piece.scheduled_at) &&
        new Date(piece.scheduled_at as string).getTime() > Date.now();
      // a conta da própria linha que falhou vem antes da escolha geral: neste estado a
      // lista de contas não está na tela para escolher outra
      void publish(scheduleValid ? "schedule" : "now", {
        conta: naLista(post.account_id) ?? contaEscolhida,
        // o servidor também usa o destino gravado na linha; aqui é para o aviso dizer o mesmo
        destinoDaTentativa: destinoGravado(post.raw ?? null) ?? "principal",
      });
      return;
    }
    retryPublish.mutate(
      { publishedPostId: post.id, pieceId: piece.id },
      {
        onSuccess: () => toast.success("Tentando publicar de novo"),
        onError: (error) =>
          toast.error("Não foi possível tentar de novo", { description: error.message }),
      },
    );
  };

  const cancel = async () => {
    if (!post) return;
    try {
      await cancelPublish.mutateAsync({ publishedPostId: post.id, pieceId: piece.id });
      toast.success("Agendamento cancelado");
    } catch (error) {
      toast.error("Não foi possível cancelar", {
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const sync = () => {
    syncStatus.mutate(piece.id, {
      onError: (error) =>
        toast.error("Não foi possível atualizar o status", { description: error.message }),
    });
  };

  // Linha "viva" ou terminal define a UI; cancelada volta para os botões.
  const active = post && post.status !== "cancelled" ? post : null;
  // Sem envio vivo, a data da peça é só a do Calendário (defeito de 23/11/2026: ela não
  // agenda nada). Com a data à frente, a ação principal é agendar o envio nela.
  const agoraDoBloco = Date.now();
  const estadoDaDataDaPeca = estadoDaData({
    scheduledAt: piece.scheduled_at,
    envio: null,
    agora: agoraDoBloco,
  });
  const agendarPrincipal = acaoPrincipal(estadoDaDataDaPeca, agoraDoBloco) === "agendar";

  // os dois botões do envio; a ordem e o navy seguem a ação principal (uma navy só)
  const abrirPublicarAgora = () => {
    // com o diálogo aberto não dá para clicar na conta: a escolha vem antes (como no agendar)
    if (precisaEscolher && !contaEscolhida) {
      toast.error("Escolha a conta de destino", {
        description: "Clique em uma das contas acima e depois em Publicar agora.",
      });
      return;
    }
    setConfirmNow(true);
  };
  const botaoPublicar = (
    <Button
      // o foco depois de conectar o Zernio vai para a ação principal
      ref={agendarPrincipal ? undefined : publicarRef}
      variant={agendarPrincipal ? "outline" : "default"}
      onClick={abrirPublicarAgora}
      disabled={publicarParado}
      data-via-event="publicar_peca"
    >
      {preparing || montarDocumento.isPending || publishPiece.isPending ? (
        <Spinner />
      ) : (
        <Send aria-hidden="true" />
      )}
      {preparing
        ? "Preparando as artes…"
        : montarDocumento.isPending
          ? "Montando o documento…"
          : publishPiece.isPending
            ? "Enviando…"
            : "Publicar agora"}
    </Button>
  );
  const botaoAgendar = (
    <Button
      ref={agendarPrincipal ? publicarRef : undefined}
      variant={agendarPrincipal ? "default" : "outline"}
      onClick={abrirAgendamento}
      disabled={publicarParado}
      data-testid="agendar-envio"
      data-via-event="agendar_peca"
    >
      <CalendarClock aria-hidden="true" />
      {rotuloDoAgendar(estadoDaDataDaPeca, agoraDoBloco)}
    </Button>
  );

  // Gate do estado da query: sem ele os botões de publicar apareceriam durante
  // o load (ou com a query em erro) até para peça que JÁ publicou.
  if (isLoading) {
    return <Skeleton className="h-10 w-full rounded-full" />;
  }
  if (isError) {
    return (
      <StateLine>
        Não foi possível carregar o status da publicação.{" "}
        <button
          type="button"
          className="cursor-pointer font-medium text-[var(--via-text-primary)] underline-offset-4 hover:underline"
          onClick={() => void refetch()}
        >
          Tentar de novo
        </button>
      </StateLine>
    );
  }
  if (!active && piece.status === "published") {
    // Peça publicada sem linha legível (ex.: raro pós-migração) — nunca
    // oferecer "Publicar agora" numa peça que já saiu.
    return <StateLine>Esta peça já foi publicada.</StateLine>;
  }

  return (
    <div className="space-y-3">
      {!active && piece.channel_type === "instagram_reel" ? (
        // A peça de Reel é roteiro: sem vídeo ligado a ela, o Zernio não tem o
        // que postar. Vídeo publica pelo card do Diretor em Vídeos.
        <StateLine>
          Este Reel ainda não tem vídeo. Produza o vídeo ao lado e publique em Vídeos, no botão
          Publicar no Instagram.
        </StateLine>
      ) : !active && adminLoading ? (
        <Skeleton className="h-10 w-full rounded-full" />
      ) : !active && !isAdmin ? (
        <StateLine>
          <span data-testid="publicar-so-admin">
            Só um administrador publica e agenda. Peça a um administrador para publicar esta peça.
          </span>
        </StateLine>
      ) : !active && zernio !== "on" ? (
        // ação só de admin: a face de usuário comum da trava nunca aparece aqui (a linha 'Só um administrador…' vem antes)
        <ConexaoTrava
          integracao="zernio"
          acao="publicar esta peça"
          ganho={ganhoDoZernio(piece.channel_type)}
          testId="publicar-sem-zernio"
        />
      ) : !active ? (
        <>
          {pendenteNoAr ? (
            // antes do clique: com o marcador, publicar e agendar são recusados
            <div
              role="status"
              className="rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-navy-06)] px-4 py-3 text-sm text-[var(--via-text-body)]"
              data-testid="publicar-com-verificar"
            >
              <p>{pendenteNoAr}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2"
                onClick={irParaOsDados}
              >
                Confirmar os dados
              </Button>
            </div>
          ) : null}
          {contasCarregando ? (
            <div aria-busy="true">
              <Skeleton className="h-[52px] w-full rounded-[var(--via-radius-md)]" />
              <span role="status" className="sr-only">
                Lendo as contas do Zernio…
              </span>
            </div>
          ) : null}
          {contasZernio.isError ? (
            <div className="flex flex-wrap items-center gap-2">
              <StateLine>Não deu para ler as contas do Zernio.</StateLine>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={contasZernio.isFetching}
                onClick={() => void contasZernio.refetch()}
              >
                {contasZernio.isFetching ? <Spinner /> : null}
                {contasZernio.isFetching ? "Lendo as contas…" : "Tentar de novo"}
              </Button>
            </div>
          ) : null}
          {!contasCarregando && contaDoCriarFora ? (
            <p className="text-[0.8125rem] text-[var(--via-text-muted)]" role="status">
              A peça foi criada para {contaDoCriarFora}, que não está pronta para publicar agora.
              {contasQueAceitam.length === 1
                ? ` Ela vai sair em ${
                    contasQueAceitam[0].username
                      ? `@${contasQueAceitam[0].username.replace(/^@/, "")}`
                      : contasQueAceitam[0].name
                  }.`
                : " Escolha a conta abaixo."}
            </p>
          ) : null}
          {!contasCarregando && precisaEscolher && !contaEscolhida ? (
            <p className="text-sm text-[var(--via-text-body)]" role="status">
              Escolha a conta onde a peça vai sair.
            </p>
          ) : null}
          {!contasCarregando && contasQueAceitam.length > 0 ? (
            <ul
              className={cn(
                "grid gap-2",
                contasQueAceitam.length > 5 && "max-h-[22rem] overflow-y-auto p-0.5",
              )}
              aria-label="Conta de destino"
              data-testid={precisaEscolher ? "escolher-conta" : undefined}
            >
              {contasQueAceitam.map((conta) => (
                <li key={conta.accountId}>
                  <AccountTile
                    conta={conta}
                    selected={precisaEscolher ? contaEscolhida === conta.accountId : true}
                    onSelect={precisaEscolher ? () => setContaEscolhida(conta.accountId) : null}
                    foraDoPadrao={!publicaOFormato(conta)}
                  />
                </li>
              ))}
            </ul>
          ) : null}
          {comMovimento.length ? (
            <div className="space-y-2" data-testid="escolher-slide-animado">
              <p className="text-sm text-[var(--via-text-body)]">
                No Instagram, o carrossel leva 1 vídeo por post. Escolha qual slide vai animado; os
                outros vão como foto.
              </p>
              <div role="group" aria-label="Slide animado" className="flex flex-wrap gap-1.5">
                {comMovimento.map((m) => (
                  <ChoiceChip
                    key={m.index}
                    selected={animadoEscolhido === m.index}
                    onClick={() => setSlideAnimado(m.index)}
                  >
                    Slide {m.index + 1}
                  </ChoiceChip>
                ))}
                <ChoiceChip
                  selected={animadoEscolhido === null}
                  onClick={() => setSlideAnimado(null)}
                >
                  Só fotos
                </ChoiceChip>
              </div>
            </div>
          ) : null}
          {!contasCarregando && mostraDestino ? (
            <EscolhaDoDestino
              valor={destino}
              onChange={setDestino}
              tipo="peca"
              quadros={quadrosDaPeca}
              disabled={busy}
            />
          ) : null}
          {contasParadas.length ? (
            <p className="text-sm text-[var(--via-text-muted)]">
              {contasParadas
                .map((c) => (c.username ? `@${c.username.replace(/^@/, "")}` : c.name))
                .join(", ")}{" "}
              {contasParadas.length === 1 ? "não recebe peças agora" : "não recebem peças agora"}:{" "}
              <Link to="/contas" className="underline">
                veja em Contas
              </Link>
              .
            </p>
          ) : null}
          {nenhumaConta ? (
            <p className="text-sm text-[var(--via-text-muted)]" data-testid="publicar-sem-conta">
              Nenhuma conta de rede social conectada. Próximo:{" "}
              <Link to="/contas" className="underline">
                adicione a conta em Contas
              </Link>{" "}
              e volte para publicar.
            </p>
          ) : null}
          {semConta && canalOculto(piece.channel_type) ? (
            // peça antiga de rede que saiu do app (23/11/2026): Contas não conecta mais essa rede
            <p className="text-sm text-[var(--via-text-muted)]">
              Nenhuma conta {nomeDaRede} conectada, e essa rede saiu do app. Para publicar esta
              peça, use “Copiar texto” e publique direto na rede.
            </p>
          ) : semConta ? (
            <p className="text-sm text-[var(--via-text-muted)]">
              Nenhuma conta {nomeDaRede} conectada. Próximo:{" "}
              <Link to="/contas" className="underline">
                conecte a conta em Contas
              </Link>{" "}
              e volte para publicar.
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {agendarPrincipal ? (
              <>
                {botaoAgendar}
                {botaoPublicar}
              </>
            ) : (
              <>
                {botaoPublicar}
                {botaoAgendar}
              </>
            )}
            <Button asChild variant="ghost" size="sm" className="text-[var(--via-text-muted)]">
              <Link to="/contas">Ver contas</Link>
            </Button>
          </div>
          <StateLine className="text-[13px]">
            {comoDocumento
              ? "No LinkedIn, o carrossel sai como documento PDF, uma página por slide, como está na prévia."
              : piece.channel_type === "instagram_stories"
                ? "Cada tela vira um story, na ordem, como está na prévia. O Story sai sem legenda e some em 24 horas."
                : piece.channel_type.startsWith("instagram")
                  ? "As artes saem como estão na prévia."
                  : "Sai na conta conectada."}
          </StateLine>
        </>
      ) : agendadoPara && active.status === "scheduled" ? (
        <SuccessBurst
          title="Envio agendado"
          detail={`O Zernio publica sozinho em ${dataEHora(agendadoPara)}, mesmo com o app fechado. Próximo: crie a próxima peça.`}
        />
      ) : isAdmin && zernio !== "on" && active.status === "failed" && !active.zernio_post_id ? (
        // falhou antes de chegar ao Zernio: "Tentar de novo" subiria as artes sem ele
        <ConexaoTrava
          integracao="zernio"
          acao="publicar esta peça"
          ganho={ganhoDoZernio(piece.channel_type)}
          testId="publicar-sem-zernio"
        />
      ) : (
        <PublishStateRow
          post={active}
          conta={(() => {
            const c = (contasZernio.data ?? []).find((x) => x.accountId === active.account_id);
            return c?.username ? `@${c.username.replace(/^@/, "")}` : (c?.name ?? null);
          })()}
          busy={busy}
          canManage={isAdmin}
          onRetry={retry}
          onCancel={() => setConfirmCancel(true)}
          onSync={sync}
        />
      )}

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        title="Cancelar o agendamento desta peça?"
        description={
          post?.scheduled_for
            ? `O envio marcado para ${format(new Date(post.scheduled_for), "dd/MM 'às' HH:mm")} sai do Zernio e a peça não vai para a rede. A peça continua aprovada e você pode agendar de novo.`
            : "O envio sai do Zernio e a peça não vai para a rede. A peça continua aprovada e você pode agendar de novo."
        }
        confirmLabel="Cancelar agendamento"
        cancelLabel="Manter agendamento"
        busyLabel="Cancelando…"
        onConfirm={cancel}
      />

      <ConfirmDialog
        open={confirmNow}
        onOpenChange={setConfirmNow}
        title="Publicar esta peça agora?"
        description={textoDoEnvio({
          rede: nomeDaRedeDoEnvio,
          conta: nomeDaContaDoEnvio,
          comoDocumento,
          quando: "agora",
          destino: fraseDoOnde,
        })}
        confirmLabel="Publicar peça"
        busyLabel={
          preparing
            ? "Preparando as artes…"
            : montarDocumento.isPending
              ? "Montando o documento…"
              : "Enviando…"
        }
        confirmDisabled={precisaEscolher && !contaEscolhida}
        onConfirm={publicarAgora}
      />

      <ConfirmDialog
        open={confirmSchedule}
        onOpenChange={setConfirmSchedule}
        title="Agendar o envio desta peça?"
        confirmLabel="Agendar envio"
        busyLabel={
          preparing
            ? "Preparando as artes…"
            : montarDocumento.isPending
              ? "Montando o documento…"
              : "Agendando…"
        }
        confirmDisabled={Boolean(erroDoHorario) || (precisaEscolher && !contaEscolhida)}
        onConfirm={agendar}
        description={
          <div className="space-y-4 text-left" data-testid="agendar-envio-dialogo">
            <div className="space-y-1.5">
              <Label htmlFor="agendar-envio-hora">Dia e hora</Label>
              <DateTimeInput
                id="agendar-envio-hora"
                value={horaDoEnvio}
                min={paraCampoDeHora(Date.now() + AGENDAR_MIN_MS)}
                onChange={(event) => setHoraDoEnvio(event.target.value)}
                aria-invalid={Boolean(erroDoHorario)}
                aria-describedby="agendar-envio-hora-ajuda"
              />
              <p
                id="agendar-envio-hora-ajuda"
                className="text-sm text-[var(--via-text-muted)]"
                role={erroDoHorario ? "alert" : undefined}
              >
                {erroDoHorario ??
                  `Sai em ${dataEHora(horarioDoEnvio && "iso" in horarioDoEnvio ? horarioDoEnvio.iso : null)}, no horário deste computador.`}
              </p>
            </div>
            <p className="text-sm">
              {textoDoEnvio({
                rede: nomeDaRedeDoEnvio,
                conta: nomeDaContaDoEnvio,
                comoDocumento,
                quando: "agendado",
                destino: fraseDoOnde,
              })}
            </p>
          </div>
        }
      />
    </div>
  );
}

/** Quantas mídias viram story: os slides do carrossel, as telas dos Stories ou 1 (post). */
function quadrosDoStory(piece: PublishBlockPiece): number {
  const adapted = (piece.adapted_content ?? {}) as Record<string, unknown>;
  const lista =
    piece.channel_type === "instagram_carousel"
      ? adapted.slides
      : piece.channel_type === "instagram_stories"
        ? adapted.frames
        : null;
  return Array.isArray(lista) && lista.length > 0 ? lista.length : 1;
}

/** Conta conectada como ladrilho do kit: ícone da rede no poço, nome e check com mola. */
export function AccountTile({
  conta,
  selected,
  onSelect,
  foraDoPadrao = false,
}: {
  conta: ZernioAccount;
  selected: boolean;
  /** null = conta única, só informa (não há o que escolher). */
  onSelect: (() => void) | null;
  /** F7: a conta não tem este formato marcado em Contas (publica assim mesmo). */
  foraDoPadrao?: boolean;
}) {
  const nome = conta.name || conta.username || conta.accountId;
  const body = (
    <>
      <span className="ce-tile-well !size-9 !rounded-[10px]">
        <PlatformMark platform={conta.platform} className="size-4" />
      </span>
      <span className="min-w-0 flex-1 text-left">
        <span className="block truncate text-sm font-medium text-[var(--via-text-primary)]">
          {nome}
        </span>
        {conta.username && conta.username !== nome ? (
          <span className="block truncate text-xs text-[var(--via-text-muted)]">
            @{conta.username.replace(/^@/, "")}
          </span>
        ) : null}
        {foraDoPadrao ? (
          <span className="block text-[0.8125rem] text-[var(--via-text-muted)]">
            Este formato não está marcado nela; publica assim mesmo.
          </span>
        ) : null}
      </span>
      {selected ? (
        <span
          className="ce-check-in flex size-5 shrink-0 items-center justify-center rounded-full bg-[var(--via-navy)] text-white"
          aria-hidden="true"
        >
          <Check className="size-3" />
        </span>
      ) : (
        <span
          className="size-5 shrink-0 rounded-full border border-[var(--via-border)] transition-colors duration-[var(--via-dur)] group-hover:border-[var(--via-navy-30)]"
          aria-hidden="true"
        />
      )}
    </>
  );
  const base =
    "via-tile flex w-full items-center gap-3 rounded-[var(--via-radius-md)] !px-3 !py-2.5";
  if (!onSelect) {
    return <div className={base}>{body}</div>;
  }
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        base,
        "via-tile--lift ce-tile group cursor-pointer focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]",
        selected && "!border-[var(--via-navy)]",
      )}
    >
      {body}
    </button>
  );
}

function PublishStateRow({
  post,
  conta = null,
  busy,
  canManage,
  onRetry,
  onCancel,
  onSync,
}: {
  post: PublishedPost;
  /** F7: a conta onde a peça saiu ou vai sair ("Publicado em @B", "Agendado em @B"). */
  conta?: string | null;
  busy: boolean;
  /** só admin tenta de novo, cancela o agendamento e atualiza o status */
  canManage: boolean;
  onRetry: () => void;
  onCancel: () => void;
  onSync: () => void;
}) {
  // publicar agora passa uns segundos em 'scheduled' (aviso do Zernio) sem data: é
  // "Publicando", não agendamento (defeito de 30/11/2026)
  const aberto = envioAberto(post);
  const agendado = aberto === "agendado" && post.status === "scheduled";
  const inFlight = post.status === "pending" || aberto === "publicando";
  const failed = post.status === "failed" || post.status === "partial";
  const canSync = post.status !== "published" && Boolean(post.zernio_post_id);
  // Feed e stories (30/11/2026): o estado de cada destino, um sem esconder o outro
  const destinos = destinosDoPost(post.raw ?? null);
  const onde = destinoDosDestinos(destinos);
  const saiu = resumoDoQueSaiu(destinos, "peca");

  // Saiu enquanto a pessoa olhava: o fim aparece com a marca, não só num selo
  // que troca de texto (regra "Terminou, tem efeito").
  const before = useRef(post.status);
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    const was = before.current;
    before.current = post.status;
    if (post.status !== "published" || was === "published") return;
    setCelebrate(true);
    const timer = window.setTimeout(() => setCelebrate(false), 2600);
    return () => window.clearTimeout(timer);
  }, [post.status]);

  if (celebrate) {
    return (
      <SuccessBurst
        title="Publicado!"
        detail={`${saiu ? `${saiu}.` : "A peça já está no ar."}${post.public_url ? " O link aparece em seguida." : ""}`}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className={cn(
            "via-meta-chip",
            post.status === "published" && "!border-transparent !bg-[var(--via-navy)] !text-white",
            failed &&
              "!border-transparent !bg-[rgba(184,92,92,0.12)] !text-[var(--via-coral-dark)]",
          )}
        >
          {inFlight ? <Spinner className="size-3" /> : null}
          {post.status === "published" && saiu
            ? saiu
            : post.status === "scheduled" && aberto === "publicando"
              ? PUBLISH_STATUS_LABELS.publishing
              : (PUBLISH_STATUS_LABELS[post.status] ?? post.status)}
        </span>
        {conta ? (
          <span className="text-[0.8125rem] text-[var(--via-text-body)]" data-testid="publicado-em">
            em {conta}
          </span>
        ) : null}
        {agendado && post.scheduled_for ? (
          <span className="text-xs tabular-nums text-[var(--via-text-muted)]">
            sai {format(new Date(post.scheduled_for), "dd/MM 'às' HH:mm")}
          </span>
        ) : null}
        {post.status === "published" && post.published_at ? (
          <span className="text-xs tabular-nums text-[var(--via-text-muted)]">
            no dia {format(new Date(post.published_at), "dd/MM 'às' HH:mm")}
          </span>
        ) : null}
      </div>

      {inFlight ? (
        <p className="text-sm text-[var(--via-text-muted)]" role="status">
          A rede está recebendo a peça. Costuma levar até 2 minutos e a confirmação aparece aqui
          sozinha. Pode sair desta tela.
        </p>
      ) : null}
      {agendado && onde ? (
        <p className="text-sm text-[var(--via-text-muted)]" data-testid="destinos-agendados">
          {fraseDoDestino(onde.destino, "peca", onde.quadros)}
        </p>
      ) : post.status !== "scheduled" && post.status !== "pending" ? (
        <DestinosDoEnvio destinos={destinos} tipo="peca" />
      ) : null}
      {post.public_url ? (
        <a
          href={post.public_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--via-text-primary)] underline-offset-4 hover:underline"
        >
          <ExternalLink className="size-4" aria-hidden="true" />
          Ver publicação
        </a>
      ) : null}

      {failed && post.error && !onde ? (
        <p className="flex items-start gap-1.5 text-xs text-[var(--via-coral-dark)]">
          <AlertTriangle className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
          <span>{humanizeError(post.error)}</span>
        </p>
      ) : null}

      {!canManage && (failed || agendado) ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          {failed
            ? "Peça a um administrador para tentar publicar de novo."
            : "Peça a um administrador para mudar ou cancelar o agendamento."}
        </p>
      ) : null}
      {canManage && (failed || agendado || canSync) ? (
        <div className="flex flex-wrap items-center gap-2">
          {failed ? (
            <Button size="sm" variant="outline" onClick={onRetry} disabled={busy}>
              <RefreshCw aria-hidden="true" />
              Tentar de novo
            </Button>
          ) : null}
          {agendado ? (
            <Button
              size="sm"
              variant="ghost"
              className="text-[var(--via-text-muted)]"
              onClick={onCancel}
              disabled={busy}
            >
              <XCircle aria-hidden="true" />
              Cancelar agendamento
            </Button>
          ) : null}
          {canSync ? (
            <Button
              size="sm"
              variant="ghost"
              className="text-[var(--via-text-muted)]"
              onClick={onSync}
              disabled={busy}
            >
              <RefreshCw aria-hidden="true" />
              Atualizar status
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
