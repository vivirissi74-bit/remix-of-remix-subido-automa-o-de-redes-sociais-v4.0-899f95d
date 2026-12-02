import { formatCusto, textoEmReal, useCotacao } from "@/lib/custo-em-real";
import { Link, useNavigate } from "@tanstack/react-router";
import { Play, UserRound, UserRoundPlus } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  AvatarBuilderDialog,
  EngineLine,
  HeygenPrepLine,
  TwinStatus,
  TwinUpload,
} from "@/components/avatars/avatar-builder";
import { NewAvatarDialog } from "@/components/avatars/new-avatar-dialog";
import { ConexaoTravas, ConferindoConexoes } from "@/components/conexao-trava";
import { PresenterTile } from "@/components/avatars/presenter-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SelectedCheck } from "@/components/ui/choice-tile";
import { useConexoes, useFocoAoConectar } from "@/hooks/use-conexao";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useGateCredits } from "@/hooks/use-provider-credits";
import { Checkbox } from "@/components/ui/checkbox";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import type { EscritaConfig } from "@/components/prompt/escrever-com-claude";
import { PromptField } from "@/components/prompt/prompt-tools";
import { PlanoResumo } from "@/components/video/roteiro-brief";
import { ModelRail } from "@/components/video/video-hub";
import { ListenButton, VoiceSelect } from "@/components/voices/voice-select";
import {
  AVATAR_BUCKET,
  presenterPortraitPath,
  useAvatars,
  useUpdateAvatar,
  type AvatarRow,
  type AvatarVoice,
} from "@/hooks/use-avatars";
import { useSignedUrl } from "@/hooks/use-storage";
import {
  AGENT_PROMPT_MAX,
  AVATAR_SCRIPT_MAX,
  ENGINE_LABEL,
  titleFrom,
  useCreateStudioJob,
  useHeygenClones,
  useHeygenEngine,
  useHeygenGroupVoice,
  useHeygenLooks,
  useHeygenPhotoAvatar,
  useHeygenStatus,
  useHeygenVoicePreview,
  useHeygenVoices,
  type HeygenEngine,
  type HeygenLook,
  type HeygenRef,
  type StudioJobConfig,
} from "@/hooks/use-heygen-studio";
import { useHubModels } from "@/hooks/use-hub-models";
import { vozForaDaHeygen } from "@/lib/heygen-avatar";
import { useSiteDaMarca } from "@/hooks/use-site-da-marca";
import { bloqueioPorAtivos, useProducoesAtivas } from "@/hooks/use-director-jobs";
import { ProducoesAtivasAviso } from "@/components/video/producoes-ativas-aviso";
import { brandIdOf, useBrandVoices, type BrandVoice } from "@/hooks/use-voices";
import {
  explicitHeygenVoice,
  heygenVoiceIdOf,
  heygenVoiceValue,
  listableClones,
  resolveAvatarVoice,
  voiceForSelection,
  type ManualVoice,
} from "@/lib/heygen-voice";
import { ferramentaDe, LETRAS_POR_SEGUNDO } from "@/lib/receitas-de-video";
import { DURACAO_SUGERIDA_S, duracaoDoTexto } from "@/lib/duracao-do-texto";
import {
  PHOTO_VOICE_DEFAULT,
  photoNarration,
  photoVoicePayload,
  photoVoiceUnusable,
} from "@/lib/photo-voice";
import { BrandText } from "@/components/brand-inline";
import { SPEECH_CHARS_PER_SECOND } from "@/lib/remake-options";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { faltas } from "@/lib/conexao";
import { creditProblem } from "@/lib/generation-gate";
import type { IntegrationId } from "@/lib/integrations";
import { HUB_PROVIDER_LABEL, type HubRoute } from "@/lib/video-hub";
import type { PlanoDeProducao } from "@/hooks/use-roteiro-pedidos";
import { humanizeError } from "@/lib/humanize-error";
import { Spinner } from "@/components/ui/spinner";

// ---------------------------------------------------------------------------
// Estúdios do hub (docs/hub-motor-contratos.md): avatar fala o roteiro (§1),
// foto vira apresentador (§2), Digital Twin (§3) e Video Agent (§4). Cada um
// pede só o que o modelo precisa — quem apresenta e o texto — e termina num
// botão só, com o modelo (padrão · top) e a estimativa logo acima. O campo de
// texto tem "Escrever com o seu Claude": o roteiro, a ideia ou a fala nascem do
// Claude da pessoa, pelo conector, no formato que o modelo exige
// (src/lib/receitas-de-video.ts é a fonte das frases e das regras).
// O reenquadrar (Higgsfield) ainda não tem contrato: "chega no próximo deploy".
// ---------------------------------------------------------------------------

export function HubStudio({
  route,
  initialModelId,
}: {
  route: HubRoute;
  initialModelId: string | null;
}) {
  if (route.action.kind !== "studio") return null;
  switch (route.action.studio) {
    case "avatar":
      return <AvatarScriptStudio route={route} initialModelId={initialModelId} />;
    case "photo_avatar":
      return <PhotoPresenterStudio route={route} initialModelId={initialModelId} />;
    case "twin":
      return <TwinStudio route={route} initialModelId={initialModelId} />;
    case "agent":
      return <VideoAgentStudio route={route} />;
    case "reframe":
      return <ReframeStudio />;
  }
}

// ── peças comuns ────────────────────────────────────────────────────────────

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="space-y-3" aria-labelledby={id}>
      <h2 id={id} className="text-base font-medium text-[var(--via-text-primary)]">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Modelo da rota (padrão · top) com a escolha local. */
function useStudioModel(route: HubRoute, initialModelId: string | null) {
  const { choices, suggested } = useHubModels(route);
  const [modelId, setModelId] = useState<string | null>(initialModelId);
  const picked =
    choices.find((c) => c.choice.id === modelId && c.state === "ready") ?? suggested ?? null;
  return { choices, picked, setModelId };
}

function ScriptField({
  id,
  label,
  value,
  onChange,
  max,
  placeholder,
  seconds = true,
  claude = null,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (next: string) => void;
  max: number;
  placeholder: string;
  /** mostra a duração estimada da fala */
  seconds?: boolean;
  /** o Claude da pessoa escreve este campo (tipo, campo, modelo, limite) */
  claude?: EscritaConfig | null;
}) {
  const est = Math.max(1, Math.round(value.trim().length / SPEECH_CHARS_PER_SECOND));
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>
      <PromptField
        id={id}
        rows={5}
        kind={seconds ? "script" : "video"}
        max={max}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        claude={claude}
      />
      <p className="text-xs text-[var(--via-text-muted)]">
        {value.length.toLocaleString("pt-BR")} / {max.toLocaleString("pt-BR")}
        {seconds && value.trim() ? ` · ≈ ${est} s de fala` : ""}
      </p>
    </div>
  );
}

