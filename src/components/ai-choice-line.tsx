import { useState, type ReactNode } from "react";

import { BrandIcon } from "@/components/brand-icon";
import {
  DEFAULT_PROVIDER,
  DRIVER_BRAND,
  DRIVER_INTEGRATION,
  DRIVER_SECRET,
  RoleDialog,
  modelShortLabel,
  type ConnectorChoice,
} from "@/components/ai-role-grid";
import {
  avisoDeModeloDesligado,
  useAppSetting,
  useSecretStatus,
  type AiProviders,
  type AiRole,
} from "@/hooks/use-app-settings";
import { useChavesRecusadas } from "@/hooks/use-chaves-recusadas";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { openIntegration } from "@/lib/integration-modal";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// "Qual IA vai fazer isto" à vista ONDE se cria (modal e home), não escondido
// em Ajustes: uma linha com o modelo do texto e o da imagem, cada um clicável.
// O clique abre o mesmo seletor de Ajustes (Lovable/Gemini, Claude, OpenAI,
// Grok) e, se o provedor não tiver chave, o botão "Conectar agora" abre a
// integração por cima — sem sair da criação. A escolha vale para a instância.
// ---------------------------------------------------------------------------

/** O que cada papel faz, dito para quem nunca ouviu "modelo de IA". */
const ROLES: Array<{ role: AiRole; label: string; does: string }> = [
  { role: "generator", label: "Texto", does: "Escreve o texto" },
  { role: "image", label: "Imagem", does: "Cria as imagens" },
];

/** A IA de Texto também planeja e revisa (o padrão desde 12/11/2026, `trocarIa`). */
function fazTudo(p: AiProviders): boolean {
  const g = p.generator ?? DEFAULT_PROVIDER;
  return [p.router, p.judge].every((c) => (c ?? DEFAULT_PROVIDER).driver === g.driver);
}

/**
 * `connector`: quem cria pode escolher o Claude da assinatura, via conector
 * personalizado, para o Texto. Escolhido e disponível, o cartão mostra o Claude
 * e o de Imagem sai (a entrega dele traz as imagens).
 *
 * Desenho de 11/11/2026 (pedido do Samuel): a linha de pílulas "Texto Gemini
 * 2.5 Pro · Imagem Gemini 3 Pro Image" não dizia o que era nem como usar. Agora
 * é um bloco com título, uma frase de explicação e um cartão por papel: o que
 * ele faz, qual IA está escolhida, se já está inclusa e o botão Trocar.
 */
