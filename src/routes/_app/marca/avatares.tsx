import { createFileRoute } from "@tanstack/react-router";
import { PenLine, RotateCcw, Star, UserRound, UserRoundPlus } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/lib/toast";

import { AvatarBuilderDialog, HeygenAvatarSection } from "@/components/avatars/avatar-builder";
import { NewAvatarDialog } from "@/components/avatars/new-avatar-dialog";
import { ConexaoTrava } from "@/components/conexao-trava";
import { PortraitCostLine } from "@/components/avatars/portrait-cost";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { PresenterTile } from "@/components/avatars/presenter-tile";
import { ElevenVoiceField, VoicePicker } from "@/components/avatars/voice-picker";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  AVATAR_BUCKET,
  avataresOpcoes,
  isAvatarGenerating,
  useArchiveAvatar,
  useAutorizacoesDosApresentadores,
  useAutorizarApresentador,
  useAvatarPredictions,
  useAvatars,
  useGenerateIdentity,
  useLegacyIdentitiesPending,
  useMigrateIdentities,
  useSetDefaultAvatar,
  useUnarchiveAvatar,
  useUpdateAvatar,
  type AvatarRow,
} from "@/hooks/use-avatars";
import { useConexao, useFocoAoConectar } from "@/hooks/use-conexao";
import { useHeygenStatus } from "@/hooks/use-heygen-studio";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useSignedUrl } from "@/hooks/use-storage";
import { useElevenVoiceCheck } from "@/hooks/use-video-remake";
import { brandIdOf, brandValue, findBrandVoice, useBrandVoices } from "@/hooks/use-voices";
import { VoiceSelect } from "@/components/voices/voice-select";
import { apresentadorAutorizado, situacaoDoClone } from "@/lib/heygen-avatar";
import { humanizeError } from "@/lib/humanize-error";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/spinner";

export const Route = createFileRoute("/_app/marca/avatares")({
  component: PresentersPage,
});

// ---------------------------------------------------------------------------
// Apresentadores — cadastro único de quem aparece e fala nos vídeos (Reels e
// Diretor). A pessoa é cadastrada uma vez; cada motor é preparado sozinho na
// primeira geração. A página é um elenco de crachás: clicar abre o editor.
// ---------------------------------------------------------------------------

