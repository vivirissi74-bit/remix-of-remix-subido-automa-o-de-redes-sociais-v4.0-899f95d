import { useCallback, useEffect, useMemo, useState } from "react";
import {
  keepPreviousData,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { kickDirector, useDirectorJob } from "@/hooks/use-director-jobs";
import { useUploadRemakeFrame } from "@/hooks/use-video-remake";
import { useReplicateVideoModels } from "@/hooks/use-video-models";
import type { BrandVoice } from "@/hooks/use-voices";
import { supabase } from "@/integrations/supabase/client";
import { getFunctionError } from "@/lib/edge-functions";
import { normalizarEstilo, type ReferenciaDoVideo } from "@/lib/estilo-da-referencia";
import {
  formatoDaImagem,
  formatoDoVideo,
  linhaDoVideo,
  referenciaDoVideo,
  type OpcaoDeCorrecao,
} from "@/lib/linha-da-tela";
import type { Formato, InicioDaCena, ModeloDaCena, PedidoDeCena } from "@/lib/linha-do-tempo";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// Dados do vídeo em linha do tempo (lote 1). Todas as chamadas ao servidor
// moram aqui: as ações `linha_*` da função `video-remake` (contrato em
// docs/video-linha-do-tempo-lote1.md, B1, e lote2.md, B: acrescentar cena e
// juntar de novo). O vídeo é uma linha de
// director_jobs (`config.mode = 'linha'`, `artifacts.linha`), lida pelo
// useDirectorJob: React Query + o Realtime da linha + releitura enquanto anda.
// Toda ação invalida ["director-jobs"], que cobre o vídeo aberto, a lista de
// Vídeos e a contagem de produções ativas.
// ---------------------------------------------------------------------------

const EDGE = "video-remake";

/** A frase do erro: `motivo` (trava da cena) ou a mensagem do envelope padrão, com o código. */
async function erroDaResposta(
  error: unknown,
  fallback: string,
): Promise<{ message: string; code: string | null }> {
  const ctx = (error as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.clone === "function") {
    const corpo = (await ctx
      .clone()
      .json()
      .catch(() => null)) as { motivo?: unknown; error?: { motivo?: unknown } } | null;
    const motivo = corpo?.motivo ?? corpo?.error?.motivo;
    if (typeof motivo === "string" && motivo.trim()) return { message: motivo, code: null };
  }
  return getFunctionError(error, fallback);
}

/** Erro de uma ação da linha do tempo; `code` = o do envelope (ex.: "not_connected"). */
export class ErroDaLinha extends Error {
  code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.name = "ErroDaLinha";
    this.code = code;
  }
}

async function chamar<T>(body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke(EDGE, { body });
  if (error) {
    const { message, code } = await erroDaResposta(error, fallback);
    throw new ErroDaLinha(message, code);
  }
  return data as T;
}

/** O vídeo aberto: o job, a linha do tempo dele e o formato. */
export function useVideoDaLinha(jobId: string | undefined) {
  const query = useDirectorJob(jobId);
  const job = query.data ?? null;
  return { query, job, linha: linhaDoVideo(job), formato: formatoDoVideo(job) };
}

/**
 * Os modelos de cena para este formato, com o que cada um aceita e o preço na
 * resolução da cena (`linha_modelos`). `primarioId` é o primário do catálogo,
 * lido do mesmo catálogo que as outras telas de vídeo usam.
 */
export function useModelosDaCena(formato: Formato, resolucao: string, ativo = true) {
  const query = useQuery({
    queryKey: ["linha-modelos", formato, resolucao],
    // vídeo do fluxo de hoje aberto na página: a lista da linha do tempo não é lida
    enabled: ativo,
    staleTime: 60_000,
    retry: false,
    queryFn: () =>
      chamar<{ modelos: ModeloDaCena[] }>(
        { action: "linha_modelos", formato, resolucao },
        "Não deu para carregar os modelos.",
      ),
  });
  const catalogo = useReplicateVideoModels("scene_i2v");
  return {
    query,
    modelos: query.data?.modelos ?? [],
    primarioId: catalogo.data?.find((m) => m.isDefault)?.id ?? null,
    /** a lista e o primário chegaram (ou o primário falhou: segue sem ele) */
    pronto: query.isSuccess && !catalogo.isLoading,
  };
}

