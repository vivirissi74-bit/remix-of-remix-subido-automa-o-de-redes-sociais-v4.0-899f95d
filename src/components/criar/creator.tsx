import { AiChoiceLine } from "@/components/ai-choice-line";
import {
  DEFAULT_PROVIDER,
  DRIVER_INTEGRATION,
  DRIVER_LABEL,
  DRIVER_SECRET,
  RoleDialog,
  useClaudeConnected,
} from "@/components/ai-role-grid";
import { ArrowRight, ChevronDown, Newspaper } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";
import "@/components/analytics/analytics.css";

import { ChannelTiles, ChannelTilesSkeleton } from "@/components/criar/channel-tiles";
import { readStoredCreateJob, storeCreateJob } from "@/components/criar/create-job-storage";
import {
  BRIEF_FIELD_ID,
  KIND_CHANNELS,
  intentKey,
  type CreateKind,
  type CreateSearch,
} from "@/components/criar/create-search";
import { CreationStage } from "@/components/criar/creation-stage";
import { storeCreateRequest } from "@/lib/create-retry";
import { humanizeError } from "@/lib/humanize-error";
import { FormatChips } from "@/components/criar/format-chips";
import {
  avisoSemSlidesInteiros,
  conectorBloqueio as bloqueioDoConector,
  gerarGate,
  modeloPronto,
  slidesSaemComoImagem,
} from "@/components/criar/gerar-gate";
import { BrandIcon } from "@/components/brand-icon";
import { ContaPicker } from "@/components/criar/conta-picker";
import { useFormatosDasContas } from "@/hooks/use-account-formats";
import type { ContaDaPeca } from "@/lib/conta-da-peca";
import { FormatTiles } from "@/components/criar/format-tiles";
import { ModelPicker, type ModelChoice } from "@/components/criar/model-picker";
import { ReferenceLinkStrip } from "@/components/criar/reference-link-strip";
import { ChannelIcon } from "@/components/criar/channel-tiles";
import { FORMAT_LABELS } from "@/components/criar/formats";
import { TodayIdeas } from "@/components/criar/today-ideas";
import { useTodayIdeas, type PickedIdea } from "@/components/criar/use-today-ideas";
import type { TodayIdea } from "@/lib/today-ideas";
import { Reveal, prefersReducedMotion } from "@/components/dashboard/motion";
import { PageEyebrow } from "@/components/page-header";
import { PromptTools } from "@/components/prompt/prompt-tools";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useAppSetting, useSecretStatus, type AiProviders } from "@/hooks/use-app-settings";
import { useReferenceModels } from "@/hooks/use-reference-models";
import { Skeleton } from "@/components/ui/skeleton";
import { openIntegration } from "@/lib/integration-modal";
import { composeBrief, useMarkItemUsed, useRssItem } from "@/hooks/use-rss";
import { CHANNEL_TYPE_LABELS, useChannels, type ChannelType } from "@/hooks/use-channels";
import { useIsAdmin } from "@/hooks/use-is-admin";
import {
  useCreateGenerationJob,
  useGenerationJobsRealtime,
  type CreateGenerationJobInput,
} from "@/hooks/use-generation-jobs";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

/** Escolha de quem cria: Texto pelo Claude via conector personalizado (neste navegador). */
const CONECTOR_KEY = "ce-criar-conector";

// ---------------------------------------------------------------------------
// O criador mora na HOME. Título grande, a linha de formatos como porta de
// entrada, o briefing num campo de vidro com o Gerar dentro e, abaixo, o
// resumo dos canais marcados (os ladrilhos detalhados ficam atrás de "Ajustar
// canais"). Ao Gerar, a CreationStage toma o lugar do campo: o usuário não
// sai da página. Uma ideia clicada em "Ideias para hoje" chega por
// ?brief=/?radar= e preenche o campo aqui mesmo.
//
// Em /criar (picker "tiles") a porta de entrada são as "Sugestões para hoje":
// a melhor já vem escolhida, com o formato sugerido e os canais marcados — o
// próximo passo é só Gerar. O campo é opcional ("ou escreva o seu tema") e
// os ladrilhos de formato ficam logo abaixo para ajustar. Todo formato se escolhe,
// ligado ou não (F3). A lógica de geração é a mesma nos dois.
// ---------------------------------------------------------------------------

/** Porta de entrada: chips (home) ou ladrilhos com amostra (/criar). */
export type CreatorPicker = "chips" | "tiles";

