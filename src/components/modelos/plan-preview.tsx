import {
  isFilledShape,
  slotBlend,
  tidyPlan,
  type PlanSlide,
} from "../../../supabase/functions/_shared/reference-plan";
import { limitePorLargura } from "../../../supabase/functions/_shared/reference-fit";
import { PlanGraphics } from "@/components/modelos/plan-graphics";
import { useSignedUrl } from "@/hooks/use-storage";
import { aspectOf } from "@/lib/aspect";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// A planta de um slide do modelo: cada bloco na posição e no tamanho medidos,
// com o papel e (em bloco de texto) quantas letras cabem. É um diagrama, não a
// peça: mostra o que foi guardado da forma do original. Posição em % do slide,
// direto da planta validada (reference-plan.ts): nada daqui é CSS livre.
// ---------------------------------------------------------------------------

const ROLE_LABEL: Record<string, string> = {
  manchete: "Manchete",
  texto: "Texto",
  numero: "Número",
  rotulo: "Rótulo",
  botao: "Botão",
  foto: "Foto",
  grafico: "Gráfico",
  assinatura: "Assinatura",
  forma: "Forma",
  ornamento: "Ornamento",
  imagem: "Imagem",
};

/** A imagem que a pessoa pôs no lugar de imagem (bucket `renders`), inteira na caixa. */
function SlotImage({ path }: { path: string }) {
  const url = useSignedUrl("renders", path).data;
  return url ? (
    <img src={url} alt="" className="absolute inset-0 size-full object-contain" />
  ) : null;
}

export function PlanPreview({
  slide: raw,
  ratio,
  labels = true,
  className,
}: {
  slide: PlanSlide;
  ratio?: string;
  /** rótulos dos blocos; desligue nas miniaturas */
  labels?: boolean;
  className?: string;
}) {
  // modelos antigos: sublinhado solto vira estilo do texto, como na peça
  const slide = tidyPlan(raw);
  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-[var(--via-radius-md,8px)] border border-[var(--via-border-soft)]",
        className,
      )}
      // container: o raio dos blocos é medido em % da largura do slide (cqw)
      style={{
        aspectRatio: aspectOf(ratio),
        backgroundColor: slide.fundo,
        containerType: "inline-size",
      }}
      role="img"
      aria-label={`Planta do slide: ${slide.blocos.map((b) => ROLE_LABEL[b.papel] ?? b.papel).join(", ")}`}
    >
      {/* forma preenchida fica atrás dos blocos, como na peça */}
      <PlanGraphics
        graphics={(slide.grafismos ?? []).filter(isFilledShape)}
        ratio={ratioOf(ratio)}
      />
      {slide.blocos.map((block) => {
        const filled = block.papel === "foto" || block.papel === "grafico";
        // lugar de imagem da marca: a imagem escolhida ou, vazio, a caixa tracejada
        const slot = block.papel === "imagem";
        const slotPath = slot ? block.imagem?.path : undefined;
        // o número que a peça usa: no bloco de uma linha, o que cabe na largura
        const limite = limitePorLargura(block, slide) ?? block.max_caracteres;
        return (
          <div
            key={block.id}
            className={cn(
              "absolute flex items-center justify-center overflow-hidden border border-dashed text-center",
              filled || (slot && !slotPath && labels)
                ? "border-[var(--via-navy-30,rgba(10,31,59,.3))]"
                : "border-transparent",
            )}
            style={{
              left: `${block.x}%`,
              top: `${block.y}%`,
              width: `${block.l}%`,
              height: `${block.a}%`,
              backgroundColor: filled
                ? "rgba(127,127,127,.28)"
                : slot
                  ? undefined
                  : (block.fundo ?? undefined),
              borderRadius: block.raio ? `${block.raio}cqw` : undefined,
              // ilustração da IA em fundo branco ou preto puro: misturada ao
              // fundo do slide, o quadrado dela some (igual à peça)
              mixBlendMode:
                slotPath && block.imagem?.mescla && slotBlend(slide.fundo) === block.imagem.mescla
                  ? block.imagem.mescla
                  : undefined,
              // o texto do bloco aparece como barra na cor medida da letra
              boxShadow:
                !filled && !slot && block.cor ? `inset 0 0 0 1px ${block.cor}55` : undefined,
            }}
          >
            {slotPath ? (
              <SlotImage path={slotPath} />
            ) : slot && !labels ? null : block.papel === "ornamento" && block.glifo ? (
              // o símbolo não é palavra do original: aparece como na peça
              <span
                className="font-bold leading-none"
                style={{ color: block.cor, fontSize: `${block.tamanho ?? 8}cqw` }}
              >
                {block.glifo}
              </span>
            ) : labels ? (
              <span
                className="rounded-full bg-[var(--via-navy,#0a1f3b)] px-1.5 py-0.5 text-[0.6875rem] font-medium uppercase tracking-[0.06em] text-white"
                title={block.estilo}
              >
                {ROLE_LABEL[block.papel] ?? block.papel}
                {limite ? ` · ${limite}` : ""}
              </span>
            ) : !filled && block.cor ? (
              <span
                className="block h-[18%] min-h-[2px] w-[70%] rounded-full"
                style={{ backgroundColor: block.cor }}
              />
            ) : null}
          </div>
        );
      })}
      <PlanGraphics
        graphics={(slide.grafismos ?? []).filter((g) => !isFilledShape(g))}
        ratio={ratioOf(ratio)}
      />
    </div>
  );
}

/** "4:5" → 1,25 (altura ÷ largura). */
function ratioOf(ratio: string | undefined): number {
  const match = ratio?.match(/^([\d.]+):([\d.]+)$/);
  const value = match ? Number(match[2]) / Number(match[1]) : 1.25;
  return Number.isFinite(value) && value > 0 ? value : 1.25;
}
