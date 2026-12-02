import { Clapperboard } from "lucide-react";
import { Fragment } from "react";

import { ChannelIcon } from "@/components/criar/channel-tiles";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { FORMAT_LABELS, STATIC_FORMATS, formatosEmOrdem } from "@/components/criar/formats";
import type { ChannelType } from "@/hooks/use-channels";

// ---------------------------------------------------------------------------
// Porta de entrada do criador: UMA linha de formatos, nas palavras de quem
// posta. Um chip por formato estático (Reel e vídeo moram em /videos/novo).
// Chip de canal marca/desmarca o canal da peça (mesma seleção dos ladrilhos);
// nenhum marcado = "o sistema escolhe".
// F3 (docs/multi-marcas.md 6.3, C1): todo formato se escolhe, para todos, ligado ou
// não. "Ligado" é só onde o sistema escolhe sozinho quando nada é marcado.
// ---------------------------------------------------------------------------

export function FormatChips({
  selected,
  onToggle,
  video,
  daConta = [],
  rede = null,
}: {
  selected: ReadonlySet<ChannelType>;
  onToggle: (type: ChannelType) => void;
  /** F5: formatos que as contas conectadas publicam (vêm primeiro, com "Você publica aqui"). */
  daConta?: readonly ChannelType[];
  /** Rede da conta escolhida: o formato que sai nela (o carrossel no LinkedIn) leva o ícone dela. */
  rede?: string | null;
  /**
   * Chip "Vídeo" no fim da linha: só onde o vídeo acontece ali mesmo (o passo
   * Criar do onboarding). No Criar da plataforma o vídeo mora em Vídeos.
   */
  video?: { selected: boolean; onClick: () => void };
}) {
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="Formatos">
      {daConta.length ? <li className="via-eyebrow mr-1">Você publica aqui</li> : null}
      {formatosEmOrdem(daConta).map((type, index) => {
        const separa =
          daConta.length > 0 && index === daConta.filter((t) => STATIC_FORMATS.includes(t)).length;
        return (
          <Fragment key={type}>
            {separa ? (
              <li className="via-eyebrow ml-2 mr-1 border-l border-[var(--via-border)] pl-3">
                Outros
              </li>
            ) : null}
            <li>
              <ChoiceChip
                selected={selected.has(type)}
                onClick={() => onToggle(type)}
                icon={<ChannelIcon type={type} rede={rede} className="size-3.5" />}
                title={daConta.includes(type) ? "Você publica aqui" : undefined}
                className="px-3 py-1.5 text-sm"
                data-testid={`dashboard-formato-${type}`}
              >
                {FORMAT_LABELS[type]}
                {daConta.includes(type) ? (
                  <span className="sr-only">, você publica aqui</span>
                ) : null}
              </ChoiceChip>
            </li>
          </Fragment>
        );
      })}
      {video ? (
        <li>
          <ChoiceChip
            selected={video.selected}
            onClick={video.onClick}
            icon={<Clapperboard className="size-3.5" aria-hidden="true" />}
            className="px-3 py-1.5 text-sm"
            data-testid="dashboard-formato-video"
          >
            Vídeo
          </ChoiceChip>
        </li>
      ) : null}
    </ul>
  );
}