/** Mesmo teto do generate-content (MAX_PROMPT_CHARS). */
const BRIEF_MAX_CHARS = 4000;

export function Creator({
  revealIndex,
  search,
  onClearSearch,
  onActiveJobChange,
  title = "O que você quer criar hoje?",
  subtitle = "Descreva o tema, marque os canais e clique em Gerar.",
  picker = "chips",
}: {
  revealIndex: number;
  title?: string;
  subtitle?: string;
  picker?: CreatorPicker;
  search: CreateSearch;
  /** Limpa a URL (depois de Gerar, ao desanexar) ou só o ?brief (ao editar). */
  onClearSearch: (only?: "brief") => void;
  /** Geração em cena (ou null): a home não a repete no trilho de recentes. */
  onActiveJobChange?: (jobId: string | null) => void;
}) {
  // Canal Realtime da lista (UPDATE em jobs, INSERT em peças) + fallback polling.
  useGenerationJobsRealtime();

  // A criação em andamento (ou pronta) fica aqui; recarregar volta para ela.
  const [activeJob, setActiveJob] = useState<string | null>(() => readStoredCreateJob());
  const startJob = (id: string) => {
    setActiveJob(id);
    // o que veio pela URL já virou geração: não pode voltar ao campo depois
    onClearSearch();
  };
  const restart = () => setActiveJob(null);
  // Efeitos colaterais do job em cena fora do render: storage e a home.
  useEffect(() => {
    storeCreateJob(activeJob);
    onActiveJobChange?.(activeJob);
  }, [activeJob, onActiveJobChange]);

  // Uma intenção nova pela URL (?brief/?radar/?kind/?channel/?modelo) enquanto uma
  // criação está na tela: o usuário quer criar outra — a geração anterior
  // continua no servidor. Só reage a intenção NOVA: a que acabou de virar
  // geração não derruba a etapa.
  const intent = intentKey(search);
  const [intentApplied, setIntentApplied] = useState<string | null>(null);
  if (intent && intent !== intentApplied) {
    setIntentApplied(intent);
    if (activeJob) restart();
  } else if (!intent && intentApplied) {
    setIntentApplied(null);
  }

  return (
    <div className="space-y-8">
      <Reveal index={revealIndex}>
        <header className="space-y-2">
          <PageEyebrow />
          <h1 className="text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
            {title}
          </h1>
          <p className="text-sm text-[var(--via-text-muted)]">{subtitle}</p>
        </header>
      </Reveal>

      {activeJob ? (
        <Reveal index={revealIndex + 2}>
          <CreationStage jobId={activeJob} onRestart={restart} onRetried={setActiveJob} />
        </Reveal>
      ) : (
        <CommandBox
          ready
          onStarted={startJob}
          search={search}
          onClearSearch={onClearSearch}
          revealIndex={revealIndex + 2}
          picker={picker}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Comando: briefing em vidro + Gerar, ladrilhos de canais
// ---------------------------------------------------------------------------

export function CommandBox({
  ready,
  onStarted,
  search,
  onClearSearch,
  revealIndex,
  picker = "chips",
  compact = false,
  showIdeas = false,
  defaultFormat,
  onVideo,
  onPreviewSubmit,
  fallbackFormat,
  initialPrompt,
  onPromptChange,
}: {
  ready: boolean;
  onStarted: (jobId: string) => void;
  search: CreateSearch;
  onClearSearch: (only?: "brief") => void;
  revealIndex: number;
  picker?: CreatorPicker;
  /** Dentro de um modal (onboarding): sem o resumo de canais embaixo, que repete os chips. */
  compact?: boolean;
  /** "Sem tema? Sugestões de hoje" também com os chips (no /criar elas já vêm com os ladrilhos). */
  showIdeas?: boolean;
  /** Formato marcado quando os canais chegam e nada foi escolhido (se o canal estiver ligado). */
  defaultFormat?: ChannelType;
  /** Chip "Vídeo" na linha de formatos: o vídeo acontece em outro passo da mesma tela. */
  onVideo?: () => void;
  /** Prévia do onboarding: o Gerar não cria nada, só chama isto. */
  onPreviewSubmit?: () => void;
  /**
   * Nenhum formato marcado: sai este (se o canal estiver ligado), e não uma peça
   * por canal ligado. A linha embaixo dos chips avisa. Usado no onboarding.
   */
  fallbackFormat?: ChannelType;
  /** Tema com que o campo abre (o onboarding guarda o tema ao trocar de modo). */
  initialPrompt?: string;
  /** O tema mudou: quem monta o bloco guarda (o onboarding leva ao vídeo). */
  onPromptChange?: (value: string) => void;
}) {
  const { radar: radarId, brief, kind, channel, modelo: modeloDaUrl } = search;
  const radarQuery = useRssItem(radarId);
  const noticia = radarQuery.data ?? null;
  const markUsed = useMarkItemUsed();
  // Texto pelo Claude da assinatura (conector personalizado): escolha de quem
  // cria, guardada neste navegador. Por enquanto o Claude entrega só carrossel.
  // pedir ao Claude é só do admin (07/11/2026): para os outros a opção aparece bloqueada
  const { isAdmin: adminDoClaude, isLoading: papelCarregando } = useIsAdmin();
  const estadoConector = useClaudeConnected();
  const claudeConnected = estadoConector === true && adminDoClaude;
  const [conectorEscolhido, setConectorEscolhido] = useState(() => {
    try {
      return window.localStorage.getItem(CONECTOR_KEY) === "1";
    } catch {
      return false;
    }
  });
  const escolherConector = (on: boolean) => {
    setConectorEscolhido(on);
    try {
      window.localStorage.setItem(CONECTOR_KEY, on ? "1" : "0");
    } catch {
      // sem armazenamento: vale só nesta visita
    }
  };
  const [briefingDoRadar, setBriefingDoRadar] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(brief ?? initialPrompt ?? "");
  const onPromptChangeRef = useRef(onPromptChange);
  onPromptChangeRef.current = onPromptChange;
  useEffect(() => onPromptChangeRef.current?.(prompt), [prompt]);
  // null no início: o ?brief da primeira pintura também rola e foca.
  const [briefApplied, setBriefApplied] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<ChannelType>>(new Set());
  const [modelo, setModelo] = useState<ModelChoice>({
    modelId: modeloDaUrl ?? null,
    brandColors: false,
  });
  // "Para qual conta?" (F2): opcional; a última usada volta marcada no seletor
  const [conta, setConta] = useState<ContaDaPeca | null>(null);
  // F5: o que as contas publicam vem primeiro nos formatos ("Você publica aqui")
  // com a conta escolhida, os formatos dela (uma conta do LinkedIn: post e carrossel)
  const formatosDasContas = useFormatosDasContas(conta);
  // "Criar com este modelo" (Biblioteca › Modelos): o modelo chega escolhido. Um
  // ?modelo novo com o Criar já na tela também entra; o que não estiver pronto
  // sai sozinho na conferência abaixo (modeloPronto).
  const [modeloAplicado, setModeloAplicado] = useState<string | null>(modeloDaUrl ?? null);
  if (modeloDaUrl && modeloDaUrl !== modeloAplicado) {
    setModeloAplicado(modeloDaUrl);
    setModelo({ modelId: modeloDaUrl, brandColors: false });
  }
  // ?kind/?channel guardados ao chegar: a pré-marcação espera a lista de
  // canais e não pode depender da URL (editar o texto limpa o ?brief).
  const [kindWanted, setKindWanted] = useState<CreateKind | null>(kind ?? null);
  const [channelWanted, setChannelWanted] = useState<ChannelType | null>(channel ?? null);
  if (kind && kind !== kindWanted) setKindWanted(kind);
  if (channel && channel !== channelWanted) setChannelWanted(channel);
  const [kindApplied, setKindApplied] = useState<CreateKind | null>(null);
  // Ladrilhos detalhados dos canais: recolhidos; os chips já fazem a escolha.
  const [tilesOpen, setTilesOpen] = useState(false);
  const { isAdmin } = useIsAdmin();
  const channelsQuery = useChannels();
  const tiles = picker === "tiles";
  // sugestões do dia à vista: sempre com os ladrilhos; com os chips, quando pedido
  const ideasOn = tiles || showIdeas;
  // /criar: sugestões do dia (Radar + mercado). A escolhida dá o tema (o campo
  // pode ficar vazio) e o formato (F3: marcado mesmo com o canal desligado).
  const today = useTodayIdeas();
  const [picked, setPicked] = useState<PickedIdea | null>(null);
  const [defaultsApplied, setDefaultsApplied] = useState(false);
  // A sugestão vale enquanto o campo está vazio; escrever substitui.
  const pickedId = picked && !prompt.trim() ? picked.idea.id : null;
  const createJob = useCreateGenerationJob();
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  // Texto que chegou pela URL (ideia clicada, notícia): rolar até o campo e focar.
  const bringIntoView = useRef(false);

  // F3 (docs/multi-marcas.md 6.3, C1): todo formato se escolhe, ligado ou não.
  // "Ligado" é só onde o sistema escolhe sozinho. Reel é vídeo: mora em Vídeos.
  const formatChannels = (channelsQuery.data ?? []).filter(
    (channel) => channel.type !== "instagram_reel",
  );
  const podeMarcar = (type: ChannelType) => type !== "instagram_reel";

  // Escolher uma sugestão: tema no lugar + só o formato sugerido marcado.
  const applyIdea = (idea: TodayIdea) => {
    setPicked(today.pick(idea));
    setPrompt("");
    setSelected(podeMarcar(idea.format) ? new Set([idea.format]) : new Set());
  };
  const pickIdea = (idea: TodayIdea) => {
    applyIdea(idea);
    // o que veio pela URL dá lugar à escolha feita aqui
    if (brief || radarId || kind || channel) onClearSearch();
  };

  // Chegada em /criar sem intenção na URL: o campo abre vazio, para a pessoa
  // dizer o que quer criar. Nenhuma sugestão vem escolhida (pedido do Samuel,
  // 11/11/2026); elas ficam abaixo, para quem está sem tema. Só o formato do
  // melhor resultado fica marcado, se o canal estiver ligado.
  const startFormat = defaultFormat ?? (tiles ? today.recommended : null);
  if (
    startFormat &&
    !defaultsApplied &&
    channelsQuery.data &&
    !today.isLoading &&
    !intentKey(search)
  ) {
    setDefaultsApplied(true);
    if (selected.size === 0 && podeMarcar(startFormat)) {
      setSelected(new Set([startFormat]));
    }
  }
  // ?brief= novo (uma ideia clicada com o campo já na tela) substitui o texto:
  // o clique foi explícito. Quando o ?brief sai da URL (Gerar, edição), a
  // marca zera — reclicar a mesma ideia é intenção nova e preenche de novo.
  if (brief && briefApplied !== brief) {
    setBriefApplied(brief);
    setPrompt(brief);
    bringIntoView.current = true;
  } else if (!brief && briefApplied) {
    setBriefApplied(null);
  }

  // Notícia recém-carregada preenche o briefing uma única vez; depois o texto é
  // do usuário (ele veio para cá justamente para editar antes de gerar).
  if (noticia && briefingDoRadar !== noticia.id) {
    setBriefingDoRadar(noticia.id);
    // A notícia chega DEPOIS do primeiro render (query assíncrona) e o campo
    // já está habilitado: sobrescrever apagaria o que o usuário digitou nesse
    // meio-tempo. Só preenche o que está vazio.
    if (!prompt.trim()) {
      setPrompt(composeBrief(noticia));
      bringIntoView.current = true;
    }
  }

  // ?channel= pré-marca só aquele canal, se estiver ligado; ?kind= pré-marca
  // os canais da família. Uma vez, quando a lista chega. Sem canal ligado,
  // fica como "o sistema escolhe".
  const [channelApplied, setChannelApplied] = useState<ChannelType | null>(null);
  if (channelWanted && channelApplied !== channelWanted && channelsQuery.data) {
    setChannelApplied(channelWanted);
    if (selected.size === 0 && podeMarcar(channelWanted)) {
      setSelected(new Set([channelWanted]));
    }
  }
  if (kindWanted && kindApplied !== kindWanted && channelsQuery.data) {
    setKindApplied(kindWanted);
    if (selected.size === 0) {
      const wanted = KIND_CHANNELS[kindWanted].filter(podeMarcar);
      if (wanted.length > 0) setSelected(new Set(wanted));
    }
  }

  // O campo cresce com o texto (sem animação: altura segue o conteúdo).
  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
    if (bringIntoView.current) {
      bringIntoView.current = false;
      field.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "center",
      });
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    }
  }, [prompt, pickedId]);

  // sem formato marcado, o padrão de quem monta o bloco (ligado ou não, F3)
  const fallbackOn = Boolean(fallbackFormat && podeMarcar(fallbackFormat));

  const toggleChannel = (type: ChannelType) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(type)) next.delete(type);
      else next.add(type);
      return next;
    });
  };

  // A notícia por trás do tema: a da URL ou a da sugestão escolhida.
  const news = noticia ?? picked?.news ?? null;
  // Campo vazio com sugestão escolhida: o tema é o briefing da sugestão.
  const theme = prompt.trim() || picked?.brief.trim() || "";

  // Modelo de referência: o formato vem do modelo (carrossel do Instagram) e a
  // peça é escrita pela IA de Texto de Ajustes › IA (a inclusa ou a da chave); o
  // conector fica de fora enquanto houver modelo.
  // Vale só o modelo que ainda existe e está pronto: o que sumiu (ou voltou a
  // ser analisado) sai da escolha e não vai para o servidor.
  const referenceModels = useReferenceModels();
  const modeloEscolhido = modeloPronto(referenceModels.data, modelo.modelId);
  if (modelo.modelId && referenceModels.isSuccess && !modeloEscolhido) {
    setModelo({ modelId: null, brandColors: false });
  }
  const comModelo = modeloEscolhido !== null;
  const soCarrossel = selected.size === 1 && selected.has("instagram_carousel");
  const conectorBloqueio = bloqueioDoConector({
    // enquanto o papel carrega, o motivo de admin não aparece (o Gerar espera)
    isAdmin: adminDoClaude || papelCarregando,
    comModelo,
    soCarrossel,
  });
  const viaConector = conectorEscolhido && claudeConnected && !conectorBloqueio && !comModelo;

  // A IA do Texto escolhida em Ajustes › IA e a chave que ela precisa: sem a
  // chave, o Gerar fica bloqueado e a linha leva à conexão.
  const providers = useAppSetting<AiProviders>("ai_providers");
  const secrets = useSecretStatus();
  const textDriver = (providers.data?.generator ?? DEFAULT_PROVIDER).driver;
  // Peça de modelo com o modelo de imagem capaz (lote 4 do slide inteiro): a saga
  // cria cada slide como imagem, copiando o desenho do original, no lugar do
  // desenho em camadas. Com outro modelo, a peça sai como antes, e a tela avisa.
  const imagemCfg = providers.data?.image ?? DEFAULT_PROVIDER;
  const slidesComoImagem = comModelo && slidesSaemComoImagem(imagemCfg);
  // o aviso abre o seletor da IA de imagem ali mesmo (trocou, o aviso some e a linha aparece)
  const [trocarImagem, setTrocarImagem] = useState(false);

  const submit = () => {
    const trimmed = theme;
    if (!trimmed || !canSubmit) return;
    if (onPreviewSubmit) {
      onPreviewSubmit();
      return;
    }
    const input: CreateGenerationJobInput = viaConector
      ? { prompt: trimmed, pedir_ao_claude: true, ...(conta ? { conta } : {}) }
      : {
          prompt: trimmed,
          ...(modeloEscolhido
            ? {
                reference_model_id: modeloEscolhido.id,
                reference_brand_colors: false,
              }
            : selected.size > 0
              ? { channel_types: [...selected] }
              : fallbackOn
                ? { channel_types: [fallbackFormat!] }
                : {}),
          // Pesquisa web fora das telas de criação até ser refeita (20/11/2026,
          // decisão do Samuel): o Gemini incluso não busca e, sem chave, a etapa
          // era pulada em silêncio. O motor (etapa `researching`) segue no servidor.
          // App neutro (F1, 22/11/2026): sem "Seguir a voz da marca"; o servidor não lê a marca.
          ...(conta ? { conta } : {}),
        };
    createJob.mutate(input, {
      onSuccess: ({ job_id }) => {
        // vincula a notícia ao job; falhar aqui não derruba a geração já disparada
        if (news) {
          markUsed.mutate(
            { itemId: news.id, jobId: job_id },
            {
              onError: () =>
                toast.warning("Geração iniciada, mas a notícia continua como nova no Radar."),
            },
          );
        }
        // o pedido fica guardado com a geração: "Tentar de novo" refaz o mesmo
        storeCreateRequest({ jobId: job_id, input });
        setPrompt("");
        setPicked(null);
        setSelected(new Set());
        setModelo({ modelId: null, brandColors: false });
        // a criação segue AQUI, nesta tela — sem ir para outra página
        onStarted(job_id);
      },
      onError: (error) => {
        toast.error("Não foi possível gerar", { description: humanizeError(error.message) });
      },
    });
  };

  // escolheu o Claude e o estado do conector (ou o papel de quem cria) ainda não
  // chegou: espera, não cai no modelo pago
  const esperandoConector = conectorEscolhido && (estadoConector === null || papelCarregando);
  const gate = gerarGate({
    ready,
    theme,
    pending: createJob.isPending,
    esperandoConector,
    viaConector,
    promptLength: prompt.length,
    maxChars: BRIEF_MAX_CHARS,
    requiredSecret: providers.isLoading ? undefined : (DRIVER_SECRET[textDriver] ?? null),
    secretsLoading: secrets.isLoading,
    secretsError: secrets.isError,
    secrets: secrets.data,
  });
  const canSubmit = gate.canSubmit;
  const integracaoDaChave = gate.missingSecret ? DRIVER_INTEGRATION[textDriver] : undefined;

  const changePrompt = (next: string) => {
    setPrompt(next);
    // escrever o próprio tema substitui a sugestão escolhida
    if (picked && next.trim()) setPicked(null);
    // o texto passou a ser do usuário: só o ?brief da ideia sai da URL
    if (brief && !radarId) onClearSearch("brief");
  };

  // Home: marcar um formato leva o foco ao campo (o próximo passo é o tema).
  // /criar: o campo é opcional — marcar só marca, sem puxar o teclado.
  const pickFormat = (type: ChannelType) => {
    toggleChannel(type);
    if (!tiles) fieldRef.current?.focus();
  };
  const summary =
    selected.size === 0
      ? "Sem formato marcado, o sistema escolhe entre os formatos das suas contas; sem conta, sai um carrossel."
      : [...selected].map((type) => CHANNEL_TYPE_LABELS[type]).join(" · ");

  return (
    <>
      <Reveal index={revealIndex}>
        <div className="space-y-4">
          {tiles ? null : channelsQuery.isLoading || formatosDasContas.isLoading ? (
            <div className="flex flex-wrap gap-2" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, index) => (
                <span
                  key={index}
                  className="h-8 w-24 animate-pulse rounded-full bg-[var(--via-navy-04)]"
                />
              ))}
            </div>
          ) : (
            <FormatChips
              selected={selected}
              onToggle={pickFormat}
              daConta={formatosDasContas.formatos}
              rede={formatosDasContas.rede}
              video={onVideo ? { selected: false, onClick: onVideo } : undefined}
            />
          )}
          {compact && !tiles && !channelsQuery.isLoading && selected.size === 0 && !comModelo ? (
            <p className="text-[0.8125rem] text-[var(--via-text-muted)]" role="status">
              {fallbackOn
                ? `Sem formato marcado, sai um ${FORMAT_LABELS[fallbackFormat!].toLowerCase()}.`
                : "Sem formato marcado, o sistema escolhe entre os formatos das suas contas; sem conta, sai um carrossel."}
            </p>
          ) : null}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
            className={cn("ce-hero-field !rounded-[28px] px-5 pb-3 pt-4", tiles && "ce-reveal")}
          >
            {ideasOn && pickedId && picked ? (
              <div className="mb-1 flex min-w-0 items-start gap-2" data-testid="criar-tema">
                <p className="line-clamp-2 min-w-0 flex-1 text-lg leading-snug text-[var(--via-text-primary)]">
                  {picked.idea.title}
                </p>
              </div>
            ) : null}
            {noticia ? (
              <div className="mb-3 flex flex-wrap items-center gap-2" data-testid="radar-anexado">
                <span className="via-meta-chip">
                  <Newspaper className="size-3" aria-hidden="true" />
                  Notícia do Radar
                </span>
                <a
                  href={noticia.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1 truncate text-xs text-[var(--via-text-muted)] underline-offset-4 hover:underline"
                  title={noticia.title}
                >
                  {noticia.title}
                </a>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  onClick={() => onClearSearch()}
                >
                  Desanexar
                </Button>
              </div>
            ) : null}

            <textarea
              id={BRIEF_FIELD_ID}
              ref={fieldRef}
              value={prompt}
              onChange={(event) => changePrompt(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  submit();
                }
              }}
              rows={ideasOn && pickedId ? 1 : 3}
              placeholder={
                ideasOn
                  ? pickedId
                    ? "ou escreva o seu tema"
                    : "O que você quer criar? Escreva o tema"
                  : "Ex.: 3 erros de quem começa a investir"
              }
              aria-label="Tema da peça"
              className={cn(
                "block max-h-[60vh] w-full resize-none bg-transparent leading-snug text-[var(--via-text-primary)] outline-none placeholder:text-[var(--via-text-faint)]",
                ideasOn && pickedId ? "min-h-0 text-sm" : "min-h-[5.5rem] text-lg",
              )}
            />
            <PromptTools
              value={prompt}
              onChange={changePrompt}
              kind="content"
              className="mt-1"
              seguirMarca={false}
            />
            {/* link colado no tema: oferece salvar o formato do post como modelo */}
            <ReferenceLinkStrip prompt={prompt} />
            <ModelPicker value={modelo} onChange={setModelo} />
            <ContaPicker value={conta} onChange={setConta} />

            <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {/* a IA de Ajustes ainda chegando: o lugar do "IA desta peça" no formato dele */}
                {providers.isLoading ? (
                  <Skeleton
                    className="h-[4.5rem] basis-full rounded-[10px]"
                    data-testid="criar-ia-carregando"
                  />
                ) : null}
                <AiChoiceLine
                  connector={{
                    chosen: conectorEscolhido,
                    blocked: conectorBloqueio,
                    choose: escolherConector,
                    active: viaConector,
                  }}
                />
                {/* Sem linha de custo no conteúdo (decisão do Samuel, 20/11/2026): o
                    card "IA desta peça" já diz quem escreve e quem ilustra. */}
                {prompt.length > 0 ? (
                  <span
                    className={cn(
                      "font-mono text-xs tabular-nums",
                      gate.tooLong
                        ? "text-[var(--via-coral-dark)]"
                        : "text-[var(--via-text-faint)]",
                    )}
                    aria-live="off"
                  >
                    {prompt.length}/{BRIEF_MAX_CHARS}
                  </span>
                ) : null}
              </div>
            </div>
            {/* peça de modelo e o modelo de imagem não cria os slides como imagem: diz antes do Gerar */}
            {comModelo && !providers.isLoading && !papelCarregando && !slidesComoImagem ? (
              <div
                className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1"
                role="status"
                data-testid="criar-slides-sem-imagem"
              >
                <BrandIcon name="gemini" className="size-4 shrink-0" />
                <p className="min-w-0 flex-1 text-sm text-[var(--via-text-body)]">
                  {avisoSemSlidesInteiros(isAdmin)}
                </p>
                {isAdmin ? (
                  // o mesmo seletor do "Trocar" de "IA desta peça", sem sair da criação
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setTrocarImagem(true)}
                    data-testid="criar-trocar-ia-de-imagem"
                  >
                    Trocar a IA de imagem
                  </Button>
                ) : null}
              </div>
            ) : null}
            {trocarImagem && isAdmin ? (
              <RoleDialog
                role="image"
                config={imagemCfg}
                providers={providers.data ?? {}}
                onClose={() => setTrocarImagem(false)}
              />
            ) : null}
            {gate.tooLong ? (
              <p
                className="mt-2 text-sm text-[var(--via-coral-dark)]"
                role="status"
                data-testid="criar-limite"
              >
                O tema passou de {BRIEF_MAX_CHARS.toLocaleString("pt-BR")} caracteres. Encurte para
                gerar.
              </p>
            ) : null}
            {gate.missingSecret ? (
              <div
                className="mt-2 flex flex-wrap items-center gap-3"
                role="status"
                data-testid="criar-falta-chave"
              >
                <p className="min-w-0 flex-1 text-sm text-[var(--via-text-body)]">
                  Falta conectar a chave do {DRIVER_LABEL[textDriver]}. Sem ela, o Gerar fica
                  bloqueado.
                  {isAdmin
                    ? ""
                    : " Um administrador conecta em Ajustes › Integrações ou troca em Ajustes › IA."}
                </p>
                {isAdmin && integracaoDaChave ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => openIntegration(integracaoDaChave)}
                  >
                    Conectar a chave
                  </Button>
                ) : null}
              </div>
            ) : null}
            {tiles ? (
              <FormatLine selected={selected} byModel={comModelo} rede={formatosDasContas.rede} />
            ) : null}
            {/* Gerar no rodapé do cartão, sempre no mesmo lugar (pedido do Samuel, 24/11/2026):
                antes ficava solto à direita dos cartões de IA, no meio da altura deles. */}
            <div className="mt-4 flex justify-end" data-testid="criar-rodape">
              <Button
                type="submit"
                className="h-12 w-full px-8 text-base sm:w-auto sm:min-w-[12rem]"
                disabled={!canSubmit}
                data-via-event="gerar_peca"
              >
                {createJob.isPending ? <Spinner /> : null}
                {createJob.isPending ? "Gerando…" : "Gerar"}
                {createJob.isPending ? null : <ArrowRight aria-hidden="true" />}
              </Button>
            </div>
          </form>
          {ideasOn ? (
            <TodayIdeas
              ideas={today.ideas}
              isLoading={today.isLoading || channelsQuery.isLoading}
              pickedId={pickedId}
              onPick={pickIdea}
            />
          ) : null}
          {tiles && (channelsQuery.isLoading || formatosDasContas.isLoading) ? (
            <div
              className="grid grid-cols-2 gap-x-3 gap-y-6 pt-6 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4"
              aria-hidden="true"
            >
              {Array.from({ length: 8 }).map((_, index) => (
                <span
                  key={index}
                  className="block aspect-[4/5] animate-pulse rounded-[var(--via-radius-lg)] bg-[var(--via-navy-04)]"
                />
              ))}
            </div>
          ) : tiles ? (
            <div className="space-y-3 pt-6">
              <p className="text-xs font-medium uppercase tracking-wide text-[var(--via-text-muted)]">
                Formato
              </p>
              <FormatTiles
                channels={channelsQuery.data ?? []}
                selected={selected}
                onToggle={pickFormat}
                conta={conta}
                daConta={formatosDasContas.formatos}
                rede={formatosDasContas.rede}
              />
            </div>
          ) : null}
        </div>
      </Reveal>

      <Reveal index={revealIndex + 1}>
        {channelsQuery.isLoading && (tiles || compact) ? null : channelsQuery.isLoading ? (
          <ChannelTilesSkeleton />
        ) : tiles || compact ? null : (
          // Resumo da escolha numa linha; os ladrilhos (com o que sai em cada
          // canal) só por revelação, para não ter dois controles abertos da
          // mesma escolha.
          <Collapsible open={tilesOpen} onOpenChange={setTilesOpen} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-sm">
              <p className="text-[var(--via-text-muted)]">
                <span className="via-eyebrow mr-2">Canais</span>
                <span className="text-[var(--via-text-body)]" data-testid="criar-canais-resumo">
                  {summary}
                </span>
              </p>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" size="sm" className="text-[var(--via-text-muted)]">
                  {tilesOpen ? "Recolher" : "Ajustar canais"}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn("transition-transform duration-200", tilesOpen && "rotate-180")}
                  />
                </Button>
              </CollapsibleTrigger>
            </div>
            <CollapsibleContent>
              <ChannelTiles
                channels={formatChannels}
                selected={selected}
                onToggle={toggleChannel}
                onClear={() => setSelected(new Set())}
              />
            </CollapsibleContent>
          </Collapsible>
        )}
      </Reveal>
    </>
  );
}

