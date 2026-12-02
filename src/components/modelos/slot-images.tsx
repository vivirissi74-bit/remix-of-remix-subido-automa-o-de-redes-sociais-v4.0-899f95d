import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ImageUp, PenLine, Repeat2, Trash2 } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { SuccessBurst, SuccessCheck } from "@/components/ui/feedback";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useFlash } from "@/hooks/use-feedback";
import {
  referenceEditKey,
  SLOT_IMAGE_MAX_BYTES,
  SLOT_IMAGE_TYPES,
  useModelEditBusy,
  useSetSlotImage,
  type SlotImageInput,
  type SlotImageType,
} from "@/hooks/use-reference-models";
import { useSignedUrl } from "@/hooks/use-storage";
import { normalizeBrandKitContent, useActiveVersion } from "@/hooks/use-versioned-brand";
import { supabase } from "@/integrations/supabase/client";
import { fileToBase64 } from "@/lib/file-base64";
import { humanizeError } from "@/lib/humanize-error";
import { toast } from "@/lib/toast";
import type { PlanBlock } from "../../../supabase/functions/_shared/reference-plan";

// ---------------------------------------------------------------------------
// "Sua imagem" no detalhe do modelo: cada lugar onde o post original
// tinha um ícone, mascote ou ilustração. A imagem do original nunca entra; a
// pessoa põe a dela por envio ou criada pela IA de imagem inclusa. Quem grava é a edge `reference-model` (lugar_imagem).
// ---------------------------------------------------------------------------

type Origem = SlotImageInput["origem"];

const BUSY_LABEL: Record<Origem, string> = {
  envio: "Enviando…",
  marca: "Aplicando…",
  ia: "Criando…",
  remover: "Removendo…",
};

const MIN_PEDIDO = 3;
const MAX_PEDIDO = 300;

