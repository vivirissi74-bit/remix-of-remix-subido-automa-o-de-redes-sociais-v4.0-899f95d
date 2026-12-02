import { Link } from "@tanstack/react-router";
import { ImagePlus, Undo2, X } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
} from "react";

import { AiChoiceLine } from "@/components/ai-choice-line";
import { DEFAULT_PROVIDER, DRIVER_BRAND, modelShortLabel } from "@/components/ai-role-grid";
import { slidesSaemComoImagem } from "@/components/criar/gerar-gate";
import { PromptField } from "@/components/prompt/prompt-tools";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FeedbackLabel, SuccessBurst, SuccessCheck } from "@/components/ui/feedback";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { CustoLinha } from "@/components/video/custo-linha";
import { useAppSetting, type AiProviders } from "@/hooks/use-app-settings";
import { getAdaptedFields, type ContentPiece } from "@/hooks/use-content-pieces";
import { useEditSlide, type EdicaoDeSlides } from "@/hooks/use-edit-slide";
import { useFlash } from "@/hooks/use-feedback";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { humanizeError } from "@/lib/humanize-error";
import {
  arteServe,
  custoDoInteiro,
  EM_TEMPO_DA_IMAGEM_NOVA,
  IA_QUE_CRIA_O_SLIDE,
  slideComoImagem,
  temRegistroDoInteiro,
  TEMPO_DA_IMAGEM_NOVA,
  tempoDasImagensEmTodos,
  type SlideComInteiro,
} from "@/lib/inteiro";
import { nomeDoModeloDeImagem } from "@/lib/modelo-de-imagem";
import { REDESENHO_DEMORA } from "@/lib/redesenho-da-edicao";
import {
  acessoAoSlide,
  avisoDeChamadas,
  avisoSoAdmin,
  caminhoDoTexto,
  confirmacaoDeTodos,
  estadoDaFotoPedida,
  FOTO_DEMORANDO,
  fotoEmConferencia,
  fraseDaFotoQueNaoAtendeu,
  fraseDaSegundaFoto,
  fraseDoQueAIaViu,
  fraseFinal,
  pedeConfirmacaoDeTodos,
  pedidoDoQueFaltou,
  PROXIMO_DA_FOTO_QUE_NAO_ATENDEU,
  loteParado,
} from "@/lib/slide-edit";
import {
  blobParaBase64,
  escolherArquivos,
  IMAGENS_MAX,
  LIMITES_DA_IMAGEM,
  reduzirImagem,
  TIPOS_DE_IMAGEM,
} from "@/lib/slide-edit-images";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// "O que mudar neste slide": UM campo muda o slide inteiro (decisão de
// 12/11/2026). Texto (reescrever, encurtar, trocar), foto (nova pela IA, da
// marca, a que a pessoa colocou no pedido ou uma nova a partir dela), layout
// (mover, redimensionar, alinhar, camada, letra, cor, fonte) e elementos de
// design (ícone desenhado pela IA, seta, sublinhado, aspas, moldura, botão,
// linha, marcador). Quem faz é a IA de Texto de Ajustes › IA, pelo servidor, na
// hora (edge edit-slide); a foto nova sai depois pela IA de Imagem.
//
// O campo é o shell (13/11/2026): leva à IA o slide como está na tela e as
// imagens que a pessoa arrastou, colou ou escolheu (até 3, dentro do campo).
// Depois de aplicar, a tela captura o slide de novo e a IA confere se o pedido
// foi atendido, com no máximo uma correção automática. Foto criada a partir de
// outra (14/11/2026): quando ela termina, a IA confere se a foto atendeu o
// pedido; se não, a foto é pedida mais uma vez e, se ainda não atender, a tela
// diz isso logo abaixo do que mudou, com o próximo passo. Nesse intervalo o campo
// e o Desfazer ficam ocupados. O mesmo campo aplica o
// pedido em "Todos os slides", um a um. "Desfazer" volta o slide inteiro como
// estava antes do pedido (ou todos os slides da rodada).
//
// Slide que é imagem (peça de modelo, 16/11/2026): o mesmo campo muda o slide, e a
// mudança sai numa imagem nova, em segundo plano (de 2 a 4 minutos, com a arte). A linha da
// imagem (modelo, teto de imagens da cota e custo) aparece antes do clique. Com
// a IA de imagem que não muda imagem, o campo fica parado e diz o que escolher.
//
// Este componente é remontado a cada troca de slide: aqui ficam só o texto e as
// imagens do campo. O pedido em andamento, a conferência, os resultados e a
// rodada vivem na página (useEdicaoDeSlides), para trocar de slide no meio não
// perder nada nem deixar dois pedidos se misturarem.
// ---------------------------------------------------------------------------

const PEDIDO_MAX = 1000;

/** Pedido antigo ao Claude ainda gravado na peça (antes de 12/11/2026). */
interface PedidoAntigo {
  index: number;
  instrucao: string;
  erro?: string;
}

interface ImagemDoPedido {
  id: string;
  nome: string;
  base64: string;
  /** endereço local da miniatura (liberado ao tirar a imagem) */
  url: string;
}

type Alcance = "este" | "todos";

