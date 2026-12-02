import { useState } from "react";
import { ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { Spinner } from "@/components/ui/spinner";
import { VoiceSelect } from "@/components/voices/voice-select";
import {
  type DirectorJob,
  type RemakeConfig,
  useRetryDirectorJob,
} from "@/hooks/use-director-jobs";
import { brandIdOf, useBrandVoices } from "@/hooks/use-voices";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { humanizeError } from "@/lib/humanize-error";
import {
  remakeVoiceChoiceReason,
  remakeWithVoice,
  type RemakeVoiceRetryPick,
} from "@/lib/remake-options";
import { toast } from "@/lib/toast";

// ---------------------------------------------------------------------------
// "A minha voz" do Melhorar um vídeo que não clonou (decisão D10, 07/11). O
// motor para sem trocar de provedor nem de voz e grava artifacts.voice_choice;
// este bloco, no cartão do vídeo, mostra o motivo e as saídas: escolher outra
// voz e seguir de onde parou, ou resolver no ElevenLabs e usar "Retomar
// produção" (o botão que o cartão já tem). Nada é escolhido pela pessoa sem ela.
// ---------------------------------------------------------------------------

type Pick = "female" | "male" | "brand";

export function RemakeVoiceChoice({ job }: { job: DirectorJob }) {
  const reason = remakeVoiceChoiceReason(job);
  const voices = useBrandVoices();
  const retry = useRetryDirectorJob();
  const [pick, setPick] = useState<Pick | null>(null);
  const [brandPick, setBrandPick] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  if (!reason) return null;

  const brandVoice =
    (voices.data ?? []).find((v) => v.id === brandIdOf(brandPick) && v.status === "ready") ?? null;
  const choice: RemakeVoiceRetryPick | null =
    pick === "female" || pick === "male"
      ? { kind: "gender", gender: pick }
      : pick === "brand" && brandVoice
        ? { kind: "brand", voice: brandVoice }
        : null;
  const provider =
    choice?.kind === "brand" && choice.voice.provider === "heygen" ? "HeyGen" : "ElevenLabs";
  const busy = saving || retry.isPending;

  const apply = async () => {
    if (!choice || busy) return;
    setSaving(true);
    try {
      const remake = remakeWithVoice((job.config.remake ?? {}) as Partial<RemakeConfig>, choice);
      const config = { ...job.config, remake };
      const artifacts = { ...(job.artifacts as Record<string, unknown>) };
      delete artifacts.voice_choice;
      // só muda o pedido de um vídeo que AINDA está parado (aba antiga não sobrescreve)
      const { data, error } = await supabase
        .from("director_jobs")
        .update({ config: config as unknown as Json, artifacts: artifacts as unknown as Json })
        .eq("id", job.id)
        .eq("status", "failed")
        .select("id");
      if (error) throw new Error(error.message);
      if (!data?.length)
        throw new Error("Este vídeo já foi retomado. Recarregue a página para ver a etapa atual.");
      await retry.mutateAsync({
        ...job,
        config: config as DirectorJob["config"],
        artifacts: artifacts as DirectorJob["artifacts"],
      });
      toast.success("Seguindo com a voz escolhida", {
        description: "O vídeo continua de onde parou.",
      });
    } catch (err) {
      toast.error("Não deu para seguir com essa voz", {
        description: err instanceof Error ? humanizeError(err.message) : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="space-y-3 border-l-2 border-[var(--via-navy-20)] pl-3"
      role="group"
      aria-labelledby={`voz-${job.id}`}
      data-testid="remake-escolher-voz"
    >
      <div className="space-y-1">
        <p id={`voz-${job.id}`} className="text-sm font-medium text-[var(--via-text-primary)]">
          Sua voz não foi clonada. Como seguir?
        </p>
        <p className="text-sm text-[var(--via-text-muted)]">{reason}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <ChoiceChip selected={pick === "female"} onClick={() => setPick("female")}>
          Voz feminina da marca
        </ChoiceChip>
        <ChoiceChip selected={pick === "male"} onClick={() => setPick("male")}>
          Voz masculina da marca
        </ChoiceChip>
        <ChoiceChip selected={pick === "brand"} onClick={() => setPick("brand")}>
          Outra voz
        </ChoiceChip>
      </div>
      {pick === "brand" ? (
        <VoiceSelect
          value={brandPick}
          onChange={(next) => setBrandPick(next)}
          ariaLabel="Outra voz"
          placeholder="Escolha uma voz de Marca › Vozes"
          className="max-w-sm"
        />
      ) : null}
      {choice ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          A fala sai pela {provider}, cobrada na sua conta; o resto do vídeo segue como estava.
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={() => void apply()} disabled={!choice || busy}>
          {busy ? <Spinner /> : null}
          {busy ? "Retomando…" : "Seguir com esta voz"}
        </Button>
        <a
          href="https://elevenlabs.io/app/subscription"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-sm text-[var(--via-accent)] underline-offset-4 hover:underline"
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          Ver planos da ElevenLabs
        </a>
      </div>
      <p className="text-sm text-[var(--via-text-muted)]">
        Mudou o plano? Clique em “Retomar produção” para tentar o clone de novo.
      </p>
    </div>
  );
}