/**
 * A voz do vídeo como vai ao servidor; null = a voz da marca (o motor segue a
 * ordem de sempre). Isolado aqui para o ajuste fino do contrato ser uma linha.
 */
export function corpoDaVoz(voz: BrandVoice | null): Record<string, unknown> | null {
  if (!voz) return null;
  return {
    provedor: voz.provider,
    brand_voice_id: voz.id,
    ...(voz.provider_voice_id ? { id: voz.provider_voice_id } : {}),
  };
}

export interface LegendaDoVideo {
  ligada: boolean;
  estilo?: string;
  posicao?: string;
}

function useInvalidarVideo() {
  const queryClient = useQueryClient();
  // ["director-jobs"] cobre o vídeo aberto (["director-jobs", id]), a lista e as ativas
  return () => queryClient.invalidateQueries({ queryKey: ["director-jobs"] });
}

/**
 * A referência como vai ao servidor: uma cópia com o estilo passado de novo pela
 * lista fechada. A da tela não muda (o Desfazer do painel confere por identidade).
 */
function referenciaParaOServidor(referencia: ReferenciaDoVideo | null): ReferenciaDoVideo | null {
  if (!referencia) return null;
  return { ...referencia, estilo: normalizarEstilo(referencia.estilo).estilo ?? referencia.estilo };
}

/** Cria o vídeo com a primeira cena (`linha_criar`) e acorda o motor. */
export function useCriarVideoDaLinha() {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (input: {
      formato: Formato;
      voz: BrandVoice | null;
      legenda: LegendaDoVideo;
      cena: PedidoDeCena;
      /** a referência de estilo lida antes de o vídeo existir (vale para o vídeo inteiro) */
      referencia?: ReferenciaDoVideo | null;
    }) => {
      const voz = corpoDaVoz(input.voz);
      const referencia = referenciaParaOServidor(input.referencia ?? null);
      return chamar<{ job_id: string }>(
        {
          action: "linha_criar",
          formato: input.formato,
          ...(voz ? { voz } : {}),
          legenda: input.legenda,
          cena: input.cena,
          ...(referencia ? { referencia } : {}),
        },
        "Não deu para gerar a cena.",
      );
    },
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/** Refaz a cena que falhou ou foi cancelada (`linha_cena`). */
export function useRefazerCena(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (input: { cenaId: string; cena: PedidoDeCena }) =>
      chamar<{ ok: true }>(
        { action: "linha_cena", job_id: jobId, cena_id: input.cenaId, cena: input.cena },
        "Não deu para refazer a cena.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    // 409 ("O vídeo mudou"): a releitura já mostra o vídeo de agora
    onSettled: () => invalidar(),
  });
}

/**
 * "Tentar de novo" o preparo do vídeo original que não ficou pronto, no mesmo vídeo
 * (`linha_cena` com o `cena_id` da cena original e sem pedido de cena): a cena volta
 * a ser preparada; nenhum vídeo novo é criado.
 */