/** Rodapé: modelo + custo + o único botão. `blocker` explica por que está desligado. */
/** "US$ 0,06/s em 1080p" → 0.06; sem número → null. */
function usdPorSegundo(cost: string | null | undefined): number | null {
  const m = /US\$\s*([\d.,]+)\s*\/\s*s/.exec(cost ?? "");
  if (!m) return null;
  const n = Number(m[1].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function GenerateBar({
  route,
  model,
  blocker,
  pending,
  onGenerate,
  segundos = null,
  narracao = null,
  tempoDe = "de fala",
  conexoes,
}: {
  route: HubRoute;
  model: ReturnType<typeof useStudioModel>;
  /** as conexões que este vídeo exige: faltando, a trava fica no lugar do Gerar */
  conexoes: readonly IntegrationId[];
  blocker: string | null;
  pending: boolean;
  onGenerate: () => void;
  /** segundos de fala do texto atual: base da estimativa */
  segundos?: number | null;
  /** quem narra, quando a narração é cobrada à parte (pista do Replicate) */
  narracao?: { provider: "elevenlabs" | "heygen"; voice: string } | null;
  /** o que os segundos medem: "de fala" (avatar) ou "de vídeo, aproximado" (agente) */
  tempoDe?: string;
}) {
  const multi = model.choices.length > 1;
  const picked = model.picked;
  // critério do tempo (docs/24): o pedido que passa do limite do modelo para aqui,
  // antes de gerar (antes, o motor só recusava depois de gravar a voz)
  const limite = picked?.maxSeconds ?? null;
  const passaDoLimite = Boolean(limite && segundos && segundos > limite);
  useCotacao();
  const porSegundo = usdPorSegundo(picked?.cost);
  const conhecido = Boolean(picked && porSegundo !== null && !/confirmar/.test(picked.cost));
  // saldo da conta do provedor (só admin lê): a mesma regra do portão de geração
  const credits = useGateCredits();
  const semCredito = picked
    ? creditProblem(
        {
          engine: picked.choice.provider,
          id: picked.choice.id,
          label: picked.choice.label,
          detail: "",
          usdPerSecond: conhecido ? porSegundo : null,
          maxSeconds: limite,
          isDefault: false,
        },
        {
          hasPresenter: false,
          durationSeconds: segundos ?? 0,
          scenes: 1,
          isDraft: false,
          connected: {},
          credits,
        },
      )
    : null;
  // conexões do vídeo (regra única): lendo, o lugar do Gerar espera; faltando ou sem
  // conferir, a trava (1 essencial: a janela ali mesmo; 2 ou mais: Ajustes)
  const { estadoDe } = useConexoes();
  const conexao = faltas(conexoes, estadoDe);
  const travado = conexao.semVerificacao || conexao.faltam.length > 0;
  // conectou na janela: o foco volta ao Gerar (nada é gerado sozinho)
  const gerarRef = useRef<HTMLButtonElement>(null);
  useFocoAoConectar(conexoes.includes("heygen") ? "heygen" : null, gerarRef);
  useFocoAoConectar(conexoes.includes("elevenlabs") ? "elevenlabs" : null, gerarRef);
  useFocoAoConectar(conexoes.includes("replicate") ? "replicate" : null, gerarRef);
  const ativos = useProducoesAtivas();
  // o teto de vídeos em produção vem primeiro: é o único que o formulário não resolve
  const travaAtivos = bloqueioPorAtivos(ativos.data);
  const bloqueio =
    travaAtivos ??
    blocker ??
    (passaDoLimite
      ? `O texto dá cerca de ${segundos} s e ${picked?.choice.label ?? "este modelo"} faz até ${limite} s. Encurte o texto ou escolha outro modelo.`
      : semCredito
        ? `${semCredito.charAt(0).toUpperCase()}${semCredito.slice(1)}.`
        : null);
  const valor =
    conhecido && porSegundo && segundos
      ? `até ${formatCusto(porSegundo * segundos)}`
      : conhecido && picked
        ? textoEmReal(picked.cost)
        : "Sem estimativa para este modelo";
  const provedor = picked ? HUB_PROVIDER_LABEL[picked.choice.provider] : null;
  const depende = picked
    ? [
        picked.choice.label,
        // o tempo aparece sempre que existe, com ou sem preço (critério do tempo, docs/24)
        segundos ? `${segundos} s ${tempoDe}` : conhecido ? `por segundo ${tempoDe}` : null,
        !conhecido && provedor ? `cobrado na sua conta ${provedor}` : null,
        picked.time ? `pronto em ${picked.time}` : null,
      ]
        .filter(Boolean)
        .join(" · ")
    : null;
  return (
    <div className="space-y-3 border-t border-[var(--via-border-soft)] pt-4" aria-live="polite">
      {multi ? (
        <ModelRail
          choices={model.choices}
          picked={picked?.choice.id ?? null}
          onPick={model.setModelId}
        />
      ) : null}
      <div
        className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1"
        data-testid="studio-estimativa"
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm text-[var(--via-text-muted)]">Estimativa</p>
          {depende ? <p className="text-xs text-[var(--via-text-muted)]">{depende}</p> : null}
        </div>
        <p className="font-mono text-sm text-[var(--via-text-primary)]">{valor}</p>
      </div>
      {narracao ? (
        <div
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1"
          data-testid="studio-narracao"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <p className="text-sm text-[var(--via-text-muted)]">Narração</p>
            <p className="text-xs text-[var(--via-text-muted)]">
              <BrandText
                text={`${narracao.voice} · ${narracao.provider === "heygen" ? "HeyGen" : "ElevenLabs"}`}
              />
            </p>
          </div>
          <p className="text-sm text-[var(--via-text-muted)]">
            Sem estimativa · cobrado na sua conta{" "}
            {narracao.provider === "heygen" ? "HeyGen" : "ElevenLabs"}
          </p>
        </div>
      ) : null}
      <p className="text-xs text-[var(--via-text-muted)]">{route.via}</p>
      {travaAtivos ? (
        <ProducoesAtivasAviso texto={travaAtivos} />
      ) : bloqueio && !conexao.conferindo && !travado ? (
        <p className="text-sm text-[var(--via-text-muted)]" role="status">
          {bloqueio}
        </p>
      ) : null}
      {conexao.conferindo ? (
        <ConferindoConexoes />
      ) : travado ? (
        <ConexaoTravas
          ids={conexoes}
          acao="gerar este vídeo"
          anunciar={false}
          testId="studio-trava"
        />
      ) : (
        <Button
          ref={gerarRef}
          size="lg"
          onClick={onGenerate}
          disabled={bloqueio !== null || pending}
          data-testid="studio-gerar"
          data-via-event="gerar_video_avatar"
        >
          {pending ? <Spinner /> : <Play aria-hidden="true" />}
          Gerar vídeo
        </Button>
      )}
    </div>
  );
}

function useSubmitStudio() {
  const create = useCreateStudioJob();
  const navigate = useNavigate();
  const submit = (title: string, config: StudioJobConfig) =>
    create.mutate(
      { title, config },
      {
        onSuccess: () => {
          toast.success("Vídeo na fila. Acompanhe o progresso em Vídeos.");
          void navigate({ to: "/videos" });
        },
        onError: (err) => toast.error(humanizeError(err.message)),
      },
    );
  return { submit, pending: create.isPending };
}

/** Motor HeyGen do modelo do catálogo ("heygen/avatar-v" → avatar_v, "heygen/avatar-iii" → avatar_iii). */
function engineOf(modelId: string | undefined): HeygenEngine {
  const id = modelId ?? "";
  if (/avatar[-_]iii$/.test(id)) return "avatar_iii";
  return /avatar[-_]v$/.test(id) ? "avatar_v" : "avatar_iv";
}

/** Motor pedido (do modelo escolhido) e o que a look aceita de fato. */
function engineFor(wanted: string | undefined, supported: HeygenEngine[]): HeygenEngine | null {
  const want = engineOf(wanted);
  if (!supported.length) return null;
  if (supported.includes(want)) return want;
  return supported.includes("avatar_iv") ? "avatar_iv" : supported[0];
}

// ── §1 avatar fala o roteiro ────────────────────────────────────────────────

function AvatarScriptStudio({
  route,
  initialModelId,
}: {
  route: HubRoute;
  initialModelId: string | null;
}) {
  const engine = useHeygenEngine();
  const model = useStudioModel(route, initialModelId);
  const campo = ferramentaDe(route.experience)?.campo ?? null;
  const [ownership, setOwnership] = useState<"public" | "private">("public");
  const looks = useHeygenLooks(ownership, engine.state === "ready");
  const [look, setLook] = useState<HeygenLook | null>(null);
  const [script, setScript] = useState("");
  // o plano de produção do roteiro escrito pelo Claude da pessoa: segue com o vídeo
  const [plano, setPlano] = useState<{ plano: PlanoDeProducao | null; pedidoId: string | null }>({
    plano: null,
    pedidoId: null,
  });
  const [manualVoice, setManualVoice] = useState<ManualVoice | null>(null);
  const brandVoices = useBrandVoices().data ?? [];
  const { submit, pending } = useSubmitStudio();
  const [building, setBuilding] = useState(false);
  // criar avatar na HeyGen é pago e é de admin (o servidor recusa os demais)
  const { isAdmin } = useIsAdmin();
  // um visual de "Meus avatares" pode ser de um apresentador: a voz salva dele vale (§8.7)
  const presenters = useAvatars("active");
  const owner =
    ownership === "private" && look
      ? ((presenters.data ?? []).find((p) => {
          const ref = p.provider_refs?.heygen;
          return (
            ref &&
            ((look.group_id && ref.group_id === look.group_id) ||
              ref.look_id === look.id ||
              (ref.looks ?? []).some((l) => l.id === look.id))
          );
        }) ?? null)
      : null;
  const saved = owner?.voice?.heygen_voice ?? null;
  const savedLabel = useSavedVoiceLabel(saved);
  // a voz acompanha o avatar: look → cadastro → grupo → clone de mesmo nome
  const clones = useHeygenClones(Boolean(look));
  const groupVoice = useHeygenGroupVoice(
    look?.group_id ?? null,
    Boolean(look) && !look?.default_voice_id,
  );
  const avatarVoice = resolveAvatarVoice({
    hasSaved: Boolean(saved),
    lookVoice: look?.default_voice_id,
    refVoice: owner?.provider_refs?.heygen?.default_voice_id,
    groupVoice: groupVoice.data?.default_voice_id,
    groupLoading: groupVoice.isLoading,
    clones: clones.data ?? [],
    clonesLoading: clones.isLoading,
    names: [look?.name, owner?.name].filter((n): n is string => Boolean(n)),
  });
  const voice = voiceForSelection(manualVoice, look?.id ?? null, avatarVoice);
  const rememberVoice = useRememberVoice();
  const keepVoice = useKeepVoice(owner?.id, voice);
  // avatar recém-criado no construtor: escolhido assim que aparece em "Meus avatares"
  const [wantedLook, setWantedLook] = useState<string | null>(null);

  const list = useMemo(
    () =>
      (looks.data?.pages.flatMap((p) => p.looks) ?? []).filter(
        (l) => l.status === null || l.status === "completed",
      ),
    [looks.data],
  );
  useEffect(() => {
    if (!wantedLook) return;
    const found = list.find((l) => l.id === wantedLook);
    if (found) {
      setLook(found);
      setWantedLook(null);
    }
  }, [list, wantedLook]);

  const chosenEngine = look ? engineFor(model.picked?.choice.id, look.supported_api_engines) : null;
  const engineNote =
    look &&
    engineOf(model.picked?.choice.id) === "avatar_v" &&
    chosenEngine &&
    chosenEngine !== "avatar_v"
      ? `${look.name} não aceita Avatar V: vai em ${ENGINE_LABEL[chosenEngine]}.`
      : null;

  const blocker =
    engine.state === "checking"
      ? "Conferindo a HeyGen…"
      : engine.state !== "ready"
        ? "A HeyGen precisa estar pronta para gerar."
        : !look
          ? "Escolha quem apresenta."
          : !voice
            ? avatarVoice.state === "loading"
              ? "Conferindo a voz do avatar…"
              : "Escolha a voz."
            : !script.trim()
              ? "Escreva o roteiro."
              : null;

  const generate = () => {
    if (!look || !voice || blocker) return;
    if (keepVoice.keep) rememberVoice(owner, voice);
    submit(titleFrom(script), {
      mode: "avatar_video",
      avatar_video: {
        provider: "heygen",
        look_id: look.id,
        script: script.trim(),
        ...voicePayload(voice, brandVoices, saved),
        ...(chosenEngine ? { engine: chosenEngine } : {}),
        aspect_ratio:
          plano.plano?.formato === "16:9" || plano.plano?.formato === "1:1"
            ? plano.plano.formato
            : "9:16",
        ...(plano.plano && plano.pedidoId
          ? { plano: plano.plano, roteiro_pedido_id: plano.pedidoId }
          : {}),
      },
    });
  };

  return (
    <div className="space-y-8 pb-8" data-testid="studio-avatar">
      <EngineLine {...engine} />
      {look ? (
        <ChosenRail name={look.name} image={look.preview_image_url}>
          <StudioVoice
            options={[
              ...(saved ? [{ value: "saved", label: "Voz do apresentador" }] : []),
              ...(avatarVoice.state === "found" && heygenVoiceIdOf(avatarVoice.pick)
                ? [{ value: avatarVoice.pick, label: "Voz do avatar" }]
                : []),
              { value: "elevenlabs", label: "Voz da marca" },
            ]}
            value={voice}
            loading={avatarVoice.state === "loading" && !voice}
            onChange={(pick) => setManualVoice({ avatarId: look.id, pick })}
            savedLabel={savedLabel}
            presenter={owner}
            keep={keepVoice}
          />
        </ChosenRail>
      ) : null}
      <Section id="st-quem" title="Quem apresenta">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Avatares">
          <ChoiceChip
            selected={ownership === "public"}
            onClick={() => {
              setOwnership("public");
              setLook(null);
            }}
          >
            Biblioteca
          </ChoiceChip>
          <ChoiceChip
            selected={ownership === "private"}
            onClick={() => {
              setOwnership("private");
              setLook(null);
            }}
          >
            Meus avatares
          </ChoiceChip>
          {isAdmin ? (
            <Button
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => setBuilding(true)}
              data-testid="hub-criar-avatar"
            >
              <UserRoundPlus aria-hidden="true" /> Criar avatar
            </Button>
          ) : null}
        </div>
        {engine.state !== "ready" ? null : looks.isPending ? (
          <TileSkeleton />
        ) : looks.isError ? (
          <p className="text-sm text-[var(--via-coral-dark)]">
            {humanizeError(looks.error.message)}
          </p>
        ) : list.length === 0 ? (
          <p className="text-sm text-[var(--via-text-muted)]">
            {ownership === "private"
              ? "Nenhum avatar seu na HeyGen ainda. Crie um em “Minha foto vira apresentador” ou “Meu clone”."
              : "A biblioteca da HeyGen veio vazia."}
          </p>
        ) : (
          <>
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
              {list.map((item) => (
                <LookTile
                  key={item.id}
                  look={item}
                  selected={look?.id === item.id}
                  onClick={() => {
                    setLook(item);
                  }}
                />
              ))}
            </div>
            {looks.hasNextPage ? (
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2 text-[var(--via-text-muted)]"
                onClick={() => void looks.fetchNextPage()}
                disabled={looks.isFetchingNextPage}
              >
                {looks.isFetchingNextPage ? <Spinner /> : null}
                Ver mais
              </Button>
            ) : null}
          </>
        )}
        {engineNote ? <p className="text-xs text-[var(--via-text-muted)]">{engineNote}</p> : null}
      </Section>

      <Section id="st-roteiro" title={campo?.rotulo ?? "O que ele fala"}>
        <ScriptField
          id="st-script"
          label={campo?.rotulo ?? "O que ele fala"}
          value={script}
          onChange={setScript}
          max={AVATAR_SCRIPT_MAX}
          placeholder={campo?.placeholder ?? "O que o avatar vai falar."}
          seconds
          claude={{
            tipo: "roteiro",
            alvo: "avatar",
            contexto: {
              ferramenta: route.experience,
              modelo: model.picked?.choice.id,
              max: AVATAR_SCRIPT_MAX,
              formato: "9:16",
              ...(look ? { apresentador: look.name } : {}),
            },
            onEntrega: (p) => setPlano({ plano: p.plano, pedidoId: p.id }),
          }}
        />
        {plano.plano ? <PlanoResumo plano={plano.plano} /> : null}
      </Section>

      <GenerateBar
        route={route}
        model={model}
        conexoes={idsHeygen(
          precisaEleven(
            voice,
            brandVoices,
            saved,
            owner?.provider_refs?.heygen?.type === "digital_twin"
              ? (owner.provider_refs.heygen.default_voice_id ?? null)
              : null,
          ),
        )}
        blocker={blocker}
        pending={pending}
        onGenerate={generate}
        segundos={script.trim() ? Math.ceil(script.trim().length / LETRAS_POR_SEGUNDO) : null}
      />
      {isAdmin ? (
        <AvatarBuilderDialog
          open={building}
          onOpenChange={setBuilding}
          onDone={({ lookId }) => {
            setOwnership("private");
            setLook(null);
            setWantedLook(lookId);
          }}
        />
      ) : null}
    </div>
  );
}

/** Crachá de um avatar da HeyGen: mesmo desenho do PresenterTile. */
function LookTile({
  look,
  selected,
  onClick,
}: {
  look: HeygenLook;
  selected: boolean;
  onClick: () => void;
}) {
  const top = look.supported_api_engines.includes("avatar_v");
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      data-testid={`look-${look.id}`}
      className={cn(
        "via-lift group relative aspect-[3/4] cursor-pointer overflow-hidden rounded-[14px] border border-[var(--via-border-soft)] bg-[var(--via-surface)] text-left shadow-[var(--via-shadow-sm)]",
        selected && "via-selected",
      )}
    >
      {look.preview_image_url ? (
        <img
          src={look.preview_image_url}
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
          loading="lazy"
        />
      ) : (
        <span className="absolute inset-0 flex items-center justify-center bg-[var(--via-navy-06)]">
          <UserRound className="size-8 text-[var(--via-text-muted)]" aria-hidden="true" />
        </span>
      )}
      <span className="absolute inset-x-0 bottom-0 bg-[linear-gradient(180deg,transparent,rgba(2,22,42,0.82))] p-2 pt-6">
        <span className="block truncate text-xs font-medium text-white">{look.name}</span>
      </span>
      {selected ? (
        <>
          <span className="absolute inset-0 bg-[var(--via-navy-08)]" aria-hidden="true" />
          <SelectedCheck className="top-1.5 left-1.5" />
        </>
      ) : null}
      {top ? (
        <span className="absolute right-1.5 top-1.5">
          <Badge className="text-xs shadow-[var(--via-shadow-sm)]">Avatar V</Badge>
        </span>
      ) : null}
    </button>
  );
}

