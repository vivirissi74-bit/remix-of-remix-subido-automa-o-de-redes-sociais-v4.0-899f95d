import { ImagePlus, Plus, ShieldCheck, UserRound, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { NewAvatarDialog } from "@/components/avatars/new-avatar-dialog";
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
import {
  AVATAR_BUCKET,
  type AvatarRow,
  useAutorizacoesDosApresentadores,
  useAutorizarApresentador,
  useAvatars,
  avataresOpcoes,
} from "@/hooks/use-avatars";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useEnviarImagemDaCena } from "@/hooks/use-linha-do-tempo";
import { useSignedUrl } from "@/hooks/use-storage";
import { humanizeError } from "@/lib/humanize-error";
import {
  type ModeloDaCena,
  NOME_DO_PAPEL,
  type PapelDaReferencia,
  type ReferenciaDaCena,
} from "@/lib/linha-do-tempo";
import { toast } from "@/lib/toast";

type Atualizar = (atualizar: (fotos: ReferenciaDaCena[]) => ReferenciaDaCena[]) => void;

/**
 * "Fotos que guiam a cena": só aparece com modelo de referência (a linha do catálogo diz
 * quantas fotos e de que papéis: `ModeloDaCena.referencias`). Pessoa vem só de um apresentador
 * cadastrado com a autorização registrada; objeto, roupa e lugar, de um envio. As fotos não
 * viram o primeiro quadro: o modelo usa cada uma pelo papel marcado.
 */
