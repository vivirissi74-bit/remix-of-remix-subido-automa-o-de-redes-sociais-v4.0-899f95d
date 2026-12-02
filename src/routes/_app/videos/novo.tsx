import { formatCusto, formatCustoRate, useCotacao } from "@/lib/custo-em-real";
import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ChevronDown, Play, UserRoundPlus, Wand2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { NewAvatarDialog } from "@/components/avatars/new-avatar-dialog";
import { PresenterTile } from "@/components/avatars/presenter-tile";
import { BrandIcon } from "@/components/brand-icon";
import {
  ClaudeSemVerificacao,
  ConexaoTravas,
  ConferindoConexoes,
  CopiarPedidoAoAdmin,
} from "@/components/conexao-trava";
import { useConexoes, useEstadoDoClaude, useFocoAoConectar } from "@/hooks/use-conexao";
import { decidirTrava, estadoDaMontagem, faltas, textoDoPedidoDeVarias } from "@/lib/conexao";
import type { IntegrationId } from "@/lib/integrations";
import { toast } from "@/lib/toast";
import { humanizeError } from "@/lib/humanize-error";

import { artInk } from "@/lib/brand-ink";
import { normalizeBrandKitContent, useActiveVersion } from "@/hooks/use-versioned-brand";

import { PageEyebrow } from "@/components/page-header";
import { GenerationGate, type GateEstimateState } from "@/components/generation/generation-gate";
import { useGateResolution } from "@/components/generation/use-gate-resolution";
import { openIntegration } from "@/lib/integration-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { tempoDoVideoNoTexto } from "@/lib/duracao-do-texto";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import {
  CAPTION_POSITION_OPTIONS,
  CAPTION_STYLE_OPTIONS,
  bloqueioPorAtivos,
  useCreateDirectorJob,
  useProducoesAtivas,
  type CaptionPosition,
  type CaptionStyle,
} from "@/hooks/use-director-jobs";
import { useAvatars, type AvatarRow } from "@/hooks/use-avatars";
import { ProducoesAtivasAviso } from "@/components/video/producoes-ativas-aviso";
import { AvisoDeLogo } from "@/components/video/aviso-de-logo";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useGateCredits } from "@/hooks/use-provider-credits";
import type { VideoBrief } from "@/hooks/use-video-brief";
import { useMontagemUsd } from "@/hooks/use-montagem-custo";
import { KeyframeChoiceCard } from "@/components/video/keyframe-choice";
import { ferramentaDe } from "@/lib/receitas-de-video";
import {
  atResolution,
  DIRECTOR_RESOLUTIONS,
  directorResolutions,
  fitDirectorResolution,
  type DirectorResolution,
  type VideoModelOption,
  HIGGSFIELD_VIDEO_MODELS,
  useEngineStatus,
  useHiggsfieldGeneration,
  useReplicateVideoModels,
  type VideoEngine,
} from "@/hooks/use-video-models";
import { HubStudio } from "@/components/video/heygen-studios";
import { PromptField } from "@/components/prompt/prompt-tools";
import { RemakeFlow } from "@/components/video/remake-flow";
import { VideoHub } from "@/components/video/video-hub";
import {
  abreALinhaDoTempo,
  ideiaParaALinha,
  isModelParam,
  presenterHasFace,
  routeForWant,
  wantOpensByUrl,
  type HubRoute,
  type HubWant,
} from "@/lib/video-hub";
import {
  DIRECTOR_UNITS,
  directorDurationPlan,
  fitDirectorDuration,
  motorDoDiretor,
  rankOptions,
  type GateOption,
  type GateSelection,
  type GateSignals,
} from "@/lib/generation-gate";
import { cn } from "@/lib/utils";
import { catalogoOpcoes } from "@/queries/sessao";
import { avataresOpcoes } from "@/hooks/use-avatars";

/**
 * Teto da ideia do vídeo: o mesmo do briefing no servidor (BRIEFING_MAX). Era 600
 * e cortava o pedido detalhado (roteiro por tempo, falas, proibições) e fazia o
 * Melhorar/Escrever resumir (13/11/2026).
 */
const IDEIA_MAX = 6000;

export const Route = createFileRoute("/_app/videos/novo")({
  // ?brief=<texto> — dashboard e assistente chegam aqui com o tema já escrito
  // ?modo=melhorar — abre direto em "Melhorar um vídeo meu"
  // ?rota=<quero>&modelo=<id> — a rota do hub e o modelo escolhido nela
  validateSearch: (
    search: Record<string, unknown>,
  ): { brief?: string; modo?: "melhorar"; rota?: HubWant; modelo?: string } => ({
    // rota em preparação (reenquadrar) não abre pela URL: cai no hub, que explica
    ...(wantOpensByUrl(search.rota) ? { rota: search.rota } : {}),
    ...(isModelParam(search.modelo) ? { modelo: search.modelo } : {}),
    ...(typeof search.brief === "string" && search.brief.trim()
      ? { brief: search.brief.slice(0, IDEIA_MAX) }
      : {}),
    ...(search.modo === "melhorar" ? { modo: "melhorar" as const } : {}),
  }),
  // "Vídeo de cenas" é cena a cena (Samuel, 18/11): ?rota=scenes abre a linha do tempo,
  // com a ideia (?brief=) no texto da cena 1
  beforeLoad: ({ search }) => {
    if (abreALinhaDoTempo(search.rota)) {
      throw redirect({ to: "/videos/linha", search: ideiaParaALinha(search.brief), replace: true });
    }
  },
  // pré-carrega pelas mesmas opções do hook, sem esperar (L6): com o mouse no menu
  // (defaultPreload intent) a tela abre com o dado; a troca nunca espera o banco
  loader: ({ context }) => {
    void context.queryClient.prefetchQuery(catalogoOpcoes());
    void context.queryClient.prefetchQuery(avataresOpcoes());
  },
  component: NovoVideoPage,
});

// ---------------------------------------------------------------------------
// Experiência dedicada de criação: o hub escolhe a rota; o Diretor abre só o
// que aquela rota precisa. "Vídeo de cenas" vai para a linha do tempo
// (/videos/linha, cena a cena, desde 18/11), inclusive por ?rota=scenes. "Vídeo
// comigo nas cenas": a ideia (o "Melhorar prompt" organiza o pedido para o modelo
// marcado, pela IA de Texto de Ajustes) → tamanho → modelo + apresentador com
// rosto, obrigatório. O formulário ainda sabe a variante "scenes" (CreateVideoForm),
// sem entrada pelo hub. Ao enfileirar, volta pra /videos.
// Todo usuário logado gera (decisão D3, 07/11/2026); só conectar um motor é de
// admin (Ajustes › Integrações): para o resto do time a tela diz a quem pedir.
// ---------------------------------------------------------------------------