function TileSkeleton() {
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
      {Array.from({ length: 5 }).map((_, i) => (
        <Skeleton key={i} className="aspect-[3/4] rounded-[14px]" />
      ))}
    </div>
  );
}

// ── seletor de apresentador da marca (§2 e §3) ─────────────────────────────

function PresenterPicker({
  presenters,
  loading,
  value,
  onChange,
  emptyText,
}: {
  presenters: AvatarRow[];
  loading: boolean;
  value: string | null;
  onChange: (id: string) => void;
  emptyText: string;
}) {
  const [creating, setCreating] = useState(false);
  // cadastrar apresentador é de admin (o servidor recusa os demais)
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const autoPicked = useRef(false);
  useEffect(() => {
    if (autoPicked.current || value || presenters.length === 0) return;
    autoPicked.current = true;
    onChange((presenters.find((p) => p.is_default) ?? presenters[0]).id);
  }, [presenters, value, onChange]);
  return (
    <>
      {isAdmin ? (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" onClick={() => setCreating(true)}>
            <UserRoundPlus aria-hidden="true" /> Novo apresentador
          </Button>
        </div>
      ) : null}
      {loading ? (
        <TileSkeleton />
      ) : presenters.length === 0 ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          {adminLoading || isAdmin
            ? emptyText
            : "Nenhum apresentador disponível ainda. Peça a um administrador para cadastrar um."}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {presenters.map((p) => (
            <PresenterTile
              key={p.id}
              avatar={p}
              selected={value === p.id}
              onClick={() => onChange(p.id)}
              corner={
                p.provider_refs?.heygen?.ready ? (
                  <Badge className="shadow-[var(--via-shadow-sm)]">HeyGen</Badge>
                ) : null
              }
            />
          ))}
        </div>
      )}
      <NewAvatarDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(presenter) => onChange(presenter.id)}
      />
    </>
  );
}