export function FotosDaCena({
  aceita,
  fotos,
  onChange,
  onEnviando,
  desabilitado,
  nomeDoModelo,
}: {
  aceita: NonNullable<ModeloDaCena["referencias"]>;
  fotos: readonly ReferenciaDaCena[];
  /** atualização sobre o estado de agora (o envio termina depois e não desfaz outra mudança) */
  onChange: Atualizar;
  /** foto subindo: o Gerar espera */
  onEnviando?: (enviando: boolean) => void;
  desabilitado?: boolean;
  nomeDoModelo: string;
}) {
  const avatares = useAvatars("active");
  const autorizacoes = useAutorizacoesDosApresentadores();
  const { isAdmin, isLoading: lendoPapel } = useIsAdmin();
  const queryClient = useQueryClient();
  const enviar = useEnviarImagemDaCena();
  const arquivo = useRef<HTMLInputElement>(null);
  const [papelDoEnvio, setPapelDoEnvio] = useState<PapelDaReferencia>("objeto");
  // lista de apresentadores vazia: o admin cadastra ali mesmo, num modal
  const [cadastrando, setCadastrando] = useState(false);
  // o link local e o nome de cada envio (a miniatura aparece na hora, sem esperar o link assinado)
  const [locais, setLocais] = useState<Record<string, { url: string; nome: string }>>({});
  const locaisRef = useRef(locais);
  locaisRef.current = locais;
  useEffect(
    () => () => Object.values(locaisRef.current).forEach((l) => URL.revokeObjectURL(l.url)),
    [],
  );
  const enviando = enviar.isPending;
  useEffect(() => {
    onEnviando?.(enviando);
  }, [enviando, onEnviando]);
  useEffect(() => () => onEnviando?.(false), [onEnviando]);

  const cheio = fotos.length >= aceita.max;
  const comPessoa = aceita.papeis.includes("pessoa");
  const papeisDeArquivo = aceita.papeis.filter((p) => p !== "pessoa");
  const autorizados = new Set(Object.keys(autorizacoes.data ?? {}));
  const lista = avatares.data ?? [];
  // a foto de pessoa sem autorização: a caixa fica ali mesmo, abaixo das fotos (sem ir a outra tela)
  // só com as autorizações lidas: carregando ou com erro, nada pisca nem pede de novo
  const semAutorizacao =
    !autorizacoes.data || lendoPapel
      ? []
      : [
          ...new Set(
            fotos
              .filter((f) => f.papel === "pessoa" && f.avatar_id && !autorizados.has(f.avatar_id))
              .map((f) => f.avatar_id as string),
          ),
        ]
          .map((id) => lista.find((a) => a.id === id))
          .filter((a): a is AvatarRow => Boolean(a));

  const escolherArquivo = (papel: PapelDaReferencia) => {
    setPapelDoEnvio(papel);
    arquivo.current?.click();
  };
  const aoEscolher = (file: File | undefined) => {
    if (!file) return;
    const papel = papelDoEnvio;
    enviar.mutate(file, {
      onSuccess: ({ path }) => {
        setLocais((l) => ({ ...l, [path]: { url: URL.createObjectURL(file), nome: file.name } }));
        onChange((atual) => [...atual, { papel, path }].slice(0, aceita.max));
      },
      onError: (err) =>
        toast.error("Não deu para enviar a foto", { description: humanizeError(err.message) }),
    });
  };
  const tirar = (i: number) => onChange((atual) => atual.filter((_, j) => j !== i));
  const trocarPapel = (i: number, papel: PapelDaReferencia) =>
    onChange((atual) => atual.map((f, j) => (j === i ? { ...f, papel } : f)));
  const porPessoa = (avatar: AvatarRow) =>
    onChange((atual) =>
      [...atual, { papel: "pessoa" as const, avatar_id: avatar.id }].slice(0, aceita.max),
    );

  return (
    <div className="space-y-2" data-testid="linha-fotos-da-cena">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-[var(--via-text-primary)]">
          Fotos que guiam a cena
          {aceita.obrigatoria ? null : (
            <span className="font-normal text-[var(--via-text-muted)]"> · opcional</span>
          )}
        </p>
        <span className="text-[13px] text-[var(--via-text-muted)] tabular-nums">
          {fotos.length} de {aceita.max}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4" aria-busy={enviando}>
        {fotos.map((foto, i) => (
          <CartaoDaFoto
            key={`${foto.papel}-${foto.path ?? foto.avatar_id}-${i}`}
            foto={foto}
            local={foto.path ? locais[foto.path] : undefined}
            avatar={foto.avatar_id ? lista.find((a) => a.id === foto.avatar_id) : undefined}
            listaPronta={Boolean(avatares.data)}
            autorizado={foto.avatar_id ? autorizados.has(foto.avatar_id) : true}
            papeisDeArquivo={papeisDeArquivo}
            onTirar={() => tirar(i)}
            onPapel={(p) => trocarPapel(i, p)}
            desabilitado={desabilitado}
          />
        ))}
        {cheio ? null : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={desabilitado || enviando}
                className="flex min-h-[148px] flex-col items-center justify-center gap-1 rounded-[12px] border border-dashed border-[var(--via-border)] px-2 text-center text-[13px] font-medium text-[var(--via-text-muted)] transition-colors hover:bg-[var(--via-navy-06)] hover:text-[var(--via-text-primary)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)] disabled:cursor-not-allowed"
                data-testid="linha-adicionar-foto"
              >
                {enviando ? <Spinner /> : <Plus className="size-4" aria-hidden="true" />}
                {enviando ? "Enviando…" : "Adicionar foto"}
                <span className="font-normal">
                  {aceita.papeis.map((p) => NOME_DO_PAPEL[p].toLowerCase()).join(", ")}
                </span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              {comPessoa ? (
                <>
                  <DropdownMenuLabel>Pessoa: um apresentador</DropdownMenuLabel>
                  {avatares.isLoading || autorizacoes.isLoading ? (
                    <div className="px-2 py-1.5">
                      <Skeleton className="h-5 w-40" />
                    </div>
                  ) : lista.length ? (
                    lista.map((a) => (
                      <DropdownMenuItem key={a.id} onSelect={() => porPessoa(a)}>
                        <UserRound aria-hidden="true" />
                        <span className="min-w-0 truncate">{a.name}</span>
                        {!autorizacoes.data || autorizados.has(a.id) ? null : (
                          <span className="ml-auto shrink-0 text-[13px] whitespace-nowrap text-[var(--via-text-muted)]">
                            falta autorizar
                          </span>
                        )}
                      </DropdownMenuItem>
                    ))
                  ) : isAdmin ? (
                    <DropdownMenuItem onSelect={() => setCadastrando(true)}>
                      <Plus aria-hidden="true" />
                      Cadastrar um apresentador
                    </DropdownMenuItem>
                  ) : (
                    <p className="px-2 py-1.5 text-[13px] text-[var(--via-text-muted)]">
                      Nenhum apresentador cadastrado. Peça a um administrador para cadastrar.
                    </p>
                  )}
                  {papeisDeArquivo.length ? <DropdownMenuSeparator /> : null}
                </>
              ) : null}
              {papeisDeArquivo.length ? (
                <>
                  <DropdownMenuLabel>Enviar uma foto</DropdownMenuLabel>
                  {papeisDeArquivo.map((p) => (
                    <DropdownMenuItem key={p} onSelect={() => escolherArquivo(p)}>
                      <ImagePlus aria-hidden="true" />
                      {NOME_DO_PAPEL[p]}
                    </DropdownMenuItem>
                  ))}
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {autorizacoes.isError && fotos.some((f) => f.papel === "pessoa") ? (
        <div className="flex flex-wrap items-center gap-2" role="status">
          <p className="text-[13px] text-[var(--via-text-primary)]">
            Não deu para conferir a autorização das fotos de pessoa agora.
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={autorizacoes.isFetching}
            onClick={() => void autorizacoes.refetch()}
          >
            {autorizacoes.isFetching ? <Spinner /> : null}
            {autorizacoes.isFetching ? "Conferindo…" : "Tentar de novo"}
          </Button>
        </div>
      ) : null}
      {semAutorizacao.map((avatar) => (
        <AutorizarNaCena key={avatar.id} avatar={avatar} isAdmin={isAdmin} />
      ))}
      {isAdmin ? (
        <NewAvatarDialog
          open={cadastrando}
          onOpenChange={setCadastrando}
          onCreated={(avatar) => {
            // o apresentador novo entra na lista na hora: a foto não aparece como "saiu da lista"
            // enquanto a releitura não chega (nasce sem autorização: a linha de registrar aparece)
            queryClient.setQueryData<AvatarRow[]>(avataresOpcoes().queryKey, (atual) =>
              (atual ?? []).some((a) => a.id === avatar.id)
                ? atual
                : [
                    ...(atual ?? []),
                    {
                      id: avatar.id,
                      name: avatar.name,
                      status: "active",
                      is_default: avatar.is_default,
                      reference_image_path: null,
                      identity_pack_paths: null,
                      appearance_prompt: null,
                      voice: null,
                      created_at: new Date().toISOString(),
                    },
                  ],
            );
            onChange((atual) =>
              [...atual, { papel: "pessoa" as const, avatar_id: avatar.id }].slice(0, aceita.max),
            );
          }}
        />
      ) : null}
      <input
        ref={arquivo}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          aoEscolher(event.target.files?.[0]);
          event.target.value = "";
        }}
      />
      <p className="text-[13px] text-[var(--via-text-muted)]" role="status">
        {enviando
          ? "Enviando a foto…"
          : `As fotos não viram o primeiro quadro: o ${nomeDoModelo} usa cada uma pelo papel marcado.`}
      </p>
      {comPessoa ? (
        <div className="flex items-start gap-2 rounded-[12px] border border-[var(--via-navy-12)] bg-[var(--via-navy-04)] px-3 py-2.5 text-[13px] text-[var(--via-text-body)]">
          <ShieldCheck
            className="mt-0.5 size-4 shrink-0 text-[var(--via-navy)]"
            aria-hidden="true"
          />
          <span>
            Foto de pessoa só de um apresentador cadastrado e com a autorização registrada. Não
            envie rosto como objeto, roupa ou lugar. Artista ou famoso, não.
          </span>
        </div>
      ) : null}
    </div>
  );
}

/**
 * A foto de pessoa sem autorização: a linha fica abaixo das fotos e "Registrar autorização" abre
 * um modal pequeno, ali mesmo, com a foto da pessoa e a caixa (a mesma ação `consent` do cadastro
 * do apresentador). Ao registrar, o modal fecha e a foto libera na hora, sem sair da cena. Quem
 * não é admin vê no mesmo lugar que só um administrador registra.
 */
function AutorizarNaCena({ avatar, isAdmin }: { avatar: AvatarRow; isAdmin: boolean }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div
      className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--via-navy-30)] bg-[var(--via-navy-04)] px-3 py-2.5"
      data-testid="linha-autorizar-na-cena"
    >
      <p className="text-sm text-[var(--via-text-primary)]">
        A foto de {avatar.name} precisa da autorização da pessoa.
        {isAdmin ? null : (
          <span className="block text-[13px] text-[var(--via-text-muted)]">
            Só um administrador pode registrar. Até lá, remova a foto da cena para gerar.
          </span>
        )}
      </p>
      {isAdmin ? (
        <Button type="button" variant="outline" size="sm" onClick={() => setAberto(true)}>
          <ShieldCheck aria-hidden="true" />
          Registrar autorização
        </Button>
      ) : null}
      {isAdmin ? <ModalDaAutorizacao avatar={avatar} aberto={aberto} onAberto={setAberto} /> : null}
    </div>
  );
}

