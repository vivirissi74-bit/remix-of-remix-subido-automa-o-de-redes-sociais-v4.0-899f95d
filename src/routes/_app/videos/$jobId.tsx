import { formatCusto, textoEmReal, useCotacao } from "@/lib/custo-em-real";
import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Download, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  BarraDoVideo,
  CabecalhoDaLinha,
  FormatoTravado,
  Pilula,
} from "@/components/video/linha/cabecalho";
import { CenaDetalhe, OrigemDaCena, type AcoesDaCena } from "@/components/video/linha/cena-detalhe";
import { CenaForm } from "@/components/video/linha/cena-form";
import { MudarDetalheForm } from "@/components/video/linha/mudar-detalhe";
import {
  AvisoDeParada,
  PalcoFalhou,
  PalcoGerando,
  PalcoNaFila,
  PalcoPreparandoOriginal,
  PalcoPronta,
  PalcoRefazendo,
} from "@/components/video/linha/palco";
import { VersoesDoVideo } from "@/components/video/linha/versoes-do-video";
import {
  BotoesDePublicar,
  PublicacoesDoVideo,
  type Concluido,
} from "@/components/video/linha/publicar";
import { Trilho } from "@/components/video/linha/trilho";
import { ProducoesAtivasAviso } from "@/components/video/producoes-ativas-aviso";
import { type BotaoDaLinha, useSignedPaths } from "@/components/video/production-studio";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { JobCard } from "@/components/video/job-card";
import { VideoEditor } from "@/components/video/video-editor";
import {
  bloqueioPorAtivos,
  isJobActive,
  kickDirector,
  useDirectorJob,
  useDirectorJobs,
  useProducoesAtivas,
} from "@/hooks/use-director-jobs";
import {
  ErroDaLinha,
  useAcrescentarCena,
  useAgora,
  useApagarCena,
  useBaixarVideo,
  useCancelarCena,
  useContinuarVideo,
  useCopiaNaLinha,
  useCorrigirCena,
  useEditarNaLinha,
  useJuntarDeNovo,
  useModelosDaCena,
  useOpcoesDaCorrecao,
  useOrdenarCenas,
  useReferenciaDoVideo,
  useRefazerCena,
  useRestaurarCena,
  useTentarAcabamento,
  useTentarOriginal,
  useUsarVersao,
  useVideoDaLinha,
  useVoltarVersao,
} from "@/hooks/use-linha-do-tempo";
import { appAbertoDesdeMs } from "@/hooks/use-rotinas";
import { useVideoEditVersions } from "@/hooks/use-video-edit";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useSessionUserId } from "@/hooks/use-reference-models";
import { editedIsCurrent } from "@/components/video/publish-version";
import { useBrandVoices } from "@/hooks/use-voices";
import {
  andamentoDoVideo,
  arquivoDoVideo,
  avisoDoComeco,
  avisoDaVersaoEmUso,
  baixarDaVersao,
  edicaoEmUsoFora,
  montagemQueChegou,
  segundosDoVideo,
  tituloDaVersao,
  versoesDoVideo,
  cenaDoPalco,
  cenaQueAnda,
  cenasNaOrdem,
  cenasNoVideo,
  comecoDaCena,
  ehCenaOriginal,
  ehVideoDeLinha,
  emUsoDaCena,
  esperaNaConversao,
  esperaPor,
  estaMudando,
  estaRefazendo,
  estadoDoPalco,
  fimDaFila,
  legendaDoVideo,
  motivoDaFalha,
  nomeDoModelo,
  numeroDaCena,
  moverNaOrdem,
  origemDoVideo,
  paradaDoVideo,
  pedidoDaCena,
  podeMudarDetalhe,
  podeRefazer,
  preparandoOriginal,
  preparandoParaEdicao,
  RESOLUCAO_PADRAO,
  resumoDoVideo,
  segundosLivres,
  segundosLivresParaRefazer,
  soltarNaOrdem,
  travaDoMais,
  versoesProntas,
  vozDoVideo,
  type EstadoDoArquivo,
  type MemoriaDoArquivo,
  type MontagemNaTela,
} from "@/lib/linha-da-tela";
import { LIMITES_DA_LINHA, type CenaDaLinha } from "@/lib/linha-do-tempo";
import { humanizeError } from "@/lib/humanize-error";
import { openIntegration } from "@/lib/integration-modal";
import { assinaturaDoVideo, legendaInicial } from "@/lib/publicar-video";
import { toast } from "@/lib/toast";
import { isUuid } from "@/lib/uuid";
import { videoCode } from "@/lib/video-code";
import {
  cenaDaConversao,
  CUSTO_DO_PREPARO,
  custoDeEditarNaLinha,
  edicaoNaLinha,
  type EdicaoNaLinha,
  MINUTOS_POR_CENA,
  minutosDeEditarNaLinha,
  USD_JUNCAO,
  videoExcluido,
} from "@/lib/video-na-pagina";

// ---------------------------------------------------------------------------
// A página de um vídeo de linha do tempo. O palco mostra o que está escolhido no
// trilho: a cena gerando (passos, tempo, cancelar, escrever a próxima), a que
// espera a vez na fila (tirar da fila), a que falhou (motivo e "Refazer", que abre
// o formulário preenchido), a pronta (vídeo inteiro ou só a cena, a junção e o
// próximo passo) ou, pelo "+", o formulário da cena seguinte (lote 2). Embaixo,
// o detalhe da cena e o "O que mudar neste vídeo" do vídeo pronto. O vídeo anda
// sozinho na tela pelo Realtime de director_jobs (useDirectorJob), sem recarregar.
// A versão editada pelo Claude da pessoa (`artifacts.edited`) é do vídeo inteiro: o
// palco toca ela (Editado · Original), o resumo diz que ela existe e o "Baixar" entrega
// a que está na tela; as cenas seguem as do original (edicaoDoVideo, linha-da-tela.ts).
// Vídeo do fluxo de hoje (sem `config.mode = 'linha'`) abre aqui com o mesmo
// JobCard do painel, na disposição "linha" (plano, seção 15): nenhum bloco some.
// ---------------------------------------------------------------------------

export const Route = createFileRoute("/_app/videos/$jobId")({
  component: VideoDaLinhaPage,
});

function VideoDaLinhaPage() {
  const { jobId } = Route.useParams();
  // outro vídeo (ex.: o vídeo novo que começa com este) recomeça a página: a cena
  // escolhida, o formulário aberto e o que já foi visto não passam de um vídeo a outro
  return <PaginaDoVideo key={jobId} jobId={jobId} />;
}