function PresentersPage() {
  const { isAdmin } = useIsAdmin();
  const avatarsQuery = useAvatars("active");
  // arquivado sem autorização também pode voltar
  const archivedQuery = useAvatars("archived", { incluirSemAutorizacao: true });
  // clones escondidos (sem autorização): relidos uma vez na HeyGen ao abrir; autorizados lá,
  // a lista é relida e eles entram
  const todosAtivos = useAvatars("active", { incluirSemAutorizacao: true });
  const escondidos = (todosAtivos.data ?? []).filter((a) => !apresentadorAutorizado(a));
  const [creating, setCreating] = useState(false);
  const [building, setBuilding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  useLegacyMigration(isAdmin);

  const avatars = avatarsQuery.data ?? [];
  // em todos os ativos: o editor não fecha quando o apresentador ganha um clone ainda sem autorização
  const editing = (todosAtivos.data ?? []).find((avatar) => avatar.id === editingId) ?? null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Apresentadores"
        description="Quem aparece e fala nos seus vídeos. Cadastre uma vez e escolha na hora de gerar."
      >
        {isAdmin ? (
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => setCreating(true)}>
              <PenLine aria-hidden="true" />
              Novo apresentador
            </Button>
            <Button onClick={() => setBuilding(true)} data-testid="criar-avatar-abrir">
              <UserRoundPlus aria-hidden="true" />
              Criar avatar
            </Button>
          </div>
        ) : null}
      </PageHeader>

      {avatarsQuery.isLoading ? (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4"
          aria-busy="true"
          aria-label="Carregando apresentadores"
        >
          {Array.from({ length: 4 }).map((_, index) => (
            <Skeleton key={index} className="aspect-[3/4] rounded-[14px]" />
          ))}
        </div>
      ) : avatarsQuery.isError ? (
        // erro de leitura não é lista vazia: sem isto a tela dizia "nenhum apresentador"
        <EmptyState
          icon={UserRound}
          title="Não deu para carregar os apresentadores"
          description={humanizeError(avatarsQuery.error.message)}
        >
          <Button
            variant="outline"
            disabled={avatarsQuery.isFetching}
            aria-busy={avatarsQuery.isFetching}
            onClick={() => void avatarsQuery.refetch()}
          >
            {avatarsQuery.isFetching ? <Spinner /> : <RotateCcw aria-hidden="true" />}
            {avatarsQuery.isFetching ? "Carregando…" : "Tentar de novo"}
          </Button>
        </EmptyState>
      ) : avatars.length === 0 && escondidos.length > 0 ? (
        // só clones esperando a autorização: dizer quantos e o caminho, não "nenhum apresentador"
        <EmptyState
          icon={UserRound}
          title="Nenhum apresentador autorizado ainda"
          description={`${clonesEsperando(escondidos.length)} a autorização na HeyGen. O clone só aparece aqui e na hora de gerar depois de autorizado.`}
        >
          {isAdmin ? null : (
            <p className="text-sm text-muted-foreground">
              Peça a um administrador para pegar o link da autorização.
            </p>
          )}
        </EmptyState>
      ) : avatars.length === 0 ? (
        <EmptyState
          icon={UserRound}
          title="Nenhum apresentador ainda"
          description="Sem apresentador, os vídeos saem só com imagens de apoio, sem ninguém falando."
        >
          {isAdmin ? (
            <Button variant="outline" onClick={() => setBuilding(true)}>
              <UserRoundPlus aria-hidden="true" />
              Criar o primeiro avatar
            </Button>
          ) : (
            <p className="text-sm text-muted-foreground">
              Peça a um administrador para cadastrar um apresentador.
            </p>
          )}
        </EmptyState>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {avatars.map((avatar) => (
            <PresenterRosterItem
              key={avatar.id}
              avatar={avatar}
              onOpen={isAdmin ? () => setEditingId(avatar.id) : undefined}
            />
          ))}
        </ul>
      )}

      {isAdmin && escondidos.length > 0 ? <ClonesEsperando clones={escondidos} /> : null}

      {(archivedQuery.data ?? []).length > 0 ? (
        <section className="space-y-2">
          <h2 className="text-sm font-medium text-muted-foreground">Arquivados</h2>
          <div className="flex flex-wrap gap-2">
            {(archivedQuery.data ?? []).map((avatar) =>
              isAdmin ? (
                <ArchivedPresenter key={avatar.id} avatar={avatar} />
              ) : (
                <Badge
                  key={avatar.id}
                  variant="outline"
                  className="font-normal text-muted-foreground"
                >
                  {avatar.name}
                </Badge>
              ),
            )}
          </div>
          {isAdmin ? null : (
            <p className="text-[13px] text-muted-foreground">
              Peça a um administrador para restaurar um apresentador arquivado.
            </p>
          )}
        </section>
      ) : null}

      {escondidos.map((avatar) => (
        <ConferirAutorizacao key={avatar.id} avatarId={avatar.id} />
      ))}
      <NewAvatarDialog open={creating} onOpenChange={setCreating} />
      <AvatarBuilderDialog open={building} onOpenChange={setBuilding} />
      {editing ? (
        <EditPresenterDialog
          key={editing.id}
          avatar={editing}
          open
          onOpenChange={(open) => !open && setEditingId(null)}
        />
      ) : null}
    </div>
  );
}

/**
 * Traz, uma vez por visita, os avatares do cadastro antigo (menu Avatares →
 * Higgsfield) para cá. Silencioso quando não há nada; avisa só o resultado.
 */