export function SlideEditor({
  piece,
  index,
  unidade,
  indices,
  edicao,
  pausadoPor,
}: {
  piece: ContentPiece;
  index: number;
  /** "slide" ou "quadro". */
  unidade: string;
  /** Os índices de todas as unidades da peça, na ordem (para "Todos os slides"). */
  indices: number[];
  /**
   * A edição dos slides, guardada na página (o campo é remontado a cada troca de
   * slide): o pedido em andamento, a conferência, o resultado de cada slide e a
   * rodada de "Todos os slides".
   */
  edicao: EdicaoDeSlides;
  /**
   * Outro trabalho da peça que não deixa mudar o slide agora (a peça inteira
   * sendo criada como imagem, ou a mudança deste slide saindo): o campo e o
   * Desfazer ficam travados, com a frase.
   */
  pausadoPor?: string;
}) {
  const [pedido, setPedido] = useState("");
  const [imagens, setImagens] = useState<ImagemDoPedido[]>([]);
  const [lendoImagens, setLendoImagens] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [erroDasImagens, setErroDasImagens] = useState<string | null>(null);
  const [alcance, setAlcance] = useState<Alcance>("este");
  const [busy, setBusy] = useState(false);
  const [confirmando, setConfirmando] = useState<
    "editar" | "desfazer" | "todos" | "desfazer-todos" | null
  >(null);
  const [cancelandoAntigo, setCancelandoAntigo] = useState(false);
  const [flashOn, flash] = useFlash(2000);
  const arquivoRef = useRef<HTMLInputElement>(null);
  const montado = useRef(true);
  const imagensRef = useRef(imagens);
  imagensRef.current = imagens;
  const edit = useEditSlide(piece.id);
  const providers = useAppSetting<AiProviders>("ai_providers");
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();

  useEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
      for (const imagem of imagensRef.current) URL.revokeObjectURL(imagem.url);
    };
  }, []);

  const adapted = getAdaptedFields(piece);
  const lote = adapted.slide_images_job;
  // lote parado (a função caiu): não trava o editor; a página retoma ou mostra a falha
  const gerando = lote?.status === "running" && !loteParado(lote, Date.now());
  const pilha = (piece.adapted_content.edicoes as Record<string, unknown[]> | undefined)?.[index];
  const antigoDaPeca = piece.adapted_content.pedido_claude as PedidoAntigo | undefined;
  const antigo = antigoDaPeca && antigoDaPeca.index === index ? antigoDaPeca : null;
  const foraDaRevisao = piece.status !== "draft";
  const acesso = acessoAoSlide(piece.status, isAdmin);
  const pedidoValido = pedido.trim().length > 0;
  const rodada = edicao.rodada;
  const feito = edicao.resultados[index] ?? null;
  const erro = edicao.erros[index] ?? null;
  // o pedido em andamento é deste slide, ou de outro (a pessoa trocou de slide no meio)
  const etapa = edicao.emVoo?.index === index ? edicao.emVoo.etapa : null;
  const slideOcupado =
    edicao.emVoo?.index ?? edicao.conferindo ?? edicao.desfazendo ?? edicao.conferindoFoto;
  const emOutroSlide =
    slideOcupado !== null && slideOcupado !== undefined && slideOcupado !== index;
  const ocupado =
    edicao.ocupado || edit.isPending || gerando || busy || lendoImagens || Boolean(pausadoPor);
  const Unidade = unidade === "quadro" ? "Quadro" : "Slide";
  const plural = unidade === "quadro" ? "quadros" : "slides";
  const temTodos = indices.length > 1;
  const iaDeTexto = providers.data?.generator ?? DEFAULT_PROVIDER;
  const iaDeImagem = providers.data?.image ?? DEFAULT_PROVIDER;
  const emTodos = alcance === "todos" && temTodos;
  // o slide que é imagem (peça de modelo com registro em `inteiros`): a mudança sai numa imagem nova
  const slideDaPeca =
    piece.channel_type === "instagram_carousel"
      ? (adapted.slides?.find((s) => s.index === index) as SlideComInteiro | undefined)
      : undefined;
  const comRegistro = temRegistroDoInteiro(slideDaPeca);
  // o slide em camadas sobre a arte também muda pela imagem (edit-slide, rota 'imagem')
  const imagemVale = slideComoImagem(slideDaPeca);
  // a IA de imagem de Ajustes › IA cria e muda slide como imagem
  const imagemCria = slidesSaemComoImagem(providers.data?.image);
  // o slide é imagem e a IA de imagem escolhida não muda imagem: o campo fica parado
  const semImagemQueMuda = !providers.isLoading && imagemVale && !imagemCria;
  // "Todos os slides": quantos do alcance são imagem (cada um sai numa imagem nova, de 2 a 4 minutos)
  const imagensNoAlcance =
    piece.channel_type === "instagram_carousel" && imagemCria
      ? (adapted.slides ?? []).filter(
          (s) => indices.includes(s.index) && temRegistroDoInteiro(s as SlideComInteiro),
        ).length
      : 0;
  const nomeDaImagem = nomeDoModeloDeImagem(iaDeImagem);

  // "Slide atualizado" no botão só quando a conferência termina bem (nunca com "ficou faltando")
  const desfecho = feito && !feito.desfeito ? (feito.conferencia?.estado ?? null) : null;
  const desfechoAntes = useRef(desfecho);
  useEffect(() => {
    if (desfechoAntes.current === null && desfecho && desfecho !== "faltou") flash();
    desfechoAntes.current = desfecho;
    // o efeito só reage ao desfecho
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desfecho]);

  // O lote que este slide pediu (o de antes pode estar "pronto" desde a criação da peça).
  const fotoPedida = feito?.fotoPedida ?? null;
  const estadoDaFoto = estadoDaFotoPedida(fotoPedida, lote, index);
  const fotoFalhou = estadoDaFoto === "falhou";
  const fotoPronta = estadoDaFoto === "pronta";
  const criandoFoto = estadoDaFoto === "criando";
  // a conferência da foto nova (só foto criada a partir de outra, em pedido de um slide)
  const fotoConferida = feito && !feito.desfeito ? (feito.foto ?? null) : null;
  const fotoNaoAtendeu = fotoConferida?.estado === "nao-atendeu" ? fotoConferida : null;
  // "conferindo" vale desde que o lote fica pronto: a tela não pisca "já está na prévia"
  const fotoEmCurso = fotoEmConferencia(feito, estadoDaFoto);
  const confereFoto = Boolean(feito?.confereFoto) && !feito?.desfeito;
  // a segunda tentativa não saiu ou passou do prazo: o slide ficou com a primeira foto nova
  const segundaFoto = fraseDaSegundaFoto(fotoConferida, unidade);

  // ── Imagens dentro do campo: arrastar, colar ou escolher ───────────────────

  const porImagens = async (arquivos: File[]) => {
    if (!arquivos.length) return;
    const { aceitos, erro: recusa } = escolherArquivos(arquivos, imagensRef.current.length);
    setErroDasImagens(recusa);
    if (!aceitos.length) return;
    setLendoImagens(true);
    try {
      for (const arquivo of aceitos) {
        try {
          // reduzida aqui (até 1568 px e 1,5 MB): o servidor confere e recusa, não reduz
          const pronta = await reduzirImagem(arquivo, LIMITES_DA_IMAGEM);
          const base64 = await blobParaBase64(pronta);
          if (!montado.current || imagensRef.current.length >= IMAGENS_MAX) return;
          // o endereço da miniatura nasce fora do atualizador de estado (ele pode rodar duas vezes)
          const nova: ImagemDoPedido = {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            nome: arquivo.name || "imagem",
            base64,
            url: URL.createObjectURL(pronta),
          };
          imagensRef.current = [...imagensRef.current, nova];
          setImagens(imagensRef.current);
        } catch (e) {
          setErroDasImagens(e instanceof Error ? e.message : "Não deu para abrir essa imagem.");
        }
      }
    } finally {
      if (montado.current) setLendoImagens(false);
    }
  };

  const tirarImagem = (id: string) => {
    const fora = imagensRef.current.find((imagem) => imagem.id === id);
    if (fora) URL.revokeObjectURL(fora.url);
    imagensRef.current = imagensRef.current.filter((imagem) => imagem.id !== id);
    setImagens(imagensRef.current);
    setErroDasImagens(null);
  };

  const limparImagens = () => {
    for (const imagem of imagensRef.current) URL.revokeObjectURL(imagem.url);
    imagensRef.current = [];
    setImagens([]);
    setErroDasImagens(null);
  };

  const escolherArquivo = (event: ChangeEvent<HTMLInputElement>) => {
    const arquivos = [...(event.target.files ?? [])];
    event.target.value = "";
    void porImagens(arquivos);
  };

  const colar = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const arquivos = [...event.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (!arquivos.length) return; // texto colado segue normal
    // Excel e Word colam o texto E um retrato dele: aí vale o texto, não a imagem
    if (event.clipboardData.getData("text/plain").trim()) return;
    event.preventDefault();
    void porImagens(arquivos);
  };

  const temArquivo = (event: DragEvent<HTMLDivElement>) =>
    [...event.dataTransfer.types].includes("Files");
  const caixa = {
    destacada: arrastando,
    onDragEnter: (event: DragEvent<HTMLDivElement>) => {
      if (temArquivo(event) && !ocupado) setArrastando(true);
    },
    onDragOver: (event: DragEvent<HTMLDivElement>) => {
      if (temArquivo(event)) event.preventDefault();
    },
    onDragLeave: (event: DragEvent<HTMLDivElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setArrastando(false);
    },
    onDrop: (event: DragEvent<HTMLDivElement>) => {
      if (!temArquivo(event)) return;
      event.preventDefault();
      setArrastando(false);
      if (!ocupado) void porImagens([...event.dataTransfer.files]);
    },
  };

  // ── Aplicar, desfazer, todos ───────────────────────────────────────────────

  const desfazer = (confirmar: boolean) => edicao.desfazer(index, confirmar, Unidade);

  const aplicar = async (confirmar: boolean) => {
    const aplicou = await edicao.aplicar({
      index,
      instruction: pedido.trim(),
      imagens: imagens.map((imagem) => imagem.base64),
      confirmar,
      Unidade,
    });
    // o pedido entrou: o campo esvazia (a conferência segue por trás, na página)
    if (aplicou && montado.current) {
      setPedido("");
      limparImagens();
    }
  };

  const aplicarEmTodos = (confirmar: boolean) => {
    const entrada = {
      indices,
      instruction: pedido.trim(),
      imagens: imagens.map((imagem) => imagem.base64),
      confirmar,
      unidade,
    };
    setPedido("");
    limparImagens();
    setAlcance("este");
    // roda na página (captura dos slides incluída): a pessoa pode trocar de slide enquanto os pedidos seguem
    void edicao.iniciarTodos(entrada);
    return Promise.resolve();
  };

  const cancelarAntigo = async () => {
    setCancelandoAntigo(true);
    try {
      await edit.mutateAsync({ index, cancelar: true, confirmar: true });
    } catch (e) {
      toast.error("Não deu para cancelar", {
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setCancelandoAntigo(false);
    }
  };

  const pedir = (acao: "editar" | "desfazer") => {
    if (acao === "editar" && emTodos) {
      // muitos pedidos de uma vez: confirma quando algo é cobrado na chave da pessoa, a peça
      // saiu da revisão ou algum slide é imagem (cota, minutos e a rodada para se sair)
      const confirmar = pedeConfirmacaoDeTodos({
        driver: iaDeTexto.driver,
        imagemDriver: iaDeImagem.driver,
        pedido,
        foraDaRevisao,
        slidesImagem: imagensNoAlcance,
      });
      if (confirmar) setConfirmando("todos");
      else void aplicarEmTodos(false);
      return;
    }
    if (foraDaRevisao) setConfirmando(acao);
    else if (acao === "editar") void aplicar(false);
    else void desfazer(false);
  };

  /** Depois de "Ficou faltando": pede só o que faltou, sobre o slide como está agora. */
  const tentarDeNovo = () => {
    if (!feito?.pedido || feito.conferencia?.estado !== "faltou") return;
    void edicao.aplicar({
      index,
      instruction: pedidoDoQueFaltou(feito.conferencia.falta, feito.pedido.instruction),
      imagens: feito.pedido.imagens,
      confirmar: feito.pedido.confirmar,
      Unidade,
    });
  };

  const desfazendo = edicao.desfazendo === index;
  const botaoDesfazer = pilha?.length ? (
    <Button variant="ghost" size="sm" onClick={() => pedir("desfazer")} disabled={ocupado}>
      {desfazendo ? <Spinner /> : <Undo2 aria-hidden="true" />}
      {desfazendo ? "Desfazendo…" : "Desfazer"}
    </Button>
  ) : null;

  const confirmacaoTodos = confirmacaoDeTodos({
    total: indices.length,
    unidade,
    driver: iaDeTexto.driver,
    modelo: modelShortLabel(iaDeTexto, "generator"),
    foraDaRevisao,
    pedido,
    imagem: { driver: iaDeImagem.driver, modelo: modelShortLabel(iaDeImagem, "image") },
    imagens: { slides: imagensNoAlcance, modelo: nomeDaImagem, driver: iaDeImagem.driver },
  });
  // o caminho de cada slide decide quantas chamadas de texto o pedido pode usar (ES1): com
  // desenho em camadas guardado, a edição e a correção da conferência pedem o desenho de novo
  const camadasDaPeca = piece.adapted_content.camadas as Record<string, unknown> | undefined;
  const caminhoDe = (slide: SlideComInteiro | undefined, i: number) =>
    caminhoDoTexto({
      temDesenho: Boolean(camadasDaPeca?.[String(i)]),
      imagemVale: piece.channel_type === "instagram_carousel" && slideComoImagem(slide),
      imagemCria,
    });
  const caminho = emTodos
    ? indices.some(
        (i) =>
          caminhoDe(
            adapted.slides?.find((s) => s.index === i) as SlideComInteiro | undefined,
            i,
          ) === "desenho",
      )
      ? "desenho"
      : "editorial"
    : caminhoDe(slideDaPeca, index);
  const chamadas = avisoDeChamadas(
    iaDeTexto.driver,
    emTodos ? "todos" : "este",
    iaDeImagem.driver,
    caminho,
  );
  const oQueViu = feito && !feito.desfeito ? fraseDoQueAIaViu(feito.viu) : null;
  const rotuloDoBotao =
    etapa === "preparando"
      ? "Preparando…"
      : etapa === "aplicando"
        ? "Aplicando…"
        : emTodos
          ? `Aplicar nos ${indices.length} ${plural}`
          : `Aplicar neste ${unidade}`;
  // a foto nova não atendeu o pedido: o que faltou e o próximo passo
  const avisoDaFoto = fotoNaoAtendeu ? (
    <div className="space-y-1" data-testid="foto-nao-atendeu">
      <p className="font-medium text-[var(--via-text-primary)]">
        {fraseDaFotoQueNaoAtendeu(fotoNaoAtendeu.falta)}
      </p>
      <p className="text-[var(--via-text-muted)]">
        {PROXIMO_DA_FOTO_QUE_NAO_ATENDEU}{" "}
        <Link to="/config" search={{ aba: "ia" }} className="underline">
          Abrir Ajustes › IA
        </Link>
      </p>
    </div>
  ) : null;
  const campoParado =
    Boolean(pausadoPor) ||
    semImagemQueMuda ||
    edit.isPending ||
    edicao.emVoo !== null ||
    rodada?.estado === "preparando" ||
    rodada?.estado === "rodando" ||
    rodada?.estado === "desfazendo";

  return (
    <section
      aria-label={`Editar este ${unidade}`}
      aria-busy={edicao.ocupado || edit.isPending}
      className="space-y-2"
    >
      <label
        htmlFor="pedido-do-slide"
        className="text-sm font-medium text-[var(--via-text-primary)]"
      >
        O que mudar neste {unidade}
      </label>

      {pausadoPor ? (
        <p role="status" className="text-sm text-[var(--via-text-muted)]">
          {pausadoPor}
        </p>
      ) : semImagemQueMuda ? (
        <p
          role="status"
          className="text-sm text-[var(--via-text-muted)]"
          data-testid="slide-imagem-sem-modelo"
        >
          Este slide é uma imagem, e a IA de imagem escolhida não muda imagem.{" "}
          {isAdmin ? (
            <>
              Próximo: escolha em Ajustes › IA {IA_QUE_CRIA_O_SLIDE}.{" "}
              <Link
                to="/config"
                search={{ aba: "ia" }}
                className="font-medium text-[var(--via-text-primary)] underline"
              >
                Abrir Ajustes › IA
              </Link>
            </>
          ) : (
            `Próximo: peça a um administrador para escolher em Ajustes › IA ${IA_QUE_CRIA_O_SLIDE}.`
          )}
        </p>
      ) : null}

      {antigo ? (
        <div
          className="flex flex-wrap items-center gap-x-3 gap-y-2 border-l-2 border-[var(--via-navy)] pl-3 text-sm"
          data-testid="pedido-pendente"
        >
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-[var(--via-text-primary)]">
              Pedido antigo ao Claude, ainda aberto
            </span>
            <span className="block text-[var(--via-text-muted)]">
              {antigo.erro ?? `“${antigo.instrucao}”`}
            </span>
          </span>
          {isAdmin ? (
            <Button variant="outline" size="sm" onClick={cancelarAntigo} disabled={edit.isPending}>
              {cancelandoAntigo ? <Spinner /> : null}
              {cancelandoAntigo ? "Cancelando…" : "Cancelar pedido"}
            </Button>
          ) : (
            <span className="text-[var(--via-text-muted)]">
              Um administrador pode cancelar este pedido.
            </span>
          )}
        </div>
      ) : null}

      {adminLoading && acesso === "so-admin" ? null : acesso === "so-admin" ? (
        <p className="text-sm text-[var(--via-text-muted)]" data-testid="slide-so-admin">
          {avisoSoAdmin(piece.status)}
        </p>
      ) : (
        <>
          <PromptField
            id="pedido-do-slide"
            value={pedido}
            onChange={(next) => {
              setPedido(next);
              if (erro) edicao.mostrarErro(index, null);
            }}
            kind="slide"
            max={PEDIDO_MAX}
            rows={3}
            disabled={campoParado}
            onBusyChange={setBusy}
            onPaste={colar}
            caixa={caixa}
            placeholder="Ex.: aumente a manchete, troque a foto por um cão dormindo e ponha um ícone de pata ao lado do título"
            anexos={
              imagens.length || lendoImagens ? (
                <ul
                  className="flex flex-wrap items-center gap-3 px-3 pb-2 pt-1"
                  aria-label="Imagens do pedido"
                  data-testid="imagens-do-pedido"
                >
                  {imagens.map((imagem, posicao) => (
                    <li key={imagem.id} className="relative">
                      <img
                        src={imagem.url}
                        alt={`Imagem ${posicao + 1}: ${imagem.nome}`}
                        className="size-14 rounded-md border border-[var(--via-border)] object-cover"
                      />
                      <span
                        className="absolute bottom-0.5 left-0.5 rounded bg-white/90 px-1 text-[0.8125rem] font-medium leading-4 text-[var(--via-text-primary)]"
                        aria-hidden="true"
                      >
                        {posicao + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => tirarImagem(imagem.id)}
                        disabled={campoParado}
                        aria-label={`Tirar a imagem ${posicao + 1} do pedido`}
                        className="absolute -right-2.5 -top-2.5 inline-flex size-6 items-center justify-center rounded-full border border-[var(--via-border)] bg-white text-[var(--via-text-primary)] transition-colors hover:bg-[var(--via-navy-06)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] disabled:opacity-50"
                      >
                        <X className="size-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                  {lendoImagens ? (
                    <li
                      className="inline-flex items-center gap-1.5 text-[0.8125rem] text-[var(--via-text-muted)]"
                      role="status"
                    >
                      <Spinner />
                      Preparando a imagem…
                    </li>
                  ) : null}
                </ul>
              ) : null
            }
            ferramenta={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2"
                onClick={() => arquivoRef.current?.click()}
                disabled={ocupado || imagens.length >= IMAGENS_MAX}
                aria-label={
                  imagens.length >= IMAGENS_MAX
                    ? `O pedido já tem ${IMAGENS_MAX} imagens`
                    : "Pôr imagem no pedido"
                }
                title="Pôr imagem no pedido"
                data-testid="imagem-do-pedido"
              >
                <ImagePlus aria-hidden="true" />
              </Button>
            }
          />
          <input
            ref={arquivoRef}
            type="file"
            accept={TIPOS_DE_IMAGEM.join(",")}
            multiple
            className="sr-only"
            tabIndex={-1}
            aria-hidden="true"
            onChange={escolherArquivo}
          />
          {erroDasImagens ? (
            <p className="text-sm text-[var(--via-coral-dark)]" role="alert">
              {erroDasImagens}
            </p>
          ) : null}
          <p className="text-sm text-[var(--via-text-muted)]">
            Muda texto, foto, posição e tamanho dos blocos, cores e elementos como ícone, seta,
            sublinhado e moldura. A IA vê o {unidade} como está. Arraste, cole ou escolha até{" "}
            {IMAGENS_MAX} imagens para ela usar, seguir de exemplo ou criar uma foto nova a partir
            delas.
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button
              size="sm"
              // com o campo parado (ex.: ajuste à mão aberto), a ação navy da tela é outra
              variant={pausadoPor ? "outline" : "default"}
              onClick={() => pedir("editar")}
              disabled={!pedidoValido || ocupado || semImagemQueMuda}
            >
              <FeedbackLabel done={flashOn} doneLabel={`${Unidade} atualizado`}>
                {etapa ? <Spinner /> : null}
                {rotuloDoBotao}
              </FeedbackLabel>
            </Button>
            {temTodos ? (
              <Select
                value={alcance}
                onValueChange={(valor) => setAlcance(valor as Alcance)}
                disabled={ocupado}
              >
                <SelectTrigger
                  className="h-8 w-auto gap-1.5 text-sm"
                  aria-label="Onde aplicar o pedido"
                  data-testid="alcance-do-pedido"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="este">Este {unidade}</SelectItem>
                  <SelectItem value="todos">Todos os {plural}</SelectItem>
                </SelectContent>
              </Select>
            ) : null}
            {botaoDesfazer}
          </div>
          {emOutroSlide ? (
            // a pessoa trocou de slide no meio de um pedido: dito aqui, com o que acontece
            <p
              className="inline-flex items-center gap-1.5 text-sm text-[var(--via-text-muted)]"
              role="status"
              data-testid="pedido-em-outro-slide"
            >
              <Spinner />
              {edicao.desfazendo !== null
                ? `Desfazendo no ${unidade} ${slideOcupado + 1}…`
                : edicao.conferindo !== null
                  ? edicao.resultados[slideOcupado]?.redesenho
                    ? `Desenhando o ${unidade} ${slideOcupado + 1} com o seu pedido e conferindo…`
                    : `Conferindo o resultado do ${unidade} ${slideOcupado + 1}…`
                  : edicao.emVoo === null && edicao.conferindoFoto !== null
                    ? `Conferindo a foto nova do ${unidade} ${slideOcupado + 1}…`
                    : `Aplicando o pedido no ${unidade} ${slideOcupado + 1}…`}{" "}
              O campo libera quando terminar, e o resultado aparece em aviso.
            </p>
          ) : null}
          {/* qual IA escreve e qual cria a imagem, com "Trocar" (o mesmo bloco do Criar) */}
          <AiChoiceLine />
          {emTodos && imagensNoAlcance > 0 ? (
            // "Todos os slides" com slides que são imagem: quantos, o teto da cota, o custo e o tempo
            <div className="space-y-1" data-testid="custo-da-imagem-do-slide">
              <CustoLinha
                marcas={[DRIVER_BRAND[iaDeImagem.driver]]}
                texto={custoDoInteiro(iaDeImagem, nomeDaImagem, imagensNoAlcance)}
              />
              <p className="text-sm text-[var(--via-text-muted)]">
                {tempoDasImagensEmTodos(imagensNoAlcance)}
              </p>
            </div>
          ) : !emTodos && comRegistro && imagemCria ? (
            // slide que é imagem: o modelo, o teto de imagens da cota e o custo antes do clique
            <div className="space-y-1" data-testid="custo-da-imagem-do-slide">
              <CustoLinha
                marcas={[DRIVER_BRAND[iaDeImagem.driver]]}
                texto={custoDoInteiro(iaDeImagem, nomeDaImagem)}
              />
              <p className="text-sm text-[var(--via-text-muted)]">
                {imagemVale && arteServe(slideDaPeca)
                  ? `A arte deste slide é uma imagem: a mudança sai numa arte nova, ${EM_TEMPO_DA_IMAGEM_NOVA}, com os textos e os elementos editáveis à mão.`
                  : imagemVale
                    ? `Este slide é uma imagem: a mudança sai numa imagem nova, ${EM_TEMPO_DA_IMAGEM_NOVA}.`
                    : // só o refazer e a mudança só de texto criam a imagem (edit-slide, rota 'recriar')
                      `Escreva “refazer este slide” no campo, ou mude só o texto, para o slide ser criado de novo como imagem, ${EM_TEMPO_DA_IMAGEM_NOVA}. Mudança na foto ou no desenho fica no desenho de antes.`}
              </p>
            </div>
          ) : null}
          {chamadas ? <p className="text-sm text-[var(--via-text-muted)]">{chamadas}</p> : null}
        </>
      )}

      {erro ? (
        <p className="text-sm text-[var(--via-coral-dark)]" role="alert">
          {erro.texto} <span className="text-[var(--via-text-muted)]">Próximo: {erro.proximo}</span>{" "}
          {erro.ajustesIa ? (
            <Link to="/config" search={{ aba: "ia" }} className="underline">
              Abrir Ajustes › IA
            </Link>
          ) : null}
        </p>
      ) : null}

      {rodada ? (
        <div
          className="space-y-2 border-l-2 border-[var(--via-navy)] pl-3 text-sm"
          role="status"
          aria-live="polite"
          data-testid="rodada-em-todos"
        >
          {rodada.estado === "preparando" || rodada.estado === "rodando" ? (
            <>
              <p className="inline-flex items-center gap-1.5 font-medium text-[var(--via-text-primary)]">
                <Spinner />
                {rodada.estado === "preparando"
                  ? rodada.cancelando
                    ? "Cancelando…"
                    : `Preparando os ${rodada.total} ${plural} para a IA ver…`
                  : rodada.cancelando
                    ? `Cancelando: terminando o ${unidade} ${Math.min(rodada.feitos + 1, rodada.total)}…`
                    : `Aplicando em todos: ${unidade} ${Math.min(rodada.feitos + 1, rodada.total)} de ${rodada.total}…`}
              </p>
              <Progress
                value={(rodada.feitos / rodada.total) * 100}
                className="h-1 max-w-xs"
                aria-label={`Pedido aplicado em ${rodada.feitos} de ${rodada.total} ${plural}`}
              />
              <p className="text-[var(--via-text-muted)]">
                “{rodada.pedido}”. Cada {unidade} leva alguns segundos
                {imagensNoAlcance > 0 ? ` (o que é imagem, ${TEMPO_DA_IMAGEM_NOVA})` : ""} e aparece
                mudado na prévia assim que volta. Pode trocar de {unidade} enquanto isso; se sair
                desta página, o restante é cancelado.
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={edicao.cancelarRestante}
                disabled={rodada.cancelando}
              >
                {rodada.cancelando ? "Cancelando…" : "Cancelar o restante"}
              </Button>
            </>
          ) : rodada.estado === "desfazendo" ? (
            <p className="inline-flex items-center gap-1.5 font-medium text-[var(--via-text-primary)]">
              <Spinner />
              Desfazendo nos {plural} mudados…
            </p>
          ) : rodada.estado === "desfeita" ? (
            <>
              <p className="inline-flex items-center gap-1.5 font-medium text-[var(--via-text-primary)]">
                <SuccessCheck />
                {rodada.desfeito?.titulo ?? `Edição desfeita: os ${plural} voltaram como estavam.`}
              </p>
              {rodada.desfeito?.linhas.map((linha) => (
                <p key={linha} className="text-[var(--via-text-muted)]">
                  {linha}
                </p>
              ))}
              <p className="text-[var(--via-text-muted)]">Próximo: confira a prévia.</p>
              <Button variant="ghost" size="sm" onClick={edicao.limparRodada}>
                Fechar
              </Button>
            </>
          ) : rodada.resumo ? (
            <>
              {rodada.desfeito ? (
                // um "Desfazer em todos" que não voltou tudo: o que voltou e o que ficou
                <>
                  <p className="font-medium text-[var(--via-text-primary)]">
                    {rodada.desfeito.titulo}
                  </p>
                  {rodada.desfeito.linhas.map((linha) => (
                    <p key={linha} className="text-[var(--via-coral-dark)]" role="alert">
                      {linha}
                    </p>
                  ))}
                </>
              ) : (
                <>
                  {rodada.resumo.mudaram.length ? (
                    // terminou, tem efeito: o símbolo da marca fechando o anel
                    <SuccessBurst title={rodada.resumo.titulo} />
                  ) : (
                    <p className="font-medium text-[var(--via-text-primary)]">
                      {rodada.resumo.titulo}
                    </p>
                  )}
                  {rodada.resumo.linhas.map((linha) => (
                    <p key={linha} className="text-[var(--via-text-muted)]">
                      {linha}
                    </p>
                  ))}
                  {rodada.resumo.conferir.length ? (
                    <p className="text-[var(--via-text-muted)]">
                      Confira estes números: {rodada.resumo.conferir.join(", ")}.
                    </p>
                  ) : null}
                  {rodada.resumo.fotos.length && rodada.erroDasFotos ? (
                    <p className="text-[var(--via-coral-dark)]" role="alert">
                      As fotos novas não começaram a ser criadas:{" "}
                      {humanizeError(rodada.erroDasFotos)} Próximo: gere as fotos no bloco Fotos,
                      logo abaixo.
                    </p>
                  ) : rodada.resumo.fotos.length ? (
                    <p className="text-[var(--via-text-muted)]">
                      {rodada.resumo.fotos.length === 1
                        ? `A foto nova de 1 ${unidade} está sendo criada`
                        : `As fotos novas de ${rodada.resumo.fotos.length} ${plural} estão sendo criadas`}{" "}
                      e entram na prévia quando ficarem prontas.
                    </p>
                  ) : null}
                  {rodada.proximo ? (
                    <p className="text-[var(--via-text-muted)]">{rodada.proximo}</p>
                  ) : null}
                </>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {/* o slide refeito como imagem a partir do original não tem o que desfazer */}
                {rodada.resumo.mudaram.some((i) => !rodada.semDesfazer?.includes(i)) ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      foraDaRevisao ? setConfirmando("desfazer-todos") : void edicao.desfazerTudo()
                    }
                    disabled={ocupado}
                  >
                    <Undo2 aria-hidden="true" />
                    Desfazer em todos
                  </Button>
                ) : null}
                <Button variant="ghost" size="sm" onClick={edicao.limparRodada}>
                  Fechar
                </Button>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {feito ? (
        <div className="space-y-1 text-sm" role="status" aria-live="polite">
          {feito.desfeito ? (
            <p className="inline-flex items-center gap-1.5 font-medium text-[var(--via-text-primary)]">
              <SuccessCheck />
              Edição desfeita: o {unidade} voltou como estava.
            </p>
          ) : feito.conferencia === null ? (
            <>
              <p className="font-medium text-[var(--via-text-primary)]">
                {feito.resumo ?? `${Unidade} mudou.`}
              </p>
              <p className="inline-flex items-center gap-1.5 text-[var(--via-text-muted)]">
                <Spinner />
                {feito.redesenho
                  ? `Desenhando o ${unidade} com o seu pedido e conferindo… costuma levar um minuto, até três. Pode continuar na tela; o campo libera quando terminar.`
                  : "Conferindo o resultado… leva alguns segundos, no máximo um minuto. Pode continuar na tela."}
              </p>
            </>
          ) : (
            // o que mudou no slide continua dito; se a foto não atendeu, o aviso vem logo abaixo, sem o selo de pronto
            <p className="inline-flex items-center gap-1.5 font-medium text-[var(--via-text-primary)]">
              {feito.conferencia.estado === "faltou" ||
              fotoNaoAtendeu ||
              feito.desenhoPendente ? null : (
                <SuccessCheck />
              )}
              {feito.desenhoPendente
                ? REDESENHO_DEMORA
                : fraseFinal(feito.conferencia, feito.resumo, Unidade)}
            </p>
          )}
          {!feito.desfeito && feito.conferencia?.estado === "faltou" ? (
            <div className="flex flex-wrap items-center gap-2" data-testid="conferencia-faltou">
              <Button variant="outline" size="sm" onClick={tentarDeNovo} disabled={ocupado}>
                Tentar de novo
              </Button>
              <span className="text-[var(--via-text-muted)]">
                pede só o que faltou. “Desfazer” volta o {unidade} como estava.
              </span>
            </div>
          ) : null}
          {!feito.desfeito && feito.conferencia?.estado === "corrigido" ? (
            <p className="text-[var(--via-text-muted)]">
              A IA conferiu o resultado e fez um ajuste para chegar ao que você pediu.
            </p>
          ) : null}
          {feito.desfeito || feito.conferencia === null ? null : feito.gerar_foto ? (
            fotoEmCurso === "conferindo" ? (
              <p
                className="inline-flex items-center gap-1.5 text-[var(--via-text-muted)]"
                data-testid="conferindo-a-foto"
              >
                <Spinner />
                Conferindo a foto nova… leva alguns segundos, no máximo um minuto. Fique neste{" "}
                {unidade} para a IA conferir a foto.
              </p>
            ) : fotoEmCurso === "tentando" ? (
              <p
                className="inline-flex items-center gap-1.5 text-[var(--via-text-muted)]"
                data-testid="tentando-a-foto"
              >
                <Spinner />A foto não ficou como pedido. Tentando de novo… costuma levar meio
                minuto, e até dois se a IA de Imagem estiver ocupada. Fique neste {unidade} para a
                IA conferir a foto.
              </p>
            ) : fotoNaoAtendeu ? (
              <>
                {avisoDaFoto}
                {segundaFoto ? (
                  <p className="text-[var(--via-text-muted)]" data-testid="segunda-foto">
                    {segundaFoto}
                  </p>
                ) : null}
              </>
            ) : fotoConferida?.estado === "demorou" ? (
              // a segunda foto passou do prazo: estado final, com o que ficou e o próximo passo
              <>
                <p className="font-medium text-[var(--via-text-primary)]">
                  {fraseDaFotoQueNaoAtendeu(fotoConferida.falta)}
                </p>
                <p className="text-[var(--via-text-muted)]" data-testid="segunda-foto">
                  {segundaFoto}
                </p>
              </>
            ) : fotoConferida?.estado === "atendida" ? (
              <p className="inline-flex items-center gap-1.5 text-[var(--via-text-muted)]">
                <SuccessCheck />A IA conferiu a foto nova: ela mostra o que você pediu. Próximo:
                confira o {unidade}.
              </p>
            ) : fotoConferida?.estado === "sem-conferencia" && fotoPronta ? (
              <p className="text-[var(--via-text-muted)]">
                A foto nova já está na prévia, sem conferência da foto. Próximo: veja se ela ficou
                como você pediu.
              </p>
            ) : fotoFalhou ? (
              // a foto não saiu: dito aqui, onde a pessoa pediu, com o próximo passo
              <div className="space-y-2" role="alert" data-testid="foto-nao-saiu">
                <p className="text-[var(--via-coral-dark)]">
                  A foto nova não saiu e o {unidade} continua com a foto de antes.{" "}
                  {humanizeError(lote?.error ?? "")}
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => edicao.gerarFoto(index)}
                  disabled={ocupado}
                >
                  Tentar a foto de novo
                </Button>
              </div>
            ) : fotoPronta ? (
              <p className="text-[var(--via-text-muted)]">
                A foto nova já está na prévia. Próximo: confira o {unidade}.
              </p>
            ) : criandoFoto && feito.fotoDemora ? (
              // passou do prazo de tela: o spinner dá lugar ao próximo passo
              <p className="text-[var(--via-text-muted)]" data-testid="foto-demorando">
                {FOTO_DEMORANDO}
              </p>
            ) : (
              <p className="inline-flex items-center gap-1.5 text-[var(--via-text-muted)]">
                {criandoFoto ? <Spinner /> : null}
                Criando a foto nova: costuma levar meio minuto, e até dois se a IA de Imagem estiver
                ocupada. Ela entra na prévia quando ficar pronta.{" "}
                {confereFoto
                  ? `Depois a IA confere se a foto ficou como pedido e, se não ficou, cria outra, uma vez só. Fique neste ${unidade} para a IA conferir a foto.`
                  : "Pode continuar na tela."}
              </p>
            )
          ) : feito.conferencia.estado === "faltou" || feito.desenhoPendente ? null : (
            <p className="text-[var(--via-text-muted)]">Próximo: confira a prévia.</p>
          )}
          {feito.conferir.length ? (
            <p className="text-[var(--via-text-muted)]">
              Confira estes números: {feito.conferir.join(", ")}.
            </p>
          ) : null}
          {feito.aviso ? <p className="text-[var(--via-text-muted)]">{feito.aviso}</p> : null}
          {oQueViu ? (
            <p className="text-[0.8125rem] text-[var(--via-text-muted)]" data-testid="ia-viu">
              {oQueViu}
            </p>
          ) : null}
        </div>
      ) : null}

      {acesso === "so-admin" ? null : (
        <ConfirmDialog
          open={confirmando !== null}
          onOpenChange={(aberto) => !aberto && setConfirmando(null)}
          title={
            confirmando === "todos"
              ? confirmacaoTodos.titulo
              : confirmando === "desfazer-todos"
                ? `Desfazer em todos os ${plural} desta peça?`
                : confirmando === "desfazer"
                  ? "Desfazer a edição desta peça?"
                  : `Mudar este ${unidade} de uma peça que saiu da revisão?`
          }
          description={
            confirmando === "todos"
              ? confirmacaoTodos.descricao
              : confirmando === "desfazer-todos"
                ? `Os ${plural} mudados nesta rodada voltam como estavam antes dela. ${
                    piece.status === "published"
                      ? "O que está no ar não muda; só a versão daqui é alterada."
                      : `A arte final desses ${plural} será feita de novo.`
                  }`
                : piece.status === "published"
                  ? "Esta peça já foi publicada. O que está no ar não muda; só a versão daqui é alterada."
                  : `A arte final deste ${unidade} será feita de novo.`
          }
          confirmLabel={
            confirmando === "todos"
              ? confirmacaoTodos.confirmar
              : confirmando === "desfazer-todos"
                ? "Desfazer em todos"
                : confirmando === "desfazer"
                  ? "Desfazer edição"
                  : `Mudar ${unidade}`
          }
          busyLabel={
            confirmando === "todos"
              ? "Preparando…"
              : confirmando === "desfazer" || confirmando === "desfazer-todos"
                ? "Desfazendo…"
                : "Aplicando…"
          }
          onConfirm={() =>
            confirmando === "todos"
              ? aplicarEmTodos(foraDaRevisao)
              : confirmando === "desfazer-todos"
                ? edicao.desfazerTudo()
                : confirmando === "desfazer"
                  ? desfazer(true)
                  : aplicar(true)
          }
        />
      )}
    </section>
  );
}