/** O ref HeyGen do apresentador: o lido agora (polling) ou o salvo no cadastro. */
function useHeygenRef(presenter: AvatarRow | null, type: HeygenRef["type"], enabled: boolean) {
  const saved = presenter?.provider_refs?.heygen;
  const own = saved?.type === type ? saved : undefined;
  const status = useHeygenStatus(presenter?.id ?? null, enabled && Boolean(own) && !own?.ready);
  return status.data?.type === type ? status.data : own;
}

/** Visuais do apresentador: a look principal e as extras ("Novo visual"), sem as que falharam. */
function looksOf(ref: HeygenRef | undefined) {
  if (!ref) return [];
  return [
    { id: ref.look_id, preview: ref.preview_image_url ?? null, ready: ref.ready },
    ...(ref.looks ?? [])
      .filter((l) => l.status !== "failed")
      .map((l) => ({ id: l.id, preview: l.preview_image_url, ready: l.status === "completed" })),
  ];
}

/** Look escolhida (a principal por padrão); volta para a principal se a escolhida sumir. */
function useLookChoice(ref: HeygenRef | undefined) {
  const options = looksOf(ref);
  const [lookId, setLookId] = useState<string | null>(null);
  const picked = options.find((o) => o.id === lookId && o.ready)?.id ?? ref?.look_id ?? null;
  return { options, picked, setLookId };
}

/** Miniaturas dos visuais; só aparece quando há mais de um. */
function LookStrip({ choice }: { choice: ReturnType<typeof useLookChoice> }) {
  if (choice.options.length < 2) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Visual">
      <span className="text-xs text-[var(--via-text-muted)]">Visual</span>
      {choice.options.map((o, i) => (
        <button
          key={o.id}
          type="button"
          disabled={!o.ready}
          onClick={() => choice.setLookId(o.id)}
          aria-pressed={choice.picked === o.id}
          aria-label={i === 0 ? "Visual principal" : `Visual ${i + 1}`}
          data-testid={`visual-${o.id}`}
          className={cn(
            "relative h-14 w-11 cursor-pointer overflow-hidden rounded-[8px] border border-[var(--via-border-soft)] bg-[var(--via-navy-06)] disabled:cursor-not-allowed disabled:opacity-50",
            choice.picked === o.id && "via-selected",
          )}
        >
          {o.preview ? (
            <img src={o.preview} alt="" className="h-full w-full object-cover" loading="lazy" />
          ) : (
            <UserRound className="mx-auto size-4 text-[var(--via-text-muted)]" aria-hidden="true" />
          )}
          {!o.ready ? <Spinner className="absolute inset-0 m-auto size-4 text-white" /> : null}
        </button>
      ))}
    </div>
  );
}

type SavedVoice = NonNullable<AvatarVoice["heygen_voice"]>;
/** "saved" · "elevenlabs" · "heygen" · `brand:<id>` (uma voz de Marca → Vozes) */
type VoicePick = string;

