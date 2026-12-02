import { useEffect, useRef, useState, type ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";

/**
 * Monta o conteúdo só quando a área chega perto da tela (lentidão L5,
 * 21/11/2026): o Início montava todos os módulos de saída, e os de baixo
 * (custos, créditos, ideias, fila, espaço) faziam ~15 pedidos antes de a pessoa
 * rolar. Até lá, um skeleton com a altura aproximada (a página não pula).
 * Depois de montado, fica montado.
 */
export function MontarQuandoVisivel({
  children,
  alturaMin = "15rem",
  margem = "200px",
}: {
  children: ReactNode;
  /** Altura do skeleton enquanto não monta. */
  alturaMin?: string;
  /** Quanto antes da tela começa a montar. */
  margem?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visivel, setVisivel] = useState(false);

  useEffect(() => {
    if (visivel) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisivel(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entradas) => {
        if (entradas.some((e) => e.isIntersecting)) setVisivel(true);
      },
      { rootMargin: margem },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visivel, margem]);

  if (visivel) return <>{children}</>;
  // no formato dos blocos do Início: dois cartões, 2:1 no desktop
  return (
    <div
      ref={ref}
      aria-busy="true"
      className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
    >
      <p role="status" className="sr-only">
        Carregando esta parte do Início…
      </p>
      <Skeleton
        className="w-full rounded-[var(--via-radius-lg)]"
        style={{ minHeight: alturaMin }}
      />
      <Skeleton
        className="hidden w-full rounded-[var(--via-radius-lg)] lg:block"
        style={{ minHeight: alturaMin }}
      />
    </div>
  );
}
