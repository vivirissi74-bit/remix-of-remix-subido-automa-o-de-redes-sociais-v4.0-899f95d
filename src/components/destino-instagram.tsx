import { ExternalLink } from "lucide-react";

import { ChoiceChip } from "@/components/ui/choice-chip";
import { Spinner } from "@/components/ui/spinner";
import {
  DESTINOS_NA_TELA,
  avisoDoDestino,
  linhasDosDestinos,
  rotuloDoDestino,
  type DestinoInstagram,
  type EstadoDoDestino,
  type TipoDoEnvio,
} from "@/lib/destino-instagram";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Onde sai no Instagram (30/11/2026): a escolha Feed · Story · Feed e Story (no vídeo,
// Reel · Story · Reel e Story) logo acima do Publicar/Agendar, e o estado de cada
// destino depois do envio. O mesmo componente na peça (publish-block) e nos vídeos.
// Só aparece em conta do Instagram; LinkedIn e TikTok não têm Story.
// ---------------------------------------------------------------------------

export function EscolhaDoDestino({
  valor,
  onChange,
  tipo,
  quadros,
  disabled = false,
  id = "destino-instagram",
}: {
  valor: DestinoInstagram;
  onChange: (destino: DestinoInstagram) => void;
  tipo: TipoDoEnvio;
  /** quantas mídias viram story (os slides do carrossel; 1 no post e no vídeo) */
  quadros: number;
  disabled?: boolean;
  id?: string;
}) {
  const aviso = avisoDoDestino(valor, quadros);
  return (
    <div className="space-y-1.5" data-testid="escolher-destino-instagram">
      <p id={`${id}-rotulo`} className="text-sm font-medium text-[var(--via-text-primary)]">
        Onde sai no Instagram
      </p>
      <div
        role="group"
        aria-labelledby={`${id}-rotulo`}
        aria-describedby={aviso ? `${id}-aviso` : undefined}
        className="flex flex-wrap gap-1.5"
      >
        {DESTINOS_NA_TELA.map((destino) => (
          <ChoiceChip
            key={destino}
            selected={valor === destino}
            disabled={disabled}
            onClick={() => onChange(destino)}
            className="text-[13px]"
            data-testid={`destino-${destino}`}
          >
            {rotuloDoDestino(destino, tipo)}
          </ChoiceChip>
        ))}
      </div>
      {aviso ? (
        <p id={`${id}-aviso`} className="text-[13px] text-[var(--via-text-muted)]" role="status">
          {aviso}
        </p>
      ) : null}
    </div>
  );
}

/**
 * O estado de cada destino (Feed/Reel e stories), um sem esconder o outro. Nada com um
 * destino só: o estado de sempre já diz tudo.
 */
export function DestinosDoEnvio({
  destinos,
  tipo,
}: {
  destinos: readonly EstadoDoDestino[] | null | undefined;
  tipo: TipoDoEnvio;
}) {
  const linhas = linhasDosDestinos(destinos ?? [], tipo);
  if (!linhas.length) return null;
  return (
    <ul className="space-y-1.5" aria-label="Onde saiu no Instagram" data-testid="destinos-do-envio">
      {linhas.map((linha) => (
        <li
          key={linha.chave}
          className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--via-text-body)]"
          aria-busy={linha.estado === "esperando" || undefined}
          data-testid={`destino-estado-${linha.chave}`}
        >
          {linha.estado === "esperando" ? (
            <Spinner className="size-3.5 text-[var(--via-navy)]" />
          ) : null}
          <span className="font-medium text-[var(--via-text-primary)]">{linha.rotulo}</span>
          <span
            role={linha.estado === "esperando" ? "status" : undefined}
            className={cn(
              "break-words",
              (linha.estado === "falhou" || linha.estado === "em parte") &&
                "text-[var(--via-coral-dark)]",
            )}
          >
            {linha.frase}
          </span>
          {linha.url ? (
            <a
              href={linha.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
            >
              Ver <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
