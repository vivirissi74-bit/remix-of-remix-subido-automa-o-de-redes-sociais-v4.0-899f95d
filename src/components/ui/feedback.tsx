import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Retorno de ação no lugar onde ela aconteceu (heurística 1 de Nielsen:
// visibilidade do estado do sistema). O botão vira "✓ Salvo" por um instante,
// o item que mudou de estado acende uma vez, o que falhou balança. As
// animações moram em styles.css (.ce-check, .ce-glow, .ce-shake); os hooks
// que ligam e desligam cada uma, em hooks/use-feedback.ts.
// ---------------------------------------------------------------------------

/** Check que se desenha. Herda a cor do texto. */
export function SuccessCheck({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={cn("ce-check ce-check-pop size-4 shrink-0", className)}
    >
      <path
        d="M3.5 8.5l3 3 6-7"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Conteúdo de botão que confirma a ação: enquanto `done`, troca o rótulo por
 * check + `doneLabel`. Use dentro do `Button` compartilhado.
 */
export function FeedbackLabel({
  done,
  doneLabel,
  children,
}: {
  done: boolean;
  doneLabel: string;
  children: ReactNode;
}) {
  if (!done) return <>{children}</>;
  return (
    <span className="inline-flex items-center gap-1.5" role="status">
      <SuccessCheck />
      {doneLabel}
    </span>
  );
}

/** Glifo "AI" de public/brand/simbolo-ai.svg, o mesmo do Spinner. */
const GLIFO_AI =
  "M153 0L202.5 0L202.5 247L171.5 247L171.5 28.3L36.5 247L0 247ZM235.5 0L267.5 0L267.5 247L235.5 247Z";

/**
 * Efeito de conclusão de qualquer processo, com a marca (regra do AGENTS.md:
 * terminou, tem efeito). Nasceu como o "Tudo certo" de conectar uma integração: o símbolo AI da
 * SUBIDO no centro, o anel do carregamento se fecha em verde e um selo de check
 * salta no canto (pedido do Samuel, 11/11/2026). É o Spinner "terminando". O
 * modal mostra isto por um instante e fecha sozinho. As animações moram em
 * styles.css (.ce-ok-burst); com movimento reduzido, aparece parado.
 * `compacto`: o mesmo efeito numa linha (símbolo menor, texto ao lado), para
 * faixas estreitas como a revisão no Criar.
 */
export function SuccessBurst({
  title,
  detail,
  compacto = false,
}: {
  title: string;
  detail?: string;
  compacto?: boolean;
}) {
  if (compacto) {
    return (
      <div className="flex items-start gap-3" role="status">
        <SimboloDeConclusao className="size-9 shrink-0" />
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-medium text-[var(--via-text-primary)]">{title}</p>
          {detail ? <p className="text-sm text-[var(--via-text-muted)]">{detail}</p> : null}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-3 py-6 text-center" role="status">
      <SimboloDeConclusao className="size-16" />
      <p className="text-base font-medium text-[var(--via-text-primary)]">{title}</p>
      {detail ? <p className="text-sm text-[var(--via-text-muted)]">{detail}</p> : null}
    </div>
  );
}

/** O símbolo AI da SUBIDO com o anel fechando e o selo de check (o desenho do SuccessBurst). */
function SimboloDeConclusao({ className }: { className: string }) {
  return (
    <span className="ce-ok-burst" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none" className={className}>
        <circle cx="12" cy="12" r="10.25" className="ce-ok-burst-track" strokeWidth="1.5" />
        <circle
          cx="12"
          cy="12"
          r="10.25"
          className="ce-ok-burst-ring"
          strokeWidth="1.5"
          strokeLinecap="round"
          transform="rotate(-90 12 12)"
        />
        <path
          d={GLIFO_AI}
          className="ce-ok-burst-glyph"
          transform="translate(7.1 7.45) scale(0.0366)"
        />
        <g className="ce-ok-burst-badge">
          <circle cx="19" cy="19" r="4.6" />
          <path
            d="M16.9 19.1l1.5 1.5 2.8-3.1"
            strokeWidth="1.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </span>
  );
}

/** O "Tudo certo" de uma integração conectada. */
export function ConnectedCelebration({ name }: { name: string }) {
  return <SuccessBurst title="Tudo certo" detail={`${name} conectado.`} />;
}
