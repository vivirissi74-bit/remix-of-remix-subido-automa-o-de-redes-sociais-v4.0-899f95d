import { SuccessBurst } from "@/components/ui/feedback";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { ArrowRight, Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { BrandIcon } from "@/components/brand-icon";
import {
  ClaudeSemVerificacao,
  ConexaoTravas,
  ConferindoConexoes,
  CopiarPedidoAoAdmin,
} from "@/components/conexao-trava";
import {
  EMPTY_BRAND_FORM,
  brandFormMissing,
  brandFormToInput,
  hostOf,
  type BrandFormValues,
  semInstagram,
  semSite,
} from "@/components/setup/brand-form";
import {
  numeroDoPasso,
  passoAnterior,
  passoDoFluxo,
  proximoPasso,
  SETUP_FLOW_STEPS,
} from "@/components/setup/setup-steps";
import { SetupPanel } from "@/components/setup/setup-panel";
import { SetupStepper } from "@/components/setup/setup-stepper";
import { StepBrand } from "@/components/setup/step-brand";
import { CONNECTION_GROUPS, StepConnections } from "@/components/setup/step-connections";
import { StepBrandReady } from "@/components/setup/step-brand-ready";
import { StepCreate, type VideoMode } from "@/components/setup/step-create";
import { JobCard } from "@/components/video/job-card";
import type { RemakeOptionId } from "@/components/video/remake-flow";
import { StepPublish } from "@/components/setup/step-publish";
import { useNetworksReadiness } from "@/components/setup/use-setup-readiness";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AUTOPILOT_STEP_IDS,
  splitCaptions,
  useBrandAutopilot,
  useBrandAutopilotRunner,
  type AutopilotState,
} from "@/hooks/use-brand-autopilot";
import { useShake } from "@/hooks/use-feedback";
import { useGenerationJob, useJobPieces } from "@/hooks/use-generation-jobs";
import { useAvatars } from "@/hooks/use-avatars";
import { useCreateDirectorJob, useDirectorJob } from "@/hooks/use-director-jobs";
import { useVideoBrief, type VideoBrief } from "@/hooks/use-video-brief";
import { useConexoes, useEstadoDoClaude, useFocoAoConectar } from "@/hooks/use-conexao";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { normalizeBrandKitContent, useActiveVersion } from "@/hooks/use-versioned-brand";
import { artInk } from "@/lib/brand-ink";
import { decidirTrava, estadoDaMontagem, faltas, textoDoPedidoDeVarias } from "@/lib/conexao";
import type { IntegrationId } from "@/lib/integrations";
import {
  LAST_STEP,
  ONBOARDING_STEPS,
  SETUP_FLOW_LAST_STEP,
  clampSetupStep,
  useOnboardingProgress,
  useUpdateOnboarding,
  type SetupFlowStep,
} from "@/hooks/use-onboarding";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { humanizeError } from "@/lib/humanize-error";
import { Spinner } from "@/components/ui/spinner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { confirmacaoDaMarca } from "@/lib/confirmar-gasto";

// ---------------------------------------------------------------------------
// Fluxo ÚNICO de configuração, em um modal com sete passos encadeados:
//   1 Sua marca · 2 Redes · 3 Vídeo e voz · 4 Mercado · 5 Marca pronta ·
//   6 Criar · 7 Publicar
// A leitura da marca (brand-autopilot) começa no passo 1 e roda em segundo
// plano durante 2–4; o passo 5 mostra o progresso e a revisão. O passo 6 cria
// a peça AQUI DENTRO (formato + tema → progresso) e, pronta, avança sozinho
// para o 7, que aprova e publica. Ninguém sai do modal até publicar. O passo
// em que o usuário parou fica em app_settings.onboarding.setup_step, então
// fechar e voltar (pelo Dashboard → Primeiros passos) retoma do mesmo ponto;
// a geração em andamento fica em localStorage e é retomada ao reabrir.
// `preview`: só visual — nada é gravado nem disparado.
// ---------------------------------------------------------------------------

const ENTER =
  "animate-in fade-in slide-in-from-bottom-2 fill-mode-both duration-[220ms] ease-[var(--via-ease-out)]";

/** Geração disparada pelo passo 6 — sobrevive a fechar e reabrir o modal. */
const JOB_STORAGE_KEY = "ce-setup-job";
/** Vídeo disparado pelo passo 6 (director_jobs.id), idem. */
const VIDEO_STORAGE_KEY = "ce-setup-video-job";
const VIDEO_DONE = new Set(["done", "failed", "canceled", "cancelled"]);
/** O vídeo do passo 4: quadros e cenas pela chave do Higgsfield, narração na ElevenLabs. */
const IDS_DO_VIDEO: IntegrationId[] = ["higgsfield", "elevenlabs"];
/**
 * Em que grupo do passo Conexões (CONNECTION_GROUPS) mora cada conexão crítica: ia (0),
 * redes (1), leitura (2), vídeo e voz (3). O conector do Claude fica em ia (0).
 */
const GRUPO_NO_PASSO_CONEXOES: Partial<Record<IntegrationId, number>> = {
  openai: 0,
  anthropic: 0,
  zernio: 1,
  treg: 2,
  higgsfield: 3,
  elevenlabs: 3,
  replicate: 3,
  heygen: 3,
};
const JOB_POLL_MS = 4000;
const TERMINAL_JOB = new Set(["done", "failed", "cancelled"]);