function useLegacyMigration(isAdmin: boolean) {
  const pending = useLegacyIdentitiesPending(isAdmin);
  const migrate = useMigrateIdentities();
  const ran = useRef(false);
  const { mutate } = migrate;

  useEffect(() => {
    if (ran.current || !isAdmin || !pending.data) return;
    ran.current = true;
    mutate(undefined, {
      onSuccess: (result) => {
        if (result.migrated > 0) {
          toast.success(
            result.migrated === 1
              ? "Seu avatar agora está em Apresentadores"
              : `Seus ${result.migrated} avatares agora estão em Apresentadores`,
          );
        }
        const missingPhotos = new Set((result.warnings ?? []).map((w) => w.name));
        if (missingPhotos.size > 0) {
          toast.info(`Faltaram fotos antigas de ${[...missingPhotos].join(", ")}`, {
            description: "Abra o apresentador e confira o rosto.",
          });
        }
        if (result.pending > 0) {
          toast.error("Alguns avatares antigos não vieram", {
            description: "Recarregue a página para tentar de novo.",
          });
        }
      },
      onError: (error) =>
        toast.error("Os avatares antigos não vieram", {
          description: humanizeError(error.message),
        }),
    });
  }, [isAdmin, pending.data, mutate]);
}

function clonesEsperando(n: number) {
  return n === 1 ? "1 clone espera" : `${n} clones esperam`;
}

/**
 * Clones que ainda não aparecem por falta da autorização (decisão do Samuel, 23/11: as listas
 * mostram só o autorizado). Não são crachás: é o caminho de volta do admin para pegar o link
 * (o construtor abre direto no passo do link) ou arquivar o que não vai usar.
 */
function ClonesEsperando({ clones }: { clones: AvatarRow[] }) {
  const [abrindo, setAbrindo] = useState<AvatarRow | null>(null);
  return (
    <section
      className="space-y-2"
      aria-labelledby="clones-esperando"
      data-testid="clones-esperando"
    >
      <h2 id="clones-esperando" className="text-sm font-medium text-muted-foreground">
        {clonesEsperando(clones.length)} a autorização
      </h2>
      <p className="text-[13px] text-[var(--via-text-muted)]">
        Quem aparece no vídeo abre o link e grava a autorização na HeyGen. Depois disso o clone
        entra na lista. O que não for usar, arquive.
      </p>
      <ul className="divide-y divide-[var(--via-border-soft)] rounded-[12px] border border-[var(--via-border-soft)]">
        {clones.map((clone) => (
          <CloneEsperando key={clone.id} clone={clone} onAbrir={() => setAbrindo(clone)} />
        ))}
      </ul>
      <AvatarBuilderDialog
        open={abrindo !== null}
        onOpenChange={(open) => !open && setAbrindo(null)}
        presenter={abrindo}
      />
    </section>
  );
}

function CloneEsperando({ clone, onAbrir }: { clone: AvatarRow; onAbrir: () => void }) {
  const archive = useArchiveAvatar();
  const unarchive = useUnarchiveAvatar();
  const criado = new Date(clone.created_at).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{clone.name}</p>
        <p className="text-[13px] text-[var(--via-text-muted)]">Criado em {criado}</p>
      </div>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" onClick={onAbrir}>
          Pegar o link
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={archive.isPending}
          aria-busy={archive.isPending}
          onClick={() =>
            archive.mutate(clone.id, {
              onSuccess: () =>
                toast.success("Clone arquivado", {
                  description: "Fica em Arquivados.",
                  action: {
                    label: "Desfazer",
                    onClick: () =>
                      unarchive.mutate(clone.id, {
                        onError: (error) =>
                          toast.error("Não foi possível desfazer", {
                            description: humanizeError(error.message),
                          }),
                      }),
                  },
                }),
              onError: (error) =>
                toast.error("Não foi possível arquivar", {
                  description: humanizeError(error.message),
                }),
            })
          }
        >
          {archive.isPending ? <Spinner /> : null}
          {archive.isPending ? "Arquivando…" : "Arquivar"}
        </Button>
      </div>
    </li>
  );
}

