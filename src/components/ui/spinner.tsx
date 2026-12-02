import type { SVGProps } from "react";

import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Carregamento da marca: o símbolo "AI" da SUBIDO parado no centro e um anel que
// gira em volta. Usa a cor do texto (currentColor), então funciona no botão navy,
// no fundo claro e em qualquer tamanho; o tamanho vem da classe (size-3, size-4…),
// e dentro do Button o próprio botão já dimensiona o svg.
// É o único spinner do app (regra "Carregamento e confirmação" no AGENTS.md):
// não use Loader2 nem um spinner feito à mão.
// ---------------------------------------------------------------------------

/** Glifo "AI" de public/brand/simbolo-ai.svg (viewBox 267.5 × 247), centrado no 24 × 24. */
const GLIFO_AI =
  "M153 0L202.5 0L202.5 247L171.5 247L171.5 28.3L36.5 247L0 247ZM235.5 0L267.5 0L267.5 247L235.5 247Z";

export interface SpinnerProps extends Omit<SVGProps<SVGSVGElement>, "children"> {
  /** frase lida por leitor de tela; sem ela o spinner é decorativo (o texto ao lado diz o que acontece) */
  label?: string;
}

export function Spinner({ className, label, ...props }: SpinnerProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-slot="spinner"
      className={cn("size-4 shrink-0", className)}
      {...props}
    >
      <circle
        cx="12"
        cy="12"
        r="10.25"
        stroke="currentColor"
        strokeOpacity="0.18"
        strokeWidth="1.75"
      />
      <g className="subido-spinner-arco">
        <path
          d="M12 1.75a10.25 10.25 0 0 1 10.25 10.25"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
        />
      </g>
      <path d={GLIFO_AI} fill="currentColor" transform="translate(7.1 7.45) scale(0.0366)" />
    </svg>
  );
}