/** Voz salva no construtor, em poucas palavras ("Ana · HeyGen"). */
function useSavedVoiceLabel(saved: SavedVoice | null) {
  const wanted = saved?.provider === "heygen" && Boolean(saved.voice_id);
  const voices = useHeygenVoices(wanted);
  const clones = useHeygenClones(wanted);
  if (!saved) return null;
  if (saved.provider === "twin") return "a do clone";
  if (saved.provider === "elevenlabs") return "ElevenLabs";
  const name = [...(voices.data?.voices ?? []), ...(clones.data ?? [])].find(
    (v) => v.voice_id === saved.voice_id,
  )?.name;
  return name ? `${name} · HeyGen` : "HeyGen";
}

/**
 * Escolha da voz do vídeo: as opções do estúdio, as vozes da marca e "Criar
 * voz…". "saved" não manda `voice`: o servidor usa a do apresentador
 * (`voice.heygen_voice`, do construtor).
 */
function StudioVoice({
  options,
  value,
  loading = false,
  onChange,
  savedLabel,
  presenter,
  keep,
}: {
  options: { value: VoicePick; label: string }[];
  /** null: nada marcado (a pessoa escolhe, ou a voz ainda está chegando) */
  value: VoicePick | null;
  loading?: boolean;
  onChange: (next: VoicePick) => void;
  savedLabel: string | null;
  presenter?: AvatarRow | null;
  /** "Usar sempre esta voz" (D13): só aparece quando a voz pode ficar salva no apresentador */
  keep?: { keep: boolean; setKeep: (next: boolean) => void; podeSalvar?: boolean };
}) {
  const { group, chosen } = useCloneGroup(value, options);
  const keepId = heygenVoiceIdOf(value);
  const keepable =
    Boolean(keep && presenter && keepId) && presenter?.voice?.heygen_voice?.voice_id !== keepId;
  if (loading) {
    return (
      <p
        className="flex items-center gap-2 text-sm text-[var(--via-text-muted)]"
        role="status"
        data-testid="studio-voz-carregando"
      >
        <Spinner className="size-4" />
        Buscando a voz do avatar…
      </p>
    );
  }
  return (
    <div className="space-y-1.5">
      <Label htmlFor="st-voz" className="sr-only">
        Voz
      </Label>
      <div className="flex max-w-sm items-start gap-2">
        <VoiceSelect
          id="st-voz"
          value={value}
          onChange={(next) => onChange(next)}
          options={options}
          groups={[group]}
          prefer="heygen"
          presenterName={presenter?.name}
          avatarId={presenter?.id}
          className="min-w-0 flex-1"
        />
        <CloneListen voiceId={heygenVoiceIdOf(value)} url={chosen?.preview_audio_url ?? null} />
      </div>
      {value === "saved" && savedLabel ? (
        <p className="text-xs text-[var(--via-text-muted)]">Voz do apresentador: {savedLabel}.</p>
      ) : null}
      {presenter && vozForaDaHeygen(presenter.voice) ? (
        <p className="text-sm text-[var(--via-text-muted)]" data-testid="studio-voz-fora-heygen">
          A voz do Replicate salva em {presenter.name} não funciona na HeyGen. Este vídeo sai com a
          voz escolhida acima.
        </p>
      ) : null}
      {keepable && keep && presenter && keep.podeSalvar !== false ? (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-[var(--via-text-primary)]">
          <Checkbox
            checked={keep.keep}
            onCheckedChange={(v) => keep.setKeep(v === true)}
            data-testid="studio-voz-sempre"
          />
          Usar sempre esta voz para {presenter.name}
        </label>
      ) : null}
    </div>
  );
}

/**
 * O escolhido e a voz dele, sempre à vista: a faixa acompanha a rolagem, logo
 * abaixo do cabeçalho do app.
 */
function ChosenRail({
  name,
  image,
  children,
}: {
  name: string;
  image: string | null;
  children: ReactNode;
}) {
  return (
    <div
      className="via-bar-glass sticky top-[var(--via-app-header)] z-10 -mx-6 flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-2.5"
      data-testid="studio-escolhido"
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="relative block aspect-[3/4] w-9 shrink-0 overflow-hidden rounded-[var(--via-radius-xs)] bg-[var(--via-navy-06)]">
          {image ? (
            <img src={image} alt="" className="absolute inset-0 size-full object-cover" />
          ) : (
            <UserRound
              className="absolute inset-0 m-auto size-4 text-[var(--via-text-muted)]"
              aria-hidden="true"
            />
          )}
        </span>
        <span className="truncate text-sm font-medium text-[var(--via-text-primary)]">{name}</span>
      </span>
      <div className="min-w-0 flex-1 basis-56">{children}</div>
    </div>
  );
}

function PresenterRail({ presenter, children }: { presenter: AvatarRow; children: ReactNode }) {
  const portrait = useSignedUrl(AVATAR_BUCKET, presenterPortraitPath(presenter));
  return (
    <ChosenRail name={presenter.name} image={portrait.data ?? null}>
      {children}
    </ChosenRail>
  );
}

/** A lista de clones da conta HeyGen para o seletor, sem repetir o que já está nele. */
function useCloneGroup(value: VoicePick | null, options: { value: VoicePick }[]) {
  const clones = useHeygenClones(true).data ?? [];
  const brandVoices = useBrandVoices().data ?? [];
  const taken = new Set([
    ...brandVoices.flatMap((v) => (v.provider_voice_id ? [v.provider_voice_id] : [])),
    ...options.flatMap((o) => heygenVoiceIdOf(o.value) ?? []),
  ]);
  const chosen = clones.find((c) => c.voice_id === heygenVoiceIdOf(value)) ?? null;
  return {
    chosen,
    group: {
      label: "Vozes clonadas na HeyGen",
      options: listableClones(clones, taken).map((c) => ({
        value: heygenVoiceValue(c.voice_id),
        label: c.name,
      })),
    },
  };
}

/** "Ouvir" de uma voz da conta HeyGen: a prévia dela ou uma amostra na hora. */
function CloneListen({ voiceId, url }: { voiceId: string | null; url: string | null }) {
  const preview = useHeygenVoicePreview();
  if (!voiceId) return null;
  return (
    <ListenButton
      key={voiceId}
      url={url}
      load={async () =>
        (await preview.mutateAsync({ voice: { provider: "heygen", voice_id: voiceId } })).url
      }
    />
  );
}

/**
 * "Usar sempre esta voz" (decisão D13): desmarcado por padrão e preso ao par
 * apresentador + voz — trocar qualquer um dos dois desmarca. Sem a marcação,
 * gerar não muda a voz salva do apresentador.
 */
function useKeepVoice(presenterId: string | null | undefined, pick: VoicePick | null) {
  const [keptFor, setKeptFor] = useState<string | null>(null);
  // salvar a voz no apresentador é editar a Marca: só admin vê a caixa
  const { isAdmin } = useIsAdmin();
  const key = presenterId && pick ? `${presenterId}:${pick}` : null;
  return {
    keep: isAdmin && key !== null && keptFor === key,
    setKeep: (next: boolean) => setKeptFor(next ? key : null),
    podeSalvar: isAdmin,
  };
}

/** Voz da conta HeyGen escolhida fica salva no apresentador, só com "Usar sempre esta voz". */
function useRememberVoice() {
  const update = useUpdateAvatar();
  return (presenter: AvatarRow | null, pick: VoicePick) => {
    const voiceId = heygenVoiceIdOf(pick);
    if (!presenter || !voiceId || presenter.voice?.heygen_voice?.voice_id === voiceId) return;
    update.mutate({
      avatar_id: presenter.id,
      heygen_voice: { provider: "heygen", voice_id: voiceId },
    });
  };
}