export function useTentarOriginal(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (cenaId: string) =>
      chamar<{ ok: true }>(
        { action: "linha_cena", job_id: jobId, cena_id: cenaId },
        "Não deu para preparar o vídeo original de novo.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/**
 * Acrescenta a cena no fim do vídeo (`linha_cena` sem `cena_id`). Com outra cena
 * gerando, a nova entra na fila e começa sozinha depois. Devolve o id da cena nova.
 */
export function useAcrescentarCena(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (cena: PedidoDeCena) =>
      chamar<{ ok: true; job_id?: string; cena_id?: string }>(
        { action: "linha_cena", job_id: jobId, cena },
        "Não deu para acrescentar a cena.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    // 409 (o vídeo mudou ou chegou ao limite): a releitura mostra o vídeo de agora
    onSettled: () => invalidar(),
  });
}

/** Junta as cenas prontas de novo depois de uma junção que falhou (`linha_juntar`). */
export function useJuntarDeNovo(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: () =>
      chamar<{ ok: true }>(
        { action: "linha_juntar", job_id: jobId },
        "Não deu para juntar as cenas.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/**
 * Cria um vídeo de linha do tempo novo que começa com este vídeo pronto do fluxo
 * de hoje (`linha_continuar`); o original não muda. Devolve o id do vídeo novo.
 */
export function useContinuarVideo() {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (origemId: string) =>
      chamar<{ job_id: string }>(
        { action: "linha_continuar", origem_id: origemId },
        "Não deu para criar o vídeo novo.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/**
 * "Editar na linha do tempo" (`linha_do_classico`): um vídeo novo de linha do tempo com as
 * cenas de um vídeo do Diretor pronto; o original não muda. `existente` = a cópia já existia
 * (nada foi gasto). Devolve o id do vídeo novo.
 */
export function useEditarNaLinha() {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (origemId: string) =>
      chamar<{ job_id: string; existente?: boolean }>(
        { action: "linha_do_classico", origem_id: origemId },
        "Não deu para abrir este vídeo na linha do tempo.",
      ),
    onSuccess: (r) => {
      if (!r.existente) void kickDirector();
    },
    // a lista de Vídeos, o vídeo de origem (o botão vira "Abrir…") e a cópia
    onSettled: () => invalidar(),
  });
}

/**
 * A cópia editável deste vídeo do Diretor, quando já existe (`config.origem.cenas`): o botão
 * abre ela em vez de converter de novo. null = não existe. Sob ["director-jobs"]: toda ação de
 * vídeo relê.
 */
export function useCopiaNaLinha(origemId: string | undefined) {
  return useQuery({
    queryKey: ["director-jobs", "copia-na-linha", origemId],
    enabled: Boolean(origemId),
    staleTime: 30_000,
    queryFn: async (): Promise<string | null> => {
      const { data, error } = await supabase
        .from("director_jobs")
        .select("id")
        .eq("config->origem->>job_id", origemId!)
        .eq("config->origem->>cenas", "true")
        .is("config->>excluido_em", null)
        .order("created_at", { ascending: false })
        .limit(1);
      if (error) throw new Error(error.message);
      return (data?.[0] as { id: string } | undefined)?.id ?? null;
    },
  });
}

/**
 * "Tentar de novo" a cena que veio do vídeo do Diretor e falhou no acabamento (`linha_cena`
 * sem pedido): refaz só a legenda e o tamanho, sem gerar o clipe de novo.
 */
export function useTentarAcabamento(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (cenaId: string) =>
      chamar<{ ok: true }>(
        { action: "linha_cena", job_id: jobId, cena_id: cenaId },
        "Não deu para tentar a cena de novo.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/** Troca a ordem das cenas (`linha_ordenar`); a junção roda sozinha depois. */
export function useOrdenarCenas(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (ordem: string[]) =>
      chamar<{ ok: true }>(
        { action: "linha_ordenar", job_id: jobId, ordem },
        "Não deu para trocar a ordem das cenas.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/** Tira a cena do vídeo (`linha_apagar`); os arquivos ficam para o Desfazer. */
export function useApagarCena(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (cenaId: string) =>
      chamar<{ ok: true }>(
        { action: "linha_apagar", job_id: jobId, cena_id: cenaId },
        "Não deu para tirar a cena do vídeo.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/** Desfaz o apagar (`linha_restaurar`): a cena volta para onde estava. */
export function useRestaurarCena(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (cenaId: string) =>
      chamar<{ ok: true }>(
        { action: "linha_restaurar", job_id: jobId, cena_id: cenaId },
        "Não deu para trazer a cena de volta.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/**
 * Volta a cena para uma versão anterior (`linha_versao`). `versao` é a posição
 * dela em `cena.versoes` (ajuste de uma linha se o contrato pedir outro id).
 */
export function useVoltarVersao(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (input: { cenaId: string; versao: number }) =>
      chamar<{ ok: true }>(
        { action: "linha_versao", job_id: jobId, cena_id: input.cenaId, versao: input.versao },
        "Não deu para voltar para esta versão.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    onSettled: () => invalidar(),
  });
}

/**
 * "Usar esta versão" do vídeo inteiro (`linha_usar_versao`): uma montagem (`path`) ou uma
 * edição do Claude (`editId`). Sem custo: nada é gerado nem juntado. A tela relê o vídeo e
 * as edições (a versão em uso e as cenas mudam juntas).
 */
export function useUsarVersao(jobId: string) {
  const invalidar = useInvalidarVideo();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (alvo: { path: string } | { editId: string }) =>
      chamar<{ ok: true; restaurou: boolean }>(
        "editId" in alvo
          ? { action: "linha_usar_versao", job_id: jobId, edit_id: alvo.editId }
          : { action: "linha_usar_versao", job_id: jobId, path: alvo.path },
        "Não deu para usar esta versão.",
      ),
    // devolve a promessa: o botão só libera quando a tela já mostra a versão nova em uso
    onSettled: () =>
      Promise.all([
        invalidar(),
        queryClient.invalidateQueries({ queryKey: ["video-edit-versions", jobId] }),
        queryClient.invalidateQueries({ queryKey: ["video-edit", jobId] }),
      ]),
  });
}

/**
 * A chave das opções do "Mudar um detalhe". O começo (`linha-correcao-opcoes`) está em
 * CONNECTION_QUERY_KEYS: cada opção diz se a conta do Replicate está conectada, e quem
 * conecta noutra aba volta e vê o estado de agora.
 */
export function chaveDasOpcoesDaCorrecao(
  jobId: string | undefined,
  cena: { id: string; estado: string; clipe?: string; pronta?: string } | null | undefined,
) {
  // a versão da cena entra na chave: refazer, voltar a outra versão ou mudar um detalhe
  // muda o clipe (e o tamanho dele), e as opções são lidas de novo
  return [
    "linha-correcao-opcoes",
    jobId,
    cena?.id,
    cena?.estado ?? null,
    cena?.clipe ?? cena?.pronta ?? null,
  ] as const;
}

/**
 * "Mudar um detalhe": os modelos de edição para esta cena (`linha_correcao_opcoes`), com o
 * custo nela, o que cada um preserva e o motivo de quem não serve. Só leitura, sem custo.
 */
export function useOpcoesDaCorrecao(
  jobId: string | undefined,
  cena: { id: string; estado: string; clipe?: string; pronta?: string } | null | undefined,
  ativo = true,
) {
  const cenaId = cena?.id;
  return useQuery({
    queryKey: chaveDasOpcoesDaCorrecao(jobId, cena),
    enabled: Boolean(ativo && jobId && cenaId),
    staleTime: 30_000,
    retry: false,
    queryFn: () =>
      chamar<{ opcoes: OpcaoDeCorrecao[]; motivo: string | null }>(
        { action: "linha_correcao_opcoes", job_id: jobId, cena_id: cenaId },
        "Não deu para carregar os modelos de edição.",
      ),
  });
}

/**
 * "Mudar um detalhe" de uma cena pronta (`linha_corrigir`): a de agora fica no vídeo até a
 * mudada chegar. Invalida o vídeo (["director-jobs"]) e as opções da cena.
 */
export function useCorrigirCena(jobId: string) {
  const invalidar = useInvalidarVideo();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { cenaId: string; texto: string; modelId: string }) =>
      chamar<{ ok: true; cena_id?: string }>(
        {
          action: "linha_corrigir",
          job_id: jobId,
          cena_id: input.cenaId,
          texto: input.texto,
          model_id: input.modelId,
        },
        "Não deu para mudar a cena.",
      ),
    onSuccess: () => {
      void kickDirector();
    },
    // 409 ("O vídeo mudou"): a releitura já mostra o vídeo de agora
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["linha-correcao-opcoes", jobId] });
      return invalidar();
    },
  });
}

/** Cancela a cena que está gerando, ou tira da fila a que espera (`linha_cancelar`). */
export function useCancelarCena(jobId: string) {
  const invalidar = useInvalidarVideo();
  return useMutation({
    mutationFn: (cenaId: string) =>
      chamar<{ ok: true }>(
        { action: "linha_cancelar", job_id: jobId, cena_id: cenaId },
        "Não deu para cancelar a cena.",
      ),
    onSettled: () => invalidar(),
  });
}

// ── a referência de estilo do vídeo ──────────────────────────────────────────

const chaveDaReferencia = (jobId: string | null) => ["linha-referencia", jobId ?? ""] as const;

/**
 * A referência de estilo do vídeo aberto (`config.referencia`) e a troca dela
 * (`linha_referencia`). A tela guarda o MESMO objeto que o painel entregou (o
 * "Desfazer" do painel confere por identidade) e manda ao servidor só uma cópia
 * conferida. As gravações saem uma de cada vez, na ordem em que a pessoa mexeu
 * (escopo da mutação). Se o servidor recusar, a tela volta para a referência
 * guardada no vídeo, com o aviso (estado de agora). Invalida o vídeo.
 */
export function useReferenciaDoVideo(jobId: string, config: unknown) {
  const invalidar = useInvalidarVideo();
  const [naTela, setNaTela] = useState<{ valor: ReferenciaDoVideo | null } | null>(null);
  const guardada = useMemo(() => referenciaDoVideo({ config }), [config]);
  const { mutate } = useMutation({
    mutationKey: chaveDaReferencia(jobId),
    scope: { id: `linha-referencia-${jobId}` },
    mutationFn: (referencia: ReferenciaDoVideo | null) =>
      chamar<{ ok: true }>(
        {
          action: "linha_referencia",
          job_id: jobId,
          referencia: referenciaParaOServidor(referencia),
        },
        "Não deu para guardar a referência no vídeo.",
      ),
    // aqui, e não no mutate: o aviso vale para toda gravação recusada, não só a última
    onError: (err) => {
      setNaTela(null);
      toast.error("Não deu para guardar a referência", { description: err.message });
    },
    onSettled: () => invalidar(),
  });
  const mudar = useCallback(
    (valor: ReferenciaDoVideo | null) => {
      setNaTela({ valor });
      mutate(valor);
    },
    [mutate],
  );
  return { referencia: naTela ? naTela.valor : guardada, mudar };
}

/**
 * A referência sendo guardada no vídeo agora. O Gerar espera: o servidor lê a
 * referência guardada, e gerar no meio da gravação mandaria o estilo de antes.
 */
export function useGuardandoReferencia(jobId: string | null): boolean {
  return useIsMutating({ mutationKey: chaveDaReferencia(jobId) }) > 0 && Boolean(jobId);
}

/** O que vai ao modelo nesta cena com o estilo da referência (`linha_previa_estilo`). */
export interface EnvioDoEstilo {
  texto: string;
  fora: string[];
  /** a prévia ainda vem ("montando") ou não veio ("falhou"); sem estado, é a resposta */
  estado?: "montando" | "falhou";
}

/** Sem referência, nada do estilo vai ao modelo: a mesma resposta do servidor. */
export const SEM_ESTILO: EnvioDoEstilo = { texto: "", fora: [] };
const MONTANDO: EnvioDoEstilo = { texto: "", fora: [], estado: "montando" };
const FALHOU: EnvioDoEstilo = { texto: "", fora: [], estado: "falhou" };

/** A cena como está no formulário, para a prévia (o pedido e a fala como vão no Gerar). */
export interface CenaDaPrevia {
  pedido: string;
  modelo_id: string;
  inicio: InicioDaCena;
  formato: Formato;
  pessoas: boolean;
  fala: string;
  /** o plano da referência que a cena usa (índice base 0) */
  plano: number;
  /** posição da cena no vídeo (1 = primeira) */
  ordem: number;
}

/** A pausa na digitação antes de pedir a prévia de novo. */
const PAUSA_DA_PREVIA_MS = 500;

/** O valor depois de `ms` sem mudar (o primeiro vale na hora). */
function useValorParado<T>(valor: T, ms: number): T {
  const [parado, setParado] = useState(valor);
  useEffect(() => {
    const id = window.setTimeout(() => setParado(valor), ms);
    return () => window.clearTimeout(id);
  }, [valor, ms]);
  return parado;
}

/**
 * A prévia do que vai ao modelo nesta cena com o estilo da referência, antes de
 * gerar (sem custo: o servidor só monta o texto, com a regra do motor). Pede de
 * novo depois de uma pausa na digitação; enquanto a nova não chega, fica a
 * última. Com o vídeo criado, o servidor usa a referência guardada nele: a
 * prévia espera a gravação da referência terminar. Sem referência, `SEM_ESTILO`.
 * Com referência e sem resposta ainda, o estado diz se ela vem ("montando") ou
 * não veio ("falhou"): a tela não mostra um texto vazio como se fosse a resposta,
 * e nunca `null` (o painel leria como "o estilo ainda não vai ao modelo").
 */
export function usePreviaDoEstilo({
  jobId,
  referencia,
  cena,
}: {
  jobId: string | null;
  referencia: ReferenciaDoVideo | null;
  cena: CenaDaPrevia | null;
}): EnvioDoEstilo {
  // o pedido vira texto: a chave e o corpo saem do mesmo valor, depois da pausa
  const pedido =
    referencia && cena
      ? JSON.stringify({
          action: "linha_previa_estilo",
          cena,
          // com o vídeo criado, o servidor lê a referência dele; o estilo entra só na chave
          ...(jobId
            ? { job_id: jobId, estilo: referencia.estilo }
            : { referencia: referenciaParaOServidor(referencia) }),
        })
      : null;
  const parado = useValorParado(pedido, PAUSA_DA_PREVIA_MS);
  const gravando = useGuardandoReferencia(jobId);
  const query = useQuery({
    queryKey: ["linha-previa-estilo", parado],
    enabled: Boolean(parado) && !gravando,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
    queryFn: async () => {
      const { estilo: _soNaChave, ...corpo } = JSON.parse(parado as string) as Record<
        string,
        unknown
      >;
      const r = await chamar<Partial<EnvioDoEstilo> | null>(
        corpo,
        "Não deu para montar a prévia do estilo.",
      );
      return {
        texto: typeof r?.texto === "string" ? r.texto : "",
        fora: Array.isArray(r?.fora)
          ? r.fora.filter((f): f is string => typeof f === "string")
          : [],
      } satisfies EnvioDoEstilo;
    },
  });
  return estadoDaPrevia(Boolean(referencia), query.data, query.isError);
}

/**
 * O que a prévia mostra: sem referência, `SEM_ESTILO`; com ela, a resposta, a
 * falha ou "montando". Com referência e a cena ainda sem dados (modelos
 * carregando, modelo fora da lista), é "montando": `SEM_ESTILO` faria o painel
 * dizer que o estilo não vai ao modelo.
 */
export function estadoDaPrevia(
  comReferencia: boolean,
  resposta: EnvioDoEstilo | undefined,
  falhou: boolean,
): EnvioDoEstilo {
  if (!comReferencia) return SEM_ESTILO;
  if (resposta) return resposta;
  if (falhou) return FALHOU;
  return MONTANDO;
}

/** Lado maior da imagem de começo enviada (a do celular passa de 4 mil pixels). */
const LADO_MAX = 2048;
const NAO_LEU = "Não deu para ler esta imagem. Envie em JPG, PNG ou WebP.";

/** Lê a imagem no navegador: tamanho original e um JPG para enviar (a função só aceita JPG). */
async function lerImagem(file: File): Promise<{ jpg: Blob; largura: number; altura: number }> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error(NAO_LEU);
  });
  try {
    const escala = Math.min(1, LADO_MAX / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * escala);
    canvas.height = Math.round(bitmap.height * escala);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error(NAO_LEU);
    ctx.fillStyle = "#ffffff"; // fundo branco no lugar da transparência
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const jpg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.92),
    );
    if (!jpg) throw new Error(NAO_LEU);
    return { jpg, largura: bitmap.width, altura: bitmap.height };
  } finally {
    bitmap.close();
  }
}