/** Relê na HeyGen (só leitura) um clone escondido por falta de autorização; não desenha nada. */
function ConferirAutorizacao({ avatarId }: { avatarId: string }) {
  const status = useHeygenStatus(avatarId, true, false);
  const queryClient = useQueryClient();
  const autorizado = status.data?.ready || status.data?.consent_status === "accepted";
  // autorizado na HeyGen: a lista relê e ele entra (o servidor já gravou o estado novo)
  useEffect(() => {
    if (autorizado) void queryClient.invalidateQueries({ queryKey: avataresOpcoes().queryKey });
  }, [autorizado, queryClient]);
  return null;
}

/** Arquivado, com a volta: "Restaurar" traz o apresentador para a lista de novo. */
function ArchivedPresenter({ avatar }: { avatar: AvatarRow }) {
  const unarchive = useUnarchiveAvatar();
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full border border-[var(--via-border)] py-0.5 pl-3 pr-1 text-sm text-muted-foreground"
      data-testid="apresentador-arquivado"
    >
      {avatar.name}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-2 text-xs"
        disabled={unarchive.isPending}
        aria-busy={unarchive.isPending}
        onClick={() =>
          unarchive.mutate(avatar.id, {
            onSuccess: () =>
              toast.success(`${avatar.name} restaurado`, {
                description: apresentadorAutorizado(avatar)
                  ? "Já aparece de novo na hora de gerar vídeo."
                  : "Volta para a lista dos que esperam a autorização.",
              }),
            onError: (error) =>
              toast.error("Não foi possível restaurar", {
                description: humanizeError(error.message),
              }),
          })
        }
      >
        {unarchive.isPending ? <Spinner /> : <RotateCcw aria-hidden="true" />}
        {unarchive.isPending ? "Restaurando…" : "Restaurar"}
      </Button>
    </span>
  );
}