/** `voice` do job (§1.3); uma voz da marca vai também como `brand_voice_id` (§9.5). */
function voicePayload(pick: VoicePick, voices: readonly BrandVoice[], saved: SavedVoice | null) {
  const heygen = explicitHeygenVoice(pick, saved);
  if (heygen) return { voice: heygen };
  if (pick === "saved") return {};
  const brandId = brandIdOf(pick);
  if (brandId) {
    const v = voices.find((x) => x.id === brandId);
    if (!v) return {};
    return {
      voice: {
        provider: v.provider,
        brand_voice_id: v.id,
        ...(v.provider_voice_id ? { voice_id: v.provider_voice_id } : {}),
      },
    };
  }
  return { voice: { provider: pick as "elevenlabs" | "heygen" } };
}

/**
 * A voz escolhida fala pela ElevenLabs? "Voz da marca" (pick "elevenlabs") vai
 * sempre pela ElevenLabs no servidor (director-advance, stepAvatarStart: a voz
 * padrão de Vozes só entra se for da ElevenLabs; senão, ELEVEN_VOICE_ID ou a
 * regra por gênero, na ElevenLabs). Uma voz de Vozes ou a salva no apresentador
 * vale pelo provedor dela. Voz HeyGen de catálogo e a do clone: não.
 */
function precisaEleven(
  pick: VoicePick | null,
  voices: readonly BrandVoice[],
  saved: SavedVoice | null,
  /** a voz do clone (Digital Twin), quando o cadastro já a tem */
  twinVoice: string | null = null,
): boolean {
  if (!pick) return false;
  if (pick === "elevenlabs") return true;
  if (pick === "saved") {
    // espelha o `valid` de chooseAvatarVoice (supabase/functions/_shared/avatar-video.ts):
    // a voz salva só vale com o id; twin sem a voz do clone e HeyGen sem voice_id
    // caem na ElevenLabs no servidor
    if (!saved) return true;
    if (saved.provider === "elevenlabs") return true;
    if (saved.provider === "twin") return !twinVoice;
    return !saved.voice_id;
  }
  const brandId = brandIdOf(pick);
  if (brandId) return voices.find((v) => v.id === brandId)?.provider === "elevenlabs";
  return false;
}

/** HeyGen, e a ElevenLabs quando a voz escolhida fala por ela. */
function idsHeygen(precisa: boolean): IntegrationId[] {
  return precisa ? ["heygen", "elevenlabs"] : ["heygen"];
}

// ── §2 minha foto vira apresentador ─────────────────────────────────────────

function PhotoPresenterStudio({
  route,
  initialModelId,
}: {
  route: HubRoute;
  initialModelId: string | null;
}) {
  const engine = useHeygenEngine();
  const model = useStudioModel(route, initialModelId);
  const presenters = useAvatars("active");
  // a HeyGen e o Replicate animam uma foto de verdade (o retrato ou a 1ª do pack)
  const faces = useMemo(
    () =>
      (presenters.data ?? []).filter(
        (p) => Boolean(p.reference_image_path) || (p.identity_pack_paths?.length ?? 0) > 0,
      ),
    [presenters.data],
  );
  const [presenterId, setPresenterId] = useState<string | null>(null);
  const presenter = faces.find((p) => p.id === presenterId) ?? null;
  const [script, setScript] = useState("");
  const [plano, setPlano] = useState<PlanoDeProducao | null>(null);
  const campo = ferramentaDe(route.experience)?.campo ?? null;
  const viaHeygen = (model.picked?.choice.provider ?? "heygen") === "heygen";
  const ref = useHeygenRef(presenter, "photo", viaHeygen && engine.state === "ready");
  const looks = useLookChoice(ref);
  const saved = presenter?.voice?.heygen_voice ?? null;
  const savedPhoto = saved && saved.provider !== "twin" ? saved : null;
  const savedLabel = useSavedVoiceLabel(savedPhoto);
  const [manualVoice, setManualVoice] = useState<ManualVoice | null>(null);
  const brandVoices = useBrandVoices().data ?? [];
  const clones = useHeygenClones(viaHeygen && Boolean(presenter));
  const avatarVoice = resolveAvatarVoice({
    hasSaved: Boolean(savedPhoto),
    refVoice: ref?.default_voice_id,
    clones: clones.data ?? [],
    clonesLoading: clones.isLoading,
    names: presenter ? [presenter.name] : [],
  });
  const voice = voiceForSelection(manualVoice, presenter?.id ?? null, avatarVoice);
  const rememberVoice = useRememberVoice();
  const keepVoice = useKeepVoice(presenter?.id, voice);
  // pista do Replicate: o áudio sai antes (voz da marca na ElevenLabs ou uma voz salva)
  const [replicateVoice, setReplicateVoice] = useState<string>(PHOTO_VOICE_DEFAULT);
  const narration = viaHeygen ? null : photoNarration(replicateVoice, brandVoices);
  // pista HeyGen: a HeyGen (e a ElevenLabs se a voz fala por ela); pista Replicate: o
  // Replicate e quem narra (o provedor da voz escolhida, conhecido com certeza)
  const conexoes: IntegrationId[] = narration
    ? ["replicate", narration.provider]
    : idsHeygen(precisaEleven(voice, brandVoices, savedPhoto));
  const prepare = useHeygenPhotoAvatar();
  const { submit, pending } = useSubmitStudio();
  // preparar a foto na HeyGen e conectar provedor são de admin
  const { isAdmin } = useIsAdmin();

  // o motor antigo não conhece o modo: nada vai para a fila antes do deploy
  const deployed = engine.state !== "not_deployed" && engine.state !== "checking";
  const blocker = !deployed
    ? engine.state === "checking"
      ? "Conferindo as conexões…"
      : "Este caminho ainda não está disponível aqui. Escolha outro em “Mudar o que quero fazer”."
    : !model.picked
      ? "Nenhum modelo disponível para esta experiência."
      : viaHeygen && engine.state !== "ready"
        ? "A HeyGen precisa estar pronta para gerar."
        : !presenter
          ? "Escolha o apresentador."
          : viaHeygen && !ref?.ready
            ? isAdmin
              ? "Prepare a foto na HeyGen antes de gerar."
              : "Peça a um administrador para preparar a foto deste apresentador na HeyGen."
            : viaHeygen && !voice
              ? avatarVoice.state === "loading"
                ? "Conferindo a voz do apresentador…"
                : "Escolha a voz."
              : !script.trim()
                ? "Escreva o roteiro."
                : null;

  const generate = () => {
    if (!presenter || !model.picked || blocker) return;
    if (viaHeygen && keepVoice.keep) rememberVoice(presenter, voice ?? "");
    submit(titleFrom(script), {
      mode: "avatar_video",
      avatar_video: viaHeygen
        ? {
            provider: "heygen",
            presenter_id: presenter.id,
            ...(looks.picked ? { look_id: looks.picked } : {}),
            script: script.trim(),
            ...voicePayload(voice ?? "", brandVoices, savedPhoto),
            aspect_ratio: "9:16",
          }
        : {
            provider: "replicate",
            presenter_id: presenter.id,
            model_id: model.picked.choice.id,
            script: script.trim(),
            voice: photoVoicePayload(replicateVoice, brandVoices),
          },
    });
  };

  return (
    <div className="space-y-8 pb-8" data-testid="studio-foto">
      {viaHeygen ? <EngineLine {...engine} /> : null}
      {presenter ? (
        <PresenterRail presenter={presenter}>
          {viaHeygen ? (
            <StudioVoice
              options={[
                ...(savedPhoto ? [{ value: "saved", label: "Voz do apresentador" }] : []),
                ...(avatarVoice.state === "found" && heygenVoiceIdOf(avatarVoice.pick)
                  ? [{ value: avatarVoice.pick, label: "Voz do apresentador" }]
                  : []),
                { value: "elevenlabs", label: "Voz da marca" },
              ]}
              value={voice}
              loading={avatarVoice.state === "loading" && !voice}
              onChange={(pick) => setManualVoice({ avatarId: presenter.id, pick })}
              savedLabel={savedLabel}
              presenter={presenter}
              keep={keepVoice}
            />
          ) : (
            <div className="flex max-w-sm items-start gap-2">
              <Label htmlFor="st-voz-replicate" className="sr-only">
                Voz
              </Label>
              <VoiceSelect
                id="st-voz-replicate"
                value={replicateVoice}
                onChange={(next) => setReplicateVoice(next)}
                options={[{ value: PHOTO_VOICE_DEFAULT, label: "Voz da marca" }]}
                unusable={photoVoiceUnusable}
                presenterName={presenter.name}
                avatarId={presenter.id}
                className="min-w-0 flex-1"
              />
            </div>
          )}
        </PresenterRail>
      ) : null}
      <Section id="st-foto" title="Apresentador">
        <PresenterPicker
          presenters={faces}
          loading={presenters.isLoading}
          value={presenterId}
          onChange={(id) => {
            setPresenterId(id);
            looks.setLookId(null);
          }}
          emptyText="Nenhum apresentador com foto ainda. Crie um com “Novo apresentador”."
        />
        {viaHeygen && presenter && engine.state === "ready" ? (
          <HeygenPrepLine
            presenter={presenter}
            heygen={ref}
            pending={prepare.isPending}
            canPrepare={isAdmin}
            onPrepare={() =>
              prepare.mutate(
                { avatar_id: presenter.id },
                { onError: (err) => toast.error(err.message) },
              )
            }
          />
        ) : null}
        {viaHeygen && ref?.ready ? <LookStrip choice={looks} /> : null}
      </Section>
      <Section id="st-roteiro" title={campo?.rotulo ?? "O que ele fala"}>
        <ScriptField
          id="st-script"
          label={campo?.rotulo ?? "O que ele fala"}
          value={script}
          onChange={setScript}
          max={AVATAR_SCRIPT_MAX}
          placeholder={campo?.placeholder ?? "O que o apresentador vai falar."}
          claude={{
            tipo: "roteiro",
            alvo: "foto",
            contexto: {
              ferramenta: route.experience,
              modelo: model.picked?.choice.id,
              max: AVATAR_SCRIPT_MAX,
              formato: "9:16",
              ...(presenter ? { apresentador: presenter.name } : {}),
              ...(narration
                ? {
                    voz: `${narration.voice} (${narration.provider === "heygen" ? "HeyGen" : "ElevenLabs"})`,
                  }
                : {}),
            },
            onEntrega: (p) => setPlano(p.plano),
          }}
        />
        {plano ? <PlanoResumo plano={plano} /> : null}
      </Section>
      <GenerateBar
        route={route}
        model={model}
        blocker={blocker}
        pending={pending}
        onGenerate={generate}
        segundos={script.trim() ? Math.ceil(script.trim().length / LETRAS_POR_SEGUNDO) : null}
        narracao={narration}
        conexoes={conexoes}
      />
    </div>
  );
}