/** `jobId|started_at`: a geração guardada só vale para a leitura da marca em que nasceu. */
function readStoredJob(): { id: string; since: string | null } | null {
  try {
    const raw = typeof window !== "undefined" ? window.localStorage.getItem(JOB_STORAGE_KEY) : null;
    if (!raw) return null;
    const [id, since] = raw.split("|");
    return id ? { id, since: since || null } : null;
  } catch {
    return null;
  }
}
function storeJob(id: string | null, since: string | null = null) {
  try {
    if (id) window.localStorage.setItem(JOB_STORAGE_KEY, since ? `${id}|${since}` : id);
    else window.localStorage.removeItem(JOB_STORAGE_KEY);
  } catch {
    // sem storage (janela privada): o modal só não retoma depois de fechar
  }
}

export interface SetupFlowProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Passo para abrir (Dashboard manda o pendente). Sem ele, retoma o gravado. */
  initialStep?: SetupFlowStep;
  /** Modo visual: não grava progresso, não dispara leitura. */
  preview?: boolean;
  /** Pode fechar com X/Esc. Em /onboarding só depois do mínimo viável. */
  dismissible?: boolean;
}

export function SetupFlow(props: SetupFlowProps) {
  // Remonta a cada abertura: o passo inicial é recalculado do estado gravado.
  return props.open ? <SetupFlowDialog {...props} /> : null;
}