function PresenterRosterItem({ avatar, onOpen }: { avatar: AvatarRow; onOpen?: () => void }) {
  const predictions = useAvatarPredictions(avatar.id);
  const generating = isAvatarGenerating(predictions.data);
  const lastFailed = (predictions.data ?? []).find((p) => p.status === "failed");
  // o estado salvo pode estar velho (só o editor relia a HeyGen): uma leitura ao abrir, de graça,
  // na mesma chave do editor; pronto, a lista é relida e a foto entra
  const salvo = avatar.provider_refs?.heygen ?? null;
  const vivo = useHeygenStatus(avatar.id, Boolean(salvo) && !salvo?.ready, false);
  const situacao = situacaoDoClone(vivo.data ?? salvo, Date.now(), Boolean(onOpen));

  return (
    <li className="space-y-1.5">
      <PresenterTile
        avatar={avatar}
        busy={generating}
        onClick={onOpen}
        label={onOpen ? `Editar ${avatar.name}` : avatar.name}
        corner={
          avatar.is_default ? (
            <Badge className="gap-1 font-normal shadow-[var(--via-shadow-sm)]">
              <Star className="size-3" aria-hidden="true" />
              padrão
            </Badge>
          ) : null
        }
      />
      {lastFailed && !generating ? (
        <p className="text-[13px] text-destructive">{humanizeError(lastFailed.error)}</p>
      ) : situacao ? (
        <p className="text-[13px] leading-snug text-[var(--via-text-muted)]">{situacao}</p>
      ) : null}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Editor: dados da pessoa, retratos e ações de curadoria
// ---------------------------------------------------------------------------

/**
 * A autorização da pessoa do apresentador para usar a imagem dela: sem ela, a foto dele não vai
 * como "Pessoa" nas fotos que guiam a cena (foto de outra pessoa só com autorização dela).
 * Salva na hora, separado do "Salvar" do cadastro.
 */
function AutorizacaoDaPessoa({ avatar }: { avatar: AvatarRow }) {
  const autorizacoes = useAutorizacoesDosApresentadores();
  const autorizar = useAutorizarApresentador();
  const desde = autorizacoes.data?.[avatar.id] ?? null;
  const id = `autorizacao-${avatar.id}`;
  const marcar = (autorizado: boolean) =>
    autorizar.mutate(
      { avatar_id: avatar.id, autorizado },
      {
        onSuccess: () =>
          toast.success(autorizado ? "Autorização registrada" : "Autorização retirada"),
        onError: (error) =>
          toast.error("Não foi possível salvar a autorização", {
            description: humanizeError(error.message),
          }),
      },
    );
  return (
    <div className="space-y-1.5" aria-busy={autorizar.isPending}>
      <div className="flex items-start gap-2.5">
        {autorizacoes.isLoading ? (
          <Skeleton className="mt-0.5 size-4 shrink-0 rounded-[4px]" />
        ) : (
          <Checkbox
            id={id}
            className="mt-0.5"
            checked={Boolean(desde)}
            disabled={autorizar.isPending || autorizacoes.isError}
            onCheckedChange={(v) => marcar(v === true)}
          />
        )}
        <Label htmlFor={id} className="leading-snug font-normal">
          Tenho autorização por escrito desta pessoa para usar a imagem dela nos vídeos da marca.
        </Label>
        {autorizar.isPending ? <Spinner className="mt-0.5" /> : null}
      </div>
      <p className="text-[13px] text-[var(--via-text-muted)]" role="status">
        {autorizar.isPending
          ? "Salvando…"
          : autorizacoes.isError
            ? "Não deu para ler a autorização agora. Feche e abra o apresentador de novo."
            : desde
              ? `Registrada em ${new Date(desde).toLocaleDateString("pt-BR")}. A foto pode guiar cenas como Pessoa.`
              : "Sem a autorização, a foto não guia cenas como Pessoa. Artista ou famoso, só com contrato."}
      </p>
    </div>
  );
}

function EditPresenterDialog({
  avatar,
  open,
  onOpenChange,
}: {
  avatar: AvatarRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const update = useUpdateAvatar();
  const generate = useGenerateIdentity();
  const setDefault = useSetDefaultAvatar();
  const archive = useArchiveAvatar();
  const predictions = useAvatarPredictions(avatar.id);
  const generating = isAvatarGenerating(predictions.data);

  const [name, setName] = useState(avatar.name);
  const [description, setDescription] = useState(avatar.appearance_prompt ?? "");
  const [voiceId, setVoiceId] = useState<string | undefined>(avatar.voice?.voice_id);
  const savedEleven = avatar.voice?.elevenlabs_voice_id ?? "";
  const [elevenVoiceId, setElevenVoiceId] = useState(savedEleven);
  const eleven = useElevenVoiceCheck(elevenVoiceId);
  // a voz no seletor: "catalog" (MiniMax), "eleven" (Voice ID colado) ou uma voz da marca
  const brandVoices = useBrandVoices();
  const [voiceMode, setVoiceMode] = useState<string | null>(null);
  const savedHeygen = avatar.voice?.heygen_voice ?? null;
  const savedBrand =
    findBrandVoice(brandVoices.data ?? [], "elevenlabs", savedEleven) ??
    findBrandVoice(brandVoices.data ?? [], savedHeygen?.provider, savedHeygen?.voice_id);
  const voiceKey =
    voiceMode ?? (savedBrand ? brandValue(savedBrand.id) : savedEleven ? "eleven" : "catalog");
  const brandVoice = (brandVoices.data ?? []).find((v) => v.id === brandIdOf(voiceKey)) ?? null;
  const elevenChanged = voiceKey === "eleven" && elevenVoiceId.trim() !== savedEleven;
  const [instruction, setInstruction] = useState("");
  // o retrato sai pelo Replicate: sem ele, a trava fica no lugar do "Gerar retrato"
  const replicate = useConexao("replicate");
  const gerarRetratoRef = useRef<HTMLButtonElement>(null);
  useFocoAoConectar("replicate", gerarRetratoRef);
  const [confirmArchive, setConfirmArchive] = useState(false);

  const busy = update.isPending || setDefault.isPending || archive.isPending;

  /** O que a escolha de voz muda no cadastro (só o que mudou). */
  const voiceChoicePatch = () => {
    if (brandVoice?.provider_voice_id) {
      const id = brandVoice.provider_voice_id;
      if (brandVoice.provider === "heygen")
        return savedHeygen?.provider === "heygen" && savedHeygen.voice_id === id
          ? {}
          : { heygen_voice: { provider: "heygen" as const, voice_id: id } };
      return id === savedEleven
        ? {}
        : {
            elevenlabs_voice_id: id,
            heygen_voice: { provider: "elevenlabs" as const, voice_id: id },
          };
    }
    // vazio apaga a voz do ElevenLabs salva antes; voltar ao catálogo também
    if (voiceKey === "eleven")
      return elevenChanged ? { elevenlabs_voice_id: elevenVoiceId.trim() || null } : {};
    return voiceKey === "catalog" && savedEleven ? { elevenlabs_voice_id: null } : {};
  };

  const save = () => {
    update.mutate(
      {
        avatar_id: avatar.id,
        name: name.trim() || avatar.name,
        appearance_prompt: description.trim(),
        ...(voiceId ? { voice_id: voiceId } : {}),
        ...voiceChoicePatch(),
      },
      {
        onSuccess: () => {
          toast.success("Apresentador atualizado");
          onOpenChange(false);
        },
        onError: (error) =>
          toast.error("Não foi possível salvar", { description: humanizeError(error.message) }),
      },
    );
  };

  const runGenerate = () => {
    generate.mutate(
      { avatar_id: avatar.id, instruction: instruction.trim() || undefined },
      {
        onSuccess: () => {
          setInstruction("");
          toast.success("Gerando outro retrato", {
            description: "Os retratos atuais mantêm o mesmo rosto.",
          });
        },
        onError: (error) =>
          toast.error("Não foi possível gerar", { description: humanizeError(error.message) }),
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{avatar.name}</DialogTitle>
          <DialogDescription>Mudanças valem para os próximos vídeos.</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={`nome-${avatar.id}`}>Nome</Label>
            <Input
              id={`nome-${avatar.id}`}
              value={name}
              maxLength={32}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`descricao-${avatar.id}`}>Descrição</Label>
            <Textarea
              id={`descricao-${avatar.id}`}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              className="min-h-20"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor={`voz-${avatar.id}`}>Voz</Label>
            <VoiceSelect
              id={`voz-${avatar.id}`}
              value={voiceKey}
              onChange={(next) => setVoiceMode(next)}
              options={[
                { value: "catalog", label: "Do catálogo" },
                { value: "eleven", label: "Voice ID do ElevenLabs" },
              ]}
              unusable={(v) => (v.provider_voice_id ? null : "criando…")}
              presenterName={avatar.name}
              avatarId={avatar.id}
            />
            {voiceKey === "catalog" ? (
              <VoicePicker
                value={voiceId}
                onChange={setVoiceId}
                avatarId={avatar.id}
                label="Voz do catálogo"
                semConectar={replicate !== "on" && !generate.isPending && !generating}
              />
            ) : null}
            {voiceKey === "eleven" ? (
              <ElevenVoiceField
                value={elevenVoiceId}
                onChange={setElevenVoiceId}
                idPrefix={`eleven-${avatar.id}`}
                initiallyOpen
                hint="No ElevenLabs: Voices → escolha a voz → copie o ID."
              />
            ) : null}
            {brandVoice?.provider === "heygen" ? (
              <p className="text-xs text-muted-foreground">Vale nos vídeos de avatar HeyGen.</p>
            ) : null}
          </div>

          <PortraitStrip avatar={avatar} />

          <AutorizacaoDaPessoa avatar={avatar} />

          <HeygenAvatarSection presenter={avatar} />

          <div className="space-y-1.5">
            {replicate !== "on" && !generate.isPending && !generating ? (
              <p className="text-sm font-medium">Outro retrato</p>
            ) : (
              <Label htmlFor={`retrato-${avatar.id}`}>Outro retrato</Label>
            )}
            {replicate !== "on" && !generate.isPending && !generating ? (
              <ConexaoTrava
                integracao="replicate"
                acao="gerar o retrato"
                secundaria
                testId="editor-apresentador-trava-replicate"
              />
            ) : (
              <div className="flex gap-2">
                <Input
                  id={`retrato-${avatar.id}`}
                  value={instruction}
                  onChange={(event) => setInstruction(event.target.value)}
                  placeholder="Opcional: o que mudar, ex.: camisa social azul"
                />
                <Button
                  ref={gerarRetratoRef}
                  type="button"
                  variant="outline"
                  onClick={runGenerate}
                  disabled={generate.isPending || generating}
                >
                  {generate.isPending || generating ? <Spinner /> : null}
                  {generate.isPending || generating ? "Gerando…" : "Gerar retrato"}
                </Button>
              </div>
            )}
            <PortraitCostLine />
          </div>
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground hover:text-destructive"
              disabled={busy}
              onClick={() => setConfirmArchive(true)}
            >
              Arquivar
            </Button>
            <ConfirmDialog
              open={confirmArchive}
              onOpenChange={setConfirmArchive}
              title={`Arquivar ${avatar.name}?`}
              description={
                <>
                  {avatar.name} sai da lista e não aparece mais na hora de gerar vídeo
                  {avatar.is_default ? ", e deixa de ser o apresentador padrão" : ""}. Os vídeos já
                  feitos não mudam. Dá para trazer de volta em Arquivados, com “Restaurar”.
                </>
              }
              confirmLabel="Arquivar apresentador"
              busyLabel="Arquivando…"
              onConfirm={() =>
                archive
                  .mutateAsync(avatar.id)
                  .then(() => {
                    toast.success(`${avatar.name} arquivado`, {
                      description: "Para voltar, use Restaurar em Arquivados.",
                    });
                    onOpenChange(false);
                  })
                  .catch((error: Error) =>
                    toast.error("Não foi possível arquivar", {
                      description: humanizeError(error.message),
                    }),
                  )
              }
            />
            {!avatar.is_default ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() =>
                  setDefault.mutate(avatar.id, {
                    onSuccess: () => toast.success(`${avatar.name} agora é o padrão`),
                    onError: (error) =>
                      toast.error("Não foi possível definir", {
                        description: humanizeError(error.message),
                      }),
                  })
                }
              >
                Tornar padrão
              </Button>
            ) : null}
          </div>
          <Button
            onClick={save}
            disabled={
              busy ||
              (elevenChanged && !eleven.empty && !eleven.ok) ||
              (brandVoice !== null && !brandVoice.provider_voice_id)
            }
          >
            {update.isPending ? <Spinner /> : null}
            Salvar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Fotos e retratos do apresentador; clicar define o principal. */
function PortraitStrip({ avatar }: { avatar: AvatarRow }) {
  const update = useUpdateAvatar();
  const pack = avatar.identity_pack_paths ?? [];
  if (pack.length < 2) return null;

  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">Rosto principal</p>
      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {pack.map((path) => {
          const isCanonical = path === (avatar.reference_image_path ?? pack[0]);
          return (
            <button
              key={path}
              type="button"
              disabled={isCanonical || update.isPending}
              onClick={() =>
                update.mutate(
                  { avatar_id: avatar.id, reference_image_path: path },
                  {
                    onSuccess: () => toast.success("Rosto principal atualizado"),
                    onError: (error) =>
                      toast.error("Não foi possível atualizar", {
                        description: humanizeError(error.message),
                      }),
                  },
                )
              }
              className={cn(
                "w-14 shrink-0 overflow-hidden rounded-md border transition-colors",
                isCanonical ? "border-primary" : "border-border hover:border-primary/60",
              )}
              aria-label={isCanonical ? "Rosto principal" : "Definir como principal"}
            >
              <PackThumb path={path} />
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PackThumb({ path }: { path: string }) {
  const signed = useSignedUrl(AVATAR_BUCKET, path);
  if (!signed.data) return <Skeleton className="aspect-[3/4] w-full rounded-none" />;
  return <img src={signed.data} alt="" className="aspect-[3/4] w-full object-cover" />;
}