/** As duas experiências do Diretor (defeito 6: a rota decide o formulário). */
type DirectorVariant = "scenes" | "presenter";

const SCENE_COUNTS = [3, 4, 5, 6, 7, 8] as const;

function NovoVideoPage() {
  const { modo } = Route.useSearch();
  const navigate = useNavigate();
  const remake = modo === "melhorar";
  const { rota, modelo, brief } = Route.useSearch();
  // veio do hub da tela inicial: a rota já está escolhida
  const [hubRoute, setHubRoute] = useState<HubRoute | null>(() =>
    rota ? routeForWant(rota) : null,
  );
  // o modelo escolhido no hub (padrão ou top): o destino já abre com ele marcado
  const [hubModel, setHubModel] = useState<string | null>(modelo ?? null);
  const setRemake = (next: boolean) =>
    void navigate({
      to: "/videos/novo",
      search: (prev) => ({ ...prev, modo: next ? ("melhorar" as const) : undefined }),
      replace: true,
    });

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2 text-muted-foreground">
          <Link to="/videos">
            <ArrowLeft aria-hidden="true" /> Vídeos
          </Link>
        </Button>
        <div>
          <PageEyebrow />
          <h1 className="text-3xl font-medium tracking-[-0.025em] text-[var(--via-text-primary)]">
            {hubRoute && hubRoute.action.kind !== "remake" ? hubRoute.label : "Novo vídeo"}
          </h1>
          {hubRoute && ferramentaDe(hubRoute.experience) ? (
            <div className="mt-1 space-y-0.5" data-testid="ferramenta-faz">
              <p className="text-sm text-muted-foreground">
                {ferramentaDe(hubRoute.experience)!.faz}
              </p>
              <p className="text-sm text-[var(--via-text-muted)]">
                {ferramentaDe(hubRoute.experience)!.nao_faz}
              </p>
            </div>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              {remake
                ? "Suba um vídeo seu e escolha o que melhorar. Fala, gestos e câmera continuam os mesmos."
                : "Diga o que você tem e o que quer. A gente escolhe o caminho e mostra custo e tempo."}
            </p>
          )}
        </div>
      </div>
      {/* Hub: a pessoa diz o que tem e o que quer; o produto escolhe o
          provedor. O formulário certo abre embaixo, já com as opções marcadas. */}
      {hubRoute ? (
        <button
          type="button"
          onClick={() => setHubRoute(null)}
          className="text-sm text-[var(--via-accent)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
        >
          ← Mudar o que quero fazer
        </button>
      ) : (
        <VideoHub
          initialHave={remake ? "video" : "idea"}
          onRoute={(route, _have, model) => {
            // "Vídeo de cenas": cada cena com o modelo, a duração e a narração dela; a ideia
            // que veio na URL (Criar, assistente) vira o texto da cena 1
            if (abreALinhaDoTempo(route.want)) {
              void navigate({ to: "/videos/linha", search: ideiaParaALinha(brief) });
              return;
            }
            setHubRoute(route);
            setHubModel(model?.id ?? null);
            setRemake(route.action.kind === "remake");
          }}
        />
      )}
      {hubRoute ? (
        hubRoute.action.kind === "remake" ? (
          <RemakeFlow
            key={hubRoute.want}
            initialOptions={hubRoute.action.options}
            initialModelId={hubModel}
          />
        ) : hubRoute.action.kind === "director" ? (
          <CreateVideoForm
            // trocar de rota recomeça o formulário (o apresentador não vaza entre as duas)
            key={hubRoute.want}
            variant={hubRoute.want === "presenter" ? "presenter" : "scenes"}
            initialModelId={hubModel}
          />
        ) : (
          <HubStudio key={hubRoute.want} route={hubRoute} initialModelId={hubModel} />
        )
      ) : null}
    </div>
  );
}