/** /criar: para onde vai, numa linha (ícone + formato). */
function FormatLine({
  selected,
  byModel,
  rede = null,
}: {
  selected: ReadonlySet<ChannelType>;
  /** Com modelo de referência, sai um carrossel na planta dele (os formatos marcados não valem). */
  byModel: boolean;
  /** Rede da conta escolhida: o carrossel numa conta do LinkedIn leva o ícone dela. */
  rede?: string | null;
}) {
  if (byModel) {
    return (
      <div
        className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--via-border-soft)] pt-2.5 text-xs text-[var(--via-text-muted)]"
        data-testid="criar-formatos-escolhidos"
      >
        <span className="inline-flex items-center gap-1.5 text-[var(--via-text-body)]">
          <ChannelIcon type="instagram_carousel" rede={rede} className="size-3" />
          Carrossel (pelo modelo)
        </span>
      </div>
    );
  }
  return (
    <div
      className="mt-3 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-[var(--via-border-soft)] pt-2.5 text-xs text-[var(--via-text-muted)]"
      data-testid="criar-formatos-escolhidos"
    >
      {selected.size > 0 ? (
        [...selected].map((type) => (
          <span key={type} className="inline-flex items-center gap-1.5 text-[var(--via-text-body)]">
            <ChannelIcon type={type} rede={rede} className="size-3" />
            {FORMAT_LABELS[type]}
          </span>
        ))
      ) : (
        <span>
          Sem formato marcado, o sistema escolhe entre os formatos das suas contas; sem conta, sai
          um carrossel.
        </span>
      )}
    </div>
  );
}