export function SlotImages({
  modelId,
  slideIndex,
  slots,
}: {
  modelId: string;
  /** índice do slide, a partir de 0 */
  slideIndex: number;
  /** blocos de papel "imagem" do slide, já passados pelo tidyPlan */
  slots: PlanBlock[];
}) {
  if (!slots.length) return null;
  return (
    <section className="space-y-3 border-t border-[var(--via-border-soft)] pt-4">
      <div className="space-y-1">
        <h3 className="text-sm font-medium text-[var(--via-text-primary)]">Sua imagem</h3>
        <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
          O post original tinha um ícone ou mascote aqui. A imagem dele não entra; coloque a sua.
        </p>
      </div>
      <ul className="space-y-4">
        {slots.map((slot, i) => (
          <li key={slot.id}>
            <SlotRow
              modelId={modelId}
              slideIndex={slideIndex}
              slot={slot}
              label={slots.length > 1 ? `Lugar ${i + 1}` : null}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SlotRow({
  modelId,
  slideIndex,
  slot,
  label,
}: {
  modelId: string;
  slideIndex: number;
  slot: PlanBlock;
  label: string | null;
}) {
  const queryClient = useQueryClient();
  const set = useSetSlotImage(modelId);
  // o que está sendo gravado neste modelo agora, por este lugar ou por outra ação
  const modelBusy = useModelEditBusy(modelId);
  const fileRef = useRef<HTMLInputElement>(null);
  const path = slot.imagem?.path ?? null;
  const [changing, setChanging] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [reading, setReading] = useState(false);
  const [done, setDone] = useState<Origem | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // "Criar com IA" leva tempo: ao terminar, o efeito de conclusão aparece por um instante
  const [bursting, burst] = useFlash(1600);

  const pending: Origem | null = set.isPending ? (set.variables?.origem ?? null) : null;
  const working = pending !== null || reading;
  // uma alteração por vez no modelo: a segunda falharia depois da espera
  const busy = working || modelBusy !== null;
  const waitingFor = working ? null : modelBusy;
  const showOptions = !path || changing;
  // Estado atual depois de toda ação: "Pronto", "Imagem removida" e o erro
  // falam da última ação deste lugar. Quando outra ação começa no modelo
  // (melhorar ou desfazer o slide, outro lugar), a frase sai da tela.
  useEffect(() => {
    if (!waitingFor) return;
    setDone(null);
    setError(null);
    setFileError(null);
  }, [waitingFor]);

  /** Nunca rejeita: o erro fica na tela (ao lado do lugar) e no aviso. */
  const send = (input: SlotImageInput) => {
    setDone(null);
    setFileError(null);
    setError(null);
    return set.mutateAsync(input).then(
      () => {
        setDone(input.origem);
        setChanging(false);
        setAiOpen(false);
        if (input.origem === "ia") burst();
      },
      (cause: Error) => {
        const message = humanizeError(cause.message);
        setError(message);
        toast.error(message);
      },
    );
  };
  const base = { id: modelId, slide: slideIndex, bloco: slot.id };

  const onFile = async (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = "";
    if (!file) return;
    setDone(null);
    setError(null);
    setFileError(null);
    if (!(SLOT_IMAGE_TYPES as readonly string[]).includes(file.type)) {
      setFileError(
        "Este arquivo não é PNG, JPG ou WebP. Escolha uma imagem em um desses formatos.",
      );
      return;
    }
    if (file.size > SLOT_IMAGE_MAX_BYTES) {
      setFileError("A imagem passa de 4 MB. Envie uma versão menor.");
      return;
    }
    let base64: string;
    setReading(true);
    try {
      base64 = await fileToBase64(file);
    } catch {
      setFileError("Não deu para ler este arquivo. Escolha a imagem de novo.");
      return;
    } finally {
      setReading(false);
    }
    // outra alteração começou enquanto o arquivo era lido: não dispara a segunda
    if (queryClient.isMutating({ mutationKey: referenceEditKey(modelId) }) > 0) {
      setFileError(
        "Outra alteração neste modelo começou antes. Espere terminar e envie a imagem de novo.",
      );
      return;
    }
    void send({ ...base, origem: "envio", arquivo: { base64, tipo: file.type as SlotImageType } });
  };

  const sending = pending === "envio" || reading;

  return (
    <div className="flex gap-3" aria-busy={working}>
      <SlotThumb path={path} />
      <div className="min-w-0 flex-1 space-y-2">
        {label ? <p className="via-eyebrow">{label}</p> : null}
        <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
          {path
            ? "Esta imagem entra neste lugar em toda peça feita no modelo."
            : "Vazio: o espaço fica reservado e sai em branco nas peças. Envie uma imagem ou crie com IA para preencher."}
        </p>

        <input
          ref={fileRef}
          type="file"
          accept={SLOT_IMAGE_TYPES.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
          onChange={(event) => void onFile(event.target.files?.[0])}
        />

        {showOptions ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              {sending ? <Spinner /> : <ImageUp aria-hidden="true" />}
              {sending ? BUSY_LABEL.envio : "Enviar imagem"}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-expanded={aiOpen}
              onClick={() => setAiOpen((open) => !open)}
            >
              <PenLine aria-hidden="true" />
              Criar com IA
            </Button>
            {path && changing ? (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setChanging(false)}>
                Cancelar
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setDone(null);
                setChanging(true);
              }}
            >
              <Repeat2 aria-hidden="true" />
              Trocar
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
              {pending === "remover" ? <Spinner /> : <Trash2 aria-hidden="true" />}
              {pending === "remover" ? BUSY_LABEL.remover : "Remover"}
            </Button>
          </div>
        )}

        {showOptions && aiOpen ? (
          <AiForm
            pending={pending === "ia"}
            disabled={busy}
            onSubmit={(pedido) => void send({ ...base, origem: "ia", pedido })}
          />
        ) : null}

        {fileError ? (
          <p role="alert" className="text-[0.8125rem] text-[var(--via-coral-dark)]">
            {fileError}
          </p>
        ) : null}

        {error && !working ? (
          <p role="alert" className="text-[0.8125rem] text-[var(--via-coral-dark)]">
            {error}
          </p>
        ) : null}

        {waitingFor ? (
          <p role="status" className="text-[0.8125rem] text-[var(--via-text-muted)]">
            Aguarde terminar: {waitingFor}.
          </p>
        ) : null}

        {pending === "ia" ? (
          <p role="status" className="text-[0.8125rem] text-[var(--via-text-muted)]">
            Criando a ilustração. Leva até um minuto; as outras alterações neste modelo esperam ela
            terminar.
          </p>
        ) : bursting && done === "ia" ? (
          <SuccessBurst
            title="Imagem criada"
            detail="Ela entra neste lugar em toda peça feita no modelo."
          />
        ) : done && !working ? (
          <p
            role="status"
            className="flex items-start gap-1.5 text-[0.8125rem] text-[var(--via-text-primary)]"
          >
            <SuccessCheck className="mt-0.5" />
            <span>
              {done === "remover" ? (
                "Imagem removida. O espaço continua reservado e sai em branco nas peças até você preencher de novo."
              ) : (
                <>
                  Pronto. Toda peça feita neste modelo sai com esta imagem. Próximo:{" "}
                  <Link to="/criar" className="underline underline-offset-4">
                    criar uma peça neste modelo
                  </Link>
                  .
                </>
              )}
            </span>
          </p>
        ) : null}
      </div>

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remover esta imagem do modelo?"
        description="As próximas peças deste modelo saem sem ela. As peças já criadas não mudam."
        confirmLabel="Remover imagem"
        busyLabel={BUSY_LABEL.remover}
        onConfirm={() => send({ ...base, origem: "remover" })}
      />
    </div>
  );
}

/** Miniatura do lugar: a imagem atual ou a caixa tracejada vazia. */
function SlotThumb({ path }: { path: string | null }) {
  const url = useSignedUrl("renders", path);
  return (
    <div
      className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[var(--via-radius-md,8px)] border border-dashed border-[var(--via-navy-30,rgba(10,31,59,.3))]"
      aria-hidden={path ? undefined : true}
    >
      {!path ? null : url.data ? (
        <img src={url.data} alt="Imagem atual deste lugar" className="size-full object-contain" />
      ) : url.isError ? null : (
        <Skeleton className="size-full" />
      )}
    </div>
  );
}

function AiForm({
  pending,
  disabled,
  onSubmit,
}: {
  pending: boolean;
  disabled: boolean;
  onSubmit: (pedido: string) => void;
}) {
  const id = useId();
  const [pedido, setPedido] = useState("");
  const [touched, setTouched] = useState(false);
  const text = pedido.trim();
  const invalid = text.length < MIN_PEDIDO || text.length > MAX_PEDIDO;

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        setTouched(true);
        if (!invalid) onSubmit(text);
      }}
    >
      <label htmlFor={id} className="block text-[0.8125rem] text-[var(--via-text-primary)]">
        Descreva a ilustração
      </label>
      <Input
        id={id}
        value={pedido}
        onChange={(event) => setPedido(event.target.value)}
        placeholder="Ex.: cachorro laranja, desenho simples"
        maxLength={MAX_PEDIDO}
        disabled={disabled}
        aria-invalid={touched && invalid}
        aria-describedby={`${id}-ajuda`}
      />
      {touched && invalid ? (
        <p role="alert" className="text-[0.8125rem] text-[var(--via-coral-dark)]">
          Escreva de {MIN_PEDIDO} a {MAX_PEDIDO} letras dizendo o que desenhar.
        </p>
      ) : null}
      <p id={`${id}-ajuda`} className="text-[0.8125rem] text-[var(--via-text-muted)]">
        A IA desenha uma figura diferente a cada vez. Para um mascote ou logo de verdade, envie o
        arquivo.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" variant="outline" disabled={disabled}>
          {pending ? <Spinner /> : null}
          {pending ? BUSY_LABEL.ia : "Criar imagem"}
        </Button>
        <span className="inline-flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-[var(--via-text-muted)]">
          <BrandIcon name="gemini" className="size-3.5 shrink-0" />
          Imagem · Gemini incluso · usa os créditos de IA do Lovable
        </span>
      </div>
    </form>
  );
}