/**
 * Envia a imagem do começo da cena: vira JPG, sobe pelo envio assinado de
 * sempre (`upload_url` da `video-remake`) e volta com o caminho e o formato.
 */
export function useEnviarImagemDaCena() {
  const subir = useUploadRemakeFrame();
  return useMutation({
    mutationFn: async (file: File) => {
      const { jpg, largura, altura } = await lerImagem(file);
      const path = await subir.mutateAsync(jpg);
      return { path, formato: formatoDaImagem(largura, altura) };
    },
  });
}

/**
 * Baixa o arquivo do vídeo (nome com o código do vídeo). O link é assinado na
 * hora do clique e vale 1 minuto: nunca um link guardado que já venceu.
 */
export function useBaixarVideo() {
  return useMutation({
    mutationFn: async (input: { path: string; nome: string }) => {
      const { data, error } = await supabase.storage
        .from("renders")
        .createSignedUrl(input.path, 60, { download: input.nome });
      if (!data?.signedUrl) {
        throw new Error(error?.message ?? "Não deu para preparar o arquivo.");
      }
      // o servidor manda baixar (Content-Disposition): a página não sai daqui
      const link = document.createElement("a");
      link.href = data.signedUrl;
      link.download = input.nome;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
    },
  });
}

/** O relógio da tela ("Começou há 3 min"), a cada `ms`. */
export function useAgora(ms = 30_000): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return agora;
}