function CreateVideoForm({
  variant,
  initialModelId = null,
}: {
  variant: DirectorVariant;
  /** modelo das cenas escolhido no hub; some sozinho se não estiver na lista */
  initialModelId?: string | null;
}) {
  useCotacao();
  const create = useCreateDirectorJob();
  const navigate = useNavigate();
  const { brief: briefInicial } = Route.useSearch();
  // conectar motor grava chave no cofre: só admin; os demais veem a quem pedir
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const withPresenter = variant === "presenter";

  // a ideia vinda da URL entra no campo; o roteirista escreve as cenas a partir dela
  const [theme, setTheme] = useState(briefInicial?.trim() ?? "");
  // "Voz da marca" (12/11/2026): desligada por padrão; vale no "Melhorar prompt" (só no
  // tom da narração) e a mesma escolha vai no vídeo
  const [seguirMarca, setSeguirMarca] = useState(false);
  const campo = ferramentaDe(variant === "presenter" ? "presenter_in_scenes" : "scenes")?.campo;
  const [rawDuration, setRawDuration] = useState("24");
  const [scenes, setScenes] = useState(5);
  const [budget, setBudget] = useState("320");
  // Teto de créditos: o backend trata budget_credits <= 0 como SEM LIMITE.
  const [noBudget, setNoBudget] = useState(false);
  // `true` = segue sem parar (o padrão). "Revisar os quadros antes das cenas", em Avançado,
  // para nos quadros: a pessoa confere as imagens e o texto de cada cena antes das cenas
  const [gates, setGates] = useState({ keyframes: true, audio: true });
  const [skipVideo, setSkipVideo] = useState(false);
  const [abKling, setAbKling] = useState(false);
  const [identityId, setIdentityId] = useState<string | null>(null);
  // a: null = a Recomendada da lista; b = segunda marcada em "Comparar duas"
  const [selection, setSelection] = useState<GateSelection>({ a: initialModelId, b: null });
  const engineStatus = useEngineStatus();
  const replicate = useReplicateVideoModels();
  const presenters = useAvatars("active");
  const faces = useMemo(() => (presenters.data ?? []).filter(presenterHasFace), [presenters.data]);
  const presenter = withPresenter ? (faces.find((p) => p.id === identityId) ?? null) : null;

  // resolução pedida (config.resolution); null = a padrão do modelo (720p)
  const [wantedRes, setWantedRes] = useState<DirectorResolution | null>(null);
  // sem o login do Higgsfield, as cenas só podem ser do Replicate
  const higgsfieldOff = engineStatus.higgsfield === "off";
  const options = useMemo<GateOption[]>(
    () => [
      ...(higgsfieldOff ? [] : HIGGSFIELD_VIDEO_MODELS).map((o) => ({
        ...o,
        engine: "higgsfield" as const,
      })),
      // cada linha com o preço da resolução que vai de fato (cost.by_resolution)
      // o modelo de referência → vídeo (Grok R2V) é só da linha do tempo
      ...(replicate.data ?? [])
        .filter((o) => !o.soDaLinhaDoTempo)
        .map((o) => ({
          ...atResolution(o, fitDirectorResolution(o, wantedRes)),
          engine: "replicate" as const,
        })),
    ],
    [replicate.data, wantedRes, higgsfieldOff],
  );
  const { higgsfield: higgsfieldStatus, replicate: replicateStatus } = engineStatus;
  // Montagem: no Higgsfield (login antigo), ou sem ele o app monta e legenda pelo
  // Replicate, e o Claude da pessoa (conector personalizado) termina se ela falhar.
  const higgsfieldOn = higgsfieldStatus === "on";
  // pela chave da API o teto em créditos não é conferido: a tela não promete parar
  const higgsfieldGen = useHiggsfieldGeneration();
  // a decisão de travar o Gerar lê a regra única das conexões (lendo, falhando, faltando);
  // o ranking do portão segue no useEngineStatus
  const { estadoDe, higgsfieldVia } = useConexoes({ precisaHiggsfield: true });
  // Montagem (regra provisória, docs/jornada-conexoes.md §7 decisão 2): sem o login antigo
  // do Higgsfield, o servidor exige o conector do Claude já no planejamento
  const estadoDoClaude = useEstadoDoClaude();
  const montagem = estadoDaMontagem({
    higgsfieldVia,
    higgsfield: estadoDe("higgsfield"),
    claude: estadoDoClaude,
  });

  // O modelo que a pessoa vai usar define a duração: a escolha explícita, ou a
  // Recomendada sem olhar a duração (1 s por cena não bloqueia ninguém).
  // saldo de cada conta (só admin): sem crédito, a linha do provedor fica bloqueada
  const credits = useGateCredits();
  const intended = useMemo(() => {
    const explicit = selection.a ? options.find((o) => o.id === selection.a) : undefined;
    if (explicit) return explicit;
    const rows = rankOptions(options, {
      hasPresenter: presenter !== null,
      durationSeconds: scenes,
      scenes,
      isDraft: skipVideo,
      connected: { higgsfield: higgsfieldStatus, replicate: replicateStatus },
      credits,
    });
    return rows.find((r) => r.badge === "recommended")?.option ?? rows[0]?.option ?? null;
  }, [
    options,
    selection.a,
    presenter,
    scenes,
    skipVideo,
    higgsfieldStatus,
    replicateStatus,
    credits,
  ]);
  const durationPlan = directorDurationPlan(intended, scenes);
  // resolução que vai: no Higgsfield, a que o servidor envia (uma fonte só); no
  // Replicate, a escolhida quando o modelo tem, senão a padrão dele
  const resolutionChoices = intended?.engine === "replicate" ? directorResolutions(intended) : [];
  const sceneResolution =
    intended?.engine === "replicate"
      ? fitDirectorResolution(intended, wantedRes)
      : intended
        ? higgsfieldGen.resolucao
        : undefined;
  const durationSeconds = fitDirectorDuration(durationPlan, Number(rawDuration));
  // a ideia diz um tempo ("comercial de 10 segundos") e o campo diz outro: quem manda é o
  // campo, e a tela avisa (critério do tempo: a pessoa sabe quanto o vídeo terá)
  const tempoNoTexto = tempoDoVideoNoTexto(theme);
  // o tempo mais perto do pedido que este modelo faz com estas cenas (o mínimo de 3 cenas
  // já dá 12 s; blocos fixos só fazem os totais deles)
  const tempoPossivel =
    tempoNoTexto !== null ? fitDirectorDuration(durationPlan, tempoNoTexto) : null;

  const signals = useMemo<GateSignals>(
    () => ({
      hasPresenter: presenter !== null,
      durationSeconds,
      scenes,
      // "Gerar só os quadros" é o rascunho: o Recomendado vira o modelo barato
      isDraft: skipVideo,
      connected: { higgsfield: higgsfieldStatus, replicate: replicateStatus },
      // o servidor cobra por clipe: fala + 1 s, nunca abaixo de 4 s (defeito 24)
      units: DIRECTOR_UNITS,
      credits,
    }),
    [presenter, durationSeconds, scenes, skipVideo, higgsfieldStatus, replicateStatus, credits],
  );
  // Uma resolução só: o recibo e o payload saem do mesmo cálculo.
  // o modelo escolhido no hub é o Recomendado aqui (decisão D16): sem dois "padrões" na tela
  const rule = useMemo(() => ({ preferredId: initialModelId ?? null }), [initialModelId]);
  const resolution = useGateResolution(options, selection, signals, abKling, rule);
  const selected = resolution.a?.option ?? null;
  const ab = abKling ? (resolution.b?.option ?? null) : null;
  // as opções desta lista são só dos dois motores de cena
  const chosenEngine: VideoEngine = selected?.engine === "replicate" ? "replicate" : "higgsfield";
  // O que o vídeo precisa ligado, na ordem do fluxo: o motor das cenas escolhidas (e o
  // da B, ao comparar; sem opção na lista, o Replicate, que é o caminho sem Higgsfield) e
  // a ElevenLabs (este formulário sempre tem narração). Faltando, a trava entra no lugar
  // do Gerar, para admin e para quem não é (antes o Gerar ficava ligado e falhava).
  const idsDoVideo: IntegrationId[] = [
    selected?.engine ?? "replicate",
    ...(ab ? [ab.engine] : []),
    "elevenlabs",
  ];
  const conexoes = faltas(idsDoVideo, estadoDe);
  // uma crítica faltando: a trava dela (o Claude sozinho: o bloco da montagem); duas ou
  // mais (o Claude conta): uma faixa que leva a Ajustes, com o Claude na lista
  const decisao = decidirTrava({ faltam: conexoes.faltam, claudeFalta: montagem === "off" });
  const algoFaltando = conexoes.semVerificacao || conexoes.faltam.length > 0 || montagem !== "on";
  // um skeleton só: lendo as conexões, ou lendo o papel quando há trava (a face da trava
  // muda entre admin e quem não é)
  const conferindoConexoes =
    conexoes.conferindo || montagem === "conferindo" || (adminLoading && algoFaltando);
  const travaDeConexao = conferindoConexoes || algoFaltando;
  // conectou no modal: o foco vai para o Gerar quando ele volta. Nada é gerado sozinho
  const gerarRef = useRef<HTMLButtonElement>(null);
  useFocoAoConectar("replicate", gerarRef);
  useFocoAoConectar("higgsfield", gerarRef);
  useFocoAoConectar("elevenlabs", gerarRef);

  // O teto em créditos só existe com as cenas no Higgsfield pelo login antigo.
  const semTetoEmCreditos = chosenEngine === "higgsfield" && higgsfieldGen.semTetoEmCreditos;

  // A estimativa das cenas não inclui os quadros: com o Replicate, cada cena tem
  // um quadro pago (por imagem). A narração sai na conta ElevenLabs da pessoa.
  const keyframeModels = useReplicateVideoModels("keyframe");
  // quem cria as imagens das cenas: o cartão "Cria as imagens" (mesmo desenho do
  // Criar); null = o padrão do catálogo
  const [keyframeId, setKeyframeId] = useState<string | null>(null);
  const keyframe =
    keyframeModels.data?.find((o) => o.id === keyframeId) ??
    keyframeModels.data?.find((o) => o.isDefault) ??
    keyframeModels.data?.[0];
  const framesUsd =
    selected?.engine === "replicate" && keyframe?.usdPerImage != null
      ? keyframe.usdPerImage * scenes
      : null;
  const [captions, setCaptions] = useState<{
    on: boolean;
    style: CaptionStyle;
    position: CaptionPosition;
    accent: string;
  }>({ on: true, style: "caps", position: "bottom", accent: "#FFD400" });

  // A montagem e a legenda saem no servidor pelo Replicate (sem o sandbox do
  // Higgsfield): somam ao teto. Sem preço no catálogo, a linha diz isso.
  const montagemUsd = useMontagemUsd(scenes, captions.on);
  const montagemTexto =
    montagemUsd != null
      ? `+ ${captions.on ? "montagem e legenda" : "montagem e volume"} (${formatCusto(montagemUsd)})`
      : "montagem sem estimativa";
  const base = resolution.estimate;
  // sem linha nenhuma no portão (lista vazia ou com erro) não há modelo para gerar: o Gerar
  // fica travado e a linha de custo diz o motivo (com a lista carregando, o carregando)
  const semModelo = !selected && resolution.rows.length === 0;
  const estimate: GateEstimateState | undefined = replicate.isLoading
    ? { kind: "loading" }
    : semModelo
      ? { kind: "pending", reason: "nenhum modelo de cena disponível para gerar" }
      : base?.kind === "catalog" && framesUsd != null && !resolution.blockedReason
        ? {
            ...base,
            maxUsd: base.maxUsd + framesUsd + (montagemUsd ?? 0),
            dependsOn: `${base.dependsOn} · + ${scenes} quadros (${formatCusto(framesUsd)}) · ${montagemTexto} · narração na sua conta ElevenLabs`,
          }
        : undefined;

  // A cor de destaque da legenda parte da marca; o usuário continua podendo trocar.
  const brandKit = normalizeBrandKitContent(useActiveVersion("brand_kit").data?.content ?? null);
  const acentoDaMarca = artInk(brandKit.palette).accent;
  const acentoAplicado = useRef(false);
  useEffect(() => {
    // uma vez só: depois disso a escolha é do usuário
    if (acentoAplicado.current || !acentoDaMarca) return;
    acentoAplicado.current = true;
    setCaptions((c) => ({ ...c, accent: acentoDaMarca }));
  }, [acentoDaMarca]);

  // o que falta, em uma linha sob a estimativa; o botão só liga com tudo pronto
  const missing = [
    !theme.trim() ? "a ideia" : null,
    withPresenter && !presenter ? "o apresentador" : null,
  ].filter((item): item is string => item !== null);
  // o banco recusa o 4º vídeo em produção: a tela diz antes do clique
  const ativos = useProducoesAtivas();
  const travaAtivos = bloqueioPorAtivos(ativos.data);
  const missingNote = missing.length
    ? `Falta ${missing.length > 1 ? `${missing.slice(0, -1).join(", ")} e ${missing[missing.length - 1]}` : missing[0]}.`
    : undefined;

  const directorResolutionConfig = (model: VideoModelOption) => {
    const res = fitDirectorResolution(model, wantedRes);
    return isDirectorResolution(res) ? { resolution: res } : {};
  };

  const submit = () => {
    // o motor e o modelo que vão são os da linha em uso no recibo: sem ela, nada é gravado
    const motor = motorDoDiretor(selected);
    if (travaDeConexao || missing.length || travaAtivos || !motor) return;
    create.mutate(
      {
        brief: {
          // os modelos de cena só pedem o prompt: a ideia é a mensagem, sem briefing à parte
          objetivo: "",
          publico: "",
          smp: theme.trim(),
          numero_heroi: "",
          tom: "",
          cta: "",
          duracao_alvo_s: durationSeconds,
          // fixos: o servidor lê, a pessoa não escolhe
          formato: "reels_conversion",
          identity_id: presenter?.id ?? null,
          mandatorios: ["sem logo no plano 1", "sem texto legível em cena"],
          seguir_marca: seguirMarca,
        },
        config: {
          max_shots: scenes,
          // Teto NEGATIVO virava 'sem limite' no backend; piso em 1 quando há teto.
          // pela chave do Higgsfield o teto em créditos não vale: vai 0 (sem teto) e o
          // card do vídeo mostra "Sem teto de créditos", que é o que acontece de fato
          budget_credits:
            noBudget || semTetoEmCreditos ? 0 : Math.max(1, Math.trunc(Number(budget) || 320)),
          auto_approve_keyframes: gates.keyframes,
          auto_approve_audio: gates.audio,
          skip_video: skipVideo,
          // o que está no recibo é o que vai: sem modelo B, não há cena extra
          ab_kling: abKling && ab !== null,
          engine: motor.engine,
          model_id: motor.model_id,
          // quadros no Replicate: o modelo de imagem escolhido no cartão (o servidor confere
          // no catálogo e ignora quando o quadro sai no Higgsfield)
          // só o que ainda está no catálogo (e no recibo): o que saiu volta ao padrão
          ...(keyframeId && keyframe?.id === keyframeId ? { keyframe_model: keyframeId } : {}),
          // só cenas do Replicate escolhem resolução; o servidor ajusta ao modelo
          ...(chosenEngine === "replicate" && selected ? directorResolutionConfig(selected) : {}),
          ab_model_id: abKling ? (ab?.id ?? null) : null,
          // motor do B explícito: o servidor não precisa adivinhar pelo id
          ab_engine:
            abKling && ab && (ab.engine === "higgsfield" || ab.engine === "replicate")
              ? ab.engine
              : null,
          captions: captions.on,
          captions_style: captions.style,
          captions_position: captions.position,
          captions_accent: captions.accent,
        },
      },
      {
        onSuccess: () => {
          toast.success("Vídeo na fila. Acompanhe o progresso em Vídeos.");
          void navigate({ to: "/videos" });
        },
        onError: (err) => toast.error(humanizeError(err.message)),
      },
    );
  };

  let step = 0;
  const next = () => ++step;

  return (
    <div className="space-y-8 pb-8">
      {/* o único bloqueio que não se resolve no formulário: aparece antes de tudo */}
      {travaAtivos ? <ProducoesAtivasAviso texto={travaAtivos} /> : null}
      {/* 1 · a ideia: a pessoa escreve do jeito dela; o "Melhorar prompt" organiza o pedido
          para o modelo marcado, sem tirar nem inventar nada */}
      <section className="space-y-3" aria-labelledby="nv-briefing">
        <StepTitle id="nv-briefing" n={next()}>
          {campo?.rotulo ?? "A ideia"}
        </StepTitle>
        <div className="space-y-1.5">
          <Label htmlFor="nv-tema" className="sr-only">
            {campo?.rotulo ?? "A ideia"}
          </Label>
          {/* o que a ideia precisa dizer; sem número de faixa (a ideia vai ao roteirista) */}
          <p id="nv-tema-guia" className="text-sm text-[var(--via-text-muted)]">
            Diga o produto, para quem é, o tom e o que acontece.
          </p>
          {/* o envio leva "não gere logo": a tela diz isso antes de gerar, em vez de o pedido sumir */}
          <AvisoDeLogo texto={theme} soQuadros={skipVideo} />
          <PromptField
            id="nv-tema"
            aria-describedby="nv-tema-guia"
            rows={6}
            kind="video"
            max={IDEIA_MAX}
            contador
            placeholder={campo?.placeholder}
            value={theme}
            onChange={setTheme}
            // como contar o vídeo para o modelo marcado em "Cenas do vídeo"; troca junto
            // com ele. "Só os quadros" não roda modelo de vídeo: sem dica.
            modelo={skipVideo ? null : (selected?.id ?? null)}
            modeloContexto="video_inteiro"
            modeloRotulo={selected?.label}
            // blocos fixos do catálogo ("Cenas de 4, 6 ou 8 s."); faixa contínua não
            // escreve nada: o campo de duração, mais abaixo, já mostra o limite
            modeloLimites={
              selected
                ? {
                    durations: selected.durations,
                    duration_min: selected.minSeconds ?? undefined,
                    duration_max: selected.maxSeconds ?? undefined,
                  }
                : undefined
            }
            // o "Melhorar prompt" escreve pelo modelo marcado: a duração e as cenas vão como
            // dado (sem redistribuir tempo). "Só os quadros" ou modelo ainda sem resposta: o
            // contexto vai sem modelo (ficha genérica), nunca a regra antiga que expande
            modeloSegundos={durationSeconds}
            modeloCenas={scenes}
            modeloFormato="9:16"
            claude={{
              // campo de prompt (lote 4): o botão é o "Melhorar prompt"; daqui vêm o cartão
              // "IA desta peça", quem cria as imagens e a voz da marca embaixo do campo
              semBotao: true,
              tipo: "briefing_cenas",
              alvo: variant === "presenter" ? "ideia-apresentador" : "ideia-cenas",
              seguirMarca,
              onSeguirMarcaChange: setSeguirMarca,
              imagem: (
                <KeyframeChoiceCard
                  // o quadro só sai no Higgsfield com as cenas lá E ele conectado (keyframesOnHf)
                  engine={
                    selected?.engine === "higgsfield" && higgsfieldOn ? "higgsfield" : "replicate"
                  }
                  options={keyframeModels.data}
                  loading={keyframeModels.isLoading}
                  value={keyframeId}
                  onChange={setKeyframeId}
                />
              ),
            }}
          />
        </div>
      </section>

      {withPresenter ? (
        <AvatarPicker
          n={next()}
          faces={faces}
          loading={presenters.isLoading}
          value={presenter?.id ?? null}
          onChange={setIdentityId}
        />
      ) : null}

      {/* tamanho: cenas e duração pelos limites do modelo escolhido; legendas */}
      <section className="space-y-4" aria-labelledby="nv-tamanho">
        <StepTitle id="nv-tamanho" n={next()}>
          Duração e legendas
        </StepTitle>
        <div className="space-y-2">
          <p className="text-sm font-medium text-[var(--via-text-primary)]">Cenas</p>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Número de cenas">
            {SCENE_COUNTS.map((count) => (
              <ChoiceChip
                key={count}
                selected={scenes === count}
                onClick={() => setScenes(count)}
                data-testid={`nv-cenas-${count}`}
              >
                {count}
              </ChoiceChip>
            ))}
          </div>
        </div>
        <DurationField
          plan={durationPlan}
          modelLabel={intended?.label ?? null}
          scenes={scenes}
          raw={rawDuration}
          value={durationSeconds}
          onChange={setRawDuration}
          resolution={resolutionChoices.length > 1 ? undefined : sceneResolution}
        />
        <TempoDoTexto
          pedido={tempoNoTexto}
          possivel={tempoPossivel}
          vai={durationSeconds}
          scenes={scenes}
          onUsar={() => tempoPossivel && setRawDuration(String(tempoPossivel))}
        />
        {resolutionChoices.length > 1 && intended ? (
          <ResolutionField
            model={intended}
            choices={resolutionChoices}
            value={sceneResolution}
            onChange={setWantedRes}
          />
        ) : null}
        <div className="space-y-2">
          <label className="flex items-center gap-2.5 text-sm font-medium">
            <Switch
              checked={captions.on}
              onCheckedChange={(v) => setCaptions((c) => ({ ...c, on: v }))}
              data-testid="switch-legendas"
            />
            Legendas no vídeo
          </label>
          {captions.on ? (
            <Disclosure label="Estilo da legenda" testId="nv-estilo-legenda">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="nv-cap-style">Estilo e animação</Label>
                  <Select
                    value={captions.style}
                    onValueChange={(v) => setCaptions((c) => ({ ...c, style: v as CaptionStyle }))}
                  >
                    <SelectTrigger id="nv-cap-style">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CAPTION_STYLE_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nv-cap-pos">Posição</Label>
                  <Select
                    value={captions.position}
                    onValueChange={(v) =>
                      setCaptions((c) => ({ ...c, position: v as CaptionPosition }))
                    }
                  >
                    <SelectTrigger id="nv-cap-pos">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CAPTION_POSITION_OPTIONS.map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="nv-accent">Cor de destaque</Label>
                  <div className="flex items-center gap-2">
                    <Input
                      id="nv-accent"
                      type="color"
                      className="h-10 w-14 cursor-pointer p-1"
                      value={captions.accent}
                      onChange={(e) =>
                        setCaptions((c) => ({ ...c, accent: e.target.value.toUpperCase() }))
                      }
                    />
                    <span className="text-xs text-muted-foreground">{captions.accent}</span>
                  </div>
                </div>
              </div>
            </Disclosure>
          ) : null}
        </div>
      </section>

      {/* avançado: o que a maioria não mexe */}
      <Disclosure label="Avançado" testId="nv-avancado">
        <div className="space-y-5">
          {semTetoEmCreditos ? (
            // pela chave, quem limita o gasto é o saldo da conta: nada de prometer um teto
            <p className="text-sm text-[var(--via-text-muted)]" data-testid="nv-sem-teto-chave">
              Sem teto de créditos neste vídeo: pela chave do Higgsfield, o gasto sai do saldo em
              dólar da sua conta e a produção vai até o fim. Ainda sem estimativa de custo neste
              caminho: confira o saldo no Higgsfield.
            </p>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-end gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="nv-budget">Teto de créditos</Label>
                  <Input
                    id="nv-budget"
                    type="number"
                    min={1}
                    className="w-32"
                    value={noBudget ? "" : budget}
                    onChange={(e) => setBudget(e.target.value)}
                    disabled={noBudget}
                    placeholder={noBudget ? "sem limite" : undefined}
                    aria-describedby="nv-budget-help"
                  />
                </div>
                <label className="flex h-10 items-center gap-2.5 text-sm">
                  <Switch
                    checked={noBudget}
                    onCheckedChange={setNoBudget}
                    data-testid="switch-sem-teto"
                    aria-describedby="nv-budget-help"
                  />
                  Sem teto
                </label>
              </div>
              <p id="nv-budget-help" className="text-xs text-muted-foreground">
                Vale só para o Higgsfield: cenas do Replicate não entram no teto.
                {noBudget
                  ? " A produção vai até o fim, sem parar por gasto."
                  : ` A produção para ao passar de ${Number(budget) || 320} créditos.`}
              </p>
            </div>
          )}
          <div className="flex flex-col gap-3 text-sm">
            <div className="space-y-1">
              <label className="flex items-center gap-2">
                <Switch
                  checked={!gates.keyframes}
                  onCheckedChange={(v) => setGates((g) => ({ ...g, keyframes: !v }))}
                  data-testid="switch-revisar-quadros"
                  aria-describedby="nv-revisar-quadros-help"
                />
                Revisar os quadros antes das cenas
              </label>
              {skipVideo ? null : (
                <p id="nv-revisar-quadros-help" className="text-sm text-[var(--via-text-muted)]">
                  {gates.keyframes
                    ? "Desligado: o vídeo segue direto dos quadros para as cenas."
                    : `Ligado: o vídeo para nos quadros, e você confere as imagens${
                        chosenEngine === "replicate" ? " e o texto de cada cena" : ""
                      } antes de gerar as cenas. Desligue para seguir direto.`}
                </p>
              )}
            </div>
            <label className="flex items-center gap-2">
              <Switch
                checked={!gates.audio}
                onCheckedChange={(v) => setGates((g) => ({ ...g, audio: !v }))}
              />
              Revisar o som antes de finalizar
            </label>
            <label className="flex items-center gap-2">
              <Switch checked={skipVideo} onCheckedChange={setSkipVideo} />
              Só os quadros (teste barato)
            </label>
            {skipVideo ? (
              <p className="text-xs text-[var(--via-text-muted)]">
                Termina com os quadros prontos, sem cenas nem vídeo final. Para o vídeo completo,
                você gera de novo depois.
              </p>
            ) : null}
            <label className="flex items-center gap-2">
              <Switch
                checked={abKling}
                onCheckedChange={setAbKling}
                data-testid="switch-comparar"
              />
              Comparar dois modelos no primeiro trecho (não entra no vídeo final)
            </label>
          </div>
        </div>
      </Disclosure>

      <GenerationGate
        data-testid="generation-gate"
        task="Cenas do vídeo"
        basis={`${durationSeconds} s de cena · ${scenes} cenas`}
        resolution={resolution}
        onSelect={setSelection}
        // "Comparar" liga em Avançado; aqui só aparece para escolher o B
        compare={abKling ? { enabled: true, onToggle: setAbKling } : null}
        // com a trava na tela, o conectar é dela: sem três botões para a mesma ação
        onConnect={
          isAdmin && !travaDeConexao
            ? (provider) => openIntegration(provider === "replicate" ? "replicate" : "higgsfield")
            : undefined
        }
        estimate={estimate}
        loading={replicate.isLoading}
        error={replicate.isError}
        // admin verifica os modelos no modal do Replicate, sem sair da tela
        emptyAction={
          isAdmin && !travaDeConexao ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => openIntegration("replicate")}
            >
              Verificar modelos
            </Button>
          ) : undefined
        }
        note={
          missingNote ??
          (montagem === "on" && higgsfieldVia !== "login" && !travaDeConexao
            ? "Se a montagem falhar, o seu Claude termina o vídeo: peça a ele pelo código do vídeo."
            : undefined)
        }
        action={{
          label: "Gerar vídeo",
          onClick: submit,
          pending: create.isPending,
          disabled: missing.length > 0 || travaAtivos !== null || !selected,
          icon: <Play aria-hidden="true" />,
          testId: "btn-gerar-video",
          ref: gerarRef,
        }}
        // falta conexão: a trava no lugar do Gerar (uma face só, também para quem não é
        // admin); a primeira que falta, na ordem do fluxo, é a navy
        trava={
          travaDeConexao ? (
            conferindoConexoes ? (
              <ConferindoConexoes />
            ) : (
              // um anúncio só para as travas e o bloco da montagem
              <div className="space-y-2" aria-live="polite" data-testid="nv-travas">
                <ConexaoTravas
                  ids={idsDoVideo}
                  acao="gerar este vídeo"
                  acoes={{ elevenlabs: "gerar a narração deste vídeo" }}
                  claudeFalta={montagem === "off"}
                  anunciar={false}
                  testId="nv-trava"
                />
                {montagem === "sem_verificacao" ? (
                  <ClaudeSemVerificacao testId="nv-montagem-sem-verificacao" />
                ) : decisao.modo === "conector" ? (
                  // só o Claude falta; com mais uma, ele já está na faixa de Ajustes
                  <MontageRequired canConnect={isAdmin} secundaria={decisao.outras.length > 0} />
                ) : null}
              </div>
            )
          ) : null
        }
      />
    </div>
  );
}

