import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { useGenerateSlideImages, type ContentPiece } from "@/hooks/use-content-pieces";
import { supabase } from "@/integrations/supabase/client";
import { getFunctionError, getFunctionErrorMessage } from "@/lib/edge-functions";
import { humanizeError } from "@/lib/humanize-error";
import {
  caminhoDaImagem,
  esperarMudancaDoSlide,
  mudancaDoSlide,
  mudancaNaRodada,
  type SlideComInteiro,
} from "@/lib/inteiro";
import {
  comPrazo,
  confereFotoNova,
  desfazerEmTodos,
  erroDoSlide,
  estadoDaFotoPedida,
  fotoDoSlideNaPeca,
  fotoSemSegundaTentativa,
  lerConferencia,
  marcaDaPilha as marcaDaPilhaNaPeca,
  passoDaFoto,
  acaoDaFotoPedida,
  fotoEmConferencia,
  proximoDaRodada,
  resumoDaRodada,
  resumoDoDesfazer,
  rodarEmTodos,
  type Conferencia,
  type ConferenciaDaFoto,
  type ErroDoSlide,
  type FotoPedida,
  type LoteDeFotos,
  type OQueAIaViu,
  type ResumoDaRodada,
} from "@/lib/slide-edit";
import {
  desenhoDoSlideEm,
  estadoDoRedesenho,
  AJUSTE_PERDIDO,
  AJUSTE_PERDIDO_PROXIMO,
  REDESENHO_FALHOU,
  REDESENHO_NAO_COMECOU,
  ESPERA_DO_REDESENHO_POR_TRAS_MS,
  type EstadoDoRedesenho,
} from "@/lib/redesenho-da-edicao";
import { slideParaEnvio } from "@/lib/slide-edit-images";
import { signedUrl } from "@/lib/signed-url";
import { toast } from "@/lib/toast";

export interface EditSlideResult {
  gerar_foto: boolean;
  conferir: string[];
  provider?: string;
  model?: string;
  /** O que mudou no slide, numa frase curta (a IA diz). */
  resumo?: string;
  /** Parte do pedido ficou de fora; o resto foi aplicado. */
  aviso?: string;
  /** O que a IA recebeu para ver (o slide, o modelo original, as imagens do pedido). */
  viu?: OQueAIaViu;
  /** A função publicada tem a ação `conferir` (sem isto a tela não a chama). */
  confere?: boolean;
  /**
   * O slide tem desenho em camadas e a mudança pediu o desenho de novo: ele chega
   * em segundos, então a tela não confere agora (olharia o desenho de antes).
   */
  redesenho?: boolean;
  /**
   * O slide tinha ajuste à mão de imagem ou grafismo e o desenho novo não partiu da
   * prévia (slide fora da tela, "Todos os slides"): esse ajuste saiu.
   */
  ajuste_perdido?: boolean;
  /**
   * O pedido criou uma foto a partir de outra e a função publicada tem a ação
   * `conferir_foto`: a tela confere a foto nova quando ela termina.
   */
  confere_foto?: boolean;
  /**
   * O slide é imagem (slide de modelo com registro em `inteiros`): a mudança sai
   * numa imagem nova, em segundo plano, de 1 a 2 minutos. O servidor marca
   * `inteiro_avulsos[índice]` e a tela acompanha pela peça; sem foto nova e sem
   * conferência por print.
   */
  inteiro_gerando?: boolean;
}

/** Erro do edit-slide com o código do servidor (a tela escolhe o próximo passo por ele). */
export class EditSlideError extends Error {
  code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.name = "EditSlideError";
    this.code = code;
  }
}

async function chamar<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke("edit-slide", { body });
  if (error) {
    const lido = await getFunctionError(error, fallback);
    throw new EditSlideError(lido.message, lido.code);
  }
  return data as T;
}

export interface PedidoDeEdicao {
  index: number;
  instruction: string;
  /** o slide como está na tela, em base64 (PNG ou JPEG já reduzido); sem ele o pedido segue só com o texto */
  slidePng?: string | null;
  /** imagens que a pessoa colocou no pedido, em base64 (até 3, já reduzidas) */
  imagens?: string[];
  confirmar: boolean;
  /**
   * Slide de modelo: o desenho como está na prévia, com o ajuste à mão dentro
   * (desenhoComAjuste). O redesenho do pedido parte dele e o ajuste não se perde.
   */
  desenhoNaTela?: { html: string; de: string } | null;
}

/** Pede a mudança de UM slide à IA de Texto (edge edit-slide). */
export function editarSlide(pieceId: string, pedido: PedidoDeEdicao): Promise<EditSlideResult> {
  return chamar<EditSlideResult>(
    {
      piece_id: pieceId,
      index: pedido.index,
      instruction: pedido.instruction,
      confirmar: pedido.confirmar,
      ...(pedido.slidePng ? { slide_png: pedido.slidePng } : {}),
      ...(pedido.imagens?.length ? { imagens: pedido.imagens } : {}),
      ...(pedido.desenhoNaTela
        ? { desenho_na_tela: pedido.desenhoNaTela.html, desenho_de: pedido.desenhoNaTela.de }
        : {}),
    },
    "Não deu para editar o slide.",
  );
}

export interface ConferenciaDoSlide {
  atendido: boolean;
  corrigiu: boolean;
  falta: string;
  resumo?: string;
  conferir?: string[];
  /** a correção pediu o desenho do slide de novo (slide de modelo) */
  redesenho?: boolean;
}

/**
 * Conferência antes/depois (edge edit-slide, ação `conferir`): a IA olha o slide
 * de antes e o de depois e, se o pedido não foi atendido, aplica uma correção.
 */
export function conferirSlide(
  pieceId: string,
  entrada: {
    index: number;
    instruction: string;
    antes: string;
    depois: string;
    fotoPendente: boolean;
    confirmar: boolean;
  },
): Promise<ConferenciaDoSlide> {
  return chamar<ConferenciaDoSlide>(
    {
      piece_id: pieceId,
      index: entrada.index,
      action: "conferir",
      instruction: entrada.instruction,
      antes_png: entrada.antes,
      depois_png: entrada.depois,
      foto_pendente: entrada.fotoPendente,
      confirmar: entrada.confirmar,
    },
    "Não deu para conferir o slide.",
  );
}

export interface ConferenciaDaFotoDoSlide {
  atendido?: boolean;
  falta?: string;
  /** a IA não respondeu de um jeito que dê para ler: a tela fica sem conferência */
  sem_conferencia?: boolean;
}

/**
 * Conferência da foto nova (edge edit-slide, ação `conferir_foto`): a IA olha o
 * slide com a foto nova e diz se o que a pessoa pediu sobre a foto foi atendido.
 * Não muda a peça.
 */
