import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { BrandIcon } from "@/components/brand-icon";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { humanizeModelId } from "@/hooks/use-video-models";
import { modeloDoEnvio, rotuloDasCenas, type EnvioDoModelo } from "@/lib/envios-do-modelo";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// "O que vai para o modelo": o texto exato que cada cena manda ao modelo de
// vídeo (lib/envios-do-modelo.ts lê `artifacts.envios`). Fechado por padrão,
// num disclosure discreto. Recebe só dados: serve ao card do vídeo (todas as
// cenas) e, depois, à linha do tempo (uma cena por vez). Sem envios (vídeo
// antigo ou do Higgsfield), o bloco não aparece.
// ---------------------------------------------------------------------------

export function EnviosDoModelo({
  envios,
  nomeDoModelo,
  className,
}: {
  envios: EnvioDoModelo[];
  /** Nome que a tela já mostra para o modelo; vale só quando ele não tem ficha. */
  nomeDoModelo?: string | null;
  className?: string;
}) {
  const [aberto, setAberto] = useState(false);
  if (!envios.length) return null;
  return (
    <Collapsible
      open={aberto}
      onOpenChange={setAberto}
      className={cn("space-y-2", className)}
      data-testid="envios-do-modelo"
    >
      <div className="space-y-0.5">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-ml-2 text-[var(--via-text-primary)]"
            data-testid="envios-do-modelo-abrir"
          >
            O que vai para o modelo
            <ChevronDown
              aria-hidden="true"
              className={cn("transition-transform duration-200", aberto && "rotate-180")}
            />
          </Button>
        </CollapsibleTrigger>
        <p className="text-sm text-[var(--via-text-muted)]">
          É o texto que o modelo de vídeo recebe para cada cena, em inglês. A narração não entra
          nele.
        </p>
      </div>
      <CollapsibleContent>
        <ol className="divide-y divide-[var(--via-border-soft)]">
          {envios.map((envio) => (
            <EnvioDaCena key={envio.shot} envio={envio} nomeDoModelo={nomeDoModelo} />
          ))}
        </ol>
      </CollapsibleContent>
    </Collapsible>
  );
}

function EnvioDaCena({
  envio,
  nomeDoModelo,
}: {
  envio: EnvioDoModelo;
  nomeDoModelo?: string | null;
}) {
  const { nome, provedor } = modeloDoEnvio(envio.modelo);
  // com ficha, o nome da ficha (o mesmo da orientação sob o campo); sem ficha, o da tela
  const rotulo = nome ?? (nomeDoModelo?.trim() || humanizeModelId(envio.modelo));
  return (
    <li className="space-y-2 py-3 first:pt-1" data-testid="envio-da-cena">
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-[var(--via-text-muted)]">
        <span className="font-medium text-[var(--via-text-primary)]">
          {rotuloDasCenas(envio.membros)}
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <BrandIcon name={provedor} className="size-4" />
          {rotulo}
        </span>
        <span aria-hidden="true">·</span>
        <span>{envio.segundos} s</span>
      </p>
      {envio.alterada ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          Esta cena foi alterada depois. O texto abaixo é o da primeira geração.
        </p>
      ) : null}
      <p
        lang="en"
        className="select-text whitespace-pre-wrap break-words border-l-2 border-[var(--via-border-soft)] pl-3 text-sm leading-relaxed text-[var(--via-text-body)]"
      >
        {envio.prompt}
      </p>
      {envio.avisos.map((aviso, i) => (
        <p key={i} className="text-sm text-[var(--via-text-muted)]">
          {aviso}
        </p>
      ))}
    </li>
  );
}