// ── §3 meu clone (Digital Twin) ─────────────────────────────────────────────

function TwinStudio({ route, initialModelId }: { route: HubRoute; initialModelId: string | null }) {
  const engine = useHeygenEngine();
  const model = useStudioModel(route, initialModelId);
  // Meu clone: acompanha o clone enquanto a autorização não chega (o link fica aqui)
  const presenters = useAvatars("active", { incluirSemAutorizacao: true });
  const list = presenters.data ?? [];
  const [presenterId, setPresenterId] = useState<string | null>(null);
  const presenter = list.find((p) => p.id === presenterId) ?? null;
  const ref = useHeygenRef(presenter, "digital_twin", engine.state === "ready");
  const [replacing, setReplacing] = useState(false);
  const [script, setScript] = useState("");
  const [plano, setPlano] = useState<PlanoDeProducao | null>(null);
  const campo = ferramentaDe(route.experience)?.campo ?? null;
  const looks = useLookChoice(ref);
  const saved = presenter?.voice?.heygen_voice ?? null;
  // "a do clone" salva é a mesma do chip "A minha voz": sem chip a mais
  const savedOther = saved && saved.provider !== "twin" ? saved : null;
  const savedLabel = useSavedVoiceLabel(savedOther);
  const [manualVoice, setManualVoice] = useState<ManualVoice | null>(null);
  const brandVoices = useBrandVoices().data ?? [];
  // sem outra voz salva, vale a voz do próprio clone, com o id quando o cadastro já o tem
  const twinPick = ref?.default_voice_id ? heygenVoiceValue(ref.default_voice_id) : "heygen";
  const voice =
    voiceForSelection(manualVoice, presenter?.id ?? null, {
      state: "found",
      pick: savedOther ? "saved" : twinPick,
    }) ?? twinPick;
  const rememberVoice = useRememberVoice();
  const keepVoice = useKeepVoice(presenter?.id, voice);
  const { submit, pending } = useSubmitStudio();

  // criar o clone é pago e mexe no apresentador: só admin (o servidor também recusa)
  const { isAdmin } = useIsAdmin();
  const showUpload = isAdmin && engine.state === "ready" && presenter && (!ref || replacing);
  const blocker =
    engine.state === "checking"
      ? "Conferindo a HeyGen…"
      : engine.state !== "ready"
        ? "A HeyGen precisa estar pronta para gerar."
        : !presenter
          ? "Escolha de quem é o clone."
          : !ref?.ready
            ? isAdmin || ref
              ? "O clone precisa estar pronto e autorizado."
              : "Este apresentador ainda não tem clone. Peça a um administrador para criar."
            : !script.trim()
              ? "Escreva o roteiro."
              : null;

  const generate = () => {
    if (!presenter || blocker) return;
    if (keepVoice.keep) rememberVoice(presenter, voice);
    submit(titleFrom(script), {
      mode: "avatar_video",
      avatar_video: {
        provider: "heygen",
        presenter_id: presenter.id,
        ...(looks.picked ? { look_id: looks.picked } : {}),
        script: script.trim(),
        ...voicePayload(voice, brandVoices, savedOther),
        // preferência: o servidor confere em supported_api_engines (§1.5)
        engine: engineOf(model.picked?.choice.id),
        aspect_ratio: "9:16",
      },
    });
  };

  return (
    <div className="space-y-8 pb-8" data-testid="studio-clone">
      <EngineLine {...engine} />
      {presenter ? (
        <PresenterRail presenter={presenter}>
          {ref?.ready ? (
            <StudioVoice
              options={[
                ...(savedOther ? [{ value: "saved", label: "Voz do apresentador" }] : []),
                { value: twinPick, label: "A minha voz (clonada)" },
                { value: "elevenlabs", label: "Voz da marca" },
              ]}
              value={voice}
              onChange={(pick) => setManualVoice({ avatarId: presenter.id, pick })}
              savedLabel={savedLabel}
              presenter={presenter}
              keep={keepVoice}
            />
          ) : null}
        </PresenterRail>
      ) : null}
      <Section id="st-quem" title="De quem é o clone">
        <PresenterPicker
          presenters={list}
          loading={presenters.isLoading}
          value={presenterId}
          onChange={(id) => {
            setPresenterId(id);
            setReplacing(false);
            looks.setLookId(null);
          }}
          emptyText="Nenhum apresentador ainda. Crie um com “Novo apresentador”."
        />
      </Section>
      {showUpload ? (
        <Section id="st-video" title="Seu vídeo">
          <TwinUpload target={{ avatar_id: presenter.id }} onCreated={() => setReplacing(false)} />
        </Section>
      ) : null}
      {presenter && ref && !replacing && engine.state === "ready" ? (
        <Section id="st-status" title="Clone">
          <TwinStatus avatarId={presenter.id} heygen={ref} onReplace={() => setReplacing(true)} />
          {ref.ready ? <LookStrip choice={looks} /> : null}
        </Section>
      ) : null}
      {ref?.ready ? (
        <Section id="st-roteiro" title={campo?.rotulo ?? "O que o clone fala"}>
          <ScriptField
            id="st-script"
            label={campo?.rotulo ?? "O que o clone fala"}
            value={script}
            onChange={setScript}
            max={AVATAR_SCRIPT_MAX}
            placeholder={campo?.placeholder ?? "O que o seu clone vai falar."}
            claude={{
              tipo: "roteiro",
              alvo: "clone",
              contexto: {
                ferramenta: route.experience,
                modelo: model.picked?.choice.id,
                max: AVATAR_SCRIPT_MAX,
                formato: "9:16",
                ...(presenter ? { apresentador: presenter.name } : {}),
              },
              onEntrega: (p) => setPlano(p.plano),
            }}
          />
          {plano ? <PlanoResumo plano={plano} /> : null}
        </Section>
      ) : null}
      <GenerateBar
        route={route}
        model={model}
        conexoes={idsHeygen(precisaEleven(voice, brandVoices, savedOther))}
        blocker={blocker}
        pending={pending}
        onGenerate={generate}
        segundos={script.trim() ? Math.ceil(script.trim().length / LETRAS_POR_SEGUNDO) : null}
      />
    </div>
  );
}