export function conferirFotoDoSlide(
  pieceId: string,
  entrada: { index: number; instruction: string; depois: string; confirmar: boolean },
): Promise<ConferenciaDaFotoDoSlide> {
  return chamar<ConferenciaDaFotoDoSlide>(
    {
      piece_id: pieceId,
      index: entrada.index,
      action: "conferir_foto",
      instruction: entrada.instruction,
      depois_png: entrada.depois,
      confirmar: entrada.confirmar,
    },
    "Não deu para conferir a foto.",
  );
}

/** A prévia, os contadores de foto e a lista da Biblioteca leem a peça. */
function invalidarPeca(queryClient: QueryClient, pieceId: string) {
  void queryClient.invalidateQueries({ queryKey: ["piece", pieceId] });
  void queryClient.invalidateQueries({ queryKey: ["pieces"] });
  void queryClient.invalidateQueries({ queryKey: ["pieces-pending-count"] });
}

/**
 * Muda ou desfaz um slide pela IA de Texto do servidor (Ajustes › IA), na hora:
 * texto, foto, layout e elementos de design. `slidePng` é o slide como está na
 * tela e `imagens`, as que a pessoa colocou no pedido (a IA vê as duas coisas).
 * `confirmar` vai quando a peça já saiu da revisão; `cancelar` retira um pedido
 * antigo ao Claude que ainda está na peça.
 */
export function useEditSlide(pieceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      index: number;
      instruction?: string;
      slidePng?: string | null;
      imagens?: string[];
      desfazer?: boolean;
      cancelar?: boolean;
      confirmar: boolean;
    }) =>
      input.cancelar || input.desfazer
        ? chamar<EditSlideResult>(
            {
              piece_id: pieceId,
              index: input.index,
              confirmar: input.confirmar,
              action: input.cancelar ? "cancelar_pedido" : "desfazer",
            },
            "Não deu para editar o slide.",
          )
        : editarSlide(pieceId, {
            index: input.index,
            instruction: input.instruction ?? "",
            slidePng: input.slidePng,
            imagens: input.imagens,
            confirmar: input.confirmar,
          }),
    onSuccess: () => invalidarPeca(queryClient, pieceId),
  });
}

// ── A edição dos slides, guardada na página da peça ─────────────────────────
// O campo "O que mudar neste slide" é remontado a cada troca de slide. O pedido
// em andamento, a conferência, o resultado de cada slide e a rodada de "Todos os
// slides" vivem aqui, na página: trocar de slide no meio não perde resultado nem
// erro, e o campo do outro slide sabe que há um pedido em voo.

/** Prazo da captura do slide: passou disso, o pedido segue sem imagem. */
const PRAZO_DA_CAPTURA_MS = 8_000;
/** Prazo da captura de todos os slides (a área do export espera as fotos carregarem). */
const PRAZO_DE_TODOS_MS = 45_000;
/** Prazo de reler a peça: sem rede, a tela segue com o que tem. */
const PRAZO_DE_RELER_MS = 8_000;
/** Prazo da conferência inteira: passou disso, o resultado fica sem conferência. */
const PRAZO_DA_CONFERENCIA_MS = 60_000;
/** Prazo para o desenho novo do slide de modelo chegar (o redesenho leva de 20 a 60 s). */
const PRAZO_DO_REDESENHO_MS = 120_000;
/** De quanto em quanto tempo a tela olha se o desenho novo chegou. */
const PASSO_DO_REDESENHO_MS = 2_500;
/** Tempo para a prévia redesenhar o slide (texto que se ajusta à caixa) antes da captura do "depois". */
const PREVIA_ASSENTA_MS = 500;
/** Prazo da segunda foto (a tentativa com reforço): passou disso, a tela diz que ela está demorando. */
const PRAZO_DA_SEGUNDA_FOTO_MS = 4 * 60_000;
/** Prazo de tela da primeira foto: passou disso com o lote ainda rodando, o spinner dá lugar ao próximo passo. */
const PRAZO_DA_PRIMEIRA_FOTO_MS = 5 * 60_000;

const espera = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface ResultadoDoSlide {
  conferir: string[];
  aviso?: string;
  gerar_foto: boolean;
  resumo?: string;
  viu?: OQueAIaViu;
  desfeito?: boolean;
  /** null = a conferência ainda está rodando */
  conferencia: Conferencia | null;
  /** foto pedida por este resultado: o lote que havia antes, para reconhecer o lote novo */
  fotoPedida?: FotoPedidaNaTela | null;
  /** a foto nasce de outra e a função publicada confere: a tela confere a foto nova quando ela termina */
  confereFoto?: boolean;
  /** a conferência da foto nova; null/ausente = ainda não começou (ou não se aplica) */
  foto?: ConferenciaDaFoto | null;
  /** a foto pedida passou do prazo de tela e o lote ainda não terminou */
  fotoDemora?: boolean;
  /** o pedido que deu este resultado (para o "Tentar de novo") */
  pedido?: { instruction: string; imagens: string[]; confirmar: boolean };
  /** o slide de modelo está sendo desenhado de novo com o pedido (a conferência espera) */
  redesenho?: boolean;
  /** o desenho novo passou do prazo de tela e ainda não chegou: sem selo de pronto */
  desenhoPendente?: boolean;
}

/** A foto pedida, com a foto que o slide tinha na hora (a conferência só olha uma foto que mudou). */
export interface FotoPedidaNaTela extends FotoPedida {
  caminho: string | null;
}

export interface PedidoEmVoo {
  index: number;
  etapa: "preparando" | "aplicando";
}

export interface RodadaDeEdicao {
  estado: "preparando" | "rodando" | "pronta" | "desfazendo" | "desfeita";
  /** o pedido que está sendo aplicado */
  pedido: string;
  unidade: string;
  total: number;
  /** quantos slides já foram pedidos */
  feitos: number;
  cancelando: boolean;
  resumo: ResumoDaRodada | null;
  /** o que fazer depois da rodada */
  proximo?: string;
  /** a peça saiu da revisão: o desfazer também vai confirmado */
  confirmar: boolean;
  /** como cada slide mudado ficou no fim da rodada (para não desfazer edição que não é dela) */
  marcas: Record<number, string>;
  /**
   * slides que mudaram sem empilhar nada (sem imagem que vale, refeitos como
   * imagem a partir do original): o "Desfazer em todos" não os toca, senão
   * voltaria uma edição de antes da rodada
   */
  semDesfazer?: number[];
  /** o que o último "Desfazer em todos" fez */
  desfeito?: { titulo: string; linhas: string[] };
  /** as fotos novas não começaram a ser criadas (frase de tela) */
  erroDasFotos?: string;
}

