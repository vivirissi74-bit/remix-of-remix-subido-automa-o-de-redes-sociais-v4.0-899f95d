import { Link2 } from "lucide-react";
import { PlanPreview } from "@/components/modelos/plan-preview";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useReferenceModels, type ReferenceModel } from "@/hooks/use-reference-models";
import type { PlanSlide } from "../../../supabase/functions/_shared/reference-plan";

// ---------------------------------------------------------------------------
// Seletor "Modelo" do Criar (docs/modelos-de-referencia.md): a pessoa escolhe
// um dos modelos salvos em Biblioteca › Modelos e a peça sai na planta dele.
// O assunto continua sendo o que ela escreve; o modelo decide o layout (quantos
// slides, onde fica cada bloco, quantas letras cabem). Sem modelo, a peça sai
// no editorial da casa, como sempre. É o único ponto de entrada do fluxo.
// ---------------------------------------------------------------------------

/** valor do seletor para "sem modelo" (o Radix não aceita valor vazio) */
const CASA = "__casa__";

export interface ModelChoice {
  /** null = editorial da casa */
  modelId: string | null;
  /** legado: "usar as cores e fontes da marca" saiu (F2, app neutro); vai sempre false */
  brandColors: boolean;
}

export function ModelPicker({
  value,
  onChange,
}: {
  value: ModelChoice;
  onChange: (next: ModelChoice) => void;
}) {
  const models = useReferenceModels();
  const ready = (models.data ?? []).filter((model) => model.status === "ready");
  const chosen = ready.find((model) => model.id === value.modelId) ?? null;

  if (models.isLoading) {
    return (
      <div className="mt-3 flex items-center gap-2" aria-busy="true">
        <span className="via-eyebrow">Modelo</span>
        <Skeleton className="h-6 w-32 rounded-full" />
        <Skeleton className="h-6 w-40 rounded-full" />
      </div>
    );
  }

  return (
    <div className="mt-3 space-y-2" data-testid="criar-modelo">
      {/* lista de botões crescia sem fim com muitos modelos: um seletor só (12/11/2026) */}
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="criar-modelo-select" className="via-eyebrow mr-1">
          Modelo
        </label>
        <Select
          value={chosen?.id ?? CASA}
          onValueChange={(id) =>
            onChange(
              id === CASA
                ? { modelId: null, brandColors: false }
                : { modelId: id, brandColors: value.brandColors },
            )
          }
        >
          <SelectTrigger
            id="criar-modelo-select"
            className="h-9 w-full max-w-sm"
            data-testid="criar-modelo-select"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="max-h-80">
            <SelectItem value={CASA}>Editorial da casa</SelectItem>
            {ready.length ? <SelectSeparator /> : null}
            {ready.map((model) => {
              const count = model.visual_model.slides?.length ?? 0;
              return (
                <SelectItem
                  key={model.id}
                  value={model.id}
                  data-testid={`criar-modelo-${model.id}`}
                >
                  <span className="block max-w-[18rem] truncate">
                    {model.name}
                    {count ? ` · ${count} ${count === 1 ? "slide" : "slides"}` : ""}
                  </span>
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
      </div>

      {!chosen ? (
        <div
          className="flex items-start gap-3 rounded-[var(--via-radius-lg)] border border-dashed border-[var(--via-navy-30)] bg-[var(--via-navy-03)] px-3.5 py-3"
          data-testid="criar-modelo-dica"
        >
          <Link2 className="mt-0.5 size-4 shrink-0 text-[var(--via-navy)]" aria-hidden="true" />
          <div className="space-y-0.5">
            <p className="text-sm font-medium text-[var(--via-text-primary)]">
              Viu um post que você gostou? Cole o link dele no campo do tema.
            </p>
            <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
              O formato do post vira um modelo seu e as próximas peças saem nesse layout. O texto e
              as fotos do post original não entram.
            </p>
          </div>
        </div>
      ) : null}

      {chosen ? <ChosenModel model={chosen} value={value} onChange={onChange} /> : null}
    </div>
  );
}

function ChosenModel({
  model,
  value,
  onChange,
}: {
  model: ReferenceModel;
  value: ModelChoice;
  onChange: (next: ModelChoice) => void;
}) {
  const slides: PlanSlide[] = model.visual_model.slides ?? [];
  const count = slides.length;
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-3 rounded-[var(--via-radius-lg)] border border-[var(--via-navy)] bg-[var(--via-navy-03)] p-3">
      <div className="flex shrink-0 gap-1.5" aria-hidden="true">
        {slides.slice(0, 4).map((slide, index) => (
          <PlanPreview
            key={index}
            slide={slide}
            ratio="4:5"
            labels={false}
            className="w-10 rounded-md"
          />
        ))}
      </div>
      <div className="min-w-[16rem] flex-1 space-y-1">
        <p className="text-sm font-medium text-[var(--via-text-primary)]">
          Carrossel de {count} {count === 1 ? "slide" : "slides"}, no formato de “{model.name}”
        </p>
        <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
          Você escreve o assunto. O modelo define o layout: onde fica cada bloco e quantas letras
          cabem. O texto e as fotos do post original não entram.
        </p>
      </div>
    </div>
  );
}
