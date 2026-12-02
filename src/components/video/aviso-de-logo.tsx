import { Info } from "lucide-react";

import { AVISO_DE_LOGO, AVISO_DE_LOGO_SO_QUADROS, textoPedeLogo } from "@/lib/texto-pede-logo";

/**
 * Aviso antes de gerar quando o texto pede logo ou marca desenhada na cena: o envio ao
 * modelo leva "não gere logo" (logo gerada pela IA sai errada e marca de terceiro não é
 * nossa para gerar), então a tela diz o que acontece e onde pôr a logo da marca depois.
 * A região fica sempre montada (leitor de tela anuncia quando o texto aparece); vai logo
 * acima do campo da ideia, longe do "Seguir a voz da marca" que o campo desenha embaixo.
 */
export function AvisoDeLogo({ texto, soQuadros = false }: { texto: string; soQuadros?: boolean }) {
  const pede = textoPedeLogo(texto);
  return (
    <div role="status" aria-live="polite" data-testid="aviso-de-logo">
      {pede ? (
        <p className="flex items-start gap-2 text-sm text-[var(--via-text-muted)]">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{soQuadros ? AVISO_DE_LOGO_SO_QUADROS : AVISO_DE_LOGO}</span>
        </p>
      ) : null}
    </div>
  );
}