/** O que a página entrega ao hook (lido sempre na versão mais nova). */
export interface AmbienteDaEdicao {
  /** O slide `index` como está na prévia agora; null quando não é ele que está na tela ou a captura falhou. */
  /**
   * `fotoUrl`: a captura só vale com esta foto carregada e pintada na prévia (a
   * conferência da foto nova); sem ela na tela, null.
   */
  capturarSlide: (index: number, opcoes?: { fotoUrl?: string }) => Promise<Blob | null>;
  /** Todas as unidades como estão na prévia. */
  capturarTodos: () => Promise<Array<{ index: number; blob: Blob }>>;
  /** O índice do slide que a pessoa está vendo. */
  slideNaTela: () => number | undefined;
  /** Slide de modelo na prévia: o desenho com o ajuste à mão dentro; null fora da tela ou sem desenho. */
  desenhoNaTela?: (index: number) => { html: string; de: string } | null;
  /** O lote de fotos da peça agora. */
  lote: () => (LoteDeFotos & { composition?: "background" | "inline" }) | undefined;
}

/** O toast da mudança pedida num slide que é imagem: o fim aparece abaixo da prévia. */
const MUDANCA_PEDIDA = "A imagem nova do slide leva de 1 a 2 minutos. Pode sair desta tela.";