function ModalDaAutorizacao({
  avatar,
  aberto,
  onAberto,
}: {
  avatar: AvatarRow;
  aberto: boolean;
  onAberto: (aberto: boolean) => void;
}) {
  const autorizar = useAutorizarApresentador();
  const [marcado, setMarcado] = useState(false);
  const caminho = avatar.reference_image_path ?? avatar.identity_pack_paths?.[0] ?? null;
  const foto = useSignedUrl(AVATAR_BUCKET, caminho);
  const id = `autorizar-${avatar.id}`;
  const fechar = () => {
    setMarcado(false);
    onAberto(false);
  };
  // mutateAsync: o estado novo tira esta linha da tela antes do fim da releitura, e o toast
  // precisa vir mesmo com o modal já desmontado
  const registrar = async () => {
    try {
      await autorizar.mutateAsync({ avatar_id: avatar.id, autorizado: true });
      toast.success(`Autorização de ${avatar.name} registrada`, {
        description: "A foto já pode guiar a cena.",
      });
      fechar();
    } catch (error) {
      toast.error("Não foi possível registrar a autorização", {
        description: humanizeError(error instanceof Error ? error.message : null),
      });
    }
  };
  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        // registrando: o modal só fecha quando termina ou falha
        if (autorizar.isPending) return;
        if (v) onAberto(true);
        else fechar();
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Registrar a autorização de {avatar.name}?</DialogTitle>
          <DialogDescription>
            A foto desta pessoa passa a guiar cenas. A autorização vale para os próximos vídeos.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-3" aria-busy={autorizar.isPending}>
          <div className="relative size-16 shrink-0 overflow-hidden rounded-[10px] bg-[var(--via-gray-100)]">
            {foto.data ? (
              <img src={foto.data} alt="" className="absolute inset-0 size-full object-cover" />
            ) : caminho ? (
              <Skeleton className="absolute inset-0 rounded-none" />
            ) : (
              <UserRound
                className="absolute inset-0 m-auto size-6 text-[var(--via-text-muted)]"
                aria-hidden="true"
              />
            )}
          </div>
          <div className="flex items-start gap-2.5">
            <Checkbox
              id={id}
              className="mt-0.5"
              checked={marcado}
              disabled={autorizar.isPending}
              onCheckedChange={(v) => setMarcado(v === true)}
            />
            <label htmlFor={id} className="text-sm leading-snug text-[var(--via-text-primary)]">
              Tenho autorização por escrito de {avatar.name} para usar a imagem nos vídeos da marca.
            </label>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" disabled={autorizar.isPending} onClick={fechar}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!marcado || autorizar.isPending}
            onClick={() => void registrar()}
          >
            {autorizar.isPending ? <Spinner /> : null}
            {autorizar.isPending ? "Registrando…" : "Registrar autorização"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CartaoDaFoto({
  foto,
  local,
  avatar,
  listaPronta,
  autorizado,
  papeisDeArquivo,
  onTirar,
  onPapel,
  desabilitado,
}: {
  foto: ReferenciaDaCena;
  local?: { url: string; nome: string };
  avatar?: AvatarRow;
  /** a lista de apresentadores já chegou (sem ele nela, ele saiu da lista) */
  listaPronta: boolean;
  autorizado: boolean;
  papeisDeArquivo: PapelDaReferencia[];
  onTirar: () => void;
  onPapel: (papel: PapelDaReferencia) => void;
  desabilitado?: boolean;
}) {
  const dePessoa = foto.papel === "pessoa";
  const caminho = dePessoa
    ? (avatar?.reference_image_path ?? avatar?.identity_pack_paths?.[0] ?? null)
    : local
      ? null
      : (foto.path ?? null);
  const assinado = useSignedUrl(dePessoa ? AVATAR_BUCKET : "renders", caminho);
  const src = local?.url ?? assinado.data ?? null;
  const foraDaLista = dePessoa && listaPronta && !avatar;
  const nome = dePessoa
    ? (avatar?.name ?? (foraDaLista ? "Saiu da lista" : "Apresentador"))
    : (local?.nome ?? "Foto enviada");
  return (
    <div className="flex flex-col gap-1.5 rounded-[12px] border border-[var(--via-border-soft)] bg-white p-1.5">
      <div className="relative h-[84px] overflow-hidden rounded-[8px] bg-[var(--via-gray-100)]">
        {src ? (
          <img src={src} alt="" className="absolute inset-0 size-full object-cover" />
        ) : caminho ? (
          <Skeleton className="absolute inset-0 rounded-none" />
        ) : null}
        <button
          type="button"
          onClick={onTirar}
          disabled={desabilitado}
          aria-label={`Tirar a foto de ${NOME_DO_PAPEL[foto.papel].toLowerCase()}`}
          className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-full border border-[var(--via-border-soft)] bg-white/90 text-[var(--via-text-primary)] hover:bg-white focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>
      {dePessoa || papeisDeArquivo.length < 2 ? (
        <p className="px-0.5 text-[13px] font-medium text-[var(--via-text-primary)]">
          {NOME_DO_PAPEL[foto.papel]}
        </p>
      ) : (
        <select
          value={foto.papel}
          disabled={desabilitado}
          onChange={(e) => onPapel(e.target.value as PapelDaReferencia)}
          aria-label="Papel da foto"
          className="h-7 rounded-[6px] border border-transparent bg-transparent px-0.5 text-[13px] font-medium text-[var(--via-text-primary)] hover:border-[var(--via-border)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
        >
          {papeisDeArquivo.map((p) => (
            <option key={p} value={p}>
              {NOME_DO_PAPEL[p]}
            </option>
          ))}
        </select>
      )}
      <p className="truncate px-0.5 text-[13px] text-[var(--via-text-muted)]" title={nome}>
        {nome}
      </p>
      {dePessoa && (foraDaLista || !autorizado) ? (
        <p className="px-0.5 text-[13px] text-[var(--via-text-primary)]" role="status">
          {foraDaLista ? "Remova esta foto" : "Falta a autorização"}
        </p>
      ) : null}
    </div>
  );
}