export function AiChoiceLine({
  className,
  connector,
  papeis = ["generator", "image"],
  extra,
}: {
  className?: string;
  connector?: ConnectorChoice & { active: boolean };
  /** Quais papéis mostrar (ex.: só ["generator"] onde nada vira imagem). */
  papeis?: AiRole[];
  /**
   * Cartão a mais na mesma grade, no mesmo desenho (ex.: Vídeos, a imagem dos
   * quadros, que sai do catálogo de vídeo e não da IA de Imagem do Criar).
   */
  extra?: ReactNode;
}) {
  const providers = useAppSetting<AiProviders>("ai_providers");
  const secrets = useSecretStatus();
  const recusadas = useChavesRecusadas();
  const [open, setOpen] = useState<AiRole | null>(null);
  const current = providers.data ?? {};
  // trocar a IA (vale para a instância) é do admin: os outros só leem a escolha
  const { isAdmin, isLoading: adminLoading } = useIsAdmin();
  const canChange = isAdmin && !adminLoading;

  if (providers.isLoading) return null;

  const visible = ROLES.filter(
    ({ role }) => papeis.includes(role) && !(connector?.active && role === "image"),
  );
  const anyMissing = visible.some(({ role }) => {
    const secret = DRIVER_SECRET[(current[role] ?? DEFAULT_PROVIDER).driver];
    const viaClaude = role === "generator" && Boolean(connector?.active);
    return !viaClaude && Boolean(secret) && !secrets.isLoading && !secrets.data?.includes(secret!);
  });
  // chave salva que o provedor recusou (venceu ou não vale), em algum cartão visível
  const anyRecusada = visible.some(({ role }) => {
    const viaClaude = role === "generator" && Boolean(connector?.active);
    const secret = DRIVER_SECRET[(current[role] ?? DEFAULT_PROVIDER).driver];
    return !viaClaude && Boolean(recusadas.carimboDe(secret)) && secrets.data?.includes(secret!);
  });

  return (
    <section
      className={cn("w-full basis-full space-y-2", className)}
      aria-label="IA desta peça"
      data-testid="ai-choice"
    >
      <div>
        <p className="via-eyebrow">IA desta peça</p>
        <p className="text-[0.8125rem] text-[var(--via-text-muted)]">
          {papeis.includes("image") || extra
            ? "É quem escreve e quem ilustra. O padrão já funciona bem; troque só se preferir outra."
            : "É quem escreve. O padrão já funciona bem; troque só se preferir outra."}
        </p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {visible.map(({ role, does }) => {
          const config = current[role] ?? DEFAULT_PROVIDER;
          const secret = DRIVER_SECRET[config.driver];
          const missing = Boolean(secret) && !secrets.isLoading && !secrets.data?.includes(secret!);
          const viaClaude = role === "generator" && Boolean(connector?.active);
          // a chave está salva, mas o provedor a recusa: o cartão diz isso, não "cobrado no provedor"
          const carimbo = viaClaude || missing ? null : recusadas.carimboDe(secret);
          // "Trocar a chave" abre a integração ali mesmo (o seletor de modelo segue em "Trocar")
          const integracaoDaChave = carimbo ? DRIVER_INTEGRATION[config.driver] : undefined;
          const included = !viaClaude && config.driver === "lovable-gateway";
          const desligado = viaClaude ? null : avisoDeModeloDesligado(config);
          const body = (
            <>
              <span className="ce-tile-well !size-9 !rounded-[10px]">
                <BrandIcon
                  name={viaClaude ? "claude" : DRIVER_BRAND[config.driver]}
                  className="size-4"
                />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-[var(--via-text-muted)]">
                  {role === "generator" && !viaClaude && fazTudo(current)
                    ? "Planeja, escreve e revisa"
                    : does}
                </span>
                <span className="block truncate text-sm font-medium text-[var(--via-text-primary)]">
                  {viaClaude ? "Claude · conector personalizado" : modelShortLabel(config, role)}
                </span>
                <span
                  className={cn(
                    "block text-xs",
                    (missing && !viaClaude) || carimbo || desligado
                      ? "text-[var(--via-coral-dark)]"
                      : "text-[var(--via-text-muted)]",
                  )}
                  data-testid={carimbo ? `ai-choice-${role}-chave-recusada` : undefined}
                >
                  {viaClaude
                    ? "Pela sua assinatura do Claude, sem chave de API"
                    : missing
                      ? "Falta conectar a chave"
                      : carimbo
                        ? carimbo.motivo === "chave_expirada"
                          ? "A chave salva expirou: troque a chave para usar"
                          : "A chave salva foi recusada: troque a chave para usar"
                        : desligado
                          ? desligado
                          : included
                            ? "Já incluso, sem chave"
                            : role === "image"
                              ? // a primeira leva de fotos é da IA inclusa: o modelo pago só entra na troca
                                "Pela sua chave, quando você troca uma foto; as primeiras saem pela IA inclusa"
                              : "Pela sua chave, cobrado no provedor"}
                </span>
              </span>
              {canChange ? (
                <span className="shrink-0 text-xs font-medium text-[var(--via-text-primary)] underline-offset-4 group-hover:underline">
                  {missing && !viaClaude ? "Conectar" : carimbo ? "Trocar a chave" : "Trocar"}
                </span>
              ) : null}
            </>
          );
          return canChange ? (
            <button
              key={role}
              type="button"
              onClick={() =>
                integracaoDaChave ? openIntegration(integracaoDaChave) : setOpen(role)
              }
              aria-haspopup="dialog"
              data-testid={`ai-choice-${role}`}
              className="via-tile ce-tile group flex w-full items-center gap-3 rounded-[var(--via-radius-md)] px-3 py-2.5 text-left hover:border-[var(--via-navy-20)] hover:bg-[var(--via-navy-03)] focus-visible:outline-none focus-visible:shadow-[var(--via-shadow-focus)]"
            >
              {body}
            </button>
          ) : (
            <div
              key={role}
              data-testid={`ai-choice-${role}`}
              className="via-tile ce-tile flex w-full items-center gap-3 rounded-[var(--via-radius-md)] px-3 py-2.5 text-left"
            >
              {body}
            </div>
          );
        })}
        {extra}
      </div>
      {!adminLoading && !isAdmin ? (
        <p
          className="text-[0.8125rem] text-[var(--via-text-muted)]"
          data-testid="ai-choice-so-admin"
        >
          {anyRecusada
            ? "A chave salva não vale mais. Um administrador troca a chave em Ajustes › IA."
            : anyMissing
              ? "Um administrador conecta a chave em Ajustes › Integrações ou troca em Ajustes › IA."
              : extra
                ? "Quem escreve, um administrador troca em Ajustes › IA."
                : "Um administrador troca em Ajustes › IA."}
        </p>
      ) : null}
      {open && canChange ? (
        <RoleDialog
          role={open}
          config={current[open] ?? DEFAULT_PROVIDER}
          providers={current}
          onClose={() => setOpen(null)}
          connector={open === "generator" ? connector : undefined}
        />
      ) : null}
    </section>
  );
}