/**
 * Sem o login antigo do Higgsfield (só a chave da API, ou sem ele), o servidor exige
 * o conector do Claude já no planejamento: o app monta e legenda pelo Replicate, e o
 * Claude da pessoa termina se a montagem falhar. Regra provisória até a decisão 2 de
 * docs/jornada-conexoes.md §7. Conectar o Claude é configuração numa página: o botão
 * abre o bloco do conector em Ajustes › Integrações (com o vídeo de como conectar)
 * numa aba nova, para o formulário não se perder; a volta para esta aba relê a
 * conexão (useConnectionRefresh). Mesma tinta da ConexaoTrava; quem anuncia a troca
 * é o contêiner das travas.
 */
function MontageRequired({
  canConnect,
  secundaria,
}: {
  /** Conectar é de admin (Ajustes › Integrações); os demais veem a quem pedir. */
  canConnect: boolean;
  /** já há uma trava navy acima (Replicate, ElevenLabs): o botão fica em outline */
  secundaria: boolean;
}) {
  return (
    <section
      className="rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)] p-4"
      data-testid="nv-montagem-obrigatoria"
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3">
        <BrandIcon name="claude" className="mt-0.5 size-5" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-[var(--via-text-primary)]">
            {canConnect
              ? "Para gerar este vídeo, conecte o seu Claude"
              : "Para gerar este vídeo, falta conectar o Claude"}
          </p>
          <p className="text-sm text-[var(--via-text-body)]">
            {canConnect
              ? "O app monta e legenda o vídeo; se a montagem falhar, o seu Claude termina. Ao voltar para esta tela, a conexão é conferida sozinha."
              : "Só um administrador conecta. Copie o pedido e envie a ele; quando ele conectar, volte a esta tela para continuar."}
          </p>
          {/* quem não é admin não tem Ajustes: só copia o pedido */}
          {!canConnect ? (
            <div className="pt-2">
              <CopiarPedidoAoAdmin
                pedido={textoDoPedidoDeVarias({
                  acao: "gerar este vídeo",
                  criticas: [],
                  comClaude: true,
                })}
                secundaria={secundaria}
              />
            </div>
          ) : null}
          {canConnect ? (
            <div className="pt-2">
              <Button
                asChild
                variant={secundaria ? "outline" : "default"}
                data-testid="btn-conectar-claude"
              >
                <Link
                  to="/config"
                  search={{ aba: "integracoes" }}
                  hash="conector-claude"
                  target="_blank"
                  rel="noopener"
                >
                  <BrandIcon name="claude" />
                  Conectar o seu Claude
                  <span className="sr-only"> (abre em outra aba)</span>
                </Link>
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** `config.resolution` só com um valor que o Diretor aceita; senão, o padrão do servidor. */
function isDirectorResolution(value: string | undefined): value is DirectorResolution {
  return (DIRECTOR_RESOLUTIONS as readonly string[]).includes(value ?? "");
}

/** Resolução das cenas: um chip por resolução, com o preço por segundo de cada. */
function ResolutionField({
  model,
  choices,
  value,
  onChange,
}: {
  model: VideoModelOption;
  choices: DirectorResolution[];
  value: string | undefined;
  onChange: (next: DirectorResolution) => void;
}) {
  useCotacao();
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-[var(--via-text-primary)]">Resolução</p>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Resolução">
        {choices.map((res) => {
          const rate = model.costUnverified ? null : model.usdByResolution?.[res];
          return (
            <ChoiceChip
              key={res}
              selected={value === res}
              onClick={() => onChange(res)}
              data-testid={`nv-res-${res}`}
            >
              {res}
              {rate != null ? ` · ${formatCustoRate(rate)}` : ""}
            </ChoiceChip>
          );
        })}
      </div>
    </div>
  );
}

/** Duração pelo modelo: blocos fixos viram chips; faixa contínua vira um número preso à faixa. */
function DurationField({
  plan,
  modelLabel,
  scenes,
  raw,
  value,
  onChange,
  resolution,
}: {
  plan: ReturnType<typeof directorDurationPlan>;
  modelLabel: string | null;
  scenes: number;
  raw: string;
  value: number;
  onChange: (next: string) => void;
  /** resolução em que as cenas saem (do modelo escolhido) */
  resolution?: string;
}) {
  const inRes = resolution ? ` · em ${resolution}` : "";
  if (plan.kind === "blocks") {
    return (
      <div className="space-y-2">
        <p className="text-sm font-medium text-[var(--via-text-primary)]">Duração por cena</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Duração por cena">
          {plan.blocks.map((block) => (
            <ChoiceChip
              key={block.seconds}
              selected={value === block.total}
              onClick={() => onChange(String(block.total))}
              data-testid={`nv-bloco-${block.seconds}`}
            >
              {block.seconds} s
            </ChoiceChip>
          ))}
        </div>
        <p className="text-sm text-[var(--via-text-muted)]">
          {modelLabel ? `${modelLabel} gera cenas de ` : "Cenas de "}
          {plan.blocks.map((b) => b.seconds).join(" ou ")} s · {scenes} cenas = {value} s no total
          {inRes}
        </p>
      </div>
    );
  }
  const adjusted = raw.trim() !== "" && Number(raw) !== value;
  return (
    <div className="space-y-1.5">
      <Label htmlFor="nv-dur">Duração total (s)</Label>
      <Input
        id="nv-dur"
        type="number"
        min={plan.min}
        max={plan.max}
        className="w-32"
        value={raw}
        onChange={(e) => onChange(e.target.value)}
        // mostra o valor real antes de gerar
        onBlur={() => onChange(String(value))}
        aria-describedby="nv-dur-help"
      />
      <p id="nv-dur-help" className="text-xs text-[var(--via-text-muted)]">
        {plan.min}–{plan.max} s com {scenes} cenas
        {plan.perSceneMax != null && modelLabel
          ? ` (${modelLabel}: até ${plan.perSceneMax} s por cena)`
          : ""}
        {adjusted ? ` · vai com ${value} s` : ""}
        {inRes}
      </p>
      {/* critério do tempo (docs/24): o que define o tamanho final e o que acontece se passar */}
      <p className="text-sm text-[var(--via-text-muted)]">
        O roteiro é escrito para caber nesse tempo e cada cena vai ao modelo com os segundos certos.
        Se o vídeo for sair mais de 15% acima do pedido ou mais de 1 s abaixo, ele para antes das
        cenas e avisa.
      </p>
    </div>
  );
}

function StepTitle({ id, n, children }: { id: string; n: number; children: ReactNode }) {
  return (
    <h2
      id={id}
      className="flex items-center gap-2.5 text-base font-medium text-[var(--via-text-primary)]"
    >
      <span className="flex size-6 items-center justify-center rounded-full border border-[var(--via-border)] font-mono text-xs text-[var(--via-text-muted)]">
        {n}
      </span>
      {children}
    </h2>
  );
}

/** Divulgação progressiva: um gatilho discreto e o conteúdo abaixo, sem caixa. */
function Disclosure({
  label,
  testId,
  children,
}: {
  label: string;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="space-y-3">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 text-[var(--via-text-muted)]"
          data-testid={testId}
        >
          {label}
          <ChevronDown
            aria-hidden="true"
            className={cn("transition-transform duration-200", open && "rotate-180")}
          />
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}

// ---------------------------------------------------------------------------
// Seletor de apresentador ("Vídeo comigo nas cenas"): crachás com foto e nome,
// seleção por halo navy. Obrigatório: só entra quem tem rosto (foto ou o
// personagem Higgsfield pronto); sem nenhum, o cadastro abre aqui mesmo.
// ---------------------------------------------------------------------------

function AvatarPicker({
  n,
  faces,
  loading,
  value,
  onChange,
}: {
  n: number;
  faces: AvatarRow[];
  loading: boolean;
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  // "Novo apresentador" abre o cadastro aqui mesmo e já seleciona quem nasceu.
  // Cadastrar apresentador é de admin (o servidor recusa os demais).
  const [creating, setCreating] = useState(false);
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  // um só com rosto (ou o padrão): já nasce marcado
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || value || faces.length === 0) return;
    autoPicked.current = true;
    onChange((faces.find((p) => p.is_default) ?? faces[0]).id);
  }, [faces, value, onChange]);
  const chosen = faces.find((p) => p.id === value);
  const firstTime = chosen && chosen.provider_refs?.higgsfield?.status !== "ready";

  return (
    <section className="space-y-3" aria-labelledby="nv-apresentador" data-testid="avatar-picker">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <StepTitle id="nv-apresentador" n={n}>
          Apresentador
        </StepTitle>
        {isAdmin ? (
          <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            <UserRoundPlus aria-hidden="true" /> Novo apresentador
          </Button>
        ) : null}
      </div>
      {loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Skeleton className="aspect-[3/4] rounded-[14px]" />
          <Skeleton className="aspect-[3/4] rounded-[14px]" />
          <Skeleton className="aspect-[3/4] rounded-[14px]" />
        </div>
      ) : faces.length === 0 ? (
        <p className="flex flex-wrap items-center gap-x-2 text-sm text-[var(--via-text-muted)]">
          Nenhum apresentador com foto ainda.
          {adminLoading ? null : isAdmin ? (
            <Link
              to="/marca/avatares"
              className="font-medium text-[var(--via-accent)] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
            >
              Abrir Apresentadores
            </Link>
          ) : (
            <span>Peça a um administrador para cadastrar um.</span>
          )}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {faces.map((presenter) => (
            <PresenterTile
              key={presenter.id}
              avatar={presenter}
              selected={value === presenter.id}
              onClick={() => onChange(presenter.id)}
              corner={
                value === presenter.id ? (
                  <Badge className="shadow-[var(--via-shadow-sm)]">Selecionado</Badge>
                ) : null
              }
            />
          ))}
        </div>
      )}
      {firstTime ? (
        <p className="text-xs text-[var(--via-text-muted)]">
          Primeira vez com {chosen.name}: o Higgsfield prepara o rosto antes das cenas, e a geração
          demora mais.
        </p>
      ) : null}
      {isAdmin ? (
        <NewAvatarDialog
          open={creating}
          onOpenChange={setCreating}
          onCreated={(presenter) => onChange(presenter.id)}
        />
      ) : null}
    </section>
  );
}

/**
 * Aviso quando o texto da ideia pede um tempo e o campo de duração diz outro: quem
 * manda é o campo. O botão leva ao tempo mais perto do pedido que o modelo faz.
 */
function TempoDoTexto({
  pedido,
  possivel,
  vai,
  scenes,
  onUsar,
}: {
  pedido: number | null;
  possivel: number | null;
  vai: number;
  scenes: number;
  onUsar: () => void;
}) {
  const mostra = pedido !== null && possivel !== null && pedido !== vai;
  const exato = possivel === pedido;
  // a região de status fica sempre montada: leitor de tela não anuncia a que já nasce cheia
  return (
    <div
      className={mostra ? "flex flex-wrap items-center justify-between gap-x-4 gap-y-2" : "sr-only"}
      data-testid="nv-tempo-do-texto"
    >
      <p className="min-w-0 flex-1 text-sm text-[var(--via-text-muted)]" role="status">
        {!mostra
          ? null
          : exato
            ? `A sua ideia fala em ${pedido} s, e o vídeo vai ter ${vai} s: vale a duração acima.`
            : `A sua ideia fala em ${pedido} s. Com ${scenes} cenas, este modelo faz ${possivel} s, o mais perto disso; o vídeo vai ter ${vai} s.`}
      </p>
      {mostra && possivel !== vai ? (
        <Button type="button" variant="outline" size="sm" onClick={onUsar}>
          Usar {possivel} s
        </Button>
      ) : null}
    </div>
  );
}