// ── §4 só a ideia, vídeo pronto (Video Agent) ───────────────────────────────

/** Faixa do "Só a ideia" (a mesma do servidor: AGENT_DURACAO_* em _shared/avatar-video.ts). */
const AGENT_DURACAO_MIN = 5;
const AGENT_DURACAO_MAX = 180;

function VideoAgentStudio({ route }: { route: HubRoute }) {
  const engine = useHeygenEngine();
  const model = useStudioModel(route, null);
  const campo = ferramentaDe(route.experience)?.campo ?? null;
  const [idea, setIdea] = useState("");
  // o Video Agent só aceita voz HeyGen de catálogo (§9.5). Clones (da conta
  // HeyGen ou de Vozes) ficam de fora: a HeyGen só garante o clone instantâneo
  // no TTS próprio (/v3/models/audio/tts), não no Video Agent
  const [voice, setVoice] = useState<VoicePick>("auto");
  const brandVoiceId = brandIdOf(voice);
  const { submit, pending } = useSubmitStudio();
  // a API do Video Agent não tem campo de duração: o tempo vem do texto da pessoa
  // ("um Reel de 45 s…") ou da sugestão, e vai escrito no começo do pedido
  // (critério de aceite: a pessoa escolhe o tempo; docs/24). Aproximado.
  const duracaoEscrita = duracaoDoTexto(idea);
  const duracao = duracaoEscrita ?? DURACAO_SUGERIDA_S;
  const duracaoValida =
    Number.isFinite(duracao) && duracao >= AGENT_DURACAO_MIN && duracao <= AGENT_DURACAO_MAX;
  const blocker =
    engine.state === "checking"
      ? "Conferindo a HeyGen…"
      : engine.state !== "ready"
        ? "A HeyGen precisa estar pronta para gerar."
        : !idea.trim()
          ? "Descreva o vídeo."
          : !duracaoValida
            ? `Escreva um tempo de ${AGENT_DURACAO_MIN} a ${AGENT_DURACAO_MAX} segundos na ideia.`
            : null;
  const generate = () => {
    if (blocker) return;
    submit(titleFrom(idea), {
      mode: "video_agent",
      video_agent: {
        prompt: idea.trim(),
        duracao_s: duracao,
        orientation: "portrait",
        brand_kit: true,
        ...(brandVoiceId ? { brand_voice_id: brandVoiceId } : {}),
      },
    });
  };
  return (
    <div className="space-y-8 pb-8" data-testid="studio-agente">
      <EngineLine {...engine} />
      <Section id="st-ideia" title={campo?.rotulo ?? "A ideia"}>
        <ScriptField
          id="st-idea"
          label={campo?.rotulo ?? "A ideia do vídeo"}
          value={idea}
          onChange={setIdea}
          max={AGENT_PROMPT_MAX}
          seconds={false}
          // o tempo entra como exemplo no próprio campo: quem escreve "45 s" muda o tempo
          placeholder={`Descreva o vídeo: o assunto, o que aparece, para quem é, o tom e quantos segundos. Ex.: um vídeo de ${DURACAO_SUGERIDA_S} s mostrando como o banho é feito sem pressa, tom acolhedor.`}
          claude={{
            tipo: "ideia",
            alvo: "agente",
            contexto: {
              ferramenta: route.experience,
              modelo: model.picked?.choice.id,
              max: AGENT_PROMPT_MAX,
              formato: "9:16",
            },
          }}
        />
        <SiteDaMarcaLinha />
      </Section>
      <Section id="st-agent-voz-sec" title="Voz">
        <div className="space-y-1.5">
          <Label htmlFor="st-agent-voz" className="sr-only">
            Voz
          </Label>
          <div className="flex max-w-sm items-start gap-2">
            <VoiceSelect
              id="st-agent-voz"
              value={voice}
              onChange={(next) => setVoice(next)}
              options={[{ value: "auto", label: "Voz escolhida pelo Video Agent" }]}
              prefer="heygen"
              unusable={(v) =>
                v.provider !== "heygen" || v.source === "clone" ? "não vale no Video Agent" : null
              }
              className="min-w-0 flex-1"
            />
          </div>
          <p className="text-xs text-[var(--via-text-muted)]">
            Clones de voz não valem no Video Agent.
          </p>
        </div>
      </Section>
      <GenerateBar
        route={route}
        model={model}
        conexoes={["heygen"]}
        blocker={blocker}
        pending={pending}
        onGenerate={generate}
        segundos={duracaoValida ? duracao : null}
        tempoDe={duracaoEscrita != null ? "de vídeo, aproximado" : "(sugestão), aproximado"}
      />
    </div>
  );
}

// ── reenquadrar e melhorar (Higgsfield): sem contrato ainda ────────────────

function ReframeStudio() {
  return (
    <section
      className="space-y-3 border-y border-[var(--via-border-soft)] py-4"
      data-testid="studio-reenquadrar"
    >
      <p className="text-sm font-medium text-[var(--via-text-primary)]">Em preparação.</p>
      <p className="text-xs text-[var(--via-text-muted)]">
        Você vai subir o vídeo, escolher o formato final (9:16 já marcado) e ligar “Mais nitidez”.
        Por enquanto, escolha outro caminho em “Mudar o que quero fazer”.
      </p>
      <Button size="lg" disabled>
        <Play aria-hidden="true" />
        Gerar vídeo
      </Button>
    </section>
  );
}

/**
 * Agente: com site cadastrado (instância antiga), cores e logo vêm dele. App neutro
 * (F4): a tela da identidade visual saiu, então o próximo passo do logo é a edição.
 */
function SiteDaMarcaLinha() {
  const marca = useSiteDaMarca();
  if (marca.carregando || marca.erro || marca.site) {
    return (
      <p className="text-xs text-[var(--via-text-muted)]">Cores e logo vêm do site cadastrado.</p>
    );
  }
  return (
    <p className="text-xs text-[var(--via-text-muted)]">
      Para pôr o seu logo, com o vídeo pronto use “Logo no fim” em “O que mudar neste vídeo”.
    </p>
  );
}