function PaginaDoVideo({ jobId }: { jobId: string }) {
  // os custos da linha do tempo saem em real: redesenha quando a cotação do dia chega
  useCotacao();
  // id fora do formato não vai ao banco (lib/uuid.ts)
  const valido = isUuid(jobId);
  const {
    query,
    job,
    linha: linhaDoServidor,
    formato,
  } = useVideoDaLinha(valido ? jobId : undefined);
  // a ordem muda na hora na tela (otimista) e volta se o servidor recusar
  const [ordemOtimista, setOrdemOtimista] = useState<string[] | null>(null);
  const linha =
    linhaDoServidor && ordemOtimista
      ? {
          ...linhaDoServidor,
          ordem: ordemOtimista.filter((id) => Boolean(linhaDoServidor.cenas[id])),
        }
      : linhaDoServidor;
  // a lista de Vídeos fica carregada (a mesma da galeria): o JobCard conta os vídeos
  // em produção por ela para dizer quando o motor parou (useMotorParado)
  useDirectorJobs(true);
  const deLinha = ehVideoDeLinha(job);
  const [escolhida, setEscolhida] = useState<string | null>(null);
  // cada toque num cartão do trilho abre o palco de novo (a cena pronta em "Só esta cena",
  // mesmo a que já estava no palco)
  const [toquesNoTrilho, setToquesNoTrilho] = useState(0);
  const [refazendo, setRefazendo] = useState<string | null>(null);
  // "Mudar um detalhe": o formulário da mudança aberto no palco, para esta cena pronta
  const [mudarDe, setMudarDe] = useState<string | null>(null);
  // o "+": o formulário da cena seguinte aberto no centro
  const [nova, setNova] = useState(false);
  const palcoRef = useRef<HTMLDivElement>(null);
  const agora = useAgora();
  const vozes = useBrandVoices();
  const { modelos } = useModelosDaCena(formato, RESOLUCAO_PADRAO, deLinha);
  const refazer = useRefazerCena(jobId);
  const acrescentar = useAcrescentarCena(jobId);
  const juntar = useJuntarDeNovo(jobId);
  const cancelar = useCancelarCena(jobId);
  const ordenar = useOrdenarCenas(jobId);
  const apagar = useApagarCena(jobId);
  const restaurar = useRestaurarCena(jobId);
  const voltar = useVoltarVersao(jobId);
  const tentarOriginal = useTentarOriginal(jobId);
  const corrigir = useCorrigirCena(jobId);
  // a referência de estilo do vídeo: a tela guarda o objeto que o painel entregou e grava no vídeo
  const { referencia, mudar: mudarReferencia } = useReferenciaDoVideo(jobId, job?.config);
  // a leitura da referência anda no formulário aberto: nada troca a cena até ela terminar
  const [travarTroca, setTravarTroca] = useState(false);
  // a cena que pede confirmação para sair; `preparo`: é o preparo do vídeo original (fixo ao abrir)
  const [confirmarApagar, setConfirmarApagar] = useState<{ id: string; preparo: boolean } | null>(
    null,
  );
  // mover, apagar ou voltar a versão de uma cena com a edição do Claude em uso: antes, o que
  // acontece com ela (sai de uso e fica na lista de versões)
  const [mudancaPedida, setMudancaPedida] = useState<{
    titulo: string;
    acao: string;
    ocupado: string;
    fazer: () => Promise<unknown>;
  } | null>(null);
  // fatia 2b: o "+" do vídeo do fluxo de hoje e o vídeo novo que começa com ele
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const continuar = useContinuarVideo();
  const origem = origemDoVideo(job);
  // a trilha do original não entra na cena nova (a junção ainda não traz trilha)
  const origemJob = useDirectorJob(nova && origem ? origem.jobId : undefined);
  const origemTemTrilha =
    Boolean(origem?.trilha) ||
    Boolean((origemJob.data?.artifacts as { bed?: unknown } | undefined)?.bed);
  // criar o vídeo novo gasta (o preparo do original roda no Replicate): pede confirmação
  // com o custo antes, e o diálogo só fecha quando o servidor responde
  const [confirmarContinuar, setConfirmarContinuar] = useState(false);
  const continuarDe = (origemId: string) =>
    continuar
      .mutateAsync(origemId)
      .then(({ job_id }) => {
        toast.success("Vídeo novo criado. O original fica como está.", {
          description: "Ele começa com o vídeo original; acrescente as cenas por lá.",
        });
        void navigate({ to: "/videos/$jobId", params: { jobId: job_id } });
      })
      .catch((err: Error) =>
        toast.error("Não deu para criar o vídeo novo", { description: err.message }),
      );
  // "Editar na linha do tempo" (24/11): o vídeo do Diretor pronto vira um vídeo novo de linha
  // do tempo (o original fica como está). A cópia que já existe abre em vez de converter de novo.
  const copiaNaLinha = useCopiaNaLinha(
    valido && job && !deLinha && job.status === "done" ? jobId : undefined,
  );
  const editarNaLinha = useEditarNaLinha();
  const [confirmarLinha, setConfirmarLinha] = useState(false);
  const irParaOVideoNovo = (origemId: string) =>
    editarNaLinha
      .mutateAsync(origemId)
      .then(({ job_id, existente }) => {
        if (existente) {
          toast.info("Este vídeo já tinha uma cópia na linha do tempo: ela foi aberta.");
        } else {
          toast.success("Vídeo editável criado. O original fica como está.", {
            description: "As cenas ficam prontas uma a uma; dá para sair da tela.",
          });
        }
        void navigate({ to: "/videos/$jobId", params: { jobId: job_id } });
      })
      .catch((err: Error) =>
        toast.error("Não deu para abrir na linha do tempo", {
          description: humanizeError(err.message),
        }),
      );
  // a cena que veio do vídeo do Diretor e falhou no acabamento: "Tentar de novo" só o acabamento
  const tentarAcabamento = useTentarAcabamento(jobId);
  const [confirmarAcabamento, setConfirmarAcabamento] = useState<string | null>(null);
  const ativos = useProducoesAtivas();
  // vídeo que já está em produção não abre outra vaga no teto de vídeos ativos
  const travaAtivos = job && isJobActive(job) ? null : bloqueioPorAtivos(ativos.data);

  // o formulário aberto (refazer ou mudar um detalhe) prende o palco na cena dele
  const cena = cenaDoPalco(linha, refazendo ?? mudarDe ?? escolhida);
  const estado = estadoDoPalco(cena, job?.status);
  const numero = cena && linha ? numeroDaCena(linha, cena.id) : 1;
  const ordem = cenasNaOrdem(linha);
  const proximoNumero = ordem.length + 1;
  const travaMais = linha ? travaDoMais(linha, LIMITES_DA_LINHA) : null;
  const arquivoDaLinha = arquivoDoVideo(linha, job?.status);
  // as cenas no vídeo: as prontas e a versão em uso das que estão sendo refeitas
  const noVideo = cenasNoVideo(linha);

  // as versões do vídeo inteiro (20/11/2026): cada montagem das cenas e cada edição do Claude
  // da pessoa. Uma fica em uso (é a que baixa e publica); o palco toca a que a pessoa tocou na
  // lista ou, sem escolha, a em uso. "Usar a versão N" troca a em uso, sem custo.
  const versoesEditadas = useVideoEditVersions(jobId);
  const versoes = versoesDoVideo(linha, job?.artifacts, versoesEditadas.data);
  const mostraVersoes = versoes.length > 1;
  const emUso = versoes.find((v) => v.emUso) ?? null;
  const [vendo, setVendo] = useState<string | null>(null);
  const escolhidaNaLista = vendo ? (versoes.find((v) => v.chave === vendo) ?? null) : null;
  // sem escolha, a em uso só toca com o arquivo das cenas em dia (juntando, o palco segue as cenas)
  const naTela = escolhidaNaLista ?? (emUso && arquivoDaLinha.estado === "em_dia" ? emUso : null);
  const usarVersao = useUsarVersao(jobId);
  const edicaoEmUso = emUso?.tipo === "claude" ? emUso : null;
  // o que vai ao ar segue o servidor (artifacts), mesmo antes de a lista de edições chegar
  const claudeEmUso = Boolean(
    job?.artifacts && editedIsCurrent(job.artifacts as Parameters<typeof editedIsCurrent>[0]),
  );
  // "Usar a versão N" é de quem criou o vídeo ou de um admin (a mesma regra do servidor)
  const { isAdmin } = useIsAdmin();
  const usuarioId = useSessionUserId();
  const podeUsarVersao = isAdmin || Boolean(usuarioId && job?.created_by === usuarioId);
  // a versão que acabou de entrar em uso pelo "Usar": o efeito de conclusão no palco
  const [usouAgora, setUsouAgora] = useState<string | null>(null);
  // a edição que acabou de entrar em uso e ainda não está na lista: relê as edições
  const faltaNaLista = edicaoEmUsoFora(job?.artifacts, versoes);
  useEffect(() => {
    if (faltaNaLista)
      void queryClient.invalidateQueries({ queryKey: ["video-edit-versions", jobId] });
  }, [faltaNaLista, queryClient, jobId]);
  // a versão em uso mudou (usar, montagem nova, edição nova): o palco volta a segui-la
  const chaveEmUso = emUso?.chave ?? null;
  useEffect(() => {
    setVendo(null);
  }, [chaveEmUso]);
  // o envio ao Zernio que acabou de sair com a página aberta: o efeito de conclusão
  const [publicado, setPublicado] = useState<Concluido | null>(null);
  const [edicaoChegou, setEdicaoChegou] = useState<string | null>(null);
  // o vídeo inteiro montado num arquivo novo com a página aberta (montagemQueChegou): o
  // efeito de conclusão no palco
  const [montagem, setMontagem] = useState<MontagemNaTela | null>(null);
  const verVersao = (chave: string) => {
    // a leitura da referência anda no formulário aberto: trocar perderia a leitura paga
    if (travarTroca) {
      toast.info("Espere a leitura da referência terminar para ver outra versão.");
      return;
    }
    setVendo(chave === emUso?.chave ? null : chave);
    setEdicaoChegou(null);
    setUsouAgora(null);
    setMontagem(null);
    // o palco sai do formulário ou do "Só esta cena" e toca o vídeo inteiro desta versão
    setEscolhida(null);
    setNova(false);
    setRefazendo(null);
    setMudarDe(null);
    setToquesNoTrilho((n) => n + 1);
    palcoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  // cena que ficou pronta com a página aberta: a do palco ganha o efeito de conclusão;
  // a que termina fora dele acende no trilho e avisa num toast. Observa todas as cenas.
  const [chegou, setChegou] = useState<string | null>(null);
  const [recemProntas, setRecemProntas] = useState<ReadonlySet<string>>(() => new Set());
  const vistos = useRef<Record<string, string>>({});
  const cenaId = cena?.id;
  const estados = ordem.map((c) => `${c.id}:${c.estado}`).join("|");
  useEffect(() => {
    if (!linha) return;
    const chegaram: string[] = [];
    for (const c of cenasNaOrdem(linha)) {
      const antes = vistos.current[c.id];
      if (antes && antes !== "pronta" && c.estado === "pronta") chegaram.push(c.id);
      vistos.current[c.id] = c.estado;
    }
    if (!chegaram.length) return;
    const fora = chegaram.filter((id) => id !== cenaId);
    if (cenaId && chegaram.includes(cenaId)) setChegou(cenaId);
    for (const id of fora) toast.success(`A cena ${numeroDaCena(linha, id)} ficou pronta.`);
    if (fora.length) setRecemProntas((r) => new Set([...r, ...fora]));
    // só a mudança de estado das cenas dispara; a linha e a cena do palco são as de agora
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estados]);
  // trocou de cena no palco: o efeito de conclusão não se repete
  useEffect(() => {
    setChegou((c) => (c === cenaId ? c : null));
    setMontagem(null);
  }, [cenaId]);

  const baixar = useBaixarVideo();
  // refazer: a que falhou ou foi cancelada, e (fatia 3) a pronta, que fica até a nova chegar
  const emRefazer =
    !nova &&
    Boolean(
      cena &&
      refazendo === cena.id &&
      (estado === "falhou" || (estado === "pronta" && podeRefazer(cena).pode)),
    );
  // "Mudar um detalhe": só a cena pronta, com o formulário aberto para ela
  const emMudar =
    !nova && !emRefazer && Boolean(cena && mudarDe === cena.id && estado === "pronta");
  // a cena do vídeo original só mostra "Mudar um detalhe" se o servidor disser que algum modelo serve
  const opcoesDoOriginal = useOpcoesDaCorrecao(
    jobId,
    cena,
    Boolean(cena && ehCenaOriginal(cena) && estado === "pronta"),
  );
  const imagemGuardada =
    emRefazer && cena?.inicio === "imagem" && cena.inicio_path ? cena.inicio_path : null;
  // a cena antes da que está no formulário (o começo "do fim da anterior")
  const iDoForm = emRefazer && cena ? ordem.indexOf(cena) : nova ? ordem.length : -1;
  const anteriorDoForm = iDoForm > 0 ? { cena: ordem[iDoForm - 1], numero: iDoForm } : null;
  const quadroAnterior =
    anteriorDoForm?.cena.estado === "pronta" ? (anteriorDoForm.cena.ultimo_quadro ?? null) : null;
  // a cena gerando parte de um quadro (o fim da anterior ou a imagem enviada): ele fica
  // desfocado atrás do Spinner
  const iDaCena = cena ? ordem.indexOf(cena) : -1;
  const fundoDaGerando =
    estado === "gerando" && cena && cena.inicio !== "texto"
      ? (cena.inicio_path ??
        (cena.inicio === "anterior" && iDaCena > 0
          ? (ordem[iDaCena - 1].ultimo_quadro ?? null)
          : null))
      : null;
  // a versão no palco, quando não é o arquivo das cenas de agora (esse já entra abaixo)
  const arquivoDaVersao =
    mostraVersoes && naTela && naTela.path !== arquivoDaLinha.path ? naTela.path : null;
  // um pedido de assinatura só: as cenas no vídeo, o arquivo em dia, a versão editada, o
  // quadro e a imagem
  const urls = useSignedPaths(
    [
      ...noVideo.map((c) => c.path),
      arquivoDaLinha.path,
      arquivoDaVersao,
      quadroAnterior,
      imagemGuardada,
      fundoDaGerando,
    ].filter((p): p is string => Boolean(p)),
  );

  // a edição do Claude que entra em uso com a página aberta (o Claude devolveu): o palco passa
  // para ela com o efeito de conclusão; fora do palco da cena pronta, um toast. As edições que
  // já existiam quando a página abriu (e o "Usar" de uma delas) não são chegada.
  const edicaoEmUsoAgora = edicaoEmUso?.chave ?? null;
  const conhecidas = useRef<Set<string> | null>(null);
  const carregado = Boolean(job);
  const versoesLidas = !versoesEditadas.isPending;
  const chavesDoClaude = versoes
    .filter((v) => v.tipo === "claude")
    .map((v) => v.chave)
    .join("|");
  const palcoNaPronta = !nova && !emRefazer && !emMudar && estado === "pronta";
  useEffect(() => {
    if (!carregado || !versoesLidas) return;
    if (!conhecidas.current) {
      conhecidas.current = new Set(chavesDoClaude ? chavesDoClaude.split("|") : []);
      return;
    }
    const chegou =
      edicaoEmUsoAgora && !conhecidas.current.has(edicaoEmUsoAgora) ? edicaoEmUsoAgora : null;
    for (const chave of chavesDoClaude ? chavesDoClaude.split("|") : [])
      conhecidas.current.add(chave);
    if (!chegou) return;
    setEdicaoChegou(chegou);
    if (!palcoNaPronta) {
      toast.success("A versão editada pelo seu Claude chegou.", {
        description:
          "Ela já está em uso. Para assistir, toque numa cena pronta da linha do tempo e escolha “Vídeo inteiro”.",
      });
    }
  }, [carregado, versoesLidas, chavesDoClaude, edicaoEmUsoAgora, palcoNaPronta]);

  // a junção que termina com a página aberta (o arquivo do vídeo inteiro volta a ficar em dia
  // num caminho novo): o palco passa para o "Vídeo inteiro" com o efeito de conclusão e as
  // cenas e a duração de agora; fora do palco da cena pronta, um toast. O arquivo que já
  // estava em dia quando a página abriu não é chegada (a primeira leitura só guarda).
  const memoriaDoArquivo = useRef<MemoriaDoArquivo | null>(null);
  const segundosNoVideo = segundosDoVideo(linha);
  const chaveDoArquivo = [
    linha ? "linha" : "sem",
    arquivoDaLinha.estado,
    arquivoDaLinha.path ?? "",
    noVideo.length,
    segundosNoVideo,
  ].join("|");
  useEffect(() => {
    if (!linha) return;
    const { memoria, chegou: montado } = montagemQueChegou(memoriaDoArquivo.current, {
      estado: arquivoDaLinha.estado,
      path: arquivoDaLinha.path,
      cenas: noVideo.length,
      segundos: segundosNoVideo,
    });
    memoriaDoArquivo.current = memoria;
    if (!montado) return;
    if (palcoNaPronta) {
      setMontagem(montado);
      // o palco sai da cena para o vídeo inteiro: o "A cena N ficou pronta" dá lugar a este
      setChegou(null);
    } else {
      toast.success(`${montado.titulo}.`, { description: montado.detalhe });
    }
    // só a mudança do arquivo dispara; o palco e as cenas são os de agora
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chaveDoArquivo]);
  // o palco saiu da cena pronta (formulário, refazer, cena andando): o efeito não volta
  useEffect(() => {
    if (!palcoNaPronta) setMontagem(null);
  }, [palcoNaPronta]);

  const vozId = vozDoVideo(job);
  const voz = (vozes.data ?? []).find((v) => v.id === vozId) ?? null;
  const vozNome = voz ? `Voz ${voz.name}` : "Voz padrão da marca";
  const legenda = legendaDoVideo(job);
  const nome = (id: string) => nomeDoModelo(id, modelos);

  if (!valido)
    return (
      <Envoltorio>
        <NaoAchado motivo="O link está incorreto." />
      </Envoltorio>
    );
  if (query.isLoading) {
    return (
      <Envoltorio>
        <div role="status" aria-busy="true" aria-label="Carregando o vídeo" className="space-y-5">
          <Skeleton className="h-8 w-96 max-w-full" />
          <Skeleton className="h-[440px] w-full rounded-[20px]" />
          <Skeleton className="h-56 w-40 rounded-2xl" />
        </div>
      </Envoltorio>
    );
  }
  if (query.isError) {
    // falha de leitura (rede, sessão) não é vídeo inexistente: diz o motivo e tenta de novo
    return (
      <Envoltorio>
        <div
          role="alert"
          className="flex flex-col items-center gap-4 rounded-[20px] border border-[var(--via-border-soft)] bg-white px-6 py-10 text-center"
        >
          <p className="text-base font-medium text-[var(--via-text-primary)]">
            Não deu para abrir o vídeo
          </p>
          <p className="max-w-sm text-sm text-[var(--via-text-muted)]">
            {humanizeError(query.error instanceof Error ? query.error.message : null)}
          </p>
          <Button
            type="button"
            disabled={query.isFetching}
            aria-busy={query.isFetching || undefined}
            onClick={() => void query.refetch()}
            data-testid="linha-tentar-de-novo"
          >
            {query.isFetching ? <Spinner /> : <RotateCcw aria-hidden="true" />}
            {query.isFetching ? "Tentando…" : "Tentar de novo"}
          </Button>
        </div>
      </Envoltorio>
    );
  }
  if (!job) {
    return (
      <Envoltorio>
        <NaoAchado motivo="Ele pode ter sido excluído." />
      </Envoltorio>
    );
  }
  if (videoExcluido(job)) {
    // excluir guarda a linha (centro de custos): sem isso, a página seguiria mostrando o vídeo
    return (
      <Envoltorio>
        <NaoAchado titulo="Vídeo excluído" motivo="Os outros vídeos continuam em Vídeos." />
      </Envoltorio>
    );
  }
  if (!deLinha) {
    // vídeo do fluxo de hoje: o mesmo JobCard do painel, com o palco no centro e as
    // cenas em fileira (nada do painel some: é o mesmo componente)
    const edicao = edicaoNaLinha(job);
    const copia = copiaNaLinha.data ?? null;
    // converter é de quem criou o vídeo ou de um admin (a regra do servidor)
    const botaoDaLinha: BotaoDaLinha | null = copia
      ? {
          estado: "abrir",
          onClick: () => void navigate({ to: "/videos/$jobId", params: { jobId: copia } }),
        }
      : edicao.pode && podeUsarVersao && !copiaNaLinha.isPending
        ? {
            estado: "criar",
            ocupado: editarNaLinha.isPending,
            onClick: () => setConfirmarLinha(true),
          }
        : null;
    return (
      <Envoltorio>
        <JobCard
          key={job.id}
          job={job}
          embedded
          disposicao="linha"
          // o "+" do vídeo pronto: com as cenas separáveis, é o mesmo "Editar na linha do tempo"
          // (um caminho só: acrescentar cenas lá); sem elas, o vídeo novo que começa com este
          // num bloco (fatia 2b)
          maisNoFim={
            botaoDaLinha || (edicao.pode && podeUsarVersao)
              ? {
                  texto:
                    botaoDaLinha?.estado === "abrir"
                      ? "Abre a cópia deste vídeo na linha do tempo, para acrescentar cenas lá."
                      : "Abre este vídeo na linha do tempo, cena a cena, para acrescentar cenas. O original fica como está.",
                  // ainda conferindo se a cópia existe: o mesmo caminho (o servidor devolve a
                  // cópia que já existe, sem gastar); o "+" não troca de função no meio
                  ocupado: botaoDaLinha ? botaoDaLinha.ocupado : editarNaLinha.isPending,
                  onAdicionar: botaoDaLinha ? botaoDaLinha.onClick : () => setConfirmarLinha(true),
                }
              : {
                  texto: "Cria um vídeo novo que começa com este. O original fica como está.",
                  ocupado: continuar.isPending,
                  onAdicionar: () => setConfirmarContinuar(true),
                }
          }
          linhaDoTempo={botaoDaLinha}
          semLinha={edicao.pode ? null : edicao.motivo}
        />
        {edicao.pode ? (
          <ConfirmDialog
            open={confirmarLinha}
            onOpenChange={setConfirmarLinha}
            title="Editar este vídeo na linha do tempo?"
            description={<ConfirmacaoDaLinha edicao={edicao} />}
            confirmLabel="Criar vídeo editável"
            busyLabel="Criando…"
            onConfirm={() => irParaOVideoNovo(job.id)}
          />
        ) : null}
        <ConfirmDialog
          open={confirmarContinuar}
          onOpenChange={setConfirmarContinuar}
          title="Criar um vídeo novo a partir deste?"
          description={`O vídeo novo começa com este e recebe as cenas que você acrescentar. O original fica como está. Preparar o original custa ${textoEmReal(CUSTO_DO_PREPARO)} na sua conta do Replicate; cada cena nova mostra o custo antes de gerar.`}
          confirmLabel="Criar vídeo novo"
          busyLabel="Criando…"
          onConfirm={() => continuarDe(job.id)}
        />
      </Envoltorio>
    );
  }
  if (!linha) {
    return (
      <Envoltorio>
        <NaoAchado
          titulo="Este vídeo ainda não tem cenas"
          motivo="A primeira cena não chegou a ser pedida."
        />
      </Envoltorio>
    );
  }
  if (!cena) {
    // todas as cenas saíram do vídeo: o formulário da primeira, como num vídeo novo
    return (
      <div className="mx-auto max-w-6xl space-y-5">
        <CabecalhoDaLinha jobId={jobId} />
        <BarraDoVideo
          formato={formato}
          escolhaDoFormato={<FormatoTravado formato={formato} />}
          voz={<Pilula rotulo="Voz">{voz ? voz.name : "padrão da marca"}</Pilula>}
          legenda={<Pilula rotulo="Legenda">{legenda.ligada ? "Ligada" : "Desligada"}</Pilula>}
          direita="Formato, voz e legenda valem para o vídeo inteiro."
        />
        {travaAtivos ? <ProducoesAtivasAviso texto={travaAtivos} /> : null}
        <CenaForm
          formato={formato}
          numero={1}
          modo="nova"
          legenda={legenda.ligada}
          narracaoNa={voz?.provider === "heygen" ? "HeyGen" : "ElevenLabs"}
          vozNome={vozNome}
          limites={LIMITES_DA_LINHA}
          segundosLivres={segundosLivres(linha, LIMITES_DA_LINHA)}
          enviando={acrescentar.isPending}
          bloqueio={travaAtivos}
          referencia={referencia}
          onReferencia={mudarReferencia}
          jobId={jobId}
          onGerar={(pedido) =>
            // a confirmação com o custo fecha quando o servidor responde
            new Promise<void>((resolve) =>
              acrescentar.mutate(pedido, {
                onSuccess: (r) => {
                  if (r?.cena_id) setEscolhida(r.cena_id);
                  toast.success("A cena 1 começou.");
                },
                onError: (err) =>
                  toast.error("Não deu para acrescentar a cena", { description: err.message }),
                onSettled: () => resolve(),
              }),
            )
          }
        />
        <Trilho
          formato={formato}
          linha={linha}
          escolhida={null}
          onEscolher={() => undefined}
          escrevendo={1}
          nomeDoModelo={nome}
          agora={agora}
        />
      </div>
    );
  }

  const abrirNova = () => {
    // a leitura da referência anda no formulário aberto: trocar perderia a leitura paga
    if (travarTroca) return;
    setNova(true);
    setRefazendo(null);
    setMudarDe(null);
    palcoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const proxima = travaMais ? null : { numero: proximoNumero, onEscrever: abrirNova };
  // o "Baixar" entrega a versão do vídeo inteiro que está na tela (a tocada na lista ou a em uso)
  const paraBaixar = baixarDaVersao(naTela, mostraVersoes, arquivoDaLinha, videoCode(jobId));
  // o gasto é o total que o motor grava em job.costs (com fala, legenda e junção)
  const resumo = resumoDoVideo(linha, job.costs, job.status);
  // a cena que anda (ou a junção) sem toque do motor há mais de 15 min com a página aberta
  const paradaHa = paradaDoVideo(
    job,
    isJobActive(job) && (Boolean(cenaQueAnda(linha)) || arquivoDaLinha.estado === "juntando"),
    agora,
    appAbertoDesdeMs(),
  );

  const tirarDaFila = () =>
    cancelar.mutate(cena.id, {
      onSuccess: () => toast.success(`A cena ${numero} saiu da fila.`),
      onError: (err) =>
        toast.error("Não deu para tirar a cena da fila", { description: err.message }),
    });

  // a ordem nova vai ao servidor; a tela já mostra ela e volta se ele recusar. O Desfazer volta
  // à ordem de antes (o arquivo daquela ordem já existe: volta sem montar de novo)
  const ordenarAgora = (nova: string[], antes: string[]) => {
    setOrdemOtimista(nova);
    return ordenar.mutateAsync(nova).then(
      () => {
        setOrdemOtimista(null);
        toast.success("A cena mudou de lugar.", {
          duration: 8000,
          action: {
            label: "Desfazer",
            onClick: () =>
              ordenar.mutate(antes, {
                onError: (err) =>
                  toast.error("Não deu para desfazer", { description: err.message }),
              }),
          },
        });
      },
      (err: Error) => {
        setOrdemOtimista(null);
        toast.error("Não deu para trocar a ordem", {
          description: `${err.message} As cenas voltaram para onde estavam.`,
        });
      },
    );
  };
  const trocarOrdem = (nova: string[] | null) => {
    if (!nova) return;
    const antes = [...linha.ordem];
    if (claudeEmUso) {
      setMudancaPedida({
        titulo: "Mudar a ordem das cenas?",
        acao: "Mudar e montar de novo",
        ocupado: "Mudando…",
        fazer: () => ordenarAgora(nova, antes),
      });
      return;
    }
    void ordenarAgora(nova, antes);
  };

  // apagar não pede confirmação (não gasta e desfaz); só a cena gerando pede
  const apagarAgora = (alvo: CenaDaLinha) => {
    const n = numeroDaCena(linha, alvo.id);
    setOrdemOtimista(linha.ordem.filter((id) => id !== alvo.id));
    if (escolhida === alvo.id) setEscolhida(null);
    if (refazendo === alvo.id) setRefazendo(null);
    if (mudarDe === alvo.id) setMudarDe(null);
    return apagar.mutateAsync(alvo.id).then(
      () => {
        toast.success(`A cena ${n} saiu do vídeo.`, {
          // tempo para achar o "Desfazer"
          duration: 8000,
          action: {
            label: "Desfazer",
            onClick: () =>
              restaurar.mutate(alvo.id, {
                onSuccess: () => toast.success(`A cena ${n} voltou para o vídeo.`),
                onError: (err) =>
                  toast.error("Não deu para trazer a cena de volta", {
                    description: err.message,
                  }),
              }),
          },
        });
        setOrdemOtimista(null);
      },
      (err: Error) => {
        setOrdemOtimista(null);
        toast.error("Não deu para tirar a cena do vídeo", { description: err.message });
      },
    );
  };
  const gastando = (c: CenaDaLinha) =>
    estaRefazendo(c) ||
    c.estado === "narrando" ||
    c.estado === "gerando" ||
    c.estado === "finalizando";
  const pedirApagar = (alvo: CenaDaLinha) =>
    gastando(alvo)
      ? setConfirmarApagar({ id: alvo.id, preparo: preparandoOriginal(alvo) })
      : claudeEmUso
        ? setMudancaPedida({
            titulo: `Apagar a cena ${numeroDaCena(linha, alvo.id)}?`,
            acao: "Apagar e montar de novo",
            ocupado: "Apagando…",
            fazer: () => apagarAgora(alvo),
          })
        : void apagarAgora(alvo);
  const paraApagar = confirmarApagar ? linha.cenas[confirmarApagar.id] : null;
  // o preparo do vídeo original não gera nem cobra: a confirmação diz só que ele para
  const apagaPreparo = Boolean(paraApagar && confirmarApagar?.preparo);

  const iNaOrdem = linha.ordem.indexOf(cena.id);
  const refazerInfo = podeRefazer(cena);
  const acoesDaCena: AcoesDaCena = {
    onRefazer:
      (estado === "pronta" || estado === "falhou") && refazerInfo.pode
        ? () => {
            setRefazendo(cena.id);
            setMudarDe(null);
          }
        : undefined,
    onMudarDetalhe: podeMudarDetalhe(cena, estado, opcoesDoOriginal.data?.opcoes)
      ? () => {
          setMudarDe(cena.id);
          setRefazendo(null);
          palcoRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      : undefined,
    refazerBloqueado: !refazerInfo.pode && estado !== "gerando" ? refazerInfo.motivo : null,
    mover:
      iNaOrdem >= 0 && linha.ordem.length > 1
        ? {
            antes: iNaOrdem > 0 ? () => trocarOrdem(moverNaOrdem(linha.ordem, cena.id, -1)) : null,
            depois:
              iNaOrdem < linha.ordem.length - 1
                ? () => trocarOrdem(moverNaOrdem(linha.ordem, cena.id, 1))
                : null,
            ocupado: ordenar.isPending,
          }
        : null,
    onApagar: () => pedirApagar(cena),
    apagando: apagar.isPending && apagar.variables === cena.id,
  };

  const cancelarCena = async () => {
    // a mudança de um detalhe cancelada: a cena de antes continua no vídeo
    const eraMudanca = estaMudando(cena);
    try {
      await cancelar.mutateAsync(cena.id);
      toast.success(
        eraMudanca
          ? `A mudança da cena ${numero} foi cancelada.`
          : `A cena ${numero} foi cancelada.`,
        {
          description: eraMudanca
            ? "A cena de antes continua no vídeo."
            : "O pedido fica guardado: dá para refazer quando quiser.",
        },
      );
    } catch (err) {
      // sem a conta do Replicate a geração não para lá: o admin conecta ali mesmo
      const semConta = err instanceof ErroDaLinha && err.code === "not_connected";
      toast.error("Não deu para cancelar a cena", {
        description: err instanceof Error ? err.message : String(err),
        ...(semConta && isAdmin
          ? {
              action: {
                label: "Conectar o Replicate",
                onClick: () => openIntegration("replicate"),
              },
            }
          : {}),
      });
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <CabecalhoDaLinha
        jobId={jobId}
        acoes={
          arquivoDaLinha.estado === "sem_cenas" ? null : (
            <>
              <BaixarDaLinha
                emDia={arquivoDaLinha.estado === "em_dia" && Boolean(paraBaixar.path)}
                rotulo={paraBaixar.rotulo}
                estado={arquivoDaLinha.estado}
                esperaCena={arquivoDaLinha.esperaCena}
                juntando={juntar.isPending}
                onJuntarDeNovo={() =>
                  juntar.mutate(undefined, {
                    onSuccess: () => toast.success("Juntando as cenas de novo."),
                    onError: (err) =>
                      toast.error("Não deu para juntar as cenas", { description: err.message }),
                  })
                }
                baixando={baixar.isPending}
                onBaixar={() => {
                  if (!paraBaixar.path || baixar.isPending) return;
                  baixar.mutate(
                    { path: paraBaixar.path, nome: paraBaixar.nome },
                    {
                      onError: (err) =>
                        toast.error("Não deu para preparar o arquivo", {
                          description: humanizeError(err.message),
                        }),
                    },
                  );
                }}
              />
              {/* Publicar e Agendar pelo Zernio: vai a versão em uso */}
              <BotoesDePublicar
                job={job}
                edicao={claudeEmUso ? "em_dia" : "sem_edicao"}
                versao={claudeEmUso ? "editado" : "original"}
                arquivoEmDia={arquivoDaLinha.estado === "em_dia"}
                legenda={legendaInicial(noVideo.map((c) => linha.cenas[c.id]?.fala))}
                assinatura={assinaturaDoVideo(
                  noVideo.map((c) => ({
                    id: c.id,
                    fala: linha.cenas[c.id]?.fala,
                    pedido: linha.cenas[c.id]?.pedido,
                  })),
                )}
                onConcluido={setPublicado}
              />
            </>
          )
        }
      />
      <PublicacoesDoVideo job={job} concluido={publicado} />
      <BarraDoVideo
        formato={formato}
        escolhaDoFormato={<FormatoTravado formato={formato} />}
        voz={<Pilula rotulo="Voz">{voz ? voz.name : "padrão da marca"}</Pilula>}
        legenda={<Pilula rotulo="Legenda">{legenda.ligada ? "Ligada" : "Desligada"}</Pilula>}
        direita={
          resumo ? (
            <span className="block text-[13px]">
              <span className="block font-medium text-[var(--via-text-primary)]">{resumo}</span>
              {mostraVersoes && emUso ? (
                // a versão em uso do vídeo inteiro (as cenas e o resumo acima são das cenas de agora)
                <span className="block" data-testid="linha-resumo-edicao">
                  Em uso: {tituloDaVersao(emUso).replace("Versão", "versão")}
                </span>
              ) : null}
            </span>
          ) : (
            "Formato, voz e legenda valem para o vídeo inteiro."
          )
        }
      />
      {(nova || emRefazer || emMudar) && travaAtivos ? (
        <ProducoesAtivasAviso texto={travaAtivos} />
      ) : null}

      {/* sem toque do motor há mais de 15 min com a página aberta: o aviso e "Tentar agora" */}
      {paradaHa ? (
        <AvisoDeParada
          ha={paradaHa}
          onTentar={async () => {
            const ok = await kickDirector();
            if (ok) toast.info("Retomando. O vídeo deve andar em instantes.");
            else toast.error("Não deu para retomar agora. Tente de novo em um minuto.");
            // relê o vídeo: o aviso some sem esperar o Realtime
            await queryClient.invalidateQueries({ queryKey: ["director-jobs"] });
            return ok;
          }}
        />
      ) : null}
      {/* as versões do vídeo ficam ao lado do palco na tela larga (embaixo no celular e com o
          formulário de cena aberto, que precisa da largura) */}
      <div
        className={
          mostraVersoes && !nova && !emRefazer && !emMudar
            ? "grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]"
            : "space-y-5"
        }
      >
        <div ref={palcoRef} className="scroll-mt-4">
          {nova ? (
            <CenaForm
              key={`nova-${proximoNumero}`}
              formato={formato}
              numero={proximoNumero}
              modo="nova"
              legenda={legenda.ligada}
              narracaoNa={voz?.provider === "heygen" ? "HeyGen" : "ElevenLabs"}
              vozNome={vozNome}
              anterior={anteriorDoForm}
              quadroAnteriorUrl={quadroAnterior ? urls[quadroAnterior] : null}
              limites={LIMITES_DA_LINHA}
              segundosLivres={segundosLivres(linha, LIMITES_DA_LINHA)}
              enviando={acrescentar.isPending}
              bloqueio={travaAtivos ?? travaMais}
              motivoDoBloqueio={travaMais}
              aviso={origemTemTrilha ? "A cena nova entra sem a trilha do vídeo original." : null}
              referencia={referencia}
              onReferencia={mudarReferencia}
              jobId={jobId}
              onTravarTroca={setTravarTroca}
              onCancelar={() => setNova(false)}
              onGerar={(pedido) => {
                // a cena nova entra no fim da fila: espera a última que já estava nela
                const ultima = fimDaFila(linha);
                return new Promise<void>((resolve) =>
                  acrescentar.mutate(pedido, {
                    onSuccess: (r) => {
                      setNova(false);
                      if (r?.cena_id) setEscolhida(r.cena_id);
                      toast.success(
                        ultima
                          ? `A cena ${proximoNumero} entrou na fila.`
                          : `A cena ${proximoNumero} começou.`,
                        ultima
                          ? {
                              description: `Começa quando a cena ${numeroDaCena(linha, ultima.id)} terminar.`,
                            }
                          : undefined,
                      );
                    },
                    onError: (err) =>
                      toast.error("Não deu para acrescentar a cena", { description: err.message }),
                    onSettled: () => resolve(),
                  }),
                );
              }}
            />
          ) : emRefazer ? (
            <CenaForm
              // a cena refeita recomeça o formulário com o pedido guardado dela
              key={`refazer-${cena.id}`}
              formato={formato}
              numero={numero}
              modo={estado === "pronta" ? "melhorar" : "refazer"}
              inicial={pedidoDaCena(cena, formato)}
              falaMedida={
                cena.narracao && cena.fala_s != null
                  ? { fala: cena.fala, segundos: cena.fala_s }
                  : null
              }
              aviso={
                estado === "pronta"
                  ? "Mude o que quiser: a cena é gerada de novo a partir do mesmo começo. A cena de agora fica até a nova chegar, e dá para voltar a ela."
                  : null
              }
              legenda={cena.legenda}
              narracaoNa={voz?.provider === "heygen" ? "HeyGen" : "ElevenLabs"}
              vozNome={vozNome}
              imagemSalvaUrl={imagemGuardada ? urls[imagemGuardada] : null}
              anterior={anteriorDoForm}
              quadroAnteriorUrl={quadroAnterior ? urls[quadroAnterior] : null}
              limites={LIMITES_DA_LINHA}
              segundosLivres={segundosLivresParaRefazer(linha, cena.id, LIMITES_DA_LINHA)}
              enviando={refazer.isPending}
              bloqueio={travaAtivos}
              referencia={referencia}
              onReferencia={mudarReferencia}
              jobId={jobId}
              onTravarTroca={setTravarTroca}
              onCancelar={() => setRefazendo(null)}
              onGerar={(pedido) =>
                new Promise<void>((resolve) =>
                  refazer.mutate(
                    { cenaId: cena.id, cena: pedido },
                    {
                      onSuccess: () => {
                        setRefazendo(null);
                        toast.success(
                          estado === "pronta"
                            ? `A cena ${numero} está sendo gerada de novo. A de agora fica até a nova chegar.`
                            : `A cena ${numero} entrou na fila de novo.`,
                        );
                      },
                      onError: (err) =>
                        toast.error("Não deu para refazer a cena", { description: err.message }),
                      onSettled: () => resolve(),
                    },
                  ),
                )
              }
            />
          ) : emMudar ? (
            <MudarDetalheForm
              key={`mudar-${cena.id}`}
              jobId={jobId}
              formato={formato}
              cena={cena}
              numero={numero}
              clipeUrl={cena.pronta ? urls[cena.pronta] : undefined}
              enviando={corrigir.isPending}
              bloqueio={travaAtivos}
              onCancelar={() => setMudarDe(null)}
              onMudar={({ texto, modelId }) =>
                // a confirmação com o custo espera a resposta do servidor
                new Promise<void>((resolve) =>
                  corrigir.mutate(
                    { cenaId: cena.id, texto, modelId },
                    {
                      onSuccess: () => {
                        // o palco segue nesta cena, agora com a mudança andando
                        setEscolhida(cena.id);
                        setMudarDe(null);
                        toast.success(
                          `Mudando um detalhe da cena ${numero}. A de agora fica até a mudada chegar.`,
                        );
                      },
                      onError: (err) =>
                        toast.error("Não deu para mudar a cena", { description: err.message }),
                      onSettled: () => resolve(),
                    },
                  ),
                )
              }
            />
          ) : estado === "gerando" && preparandoOriginal(cena) ? (
            <PalcoPreparandoOriginal formato={formato} codigo={origem?.codigo ?? null} />
          ) : estado === "gerando" && estaRefazendo(cena) ? (
            <PalcoRefazendo
              formato={formato}
              cena={cena}
              numero={numero}
              emUsoUrl={(() => {
                const p = emUsoDaCena(cena)?.pronta;
                return p ? urls[p] : undefined;
              })()}
              esperaCena={esperaPor(linha, cena.id)}
              nomeDoModelo={nome(cena.modelo.id)}
              vozNome={vozNome}
              agora={agora}
              comeco={comecoDaCena(linha, cena, agora)}
              onCancelarNova={cancelarCena}
              proxima={proxima}
            />
          ) : estado === "gerando" && esperaPor(linha, cena.id) != null ? (
            <PalcoNaFila
              formato={formato}
              cena={cena}
              numero={numero}
              esperaCena={esperaPor(linha, cena.id)!}
              nomeDoModelo={nome(cena.modelo.id)}
              tirando={cancelar.isPending}
              onTirar={tirarDaFila}
              proxima={proxima}
            />
          ) : estado === "gerando" ? (
            <PalcoGerando
              formato={formato}
              cena={cena}
              numero={numero}
              nomeDoModelo={nome(cena.modelo.id)}
              vozNome={vozNome}
              agora={agora}
              comeco={comecoDaCena(linha, cena, agora)}
              onCancelar={cancelarCena}
              proxima={proxima}
              fundoUrl={fundoDaGerando ? urls[fundoDaGerando] : null}
              esperaCena={esperaNaConversao(linha, cena.id)}
            />
          ) : estado === "falhou" ? (
            <PalcoFalhou
              formato={formato}
              cena={cena}
              numero={numero}
              motivo={motivoDaFalha(cena, job.error)}
              // o original que não ficou pronto: "Tentar de novo" prepara ele de novo neste vídeo
              original={ehCenaOriginal(cena) ? { tentando: tentarOriginal.isPending } : null}
              // a cena que veio do vídeo do Diretor: "Tentar de novo" refaz só o acabamento
              acabamento={
                cenaDaConversao(cena)
                  ? {
                      tentando: tentarAcabamento.isPending,
                      onGerarDeNovo: () => setRefazendo(cena.id),
                    }
                  : null
              }
              onRefazer={() =>
                ehCenaOriginal(cena)
                  ? tentarOriginal.mutate(cena.id, {
                      onSuccess: () =>
                        toast.success("O vídeo original está sendo preparado de novo."),
                      onError: (err) =>
                        toast.error("Não deu para preparar o vídeo original de novo", {
                          description: err.message,
                        }),
                    })
                  : cenaDaConversao(cena)
                    ? setConfirmarAcabamento(cena.id)
                    : setRefazendo(cena.id)
              }
            />
          ) : (
            <PalcoPronta
              // todo toque numa cena pronta do trilho abre o palco nela em "Só esta cena",
              // mesmo a que já estava no palco (o toque recomeça o palco); sem escolha, o
              // vídeo inteiro
              key={`${cena.id}:${toquesNoTrilho}`}
              modoInicial={escolhida === cena.id ? "cena" : "inteiro"}
              formato={formato}
              cena={cena}
              numero={numero}
              prontas={noVideo.map((c) => ({
                id: c.id,
                numero: c.numero,
                url: c.path ? urls[c.path] : undefined,
              }))}
              arquivo={{
                estado: arquivoDaLinha.estado,
                url: arquivoDaLinha.path ? urls[arquivoDaLinha.path] : undefined,
                erro: arquivoDaLinha.erro,
                esperaCena: arquivoDaLinha.esperaCena,
              }}
              proxima={proxima ? { numero: proxima.numero, onAdicionar: abrirNova } : null}
              travaDoMais={travaMais}
              chegouAgora={chegou === cena.id}
              // outra cena sendo feita: a frase e o próximo passo falam do andamento do vídeo
              andamento={andamentoDoVideo(linha, job.status)}
              versao={
                mostraVersoes && naTela
                  ? {
                      selo: tituloDaVersao(naTela),
                      doArquivo: naTela.path === arquivoDaLinha.path,
                      url: urls[naTela.path],
                      chegouAgora:
                        edicaoChegou && edicaoChegou === naTela.chave
                          ? {
                              titulo: `A versão ${naTela.numero} chegou do seu Claude`,
                              detalhe:
                                "Ela já está em uso: é a que você baixa e publica. As outras ficam em “Versões do vídeo”. Próximo: assista e baixe no topo da página.",
                            }
                          : usouAgora && usouAgora === naTela.chave && naTela.emUso
                            ? {
                                titulo: `Versão ${naTela.numero} em uso`,
                                detalhe:
                                  "É ela que você baixa e publica. Próximo: assista e baixe no topo da página.",
                              }
                            : null,
                      relato: naTela.relato,
                    }
                  : null
              }
              montagem={montagem}
            />
          )}
        </div>
        <VersoesDoVideo
          versoes={versoes}
          vendo={naTela?.chave ?? null}
          onVer={verVersao}
          onUsar={(v) =>
            usarVersao.mutate(v.editId ? { editId: v.editId } : { path: v.path }, {
              onSuccess: (r) => {
                setUsouAgora(v.chave);
                toast.success(`A versão ${v.numero} está em uso.`, {
                  description: r.restaurou
                    ? "É a que você baixa e publica. As cenas da linha do tempo voltaram às desta versão."
                    : "É a que você baixa e publica. As cenas da linha do tempo continuam as de agora.",
                });
              },
              onError: (err) =>
                toast.error("Não deu para usar esta versão", {
                  description: humanizeError(err.message),
                }),
            })
          }
          usando={
            usarVersao.isPending
              ? (versoes.find((v) =>
                  usarVersao.variables && "editId" in usarVersao.variables
                    ? v.editId === usarVersao.variables.editId
                    : v.tipo === "montagem" &&
                      v.path === (usarVersao.variables as { path: string } | undefined)?.path,
                )?.chave ?? null)
              : null
          }
          podeUsar={podeUsarVersao}
          travado={
            cenaQueAnda(linha) || arquivoDaLinha.estado === "juntando"
              ? "Espere as cenas terminarem para trocar a versão em uso."
              : null
          }
          cenasDiferentes={Boolean(
            emUso &&
            arquivoDaLinha.estado === "em_dia" &&
            (emUso.tipo === "claude" ? emUso.base : emUso.path) !== arquivoDaLinha.path,
          )}
        />
      </div>

      <Trilho
        formato={formato}
        linha={linha}
        escolhida={nova ? null : cena.id}
        travado={
          travarTroca ? "Espere a leitura da referência terminar para trocar de cena." : null
        }
        onEscolher={(id) => {
          // a leitura da referência anda no formulário aberto: trocar perderia a leitura paga
          if (travarTroca) return;
          setEscolhida(id);
          setToquesNoTrilho((n) => n + 1);
          setRefazendo(null);
          setMudarDe(null);
          setNova(false);
          // o efeito da versão editada que chegou (e o do vídeo montado) não volta ao trocar de cena
          setEdicaoChegou(null);
          setMontagem(null);
          // a cena vista no palco deixa de acender no trilho
          setRecemProntas((r) => {
            if (!r.has(id)) return r;
            const resto = new Set(r);
            resto.delete(id);
            return resto;
          });
        }}
        nomeDoModelo={nome}
        agora={agora}
        statusDoVideo={job.status}
        mais={{ numero: proximoNumero, aberto: nova, trava: travaMais, onAbrir: abrirNova }}
        recemProntas={recemProntas}
        onSoltar={(arrastada, alvo) => trocarOrdem(soltarNaOrdem(linha.ordem, arrastada, alvo))}
        codigoDaOrigem={origem?.codigo ?? null}
      />
      {!nova && !emRefazer && !emMudar ? (
        <CenaDetalhe
          cena={cena}
          numero={numero}
          nomeDoModelo={nome}
          vozNome={vozNome}
          acoes={acoesDaCena}
          topo={
            ehCenaOriginal(cena) && origem ? (
              <>
                <OrigemDaCena>
                  Veio do vídeo{" "}
                  <Link
                    to="/videos/$jobId"
                    params={{ jobId: origem.jobId }}
                    className="font-medium text-[var(--via-text-primary)] underline underline-offset-2"
                  >
                    {origem.codigo ?? "de antes"}
                  </Link>
                  . O original fica como está.
                </OrigemDaCena>
                {origem.barras ? (
                  <p
                    className="text-sm text-[var(--via-text-muted)]"
                    data-testid="linha-origem-barras"
                  >
                    O vídeo original tem outra proporção: ele entra com faixas para caber neste
                    formato.
                  </p>
                ) : null}
              </>
            ) : cena.veio_de && origem ? (
              // a cena veio das cenas de um vídeo do Diretor ("Editar na linha do tempo")
              <div className="space-y-1" data-testid="linha-veio-do-diretor">
                <p className="text-sm text-[var(--via-text-body)]">
                  Cena {cena.veio_de.cena} do vídeo{" "}
                  <Link
                    to="/videos/$jobId"
                    params={{ jobId: origem.jobId }}
                    className="font-medium text-[var(--via-text-primary)] underline underline-offset-2"
                  >
                    {origem.codigo ?? "de antes"}
                  </Link>
                  . O original fica como está.
                </p>
                {cena.modelo.provedor === "higgsfield" ? (
                  <p className="text-sm text-[var(--via-text-muted)]">
                    Feita no Higgsfield. “Gerar de novo” e “Mudar um detalhe” usam os modelos do
                    Replicate da linha do tempo.
                  </p>
                ) : null}
              </div>
            ) : null
          }
          avisoDoComeco={avisoDoComeco(linha, cena.id)}
          versoes={versoesProntas(cena)}
          onVoltarVersao={(indice) => {
            const voltarAgora = () =>
              voltar.mutateAsync({ cenaId: cena.id, versao: indice }).then(
                () => toast.success(`A cena ${numero} voltou para a versão escolhida.`),
                (err: Error) =>
                  toast.error("Não deu para voltar para esta versão", {
                    description: err.message,
                  }),
              );
            if (claudeEmUso) {
              setMudancaPedida({
                titulo: `Voltar a cena ${numero} à versão escolhida?`,
                acao: "Voltar e montar de novo",
                ocupado: "Voltando…",
                fazer: voltarAgora,
              });
              return;
            }
            void voltarAgora();
          }}
          voltandoVersao={voltar.isPending ? (voltar.variables?.versao ?? null) : null}
        />
      ) : null}
      {/* a cena que veio do vídeo do Diretor e falhou no acabamento: só o acabamento de novo */}
      <ConfirmDialog
        open={Boolean(confirmarAcabamento)}
        onOpenChange={(aberto) => (aberto ? undefined : setConfirmarAcabamento(null))}
        title={`Tentar de novo a cena ${confirmarAcabamento ? numeroDaCena(linha, confirmarAcabamento) : ""}?`}
        description={(() => {
          const alvo = confirmarAcabamento ? linha.cenas[confirmarAcabamento] : null;
          const usd = alvo
            ? custoDeEditarNaLinha({
                cenas: [alvo.seg],
                segundosComLegenda: alvo.legenda && alvo.fala.trim() ? alvo.seg : 0,
              }) + (linha.ordem.length > 1 ? USD_JUNCAO : 0)
            : 0;
          return `Só a legenda e o tamanho da cena rodam de novo, com o clipe e a fala do vídeo original: nada é gerado de novo. Custa cerca de ${formatCusto(usd)} na sua conta do Replicate e leva uns ${MINUTOS_POR_CENA} minutos com o app aberto.`;
        })()}
        confirmLabel="Tentar de novo"
        busyLabel="Enviando…"
        onConfirm={() =>
          confirmarAcabamento
            ? tentarAcabamento
                .mutateAsync(confirmarAcabamento)
                .then(() => {
                  toast.success("A cena está sendo finalizada de novo.");
                  setConfirmarAcabamento(null);
                })
                .catch((err: Error) =>
                  toast.error("Não deu para tentar a cena de novo", {
                    description: humanizeError(err.message),
                  }),
                )
            : Promise.resolve()
        }
      />
      {/* o vídeo pronto: o mesmo bloco do vídeo inteiro de Vídeos (pedido ao seu Claude) */}
      <ConfirmDialog
        open={Boolean(mudancaPedida)}
        onOpenChange={(aberto) => (aberto ? undefined : setMudancaPedida(null))}
        title={mudancaPedida?.titulo ?? ""}
        description={avisoDaVersaoEmUso(edicaoEmUso)}
        confirmLabel={mudancaPedida?.acao ?? ""}
        busyLabel={mudancaPedida?.ocupado ?? ""}
        onConfirm={() =>
          mudancaPedida ? mudancaPedida.fazer().then(() => undefined) : Promise.resolve()
        }
      />
      <ConfirmDialog
        open={Boolean(paraApagar)}
        onOpenChange={(aberto) => (aberto ? undefined : setConfirmarApagar(null))}
        title={
          apagaPreparo
            ? "Parar o preparo do vídeo original?"
            : `Apagar a cena ${paraApagar ? numeroDaCena(linha, paraApagar.id) : ""}?`
        }
        description={
          apagaPreparo
            ? "O preparo para. O vídeo original fica como está. A cena sai deste vídeo; logo depois, dá para desfazer."
            : paraApagar && preparandoParaEdicao(paraApagar)
              ? "O preparo dela para e a cena sai deste vídeo. O vídeo original fica como está. Logo depois, dá para desfazer."
              : "Ela está sendo gerada: a geração para e o que o provedor já cobrou pode não voltar. Logo depois, dá para desfazer."
        }
        confirmLabel={apagaPreparo ? "Parar o preparo" : "Apagar cena"}
        busyLabel={apagaPreparo ? "Parando…" : "Apagando…"}
        onConfirm={() => (paraApagar ? apagarAgora(paraApagar) : Promise.resolve())}
      />
      {/* com o formulário de cena aberto, o bloco sai (uma tarefa e um navy por vez) */}
      {job.status === "done" && job.artifacts?.final && !nova && !emRefazer && !emMudar ? (
        <div className="rounded-[20px] border border-[var(--via-border-soft)] bg-white px-5 py-4 sm:px-6 [&>section]:border-t-0 [&>section]:pt-0">
          {/* a ação navy da página é a do palco: o "Copiar pedido" sai em outline. O palco
              toca a versão do vídeo inteiro e mostra lá o efeito de quando a edição chega */}
          <VideoEditor
            job={job}
            cena={null}
            cenas={null}
            acaoDiscreta
            // o Claude edita o vídeo pronto (cortes, zoom, legenda, música): mudar o que
            // aparece numa cena é no detalhe dela (mudar um detalhe ou gerar de novo)
            dicaDaCena="Para mudar o que aparece numa cena, toque nela na linha do tempo: “Mudar um detalhe” mantém o resto do clipe; “Gerar de novo” cria outro."
            versaoNaTela={
              claudeEmUso
                ? "edited"
                : versoes.some((v) => v.tipo === "claude")
                  ? "original"
                  : "sem_versao_nova"
            }
            // o palco da cena pronta mostra o que ficou de fora com a versão do Claude tocando
            deForaNoPalco={
              palcoNaPronta && naTela?.tipo === "claude" && Boolean(naTela.relato?.deFora.length)
            }
          />
        </div>
      ) : null}
    </div>
  );
}

/**
 * "Baixar" junto do código: o arquivo do vídeo inteiro, só quando ele está em dia
 * com as cenas prontas. Fora disso, desabilitado com o estado do arquivo ao lado
 * (vale nos dois modos do palco): juntando, esperando a fila, ou a junção que
 * falhou, com "Juntar de novo".
 */
function BaixarDaLinha({
  emDia,
  rotulo,
  estado,
  esperaCena,
  juntando,
  onJuntarDeNovo,
  baixando,
  onBaixar,
}: {
  emDia: boolean;
  /** "Baixar", ou qual versão do vídeo inteiro ("Baixar a versão editada", "Baixar o original") */
  rotulo: string;
  estado: EstadoDoArquivo;
  esperaCena: number | null;
  /** "Juntar de novo" está indo ao servidor */
  juntando: boolean;
  onJuntarDeNovo: () => void;
  baixando: boolean;
  onBaixar: () => void;
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!emDia || baixando}
        aria-busy={baixando || undefined}
        aria-describedby={emDia ? undefined : "linha-arquivo-estado"}
        onClick={onBaixar}
        data-testid="linha-baixar"
      >
        {baixando ? <Spinner /> : <Download aria-hidden="true" />}
        {baixando ? "Preparando…" : rotulo}
      </Button>
      {emDia ? null : (
        <span
          id="linha-arquivo-estado"
          className="inline-flex items-center gap-1.5 text-sm text-[var(--via-text-muted)]"
          role="status"
          data-testid="linha-arquivo-estado"
        >
          {estado === "juntando" ? (
            <>
              <Spinner className="size-3.5 text-[var(--via-navy)]" />
              Juntando as cenas…
            </>
          ) : estado === "esperando" ? (
            esperaCena ? (
              `Espera a cena ${esperaCena} terminar.`
            ) : (
              "Espera a cena da fila terminar."
            )
          ) : (
            "As cenas não foram juntadas."
          )}
        </span>
      )}
      {!emDia && estado === "falhou" ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={juntando}
          aria-busy={juntando || undefined}
          onClick={onJuntarDeNovo}
          data-testid="linha-juntar-de-novo"
        >
          {juntando ? <Spinner /> : <RotateCcw aria-hidden="true" />}
          {juntando ? "Juntando…" : "Juntar de novo"}
        </Button>
      ) : null}
    </span>
  );
}

/** Topo de página que vale para qualquer vídeo (carregando, erro, fluxo de hoje). */
function Envoltorio({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <CabecalhoDaLinha titulo="Vídeo" descricao="Veja o vídeo, as cenas e o que dá para mudar." />
      {children}
    </div>
  );
}

/** Vídeo que não abre aqui: o motivo e a saída. */
function NaoAchado({
  titulo = "Vídeo não encontrado",
  motivo,
}: {
  titulo?: string;
  motivo: string;
}) {
  return (
    <div className="flex flex-col items-center gap-4 rounded-[20px] border border-[var(--via-border-soft)] bg-white px-6 py-10 text-center">
      <p className="text-base font-medium text-[var(--via-text-primary)]">{titulo}</p>
      <p className="max-w-sm text-sm text-[var(--via-text-muted)]">{motivo}</p>
      <Button asChild>
        <Link to="/videos">Ver meus vídeos</Link>
      </Button>
    </div>
  );
}

/**
 * O que a confirmação de "Editar na linha do tempo" diz antes do clique: o que acontece, o
 * custo (o acabamento de cada cena e a junção, no Replicate), o tempo e o que não vai junto.
 */
function ConfirmacaoDaLinha({ edicao }: { edicao: Extract<EdicaoNaLinha, { pode: true }> }) {
  const n = edicao.cenas.length;
  const rotulo = (texto: string) => (
    <span className="font-medium text-[var(--via-text-primary)]">{texto}</span>
  );
  return (
    <div className="space-y-2" data-testid="confirmar-linha">
      <p>
        Cria um vídeo novo, editável cena a cena: dá para mover, apagar, gerar de novo e mudar um
        detalhe de cada cena. O original fica como está.
      </p>
      <p>
        {rotulo("Custo:")} cerca de {formatCusto(custoDeEditarNaLinha(edicao))} na sua conta do
        Replicate, para pôr a legenda em {n === 1 ? "1 cena" : `cada uma das ${n} cenas`}
        {n > 1 ? " e juntar o vídeo" : ""}. Nada é gerado de novo.
      </p>
      <p>
        {rotulo("Tempo:")} cerca de {minutosDeEditarNaLinha(n)} min com o app aberto. As cenas ficam
        prontas uma a uma, e dá para sair da tela.
      </p>
      {edicao.trilha ? (
        <p>
          {rotulo("Trilha:")} a trilha sonora não vai junto. Dá para pôr de novo em “O que mudar
          neste vídeo”, no vídeo novo.
        </p>
      ) : null}
      {edicao.editado ? (
        <p>
          A edição feita pelo seu Claude neste vídeo não vai junto: a cópia parte das cenas. Dá para
          pedir de novo no vídeo novo.
        </p>
      ) : null}
      {edicao.higgsfield ? (
        <p>
          As cenas foram feitas no Higgsfield. Para gerar de novo ou mudar um detalhe de uma cena, a
          linha do tempo usa os modelos do Replicate.
        </p>
      ) : null}
    </div>
  );
}