function SetupFlowDialog({
  onOpenChange,
  initialStep,
  preview = false,
  dismissible = true,
}: SetupFlowProps) {
  const { progress } = useOnboardingProgress();
  const updateOnboarding = useUpdateOnboarding();

  const autopilot = useBrandAutopilot();
  // App neutro (F4, 22/11/2026): a leitura da marca saiu do fluxo. O runner nunca anda
  // (estado nulo → nunca "running"), então o brand-autopilot fica sem chamada.
  const runner = useBrandAutopilotRunner({ ...autopilot, state: null });
  const { state, start } = autopilot;
  const startShake = useShake(start.error);
  // leitura que falhou volta para o passo 1: o usuário corrige o site e lê de novo
  const brandFailed = state?.status === "failed";
  const failedStep = brandFailed
    ? state?.steps.find((item) => item.status === "failed")
    : undefined;
  const autopilotActive = state !== null && state.status !== "idle" && !brandFailed;

  const networks = useNetworksReadiness();
  const secrets = useSecretStatus();
  // quem lê o Instagram sozinho: Treg (perfil e posts) ou Zernio (conta conectada)
  const instagramReader = networks.zernioKey || (secrets.data?.includes("TREG_API_TOKEN") ?? false);
  const [connectionGroup, setConnectionGroup] = useState(0);

  // A marca lida é o que destrava o resto: sem leitura, o fluxo começa no 1;
  // com leitura em andamento, a Primeira peça espera a Marca pronta.
  // App neutro (F4): sem leitura, nada trava; os passos 2 e 3 gravados (a leitura)
  // são pulados para o Criar, sem renumerar o `setup_step`.
  const gate = (target: SetupFlowStep): SetupFlowStep => passoDoFluxo(target);
  const [step, setStep] = useState<SetupFlowStep>(() => {
    if (initialStep) return gate(initialStep);
    if (progress.setup_step) return gate(clampSetupStep(progress.setup_step));
    return 1;
  });
  const [reached, setReached] = useState<SetupFlowStep>(() =>
    preview ? SETUP_FLOW_LAST_STEP : clampSetupStep(Math.max(step, progress.setup_step ?? 1)),
  );
  const [brandForm, setBrandForm] = useState<BrandFormValues>(() =>
    brandFailed && state ? formFromInput(state.input) : EMPTY_BRAND_FORM,
  );
  // Erro de campo fica no campo, não no rodapé. Mexer no formulário limpa o
  // erro da tentativa anterior: ele só volta se a próxima falhar.
  const [fieldErrors, setFieldErrors] = useState<{ site?: string; instagram?: string }>({});
  const changeBrandForm = (next: BrandFormValues) => {
    setBrandForm(next);
    setFieldErrors({});
    if (start.error) start.reset();
  };
  const startError = start.error;
  useEffect(() => {
    if (!startError) return;
    const msg = startError.message;
    const fala = { site: /\bsite\b/i.test(msg), instagram: /instagram|@/i.test(msg) };
    if (fala.site && !fala.instagram) {
      if (semSite(brandForm)) {
        // servidor ainda na versão que exige site: diz o porquê no campo
        setFieldErrors({
          site: "Este servidor ainda não lê a marca só pelo Instagram. Informe o site por enquanto.",
        });
      } else {
        setFieldErrors({ site: humanizeError(msg) });
      }
    } else if (fala.instagram && !fala.site) {
      setFieldErrors({ instagram: humanizeError(msg) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startError]);
  const hasFieldError = Boolean(fieldErrors.site || fieldErrors.instagram);

  // "Alterar" no resumo do passo 1: reabre o formulário preenchido para ler de novo
  const [editingBrand, setEditingBrand] = useState(false);
  const editBrand = () => {
    if (state) setBrandForm(formFromInput(state.input));
    setEditingBrand(true);
  };
  const [brief, setBrief] = useState("");
  // Geração do passo 6: criada aqui ou retomada do storage ao reabrir.
  const [jobId, setJobId] = useState<string | null>(() => {
    if (preview) return null;
    const stored = readStoredJob();
    // geração de outra leitura da marca (ou anterior à atual) não é retomada
    if (stored?.since && state?.started_at && stored.since !== state.started_at) return null;
    return stored?.id ?? null;
  });
  const jobQuery = useGenerationJob(jobId ?? undefined, { refetchInterval: JOB_POLL_MS });
  const job = jobQuery.data ?? null;
  const piecesQuery = useJobPieces(jobId ?? undefined, {
    enabled: job?.status === "awaiting_review" || job?.status === "done",
  });
  const createdPieces = piecesQuery.data ?? [];
  const jobTerminal = job ? TERMINAL_JOB.has(job.status) : false;
  // terminou (pronta, em revisão, parou ou cancelada): o passo 6 volta a ser escolha
  const jobFinished = Boolean(job) && (jobTerminal || job?.status === "awaiting_review");
  // geração guardada que já não existe (apagada) → volta ao formulário
  useEffect(() => {
    if (jobId && jobQuery.isSuccess && jobQuery.data === null) {
      storeJob(null);
      setJobId(null);
    }
  }, [jobId, jobQuery.isSuccess, jobQuery.data]);
  const restartCreate = () => {
    storeJob(null);
    setJobId(null);
  };

  // ── Vídeo no passo 6: briefing pré-gerado → produção acompanhada aqui ──
  const [videoMode, setVideoMode] = useState<VideoMode>("none");
  const [videoBrief, setVideoBrief] = useState<VideoBrief | null>(null);
  const [remakeOptions, setRemakeOptions] = useState<RemakeOptionId[]>([]);
  const [videoJobId, setVideoJobId] = useState<string | null>(() => {
    if (preview) return null;
    try {
      return window.localStorage.getItem(VIDEO_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const storeVideoJob = (id: string | null) => {
    try {
      if (id) window.localStorage.setItem(VIDEO_STORAGE_KEY, id);
      else window.localStorage.removeItem(VIDEO_STORAGE_KEY);
    } catch {
      // sem storage: só não retoma depois de fechar
    }
  };
  const briefVideo = useVideoBrief();
  const createVideo = useCreateDirectorJob();
  const videoJobQuery = useDirectorJob(videoJobId ?? undefined);
  const videoJob = videoJobQuery.data ?? null;
  const { estadoDe, higgsfieldVia } = useConexoes({ precisaHiggsfield: true });
  const estadoDoClaude = useEstadoDoClaude();
  const presenters = useAvatars();
  const brandKitForVideo = normalizeBrandKitContent(
    useActiveVersion("brand_kit").data?.content ?? null,
  );
  useEffect(() => {
    // vídeo retomado do storage entra no modo certo
    if (videoJobId && videoMode === "none") setVideoMode("presenter");
    // vídeo apagado → volta à escolha
    if (videoJobId && videoJobQuery.isSuccess && videoJobQuery.data === null) {
      storeVideoJob(null);
      setVideoJobId(null);
      setVideoMode("none");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoJobId, videoJobQuery.isSuccess, videoJobQuery.data]);
  const changeVideoMode = (mode: VideoMode) => {
    setVideoMode(mode);
    if (mode !== "presenter") setVideoBrief(null);
    if (mode === "none" || mode === "hub") setRemakeOptions([]);
  };
  /** 1º clique: o briefing nasce do tema; 2º: o vídeo entra na fila. */
  const montarBriefing = () => {
    const theme = brief.trim();
    if (!theme || briefVideo.isPending) return;
    briefVideo.mutate(theme, {
      onSuccess: (result) => setVideoBrief(result),
      onError: (error) =>
        toast.retry("Não foi possível montar o briefing", {
          description: humanizeError(error.message),
          onRetry: montarBriefing,
        }),
    });
  };
  const gerarVideo = () => {
    if (!videoBrief || createVideo.isPending || videoBlocked) return;
    if (!videoBrief.smp.trim() || !videoBrief.cta.trim()) {
      toast.error("Falta o que o vídeo defende ou a fala final.");
      return;
    }
    // motor padrão: Higgsfield. Sem chave nem login dele, o servidor troca as cenas
    // para o Replicate quando há Replicate e o conector do Claude (stepPlanning);
    // exigir o Higgsfield aqui é escolha deste passo (lote 3 da jornada de conexões).
    // Faltando conexão, o botão nem aparece: a trava fica no lugar (videoBlocked).
    const engine = "higgsfield";
    // Apresentador: só um com personagem JÁ pronto no Higgsfield (status ready)
    // ou um sem foto descrito por texto. Um com foto e personagem ainda não
    // preparado faria o job esperar até 30 min em "Gerando quadros".
    const list = presenters.data ?? [];
    const presenter =
      list.find((a) => a.provider_refs?.higgsfield?.status === "ready") ??
      list.find(
        (a) => !a.reference_image_path && !a.identity_pack_paths?.length && a.appearance_prompt,
      ) ??
      null;
    createVideo.mutate(
      {
        brief: {
          objetivo: videoBrief.objetivo,
          publico: videoBrief.publico,
          smp: videoBrief.smp,
          numero_heroi: videoBrief.numero_heroi,
          tom: videoBrief.tom,
          cta: videoBrief.cta,
          duracao_alvo_s: 24,
          formato: "reels_conversion",
          identity_id: presenter?.id ?? null,
          mandatorios: ["sem logo no plano 1", "sem texto legível em cena"],
        },
        config: {
          max_shots: 5,
          budget_credits: 320,
          // no fluxo, a produção segue até o fim sem parar para aprovação
          auto_approve_keyframes: true,
          auto_approve_audio: true,
          skip_video: false,
          engine,
          model_id: null,
          ab_model_id: null,
          captions: true,
          captions_style: "caps",
          captions_position: "bottom",
          captions_accent: artInk(brandKitForVideo.palette).accent,
        },
      },
      {
        onSuccess: ({ id }) => {
          storeVideoJob(id);
          setVideoJobId(id);
          toast.success("Vídeo na fila", {
            description: "Acompanhe aqui. Pode fechar e voltar — a produção continua.",
          });
        },
        onError: (error) =>
          toast.retry("Não foi possível começar o vídeo", {
            description: humanizeError(error.message),
            onRetry: gerarVideo,
          }),
      },
    );
  };
  const videoFinished = Boolean(videoJob) && VIDEO_DONE.has(videoJob?.status ?? "");
  // Quadros e cenas no Higgsfield, narração na ElevenLabs e a montagem (sem o login
  // antigo do Higgsfield, o servidor exige o conector do Claude; regra provisória de
  // docs/jornada-conexoes.md §7): faltando uma, a trava dela entra no lugar do Gerar
  // vídeo. Lendo ou sem dar para conferir também bloqueia (antes deixava gerar e o vídeo
  // parava depois de pago).
  const conexoesDoVideo = faltas(IDS_DO_VIDEO, estadoDe);
  const montagemDoVideo = estadoDaMontagem({
    higgsfieldVia,
    higgsfield: estadoDe("higgsfield"),
    claude: estadoDoClaude,
  });
  // a face das travas muda entre admin e quem não é: com trava, espera o papel também
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const videoFaltando =
    conexoesDoVideo.semVerificacao || conexoesDoVideo.faltam.length > 0 || montagemDoVideo !== "on";
  const videoConferindo =
    conexoesDoVideo.conferindo ||
    montagemDoVideo === "conferindo" ||
    (adminLoading && videoFaltando);
  const videoSemVerificacao =
    conexoesDoVideo.semVerificacao || montagemDoVideo === "sem_verificacao";
  const videoBlocked = videoConferindo || videoFaltando;
  // uma crítica faltando: a trava dela (o Claude sozinho: o bloco dele abaixo); duas ou
  // mais: uma faixa que leva ao passo Conexões (aqui a guarda não deixa ir a Ajustes)
  const claudeFaltaNoVideo = montagemDoVideo === "off";
  const decisaoDoVideo = decidirTrava({
    faltam: conexoesDoVideo.faltam,
    claudeFalta: claudeFaltaNoVideo,
  });
  // "Ir para Conexões" abre o grupo do que falta: com o Claude na lista, o grupo IA (0),
  // onde fica o conector; sem ele, o grupo da primeira crítica
  const primeiraFalta = decisaoDoVideo.criticas[0];
  const grupoDaPrimeiraFalta =
    claudeFaltaNoVideo || !primeiraFalta ? 0 : (GRUPO_NO_PASSO_CONEXOES[primeiraFalta] ?? 0);
  // conectou no modal: o foco vai para o Gerar vídeo quando ele volta. Nada gera sozinho
  const gerarVideoRef = useRef<HTMLButtonElement>(null);
  useFocoAoConectar("higgsfield", gerarVideoRef);
  useFocoAoConectar("elevenlabs", gerarVideoRef);
  // o conector do Claude está no passo Conexões (grupo IA): sair para Ajustes faria a
  // guarda da área logada devolver ao fluxo antes do mínimo viável
  const irParaConexoes = (grupo = 0) => {
    setConnectionGroup(grupo);
    goTo(1);
  };
  const videoTrava = !videoBlocked ? null : videoConferindo ? (
    <ConferindoConexoes />
  ) : (
    // um anúncio só para as travas e o bloco da montagem
    <div className="space-y-2" aria-live="polite" data-testid="setup-video-travas">
      <ConexaoTravas
        ids={IDS_DO_VIDEO}
        acao="gerar este vídeo"
        // antes do briefing, o navy da tela é "Montar o briefing"
        secundaria={!videoBrief}
        claudeFalta={claudeFaltaNoVideo}
        abrirAjustes={{
          label: "Ir para Conexões",
          onClick: () => irParaConexoes(grupoDaPrimeiraFalta),
          descricao: `No passo Conexões, cada serviço mostra como conectar${
            claudeFaltaNoVideo ? "; o seu Claude fica no grupo IA" : ""
          }. Depois, volte a este passo para gerar.`,
        }}
        anunciar={false}
        testId="setup-video-trava"
      />
      {montagemDoVideo === "sem_verificacao" ? (
        <ClaudeSemVerificacao testId="setup-video-montagem-sem-verificacao" />
      ) : decisaoDoVideo.modo === "conector" ? (
        // só o Claude falta; com mais uma, ele já está na faixa
        <div
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 rounded-[var(--via-radius-md)] bg-[var(--via-navy-04)] p-4"
          data-testid="setup-video-montagem"
        >
          <BrandIcon name="claude" className="mt-0.5 size-5" />
          <div className="space-y-2">
            <p className="text-sm text-[var(--via-text-body)]">
              {isAdmin
                ? "Para gerar o vídeo, conecte também o seu Claude no passo Conexões."
                : "Para gerar o vídeo, falta conectar o Claude. Só um administrador conecta: copie o pedido e envie a ele."}
            </p>
            {/* navy só quando é a única ação da tela: briefing pronto e nada mais faltando;
                quem não é admin só copia o pedido */}
            {isAdmin ? (
              <Button
                type="button"
                variant={
                  videoBrief &&
                  conexoesDoVideo.faltam.length === 0 &&
                  !conexoesDoVideo.semVerificacao
                    ? "default"
                    : "outline"
                }
                onClick={() => irParaConexoes(0)}
              >
                Conectar o seu Claude
              </Button>
            ) : (
              <CopiarPedidoAoAdmin
                pedido={textoDoPedidoDeVarias({
                  acao: "gerar este vídeo",
                  criticas: [],
                  comClaude: true,
                })}
                secundaria={
                  !videoBrief || conexoesDoVideo.faltam.length > 0 || conexoesDoVideo.semVerificacao
                }
              />
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
  // vídeo pronto → Publicar, uma vez
  const videoAdvancedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!videoJobId || step !== 4 || videoJob?.status !== "done") return;
    if (videoAdvancedFor.current === videoJobId) return;
    videoAdvancedFor.current = videoJobId;
    goTo(5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoJobId, step, videoJob?.status]);
  const [finishing, setFinishing] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const saveStep = (next: SetupFlowStep) =>
    updateOnboarding.mutate(
      { setup_step: next },
      {
        onError: () =>
          toast.retry("Não salvamos em que passo você está", {
            description: "Se fechar agora, a configuração volta de um passo anterior.",
            onRetry: () => saveStep(next),
          }),
      },
    );
  const goTo = (target: SetupFlowStep) => {
    const next = gate(target);
    setStep(next);
    if (next > reached) setReached(next);
    if (!preview && next !== progress.setup_step) {
      // Só o ponteiro do fluxo: current_step/completed_steps são do wizard de 9 passos.
      saveStep(next);
    }
  };
  const advance = () => goTo(proximoPasso(step));
  // dentro de Conexões, Voltar anda de grupo em grupo
  const back = () =>
    step === 1 && connectionGroup > 0
      ? setConnectionGroup(connectionGroup - 1)
      : goTo(passoAnterior(step));

  // ler o Instagram pelo Treg gasta o saldo da conta: confirma com o custo antes (L0, 20/11)
  const confirmacaoDaLeitura = confirmacaoDaMarca({
    instagram: semInstagram(brandForm) ? "" : brandForm.instagram,
    // sem a lista de chaves, supõe o Treg: confirmar a mais é melhor que gastar sem perguntar
    tregConectado: secrets.data ? secrets.data.includes("TREG_API_TOKEN") : true,
    denovo: editingBrand,
  });
  const [confirmandoMarca, setConfirmandoMarca] = useState(false);
  const readBrand = () => {
    if (preview || (autopilotActive && !editingBrand)) {
      advance();
      return;
    }
    if (confirmacaoDaLeitura) {
      setConfirmandoMarca(true);
      return;
    }
    void lerMarca();
  };
  // a confirmação fecha quando o servidor responde (sucesso ou erro, que aparece no rodapé)
  const lerMarca = () =>
    new Promise<void>((resolve) =>
      start.mutate(brandFormToInput(brandForm), {
        onSettled: () => resolve(),
        onSuccess: () => {
          setEditingBrand(false);
          // a leitura começou: vai direto para Marca pronta, que mostra o andamento.
          // Não dá para chamar goTo(3) aqui: neste instante a tela ainda não sabe
          // que a leitura está ativa e a trava (gate) segura no passo 2. O efeito
          // abaixo avança assim que o estado da leitura chega (visto em 11/11/2026).
          setGoToReady(true);
        },
      }),
    );
  const [goToReady, setGoToReady] = useState(false);
  useEffect(() => {
    if (!goToReady || !autopilotActive) return;
    setGoToReady(false);
    goTo(3);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goToReady, autopilotActive]);

  /** Passo 7 fechado: onboarding concluído (como o autopilot já grava); fica no painel. */
  const finish = async () => {
    if (!preview) {
      setFinishing(true);
      try {
        await updateOnboarding.mutateAsync({
          completed: true,
          minimum_viable: true,
          current_step: LAST_STEP,
          completed_steps: ONBOARDING_STEPS.map((item) => item.step),
          setup_step: SETUP_FLOW_LAST_STEP,
        });
      } catch (error) {
        setFinishing(false);
        toast.error("Não foi possível concluir a configuração", {
          description: error instanceof Error ? error.message : undefined,
        });
        return;
      }
    }
    storeJob(null);
    // o vídeo do fluxo também: reabrir o fluxo mostrava o vídeo antigo no lugar da peça nova
    storeVideoJob(null);
    setVideoJobId(null);
    setVideoBrief(null);
    onOpenChange(false);
    if (!preview)
      toast.success("Configuração concluída", {
        description: "Próximo: criar e publicar pelo Início.",
      });
  };

  /** Passo 4: o Gerar do bloco do Criar disparou a geração; o passo acompanha aqui. */
  const contentStarted = (id: string) => {
    storeJob(id, state?.started_at ?? null);
    setJobId(id);
  };

  // Peça pronta → Publicar, sozinho, uma vez por geração.
  // Só para a criação que a pessoa VIU rodar nesta abertura do modal. Sem isso,
  // voltar ao passo Criar com uma peça antiga guardada empurrava de novo para o
  // Publicar e não dava para criar outra (revisão de 11/11/2026).
  const advancedFor = useRef<string | null>(null);
  const watchedJob = useRef<string | null>(null);
  useEffect(() => {
    if (jobId && job && !jobFinished) watchedJob.current = jobId;
  }, [jobId, job, jobFinished]);
  useEffect(() => {
    if (!jobId || step !== 4 || createdPieces.length === 0) return;
    if (watchedJob.current !== jobId) return;
    if (advancedFor.current === jobId) return;
    advancedFor.current = jobId;
    // terminou, tem efeito: a peça pronta aparece com a marca antes do Publicar
    setPieceBurst(true);
    // sem cleanup aqui: se a lista de peças mudar no meio, o efeito roda de novo,
    // o guard acima retorna cedo e o timer cancelado deixaria a tela presa
    burstTimer.current = window.setTimeout(() => {
      setPieceBurst(false);
      goTo(5);
    }, 1800);
    // goTo muda a cada render; o guard por jobId já evita repetição
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobId, step, createdPieces.length]);
  const [pieceBurst, setPieceBurst] = useState(false);
  const burstTimer = useRef<number | null>(null);
  useEffect(() => () => void (burstTimer.current && window.clearTimeout(burstTimer.current)), []);

  const handleOpenChange = (next: boolean) => {
    if (!next && !dismissible) return;
    onOpenChange(next);
  };

  // ── Rodapé por passo: UMA ação principal + o que falta em uma linha ──────
  let primary: ReactNode = null;
  let hint: ReactNode = null;
  let secondary: ReactNode = null;

  switch (step) {
    case 1: {
      // Conexões: nada aqui trava. O que falta aparece em uma linha e o botão
      // é sempre "Continuar" (pular não é a ação principal de passo nenhum).
      const lastGroup = connectionGroup >= CONNECTION_GROUPS.length - 1;
      primary = (
        <Button
          onClick={() => (lastGroup ? advance() : setConnectionGroup(connectionGroup + 1))}
          disabled={networks.loading}
        >
          Continuar
          <ArrowRight aria-hidden="true" />
        </Button>
      );
      hint =
        CONNECTION_GROUPS[connectionGroup]?.id !== "redes" || networks.loading
          ? `${connectionGroup + 1} de ${CONNECTION_GROUPS.length}`
          : !networks.zernioKey
            ? "Sem o Zernio, as peças ficam prontas aqui para você copiar."
            : !networks.instagram
              ? "Falta conectar uma conta no Zernio para publicar."
              : `${connectionGroup + 1} de ${CONNECTION_GROUPS.length}`;
      break;
    }
    case 2: {
      const reading = autopilotActive && !editingBrand;
      // sem site e sem Zernio, a leitura só tem as legendas coladas: avisa
      // antes do clique em vez de deixar o servidor recusar
      const needsCaptions =
        !reading &&
        semSite(brandForm) &&
        !semInstagram(brandForm) &&
        !instagramReader &&
        splitCaptions(brandForm.captionsRaw).length === 0;
      const missing = reading
        ? null
        : (brandFormMissing(brandForm) ??
          (needsCaptions ? "Cole de 1 a 5 legendas para a leitura ter material." : null));
      primary = (
        <Button
          onClick={readBrand}
          // sem saber se o Treg está conectado, não dá para dizer se a leitura gasta
          disabled={Boolean(missing) || start.isPending || (!reading && secrets.isLoading)}
        >
          {start.isPending ? <Spinner /> : null}
          {reading
            ? "Continuar"
            : start.isPending
              ? "Lendo…"
              : editingBrand
                ? "Ler de novo"
                : "Ler minha marca"}
          {reading ? <ArrowRight aria-hidden="true" /> : null}
        </Button>
      );
      secondary = editingBrand ? (
        <SkipLink onClick={() => setEditingBrand(false)}>Cancelar</SkipLink>
      ) : null;
      // com erro no campo, o rodapé cala: "Falta o site" embaixo de "Informe o
      // site" é a mesma coisa dita duas vezes
      hint = hasFieldError
        ? null
        : start.error
          ? humanizeError(start.error.message)
          : brandFailed && failedStep?.error
            ? `A leitura parou. ${humanizeError(failedStep.error)}`
            : (missing ??
              (reading
                ? runner.stalled
                  ? "A leitura parou de responder. Continue para Marca pronta e clique em Tentar de novo."
                  : state?.status === "done"
                    ? "Próximo: conferir a marca."
                    : "Próximo: acompanhar a leitura em Marca pronta."
                : editingBrand
                  ? "Ler de novo substitui a leitura atual da marca."
                  : "Leva 1 a 3 minutos e roda enquanto você segue."));
      break;
    }
    case 3: {
      const done = state?.status === "done";
      const failed = state?.status === "failed" || runner.stalled;
      primary =
        failed && !done ? null : (
          <Button onClick={advance} disabled={!done}>
            Confirmar marca
            <ArrowRight aria-hidden="true" />
          </Button>
        );
      hint =
        state?.status === "running" && !runner.stalled
          ? "Leva 1 a 3 minutos. Pode fechar e voltar: o progresso fica salvo."
          : done
            ? "Próximo: criar a primeira peça."
            : null;
      break;
    }
    case 4: {
      if (videoMode === "hub") {
        hint = "Diga o que você tem e o que quer; o produto escolhe o provedor e o modelo.";
        break;
      }
      if (videoMode === "remake") {
        // o formulário de "Melhorar um vídeo meu" tem o próprio botão
        hint = "Suba o vídeo e escolha o que melhorar. A produção continua em segundo plano.";
        break;
      }
      if (videoMode === "presenter") {
        if (videoJob && !videoFinished) {
          primary = (
            <Button disabled>
              <Spinner />
              Produzindo o vídeo…
            </Button>
          );
          hint =
            "Leva alguns minutos. Pode fechar e voltar: a produção continua. “Criar outro” não cancela este vídeo: ele segue em produção, gastando da sua conta, e aparece em Vídeos.";
          secondary = (
            <SkipLink
              onClick={() => {
                storeVideoJob(null);
                setVideoJobId(null);
                setVideoBrief(null);
              }}
            >
              Criar outro
            </SkipLink>
          );
          break;
        }
        if (videoJob && videoFinished) {
          primary =
            videoJob.status === "done" ? (
              <Button onClick={() => goTo(5)}>
                Publicar
                <ArrowRight aria-hidden="true" />
              </Button>
            ) : (
              // "Retomar produção" fica no cartão do vídeo; aqui só se começa outro
              <Button
                variant="outline"
                onClick={() => {
                  storeVideoJob(null);
                  setVideoJobId(null);
                  setVideoBrief(null);
                }}
              >
                Criar outro vídeo
              </Button>
            );
          break;
        }
        const ready = brief.trim().length > 0;
        // faltando conexão, a trava (no corpo do passo) fica no lugar do Gerar vídeo
        primary = videoBrief ? (
          videoBlocked ? null : (
            <Button ref={gerarVideoRef} onClick={gerarVideo} disabled={createVideo.isPending}>
              {createVideo.isPending ? <Spinner /> : null}
              Gerar vídeo
            </Button>
          )
        ) : (
          <Button onClick={montarBriefing} disabled={!ready || briefVideo.isPending}>
            {briefVideo.isPending ? <Spinner /> : null}
            Montar o briefing
          </Button>
        );
        // o status fica AQUI, no rodapé fixo: o corpo do modal rola e escondia o aviso
        hint = briefVideo.isPending
          ? "Montando o briefing com a voz da marca e os números do seu material (até 45 s)…"
          : videoBrief && videoBlocked
            ? videoConferindo
              ? null // conferindo: o skeleton das travas já anuncia
              : videoSemVerificacao
                ? "Confira as conexões acima."
                : "Para gerar o vídeo, conecte o que falta acima."
            : videoBrief
              ? "Ajuste o que quiser; o apresentador, o motor e as legendas seguem o padrão da marca."
              : ready
                ? "O briefing nasce pronto do tema e do seu material."
                : "Escreva o tema ou escolha uma sugestão.";
        if (videoBrief) {
          // a saída de cada trava fica nela, no corpo do passo (Conectar, Ir para Conexões)
          secondary = <SkipLink onClick={() => setVideoBrief(null)}>Mudar o tema</SkipLink>;
        }
        break;
      }
      if (jobId && !preview && !jobFinished) {
        // criando: o botão espera; a peça pronta avança sozinha
        const running = job && !jobTerminal;
        primary =
          createdPieces.length > 0 ? (
            <Button onClick={() => goTo(5)}>
              Publicar
              <ArrowRight aria-hidden="true" />
            </Button>
          ) : (
            <Button disabled>
              {running || !job ? <Spinner /> : null}
              {job?.status === "awaiting_angle" ? "Escolha o ângulo" : "Criando…"}
            </Button>
          );
        hint =
          running || !job
            ? "Pode fechar e voltar depois — a criação continua."
            : job.status === "failed"
              ? null
              : "Terminando…";
        break;
      }
      // o Gerar fica no bloco do Criar, como na plataforma: aqui só o próximo passo
      hint =
        jobFinished && createdPieces.length > 0
          ? "Próximo: publicar a peça, ou crie outra aqui."
          : "Escreva o tema (ou escolha uma sugestão) e clique em Gerar.";
      if (jobFinished && createdPieces.length > 0) {
        secondary = <SkipLink onClick={() => goTo(5)}>Ver a peça pronta</SkipLink>;
      }
      break;
    }
    default: {
      // A ação principal deste passo está no conteúdo (Aprovar, depois Publicar
      // agora): "Concluir" fica em contorno para não haver dois botões navy.
      primary = (
        <Button variant="outline" onClick={() => void finish()} disabled={finishing}>
          {finishing ? <Spinner /> : null}
          {finishing ? "Concluindo…" : "Concluir"}
        </Button>
      );
      hint = "Próximo: aprovar e publicar a peça.";
    }
  }

  const meta = SETUP_FLOW_STEPS.find((item) => item.step === step) ?? SETUP_FLOW_STEPS[0];
  const completed = new Set<SetupFlowStep>(
    preview
      ? []
      : ([reached > 1 && 1, (createdPieces.length > 0 || videoJob?.status === "done") && 4].filter(
          Boolean,
        ) as SetupFlowStep[]),
  );

  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent
        className={cn(
          // janela do assistente do kit: painel navy à esquerda, conteúdo à direita
          "grid h-[min(92vh,48rem)] gap-0 overflow-hidden p-0 outline-none sm:max-w-5xl md:grid-cols-[17rem_minmax(0,1fr)]",
          !dismissible && "[&>button.absolute]:hidden",
        )}
        ref={contentRef}
        // Foco inicial no campo do passo (site, tema) quando houver; senão no
        // próprio modal, sem anel — o Radix focaria o 1º botão do stepper.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          const field = contentRef.current?.querySelector<HTMLElement>("[autofocus]");
          (field ?? contentRef.current)?.focus({ preventScroll: true });
        }}
        onEscapeKeyDown={(event) => {
          if (!dismissible) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (!dismissible) event.preventDefault();
        }}
        data-testid="setup-flow"
      >
        <SetupPanel
          current={step}
          reached={reached}
          completed={completed}
          onSelect={goTo}
          onLater={dismissible ? () => handleOpenChange(false) : undefined}
        />

        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="space-y-4 px-6 pt-6 md:px-8 md:pt-8">
            {/* no celular o painel some: o stepper horizontal mostra onde a pessoa está */}
            <div className="md:hidden">
              <SetupStepper
                current={step}
                reached={reached}
                completed={completed}
                onSelect={goTo}
              />
            </div>
          </div>

          <DialogHeader className="px-6 pb-2 pt-4 text-left md:px-8">
            <p className="text-[0.6875rem] font-medium uppercase tracking-[0.08em] text-[var(--via-text-muted)]">
              Passo {numeroDoPasso(step)}
            </p>
            {/* o onboarding é a tela inteira: o título é o h1 dela */}
            <DialogTitle asChild>
              <h1 className="text-2xl font-medium tracking-[-0.02em]">{meta.label}</h1>
            </DialogTitle>
            <DialogDescription className="text-[var(--via-text-muted)]">
              {describe(step, state?.status ?? null)}
            </DialogDescription>
          </DialogHeader>

          {/* altura segue o conteúdo do passo; só os passos longos rolam */}
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4 md:px-8">
            <div key={step} className={ENTER}>
              {step === 1 ? (
                <StepConnections
                  networks={networks}
                  group={connectionGroup}
                  onGroupChange={setConnectionGroup}
                />
              ) : step === 2 ? (
                <StepBrand
                  values={brandForm}
                  onChange={changeBrandForm}
                  state={state}
                  editing={editingBrand}
                  onEdit={state?.status === "running" ? undefined : editBrand}
                  errors={fieldErrors}
                  zernioConnected={instagramReader}
                />
              ) : step === 3 ? (
                <StepBrandReady
                  state={state}
                  callError={runner.stalled ? runner.error : null}
                  retrying={autopilot.advance.isPending}
                  onRetry={runner.retry}
                />
              ) : step === 4 && pieceBurst ? (
                <SuccessBurst title="Peça pronta" detail="Próximo: aprovar e publicar." />
              ) : step === 4 ? (
                <StepCreate
                  brief={brief}
                  onBriefChange={setBrief}
                  onContentStarted={contentStarted}
                  onPreviewSubmit={preview ? advance : undefined}
                  job={preview ? null : job}
                  jobLoading={Boolean(jobId) && !preview && jobQuery.isLoading}
                  pieces={createdPieces}
                  onRestart={restartCreate}
                  onRetried={(id) => {
                    storeJob(id, state?.started_at ?? null);
                    setJobId(id);
                  }}
                  finished={jobFinished}
                  onOpenLast={() => goTo(5)}
                  video={videoMode}
                  onVideoChange={changeVideoMode}
                  videoBrief={videoBrief}
                  onVideoBriefChange={setVideoBrief}
                  videoBriefPending={briefVideo.isPending}
                  videoJob={videoMode === "presenter" ? videoJob : null}
                  videoTrava={videoTrava}
                  remakeOptions={remakeOptions}
                  onRemakeOptionsChange={setRemakeOptions}
                  onVideoCreated={() => {
                    setVideoMode("none");
                    goTo(5);
                  }}
                />
              ) : videoJob && videoMode === "presenter" ? (
                // vídeo: o cartão da produção já traz o player e "Publicar Reel"
                <JobCard job={videoJob} />
              ) : (
                <StepPublish
                  preferPieceIds={createdPieces.map((piece) => piece.id)}
                  onCreate={() => goTo(4)}
                />
              )}
            </div>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--via-border-soft)] px-6 py-4 md:px-8">
            <div className="flex min-w-0 items-center gap-3">
              {step > 1 || connectionGroup > 0 ? (
                <Button variant="ghost" onClick={back} disabled={finishing}>
                  Voltar
                </Button>
              ) : null}
              {hint ? (
                <span
                  key={String(hint)}
                  className={cn(
                    "text-xs",
                    step === 2 && ((start.error && !hasFieldError) || brandFailed)
                      ? cn("font-medium text-[var(--via-coral-dark)]", startShake)
                      : "text-[var(--via-text-muted)]",
                  )}
                  aria-live="polite"
                >
                  {hint}
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-3">
              {secondary}
              {primary}
            </div>
          </footer>
        </div>
      </DialogContent>
      {confirmandoMarca && confirmacaoDaLeitura ? (
        <ConfirmDialog
          open
          onOpenChange={setConfirmandoMarca}
          {...confirmacaoDaLeitura}
          onConfirm={lerMarca}
        />
      ) : null}
    </Dialog>
  );
}

/** Linha discreta sob o stepper: a leitura segue enquanto o usuário conecta o resto. */
function BackgroundReadingLine({
  step,
  state,
}: {
  step: SetupFlowStep;
  state: AutopilotState | null;
}) {
  if (!state || state.status === "idle" || step < 2 || step > 4) return null;
  const finished = state.steps.filter((item) =>
    ["done", "skipped", "needs_review", "failed"].includes(item.status),
  ).length;
  const host = hostOf(state.input.site);
  return (
    <p className="flex items-center justify-end gap-2 text-xs text-[var(--via-text-muted)]">
      {state.status === "running" ? (
        <>
          <Spinner className="size-3.5 text-[var(--via-navy)]" />
          Lendo {host ?? "sua marca"} em segundo plano ·{" "}
          <span className="font-mono tabular-nums">
            {finished} de {AUTOPILOT_STEP_IDS.length}
          </span>
        </>
      ) : state.status === "done" ? (
        <>
          <Check className="size-3.5 text-[var(--via-navy)]" aria-hidden="true" />
          Marca lida — confira em Marca pronta
        </>
      ) : (
        <>A leitura parou — veja em Marca pronta</>
      )}
    </p>
  );
}

function describe(step: SetupFlowStep, status: string | null): string {
  switch (step) {
    case 1:
      return "Conecte o que você usa: o Claude, o Zernio e as contas. Nada aqui é obrigatório; dá para ligar agora ou depois.";
    case 2:
      return "Informe o site e o Instagram. A leitura usa as conexões que você acabou de fazer.";
    case 3:
      return status === "done"
        ? "Confira o resumo. Tudo continua editável em Marca."
        : status === "failed"
          ? "A leitura parou. Tente de novo ou preencha à mão."
          : "Montando voz, posicionamento, regras e identidade visual.";
    case 4:
      return "Escolha o formato e diga o tema. Para copiar o jeito de um post que você gosta, cole o link dele e salve como modelo.";
    default:
      return "Aprove e publique agora ou agende. Para mudar algo, volte a qualquer passo.";
  }
}

/** O que a leitura usou, de volta no formato do formulário (para corrigir e ler de novo). */
function formFromInput(input: AutopilotState["input"]): BrandFormValues {
  return {
    site: input.site.replace(/^https?:\/\//, "").replace(/\/$/, ""),
    instagram: input.instagram ?? "",
    captionsRaw: input.captions.join("\n\n"),
    noInstagram: !input.instagram,
    noSite: !input.site,
  };
}

function SkipLink({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-sm text-[var(--via-text-muted)] underline-offset-4 hover:text-[var(--via-text-primary)] hover:underline focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
    >
      {children}
    </button>
  );
}