export function useEdicaoDeSlides(pieceId: string, ambiente: AmbienteDaEdicao) {
  const queryClient = useQueryClient();
  const fotos = useGenerateSlideImages();
  const amb = useRef(ambiente);
  amb.current = ambiente;
  const [emVoo, setEmVoo] = useState<PedidoEmVoo | null>(null);
  const [conferindo, setConferindo] = useState<number | null>(null);
  const [desfazendo, setDesfazendo] = useState<number | null>(null);
  const [resultados, setResultados] = useState<Record<number, ResultadoDoSlide>>({});
  const [erros, setErros] = useState<Record<number, ErroDoSlide>>({});
  const [rodada, setRodada] = useState<RodadaDeEdicao | null>(null);
  const cancelar = useRef(false);
  // trava síncrona: dois cliques seguidos (ou o campo de outro slide) não abrem dois pedidos
  const ocupadoRef = useRef(false);
  const vivo = useRef(true);
  // a última versão dos resultados, para o que roda por trás (conferência da foto)
  const resultadosRef = useRef(resultados);
  resultadosRef.current = resultados;
  // fotos cuja conferência já começou (uma vez por foto pedida)
  const fotosConferidas = useRef(new WeakSet<FotoPedidaNaTela>());
  const relogios = useRef(new Set<ReturnType<typeof setTimeout>>());

  useEffect(() => {
    vivo.current = true;
    const pendentes = relogios.current;
    return () => {
      // saiu da página da peça: o restante da rodada não é pedido
      vivo.current = false;
      cancelar.current = true;
      for (const relogio of pendentes) clearTimeout(relogio);
      pendentes.clear();
    };
  }, []);

  const guardar = useCallback(
    (index: number, resultado: ResultadoDoSlide | null) =>
      setResultados((atuais) => {
        const proximos = { ...atuais };
        if (resultado) proximos[index] = resultado;
        else delete proximos[index];
        return proximos;
      }),
    [],
  );
  const mostrarErro = useCallback(
    (index: number, erro: ErroDoSlide | null) =>
      setErros((atuais) => {
        const proximos = { ...atuais };
        if (erro) proximos[index] = erro;
        else delete proximos[index];
        return proximos;
      }),
    [],
  );
  const lerErro = (e: unknown) =>
    erroDoSlide(
      e instanceof Error ? e.message : String(e),
      e instanceof EditSlideError ? e.code : null,
    );
  /** A pessoa está vendo este slide? Senão, o resultado ou o erro também vai em toast. */
  const naTela = (index: number) => vivo.current && amb.current.slideNaTela() === index;
  const reler = () =>
    comPrazo(queryClient.refetchQueries({ queryKey: ["piece", pieceId] }), PRAZO_DE_RELER_MS, null);

  /** O desenho do slide antes do pedido (a última leitura da peça), para reconhecer o novo. */
  const desenhoAtual = (index: number) =>
    desenhoDoSlideEm(
      queryClient.getQueryData<{ adapted_content?: unknown }>(["piece", pieceId])?.adapted_content,
      index,
    );

  /**
   * Espera o redesenho do slide de modelo (a edição pediu o desenho de novo, com o
   * pedido): lê só o andamento e o desenho, até o prazo. Rede que falha conta como
   * "ainda desenhando" e a tela tenta de novo no passo seguinte.
   */
  const esperarRedesenho = async (
    index: number,
    desde: string | null,
  ): Promise<EstadoDoRedesenho> => {
    const limite = Date.now() + PRAZO_DO_REDESENHO_MS;
    while (Date.now() < limite && vivo.current) {
      await espera(PASSO_DO_REDESENHO_MS);
      const { data } = await supabase
        .from("content_pieces")
        .select(
          "camadas_job:adapted_content->camadas_job, camadas:adapted_content->camadas, camadas_pendentes:adapted_content->camadas_pendentes",
        )
        .eq("id", pieceId)
        .maybeSingle();
      if (!data) continue;
      const estado = estadoDoRedesenho(data, index, desde);
      if (estado !== "desenhando") return estado;
    }
    return "desenhando";
  };

  /** Como o histórico do slide está na peça (a última leitura): o topo e a altura da pilha. */
  const marcaDaPilha = useCallback(
    (index: number): string =>
      marcaDaPilhaNaPeca(
        queryClient.getQueryData<ContentPiece | null>(["piece", pieceId])?.adapted_content,
        index,
      ),
    [pieceId, queryClient],
  );

  /** O slide `index` como está na peça (a última leitura), com o registro da imagem. */
  const slideNaPeca = useCallback(
    (index: number) =>
      (
        queryClient.getQueryData<ContentPiece | null>(["piece", pieceId])?.adapted_content as
          | { slides?: (SlideComInteiro & { index: number })[] }
          | undefined
      )?.slides?.find((s) => s.index === index),
    [pieceId, queryClient],
  );

  /**
   * O slide que é imagem recebeu o pedido na rodada "Todos os slides": espera a
   * imagem nova sair (a marca da mudança sumir) antes do próximo slide. Mudou (a
   * pilha do "Desfazer" andou ou a imagem é outra e vale): a rodada conta como
   * mudado e a resposta diz se a pilha andou (o "Desfazer" volta esta mudança);
   * senão, o slide fica de fora com o motivo.
   */
  const esperarImagemNova = useCallback(
    async (index: number, pilhaAntes: string, caminhoAntes: string | null): Promise<boolean> => {
      const lerPeca = () => queryClient.getQueryData<ContentPiece | null>(["piece", pieceId]);
      // a marca já está na peça quando o servidor responde: relida antes de esperar
      await comPrazo(
        queryClient.refetchQueries({ queryKey: ["piece", pieceId] }),
        PRAZO_DE_RELER_MS,
        null,
      );
      let desde: string | null = null;
      const fim = await esperarMudancaDoSlide({
        emCurso: () => {
          const marca = mudancaDoSlide(lerPeca(), index);
          if (marca) desde ??= marca.desde;
          return Boolean(marca);
        },
        invalidar: () => void queryClient.invalidateQueries({ queryKey: ["piece", pieceId] }),
      });
      await comPrazo(
        queryClient.refetchQueries({ queryKey: ["piece", pieceId] }),
        PRAZO_DE_RELER_MS,
        null,
      );
      const pilhaDepois = marcaDaPilhaNaPeca(lerPeca()?.adapted_content, index);
      const motivo = mudancaNaRodada({
        pilhaAntes,
        pilhaDepois,
        slide: slideNaPeca(index),
        caminhoAntes,
        desde,
        demorou: fim === "demorou",
      });
      if (motivo) throw new EditSlideError(motivo, "inteiro_nao_entrou");
      return pilhaDepois !== pilhaAntes;
    },
    [pieceId, queryClient, slideNaPeca],
  );

  /** Muda só a conferência da foto do resultado, se a foto pedida ainda for `pedida`. */
  const marcarFoto = useCallback(
    (index: number, pedida: FotoPedidaNaTela, foto: ConferenciaDaFoto) =>
      setResultados((atuais) =>
        atuais[index]?.fotoPedida === pedida
          ? { ...atuais, [index]: { ...atuais[index], foto } }
          : atuais,
      ),
    [],
  );

  /**
   * Pede a foto nova do slide. `segunda`: a conferência disse que a primeira não
   * atendeu; a foto é pedida de novo com reforço (uma vez só). As duas têm prazo
   * de tela: nenhum "criando" ou "tentando de novo" fica sem fim.
   */
  const gerarFoto = useCallback(
    (index: number, segunda?: { falta: string }) => {
      const lote = amb.current.lote();
      const peca = queryClient.getQueryData<ContentPiece | null>(["piece", pieceId]);
      const pedida: FotoPedidaNaTela = {
        antes: lote?.started_at ?? null,
        tentativa: segunda ? 2 : 1,
        ...(segunda ? { falta: segunda.falta } : {}),
        caminho: fotoDoSlideNaPeca(peca?.adapted_content, index),
      };
      setResultados((atuais) =>
        atuais[index]
          ? {
              ...atuais,
              [index]: {
                ...atuais[index],
                fotoPedida: pedida,
                fotoDemora: false,
                foto: segunda ? { estado: "tentando", falta: segunda.falta } : null,
              },
            }
          : atuais,
      );
      const relogio = setTimeout(
        () => {
          relogios.current.delete(relogio);
          const criando = estadoDaFotoPedida(pedida, amb.current.lote(), index) === "criando";
          setResultados((atuais) => {
            const atual = atuais[index];
            if (atual?.fotoPedida !== pedida) return atuais;
            // a segunda passou do prazo: estado final, o slide segue com a primeira foto nova
            if (segunda) {
              return atual.foto?.estado === "tentando"
                ? {
                    ...atuais,
                    [index]: { ...atual, foto: { estado: "demorou", falta: segunda.falta } },
                  }
                : atuais;
            }
            // a primeira passou do prazo e o lote não terminou: o spinner dá lugar ao próximo passo
            return criando ? { ...atuais, [index]: { ...atual, fotoDemora: true } } : atuais;
          });
        },
        segunda ? PRAZO_DA_SEGUNDA_FOTO_MS : PRAZO_DA_PRIMEIRA_FOTO_MS,
      );
      relogios.current.add(relogio);
      fotos.mutate(
        {
          pieceId,
          slideIndexes: [index],
          composition: lote?.composition,
          ...(segunda ? { reforco: true } : {}),
        },
        {
          onError: (e) => {
            clearTimeout(relogio);
            relogios.current.delete(relogio);
            if (segunda) {
              // a segunda tentativa nem começou: a primeira foto nova fica, e a tela diz o motivo
              setResultados((atuais) =>
                atuais[index]?.fotoPedida === pedida
                  ? {
                      ...atuais,
                      [index]: {
                        ...atuais[index],
                        fotoPedida: null,
                        foto: fotoSemSegundaTentativa(pedida, humanizeError(e.message)),
                      },
                    }
                  : atuais,
              );
              return;
            }
            // o pedido nem começou: o aviso fica no slide em que a pessoa pediu
            setResultados((atuais) =>
              atuais[index]
                ? { ...atuais, [index]: { ...atuais[index], fotoPedida: null } }
                : atuais,
            );
            mostrarErro(index, {
              texto: `A foto nova não foi criada: ${humanizeError(e.message)}`,
              proximo: "Tente a foto de novo em instantes.",
              ajustesIa: false,
            });
            toast.error("Foto não gerada", { description: humanizeError(e.message) });
          },
        },
      );
    },
    [pieceId, queryClient, fotos, mostrarErro],
  );

  /**
   * A foto pedida terminou: espera a prévia mostrar a foto nova, captura o slide e
   * pergunta à IA se a foto atendeu o pedido. Não atendeu na 1ª: pede a foto de
   * novo, com reforço. Captura que falha (a pessoa foi para outro slide, a foto
   * nova não pintou), rede, IA ou prazo: fica sem conferência da foto, e a foto
   * aplicada permanece.
   */
  const conferirFotoNova = async (index: number, pedida: FotoPedidaNaTela) => {
    const pedido = resultadosRef.current[index]?.pedido;
    if (!pedido) {
      // sem o pedido não há o que perguntar: estado final, o campo não fica preso
      marcarFoto(index, pedida, { estado: "sem-conferencia" });
      return;
    }
    marcarFoto(index, pedida, { estado: "conferindo" });
    // o prazo não cancela a tarefa: ela mesma confere se ainda vale antes de gastar IA
    const limite = Date.now() + PRAZO_DA_CONFERENCIA_MS;
    const aindaVale = () =>
      vivo.current && Date.now() < limite && resultadosRef.current[index]?.fotoPedida === pedida;
    const resposta = await comPrazo(
      (async () => {
        await reler();
        const peca = queryClient.getQueryData<ContentPiece | null>(["piece", pieceId]);
        const caminho = fotoDoSlideNaPeca(peca?.adapted_content, index);
        // a foto do slide tem que ser outra: senão a conferência olharia a foto de antes
        if (!caminho || caminho === pedida.caminho) return null;
        // o endereço da foto nova fica pronto para a prévia (a mesma consulta do useSignedUrl)
        const fotoUrl = await queryClient
          .ensureQueryData({
            queryKey: ["signed-url", "renders", caminho],
            queryFn: () => signedUrl("renders", caminho),
          })
          .catch(() => null);
        if (!fotoUrl) return null;
        await espera(PREVIA_ASSENTA_MS);
        // só vale a captura com a foto nova pintada na prévia; senão, null (sem conferência)
        const depois = await slideParaEnvio(
          await comPrazo(amb.current.capturarSlide(index, { fotoUrl }), PRAZO_DA_CAPTURA_MS, null),
        );
        if (!depois || !aindaVale()) return null;
        return await conferirFotoDoSlide(pieceId, {
          index,
          instruction: pedido.instruction,
          depois,
          confirmar: pedido.confirmar,
        });
      })(),
      PRAZO_DA_CONFERENCIA_MS,
      null,
    );
    // a pessoa pediu outra coisa neste slide (ou desfez, ou saiu) enquanto a conferência rodava
    if (!vivo.current || resultadosRef.current[index]?.fotoPedida !== pedida) return;
    // a segunda foto só sai com a tela livre: um pedido, uma rodada ou um desfazer em
    // curso cruzariam com ela (e a foto paga poderia cair num slide já desfeito)
    const livre = !ocupadoRef.current && !resultadosRef.current[index]?.desfeito;
    const passo = passoDaFoto(resposta, pedida.tentativa, livre);
    if (passo.passo === "tentar-de-novo") {
      gerarFoto(index, { falta: passo.falta });
      return;
    }
    marcarFoto(
      index,
      pedida,
      passo.passo === "atendida"
        ? { estado: "atendida" }
        : passo.passo === "nao-atendeu"
          ? { estado: "nao-atendeu", falta: passo.falta }
          : { estado: "sem-conferencia" },
    );
  };

  // O lote de fotos mudou (ou um resultado mudou): alguma foto pedida por uma
  // edição avulsa terminou? Aí a foto nova é conferida, uma vez por foto pedida.
  const loteAgora = ambiente.lote();
  const marcaDoLote = `${loteAgora?.started_at ?? ""}|${loteAgora?.status ?? ""}`;
  useEffect(() => {
    const lote = amb.current.lote();
    for (const [chave, resultado] of Object.entries(resultados)) {
      const index = Number(chave);
      const pedida = resultado.fotoPedida;
      if (!pedida) continue;
      const acao = acaoDaFotoPedida(resultado, estadoDaFotoPedida(pedida, lote, index));
      if (acao === "conferir" && !fotosConferidas.current.has(pedida)) {
        fotosConferidas.current.add(pedida);
        void conferirFotoNova(index, pedida);
      } else if (acao === "segunda-nao-saiu") {
        // a segunda foto falhou (antes ou depois do prazo): o slide está com a primeira foto nova
        marcarFoto(
          index,
          pedida,
          fotoSemSegundaTentativa(pedida, lote?.error ? humanizeError(lote.error) : undefined),
        );
      } else if (acao === "segunda-sem-conferencia") {
        // a segunda entrou na prévia depois do prazo: fica, sem conferência da foto
        marcarFoto(index, pedida, { estado: "sem-conferencia" });
      }
    }
    // conferirFotoNova só lê refs e setters estáveis
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marcaDoLote, resultados, marcarFoto]);

  // A foto de algum slide está em conferência ou na segunda tentativa: o campo conta
  // como ocupado e nenhum pedido, rodada ou desfazer começa nesse intervalo.
  const fotoEmCurso = Object.entries(resultados).find(
    ([chave, resultado]) =>
      fotoEmConferencia(
        resultado,
        estadoDaFotoPedida(resultado.fotoPedida, loteAgora, Number(chave)),
      ) !== null,
  );
  const conferindoFoto = fotoEmCurso ? Number(fotoEmCurso[0]) : null;
  const fotoEmCursoRef = useRef(false);
  fotoEmCursoRef.current = conferindoFoto !== null;

  const desfazer = useCallback(
    async (index: number, confirmar: boolean, Unidade = "Slide") => {
      if (ocupadoRef.current || fotoEmCursoRef.current) return;
      ocupadoRef.current = true;
      mostrarErro(index, null);
      setDesfazendo(index);
      try {
        await chamar(
          { piece_id: pieceId, index, action: "desfazer", confirmar },
          "Não deu para desfazer.",
        );
        guardar(index, {
          conferir: [],
          gerar_foto: false,
          desfeito: true,
          conferencia: { estado: "feito" },
        });
        if (!naTela(index)) toast.success(`${Unidade} ${index + 1}: edição desfeita`);
      } catch (e) {
        const erro = lerErro(e);
        mostrarErro(index, erro);
        if (!naTela(index))
          toast.error(`${Unidade} ${index + 1} não voltou`, { description: erro.texto });
      } finally {
        invalidarPeca(queryClient, pieceId);
        ocupadoRef.current = false;
        if (vivo.current) setDesfazendo(null);
      }
    },
    // naTela e lerErro só leem refs

    [pieceId, queryClient, guardar, mostrarErro],
  );

  /**
   * Depois de aplicar: espera a prévia redesenhar, captura o "depois" e pede a
   * conferência. Captura que falha, rede, IA que não lê imagem, limite ou prazo:
   * o resultado aplicado fica como está, sem conferência.
   */
  const conferir = async (
    index: number,
    resultado: EditSlideResult,
    antes: string | null,
    pedido: { instruction: string; imagens: string[]; confirmar: boolean },
    Unidade: string,
    desenhoDeAntes: string | null,
  ) => {
    let conferencia: Conferencia = { estado: "sem-conferencia" };
    let resumo = resultado.resumo;
    let conferirNumeros = resultado.conferir;
    // slide de modelo cujo desenho a edição pediu de novo (23/11/2026): a conferência
    // espera o desenho novo, que é o que a pessoa vai ver; antes ela era pulada e a tela
    // dizia "atualizado" com o desenho de antes
    let desenhoChegou = true;
    // o desenho que a tela espera ver trocado (o de antes do pedido ou o de antes da correção)
    let esperaDesde = desenhoDeAntes;
    // o desenho com o pedido não saiu: o slide fica com a versão simples (a planta, com o pedido)
    let desenhoFalhou = false;
    if (resultado.redesenho === true) {
      setConferindo(index);
      const estado = await esperarRedesenho(index, desenhoDeAntes);
      if (estado === "desenhando") desenhoChegou = false;
      if (estado === "falhou") desenhoFalhou = true;
    }
    // o desenho de agora, antes da correção da conferência (que pode pedir outro)
    let desenhoAntesDaCorrecao: string | null = null;
    // `confere`: a função publicada conhece a conferência (uma função antiga aplicaria o pedido de novo)
    if (antes && resultado.confere === true && desenhoChegou && vivo.current) {
      setConferindo(index);
      const resposta = await comPrazo(
        (async () => {
          await reler();
          desenhoAntesDaCorrecao = desenhoAtual(index);
          await espera(PREVIA_ASSENTA_MS);
          const depois = await slideParaEnvio(
            await comPrazo(amb.current.capturarSlide(index), PRAZO_DA_CAPTURA_MS, null),
          );
          if (!depois) return null;
          return await conferirSlide(pieceId, {
            index,
            instruction: pedido.instruction,
            antes,
            depois,
            fotoPendente: resultado.gerar_foto,
            confirmar: pedido.confirmar,
          });
        })(),
        PRAZO_DA_CONFERENCIA_MS,
        null,
      );
      conferencia = lerConferencia(resposta);
      if (resposta?.corrigiu) {
        // a correção mudou o slide de novo: a prévia e as listas releem a peça
        resumo = resposta.resumo ?? resumo;
        conferirNumeros = [...new Set([...conferirNumeros, ...(resposta.conferir ?? [])])];
        invalidarPeca(queryClient, pieceId);
        // a correção pediu o desenho de novo: o pronto espera ele chegar
        if (resposta.redesenho === true) {
          esperaDesde = desenhoAntesDaCorrecao;
          const estado = await esperarRedesenho(index, desenhoAntesDaCorrecao);
          if (estado === "desenhando") desenhoChegou = false;
          else invalidarPeca(queryClient, pieceId);
        }
      }
    }
    guardar(index, {
      conferir: conferirNumeros,
      aviso:
        [
          resultado.aviso,
          desenhoFalhou ? REDESENHO_FALHOU : null,
          // só quando o desenho novo chegou: sem ele, a prévia ainda não mudou
          resultado.ajuste_perdido && desenhoChegou && !desenhoFalhou ? AJUSTE_PERDIDO : null,
        ]
          .filter(Boolean)
          .join(" ") || undefined,
      ...(desenhoChegou ? {} : { desenhoPendente: true }),
      gerar_foto: resultado.gerar_foto,
      resumo,
      viu: resultado.viu,
      conferencia,
      pedido,
      confereFoto: confereFotoNova(resultado),
    });
    ocupadoRef.current = false;
    if (vivo.current) setConferindo(null);
    if (!desenhoChegou) {
      // o desenho novo segue chegando por trás: quando chega (a prévia troca pelo Realtime),
      // o "ainda está saindo" sai do resultado, sem prender o campo
      // segue esperando enquanto a peça estiver aberta (até 20 min), para o aviso nunca ficar velho
      void (async () => {
        let estado: EstadoDoRedesenho = "desenhando";
        const ate = Date.now() + ESPERA_DO_REDESENHO_POR_TRAS_MS;
        while (Date.now() < ate && estado === "desenhando" && vivo.current) {
          estado = await esperarRedesenho(index, esperaDesde);
        }
        if (!vivo.current) return;
        // passou do prazo em que o servidor dá o trabalho por morto e nada chegou: não saiu
        // (sem isto, "ainda está saindo… aparece sozinho" ficava para sempre com a função caída)
        const naoComecou = estado === "desenhando";
        if (naoComecou) estado = "falhou";
        setResultados((atuais) => {
          const atual = atuais[index];
          if (!atual?.desenhoPendente) return atuais;
          const juntar = (aviso: string | undefined, frase: string) =>
            aviso?.includes(frase) ? aviso : [aviso, frase].filter(Boolean).join(" ");
          // o desenho chegou: sem o ajuste à mão de imagens e grafismos, o aviso vem agora;
          // não saiu, a versão simples fica e a tela diz como tentar de novo
          const aviso =
            estado === "falhou"
              ? juntar(atual.aviso, naoComecou ? REDESENHO_NAO_COMECOU : REDESENHO_FALHOU)
              : resultado.ajuste_perdido
                ? juntar(atual.aviso, AJUSTE_PERDIDO)
                : atual.aviso;
          return { ...atuais, [index]: { ...atual, desenhoPendente: false, aviso } };
        });
      })();
    }
    // a foto nova só começa depois da conferência: o lote de fotos e a correção não gravam juntos
    if (resultado.gerar_foto) gerarFoto(index);
    const faltou = conferencia.estado === "faltou";
    const titulo = naTela(index) ? Unidade : `${Unidade} ${index + 1}`;
    toast[faltou || !desenhoChegou ? "warning" : "success"](
      faltou
        ? `${titulo} mudou, mas faltou algo`
        : desenhoChegou
          ? `${titulo} atualizado`
          : `${titulo}: desenho novo a caminho`,
      {
        description: faltou
          ? (conferencia as { falta: string }).falta
          : !desenhoChegou
            ? "O slide já tem o pedido; o desenho dele aparece na prévia quando ficar pronto."
            : (resumo ??
              (conferirNumeros.length
                ? `Confira antes de aprovar: ${conferirNumeros.join(", ")}`
                : undefined)),
        action: {
          label: "Desfazer",
          onClick: () => void desfazer(index, pedido.confirmar, Unidade),
        },
      },
    );
  };

  /**
   * Aplica o pedido em UM slide: captura o slide da prévia, pede a edição e, por
   * trás, confere o resultado. Resolve quando a edição volta (true = aplicou).
   */
  const aplicar = useCallback(
    async (entrada: {
      index: number;
      instruction: string;
      imagens: string[];
      confirmar: boolean;
      Unidade: string;
    }): Promise<boolean> => {
      if (ocupadoRef.current || fotoEmCursoRef.current) return false;
      ocupadoRef.current = true;
      const { index } = entrada;
      mostrarErro(index, null);
      guardar(index, null);
      setEmVoo({ index, etapa: "preparando" });
      const pedido = {
        instruction: entrada.instruction,
        imagens: entrada.imagens,
        confirmar: entrada.confirmar,
      };
      try {
        // o slide como está na tela vai junto; sem captura (falha ou prazo), o pedido segue sem imagem
        const antes = await slideParaEnvio(
          await comPrazo(amb.current.capturarSlide(index), PRAZO_DA_CAPTURA_MS, null),
        );
        setEmVoo({ index, etapa: "aplicando" });
        const desenhoDeAntes = desenhoAtual(index);
        const resultado = await editarSlide(pieceId, {
          index,
          instruction: entrada.instruction,
          slidePng: antes,
          desenhoNaTela: amb.current.desenhoNaTela?.(index) ?? null,
          imagens: entrada.imagens,
          confirmar: entrada.confirmar,
        });
        if (resultado.inteiro_gerando === true) {
          // o slide é imagem: a imagem nova sai em segundo plano, sem foto nova nem conferência
          // por print. O campo segue em "Aplicando…" até a peça relida trazer a marca da
          // mudança (a página pausa o campo deste slide e mostra o andamento na prévia).
          await reler();
          invalidarPeca(queryClient, pieceId);
          toast.success("Mudança pedida", { description: MUDANCA_PEDIDA });
          ocupadoRef.current = false;
          if (vivo.current) setEmVoo(null);
          return true;
        }
        invalidarPeca(queryClient, pieceId);
        guardar(index, {
          conferir: resultado.conferir,
          aviso: resultado.aviso,
          gerar_foto: resultado.gerar_foto,
          resumo: resultado.resumo,
          viu: resultado.viu,
          conferencia: null,
          pedido,
          confereFoto: confereFotoNova(resultado),
          ...(resultado.redesenho === true ? { redesenho: true } : {}),
        });
        if (vivo.current) setEmVoo(null);
        // segue sozinha: quem esperava o pedido (a confirmação, o campo) já pode fechar
        void conferir(index, resultado, antes, pedido, entrada.Unidade, desenhoDeAntes).finally(
          () => {
            // por via das dúvidas: a trava nunca fica presa se a conferência quebrar
            ocupadoRef.current = false;
            if (vivo.current) setConferindo(null);
          },
        );
        return true;
      } catch (e) {
        const erro = lerErro(e);
        mostrarErro(index, erro);
        // a pessoa já foi para outro slide: o erro também aparece onde ela está
        if (!naTela(index)) {
          toast.error(`${entrada.Unidade} ${index + 1} não mudou`, {
            description: `${erro.texto} ${erro.proximo}`,
          });
        }
        ocupadoRef.current = false;
        if (vivo.current) setEmVoo(null);
        return false;
      }
    },
    // conferir, naTela e lerErro só leem refs e setters estáveis
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pieceId, queryClient, guardar, mostrarErro, gerarFoto, desfazer],
  );

  /**
   * Aplica o pedido em todos os slides, em sequência, reusando o edit-slide por
   * slide (sem conferência por slide: seria o dobro de chamadas). A captura dos
   * slides já faz parte da rodada. As fotos novas saem num lote só, no fim.
   */
  const iniciarTodos = useCallback(
    async (entrada: {
      indices: number[];
      instruction: string;
      imagens: string[];
      confirmar: boolean;
      unidade: string;
    }) => {
      if (ocupadoRef.current || fotoEmCursoRef.current) return;
      ocupadoRef.current = true;
      cancelar.current = false;
      const base: RodadaDeEdicao = {
        estado: "preparando",
        pedido: entrada.instruction,
        unidade: entrada.unidade,
        total: entrada.indices.length,
        feitos: 0,
        cancelando: false,
        resumo: null,
        confirmar: entrada.confirmar,
        marcas: {},
      };
      setRodada(base);
      try {
        // cada slide vai com a imagem dele; sem captura, o slide segue só com o texto
        const capturas = new Map<number, string>();
        const artes = await comPrazo(amb.current.capturarTodos(), PRAZO_DE_TODOS_MS, []);
        for (const arte of artes) {
          const pronta = await slideParaEnvio(arte.blob);
          if (pronta) capturas.set(arte.index, pronta);
        }
        // os slides que mudaram sem empilhar nada (refeitos como imagem do original)
        const semPilha = new Set<number>();
        // slides em que o ajuste à mão de imagens e grafismos saiu (o desenho não partiu da prévia)
        const semAjuste: number[] = [];
        if (vivo.current) setRodada((r) => (r ? { ...r, estado: "rodando" } : r));
        const resultado = await rodarEmTodos({
          indices: entrada.indices,
          cancelado: () => cancelar.current,
          aoAndar: (feitos) => setRodada((r) => (r ? { ...r, feitos } : r)),
          editar: async (index) => {
            // a pilha do "Desfazer" e a imagem antes: o slide que é imagem conta como mudado
            // se a pilha andar ou se a imagem for outra e valer (o refeito do original não empilha)
            const pilhaAntes = marcaDaPilha(index);
            const caminhoAntes = caminhoDaImagem(slideNaPeca(index));
            const desenhoAntes = desenhoAtual(index);
            const r = await editarSlide(pieceId, {
              index,
              instruction: entrada.instruction,
              slidePng: capturas.get(index),
              imagens: entrada.imagens,
              confirmar: entrada.confirmar,
              // o slide que está na tela leva o ajuste à mão; os outros, não
              desenhoNaTela: amb.current.desenhoNaTela?.(index) ?? null,
            });

            // o resultado antigo deste slide (de um pedido só nele) deixa de valer
            guardar(index, null);
            // cada slide aparece mudado na prévia assim que volta
            invalidarPeca(queryClient, pieceId);
            // slide que é imagem: a imagem nova sai em segundo plano; a rodada espera ela antes
            // do próximo slide (sem foto nova: o servidor responde `gerar_foto: false`)
            if (r.inteiro_gerando === true) {
              const empilhou = await esperarImagemNova(index, pilhaAntes, caminhoAntes);
              if (!empilhou) semPilha.add(index);
            }
            // slide de modelo redesenhado com o pedido: a rodada espera o desenho antes do
            // próximo slide (com desenho em andamento, a edição do próximo seria recusada)
            const desenho =
              r.redesenho === true ? await esperarRedesenho(index, desenhoAntes) : null;
            // o ajuste à mão saiu: só conta quando o desenho novo chegou (senão a prévia não mudou)
            if (r.ajuste_perdido === true && desenho === "pronto") semAjuste.push(index);
            return r;
          },
        });
        const resumo = resumoDaRodada(resultado, entrada.indices.length, entrada.unidade);
        // como cada slide ficou: o "Desfazer em todos" só volta o que ainda estiver assim
        await reler();
        const marcas = Object.fromEntries(resumo.mudaram.map((i) => [i, marcaDaPilha(i)]));
        setRodada((r) => ({
          ...(r ?? base),
          estado: "pronta",
          cancelando: false,
          feitos: resultado.resultados.length,
          resumo,
          marcas,
          semDesfazer: resumo.mudaram.filter((i) => semPilha.has(i)),
          // o bloco da rodada também diz onde o ajuste à mão saiu (o toast some)
          proximo: [
            proximoDaRodada(resumo, resultado, entrada.unidade),
            semAjuste.length
              ? `${semAjuste.length === 1 ? `No ${entrada.unidade}` : `Nos ${entrada.unidade}s`} ${semAjuste.map((i) => i + 1).join(", ")}, as fotos e os grafismos que você tinha ajustado à mão voltaram ao lugar do desenho. ${AJUSTE_PERDIDO_PROXIMO}`
              : "",
          ]
            .filter(Boolean)
            .join(" "),
        }));
        if (semAjuste.length && vivo.current) {
          const quais = semAjuste.map((i) => i + 1).join(", ");
          toast.warning(
            semAjuste.length === 1
              ? `No ${entrada.unidade} ${quais}, as fotos e os grafismos voltaram ao lugar`
              : `Nos ${entrada.unidade}s ${quais}, as fotos e os grafismos voltaram ao lugar`,
            { description: AJUSTE_PERDIDO_PROXIMO },
          );
        }
        invalidarPeca(queryClient, pieceId);
        // as fotos novas saem num lote só, depois de todos os textos e desenhos
        if (resumo.fotos.length && vivo.current) {
          fotos.mutate(
            { pieceId, slideIndexes: resumo.fotos, composition: amb.current.lote()?.composition },
            {
              // o lote nem começou: dito no bloco da rodada, com o que fazer
              onError: (e) => setRodada((r) => (r ? { ...r, erroDasFotos: e.message } : r)),
            },
          );
        }
      } catch (e) {
        // erro inesperado no meio da rodada: ela termina num estado que dá para fechar, nunca presa em "rodando"
        const motivo = humanizeError(e instanceof Error ? e.message : String(e));
        const resumo = resumoDaRodada(
          { resultados: [], cancelada: false, parouPor: motivo },
          entrada.indices.length,
          entrada.unidade,
        );
        setRodada((r) => ({
          ...(r ?? base),
          estado: "pronta",
          cancelando: false,
          resumo: {
            ...resumo,
            titulo: "A rodada parou antes de terminar.",
            linhas: [
              `${motivo.replace(/[.\s]+$/, "")}. Alguns ${entrada.unidade === "quadro" ? "quadros" : "slides"} podem ter mudado: confira a prévia.`,
            ],
          },
          proximo: "Próximo: confira a prévia e aplique de novo no que faltou.",
        }));
        invalidarPeca(queryClient, pieceId);
      } finally {
        ocupadoRef.current = false;
      }
    },
    // reler só usa o queryClient
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pieceId, queryClient, fotos, guardar, marcaDaPilha, slideNaPeca, esperarImagemNova],
  );

  /** Para depois do slide que está sendo pedido agora. */
  const cancelarRestante = useCallback(() => {
    cancelar.current = true;
    setRodada((r) =>
      r && (r.estado === "rodando" || r.estado === "preparando") ? { ...r, cancelando: true } : r,
    );
  }, []);

  /**
   * Volta os slides mudados nesta rodada, um a um, sem parar no primeiro erro.
   * Slide que recebeu outra edição (ou um desfazer) depois da rodada fica como está.
   */
  const desfazerTudo = useCallback(async () => {
    const atual = rodada;
    if (!atual?.resumo || atual.estado !== "pronta" || ocupadoRef.current || fotoEmCursoRef.current)
      return;
    ocupadoRef.current = true;
    setRodada({ ...atual, estado: "desfazendo" });
    try {
      await reler();
      // o slide refeito do original não empilhou nada: o desfazer dele voltaria uma edição de antes
      const semDesfazer = atual.resumo.mudaram.filter((i) => atual.semDesfazer?.includes(i));
      const d = await desfazerEmTodos({
        indices: atual.resumo.mudaram.filter((i) => !semDesfazer.includes(i)),
        intacto: (index) => marcaDaPilha(index) === atual.marcas[index],
        desfazer: (index) =>
          chamar(
            { piece_id: pieceId, index, action: "desfazer", confirmar: atual.confirmar },
            "Não deu para desfazer.",
          ),
      });
      // o que não voltou por erro continua na lista: um novo "Desfazer em todos" só volta o que falta
      setRodada({
        ...atual,
        estado: d.falharam.length ? "pronta" : "desfeita",
        resumo: { ...atual.resumo, mudaram: d.falharam },
        desfeito: resumoDoDesfazer(d, atual.unidade, semDesfazer),
      });
    } catch (e) {
      // erro inesperado: volta ao resumo da rodada, com o motivo e o botão para tentar de novo ou fechar
      setRodada({
        ...atual,
        estado: "pronta",
        desfeito: {
          titulo: "Não deu para desfazer em todos.",
          linhas: [
            `${humanizeError(e instanceof Error ? e.message : String(e)).replace(/[.\s]+$/, "")}. Confira a prévia e clique em “Desfazer em todos” de novo.`,
          ],
        },
      });
    } finally {
      ocupadoRef.current = false;
      invalidarPeca(queryClient, pieceId);
    }
    // reler só usa o queryClient
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rodada, pieceId, queryClient, marcaDaPilha]);

  const limparRodada = useCallback(() => setRodada(null), []);
  /**
   * Um slide saiu da peça ("Excluir este slide"): os números mudaram, então o
   * resultado, o erro e a rodada guardados por número apontariam para o vizinho.
   */
  const esquecerPorNumero = useCallback(() => {
    setResultados({});
    setErros({});
    setRodada(null);
  }, []);

  const ocupado =
    emVoo !== null ||
    conferindo !== null ||
    desfazendo !== null ||
    conferindoFoto !== null ||
    rodada?.estado === "preparando" ||
    rodada?.estado === "rodando" ||
    rodada?.estado === "desfazendo";

  return {
    emVoo,
    conferindo,
    conferindoFoto,
    desfazendo,
    resultados,
    erros,
    rodada,
    ocupado,
    aplicar,
    desfazer,
    gerarFoto,
    mostrarErro,
    iniciarTodos,
    cancelarRestante,
    desfazerTudo,
    limparRodada,
    esquecerPorNumero,
  };
}

