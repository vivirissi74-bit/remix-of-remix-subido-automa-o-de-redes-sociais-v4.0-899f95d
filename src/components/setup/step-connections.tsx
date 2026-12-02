import { textoEmReal } from "@/lib/custo-em-real";
import { IntegrationGrid } from "@/components/integration-grid";
import { ChoiceChip } from "@/components/ui/choice-chip";
import { McpConnectorCard } from "@/components/mcp-connector";
import { StepMedia } from "@/components/setup/step-media";
import { StepNetworks } from "@/components/setup/step-networks";
import type { NetworksReadiness } from "@/components/setup/use-setup-readiness";

// ---------------------------------------------------------------------------
// Passo 1 · Conexões — tudo o que se conecta, ANTES da marca (pedido do Samuel
// e do Diego, 11/11/2026). Um grupo por vez: a primeira versão punha os quatro
// na mesma página e ficou longa e confusa (teste do Samuel no remix, 11/11).
// "Continuar" anda de grupo em grupo e só depois vai para a marca.
// ---------------------------------------------------------------------------

export const CONNECTION_GROUPS = [
  {
    id: "ia",
    label: "IA",
    title: "Inteligência artificial",
    note: "O Gemini já vem ligado e escreve e ilustra as peças. Os outros são para quem preferir.",
  },
  {
    id: "redes",
    label: "Redes",
    title: "Redes",
    note: "Onde as peças são publicadas e agendadas.",
  },
  {
    id: "leitura",
    label: "Leitura",
    title: "Leitura das redes",
    note: "Lê os posts que você salva como modelo. O custo de cada leitura aparece antes.",
  },
  {
    id: "video",
    label: "Vídeo e voz",
    title: "Vídeo e voz · opcional",
    note: "Só para quem vai gerar vídeos e narração. Dá para ligar depois.",
  },
] as const;

export function StepConnections({
  networks,
  group,
  onGroupChange,
}: {
  networks: NetworksReadiness;
  /** índice do grupo à vista (0 a 3) */
  group: number;
  onGroupChange: (next: number) => void;
}) {
  const current = CONNECTION_GROUPS[group] ?? CONNECTION_GROUPS[0];
  return (
    <div className="space-y-5">
      <div role="group" aria-label="Grupos de conexão" className="flex flex-wrap gap-2">
        {CONNECTION_GROUPS.map((item, index) => (
          <ChoiceChip key={item.id} selected={index === group} onClick={() => onGroupChange(index)}>
            {index + 1} · {item.label}
          </ChoiceChip>
        ))}
      </div>

      <section className="space-y-4" aria-label={current.title}>
        <div>
          <h3 className="text-sm font-medium text-[var(--via-text-primary)]">{current.title}</h3>
          <p className="text-sm text-[var(--via-text-muted)]">{textoEmReal(current.note)}</p>
        </div>
        {current.id === "ia" ? (
          <>
            <IntegrationGrid
              ids={["lovable", "openai", "anthropic"]}
              className="sm:grid-cols-2 lg:grid-cols-3"
            />
            <McpConnectorCard compact />
          </>
        ) : current.id === "redes" ? (
          <StepNetworks readiness={networks} />
        ) : current.id === "leitura" ? (
          <IntegrationGrid ids={["treg"]} className="sm:grid-cols-2 lg:grid-cols-2" />
        ) : (
          <StepMedia />
        )}
      </section>
    </div>
  );
}
