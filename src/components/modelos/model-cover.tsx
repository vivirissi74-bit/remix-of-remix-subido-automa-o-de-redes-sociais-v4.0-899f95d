import { useEffect, useState } from "react";

import { PlanPreview } from "@/components/modelos/plan-preview";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { useReferenceSlides, type ReferenceModel } from "@/hooks/use-reference-models";
import { aspectOf } from "@/lib/aspect";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Capa do card em Biblioteca › Modelos (20/11/2026, pedido do Samuel: "mostrar
// o modelo corretamente, o original"). Mostra o 1º slide do post original,
// guardado no app na hora da leitura (renders/reference-models/<id>/); com o
// mouse em cima (ou o foco no card), passa pelos outros slides. É só miniatura
// para a pessoa reconhecer o estilo: nada daqui entra numa peça.
// Sem imagem guardada, a reserva é o desenho da planta (ou a moldura vazia).
// ---------------------------------------------------------------------------

const PASSO_MS = 1100;

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    setReduced(query.matches);
    const onChange = () => setReduced(query.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);
  return reduced;
}

export function ModelCover({
  model,
  cover,
  coverLoading,
  active,
  running,
}: {
  model: ReferenceModel;
  /** link assinado do 1º slide, ou undefined se não há / ainda não chegou */
  cover: string | undefined;
  /** os links das capas ainda estão sendo pedidos */
  coverLoading: boolean;
  /** mouse em cima ou foco no card: mostra os outros slides */
  active: boolean;
  running: boolean;
}) {
  const ratio = aspectOf(model.format.proporcao);
  const total = model.slide_paths.length;
  const reduced = useReducedMotion();
  const passar = active && total > 1 && !reduced;
  // os outros slides só são pedidos quando a pessoa passa o mouse
  const slides = useReferenceSlides(model, passar);
  const [index, setIndex] = useState(0);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());

  useEffect(() => {
    if (!passar || !slides.data) {
      setIndex(0);
      return;
    }
    const timer = window.setInterval(() => setIndex((i) => (i + 1) % total), PASSO_MS);
    return () => window.clearInterval(timer);
  }, [passar, slides.data, total]);

  // no 1º slide fica a própria capa: o link dela já está carregado
  const hovered = passar && index > 0 ? slides.data?.[index] : null;
  // o slide seguinte só aparece depois de carregado: até lá fica o anterior (a capa)
  const src = hovered && loaded.has(hovered) && !broken.has(hovered) ? hovered : cover;
  const usable = src && !broken.has(src) ? src : undefined;
  const fallbackPlan = model.visual_model.slides?.[0];

  if (!usable) {
    // imagem guardada, link a caminho: skeleton no formato do slide
    if (total > 0 && (coverLoading || (cover && !broken.has(cover)))) {
      return <Skeleton className="w-full" style={{ aspectRatio: ratio }} aria-hidden="true" />;
    }
    // reserva: sem imagem guardada (ou a imagem não abriu)
    return fallbackPlan ? (
      <PlanPreview slide={fallbackPlan} ratio={model.format.proporcao} labels={false} />
    ) : (
      <div
        className="flex w-full items-center justify-center rounded-[var(--via-radius-md,8px)] border border-dashed border-[var(--via-border-soft)]"
        style={{ aspectRatio: ratio }}
      >
        {running ? <Spinner className="size-6 text-[var(--via-navy)]" /> : null}
      </div>
    );
  }

  return (
    <div
      className="relative w-full overflow-hidden rounded-[var(--via-radius-md,8px)] border border-[var(--via-border-soft)] bg-[var(--via-navy-03)]"
      style={{ aspectRatio: ratio }}
    >
      {!loaded.has(usable) ? (
        <Skeleton className="absolute inset-0 size-full rounded-none" aria-hidden="true" />
      ) : null}
      <img
        key={usable}
        src={usable}
        alt=""
        draggable={false}
        onLoad={() => setLoaded((prev) => new Set(prev).add(usable))}
        onError={() => setBroken((prev) => new Set(prev).add(usable))}
        className={cn(
          "absolute inset-0 size-full object-cover transition-opacity duration-200 motion-reduce:transition-none",
          loaded.has(usable) ? "opacity-100" : "opacity-0",
        )}
      />
      {/* pré-carrega o próximo slide da passagem, para a troca não piscar */}
      {hovered && !loaded.has(hovered) && !broken.has(hovered) ? (
        <img
          src={hovered}
          alt=""
          aria-hidden="true"
          className="hidden"
          onLoad={() => setLoaded((prev) => new Set(prev).add(hovered))}
          onError={() => setBroken((prev) => new Set(prev).add(hovered))}
        />
      ) : null}
      {passar && slides.data ? (
        <span aria-hidden="true" className="absolute inset-x-0 bottom-2 flex justify-center gap-1">
          {Array.from({ length: total }).map((_, i) => (
            <span
              key={i}
              className={cn(
                "size-1.5 rounded-full bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.25)]",
                i === index ? "opacity-100" : "opacity-50",
              )}
            />
          ))}
        </span>
      ) : null}
    </div>
  );
}