export type EdicaoDeSlides = ReturnType<typeof useEdicaoDeSlides>;

export interface EditCaptionResult {
  /** A legenda que ficou gravada. */
  legenda: string;
  /** O que mudou, numa frase curta (só quando a IA reescreveu). */
  resumo?: string;
  /** Números que a IA pôs e a peça não tinha: a pessoa confere. */
  conferir?: string[];
  provider?: string;
  model?: string;
}

/**
 * "O que mudar nesta legenda" (edge edit-slide, ações `legenda`): grava a legenda
 * escrita pela pessoa (`texto`), pede à IA de Texto para reescrever (`instrucao`,
 * opcional) ou desfaz a última mudança. `confirmar` vai quando a peça saiu da revisão.
 */
export function useEditCaption(pieceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      texto?: string;
      instrucao?: string;
      desfazer?: boolean;
      confirmar: boolean;
    }): Promise<EditCaptionResult> => {
      const legenda = input.desfazer
        ? { desfazer: true }
        : input.texto !== undefined
          ? { texto: input.texto }
          : { instrucao: input.instrucao ?? "" };
      const { data, error } = await supabase.functions.invoke("edit-slide", {
        body: { piece_id: pieceId, legenda, confirmar: input.confirmar },
      });
      if (error) {
        throw new Error(await getFunctionErrorMessage(error, "Não deu para mudar a legenda."));
      }
      return data as EditCaptionResult;
    },
    onSuccess: () => {
      // a legenda aparece na peça, na lista da Biblioteca e no texto copiado/exportado
      void queryClient.invalidateQueries({ queryKey: ["piece", pieceId] });
      void queryClient.invalidateQueries({ queryKey: ["pieces"] });
      void queryClient.invalidateQueries({ queryKey: ["pieces-pending-count"] });
    },
  });
}
