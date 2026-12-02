import { Link } from "@tanstack/react-router";
import { ExternalLink, Link2, RefreshCw } from "lucide-react";

import { BrandIcon } from "@/components/brand-icon";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { useConnectAccount } from "@/hooks/use-connect-account";
import {
  REDES_PARA_CONECTAR,
  ZERNIO_PLATFORM_LABELS,
  type ZernioPlatform,
} from "@/hooks/use-zernio";
import { channelBrand } from "@/lib/brands";
import { humanizeError } from "@/lib/humanize-error";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------------------
// Ajustes → Integrações: a chave do Zernio. As contas moram em Contas; a lista
// abaixo (ZernioAccountsList) fica só no passo de redes da configuração inicial.
// Eixo 1 de docs/10-plano-integracoes.md.
// ---------------------------------------------------------------------------

export function ZernioIntegrationSection() {
  const secretStatus = useSecretStatus();
  const keyConfigured = secretStatus.data?.includes("ZERNIO_API_KEY") ?? false;

  return (
    <div className="space-y-6">
      {keyConfigured ? (
        <AccountsPointer />
      ) : secretStatus.isLoading ? null : (
        <EmptyState
          icon={Link2}
          title="Conecte o Zernio para publicar"
          description="Clique em Zernio acima e cole a chave de API. Depois, adicione as contas em Contas."
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// As contas, o que cada uma publica e desconectar moram em Identidade › Contas
// (docs/contas-casos-de-uso.md). Aqui fica só a chave.
// ---------------------------------------------------------------------------

export function AccountsPointer() {
  return (
    <p className="text-sm text-[var(--via-text-muted)]">
      As contas das redes e o que cada uma publica ficam em{" "}
      <Link to="/contas" className="font-medium text-[var(--via-text-primary)] underline">
        Contas
      </Link>
      .
    </p>
  );
}

export interface ZernioAccountsListProps {
  /** Redes oferecidas para conectar. Padrão: as redes do app (Instagram, LinkedIn e TikTok). */
  platforms?: readonly ZernioPlatform[];
  className?: string;
}

/**
 * Botões "Conectar <rede>" + lista aberta das contas já autorizadas no Zernio.
 * Sem container: quem usa decide o entorno (passo de redes da configuração). Só faz sentido com a chave do Zernio salva.
 */
export function ZernioAccountsList({
  platforms = REDES_PARA_CONECTAR,
  className,
}: ZernioAccountsListProps) {
  // o mesmo fluxo da tela Contas: confere a chegada e avisa do limite do plano
  const { connect: handleConnect, connecting, accountsQuery } = useConnectAccount();
  const accounts = accountsQuery.data ?? [];

  return (
    <div className={cn("space-y-4", className)}>
      <div className="flex flex-wrap items-center gap-2">
        {platforms.map((platform) => (
          <Button
            key={platform}
            variant="outline"
            size="sm"
            onClick={() => handleConnect(platform)}
            disabled={connecting}
          >
            {zernioBrand(platform) ? (
              <BrandIcon name={zernioBrand(platform)!} />
            ) : (
              <ExternalLink aria-hidden="true" />
            )}
            {/* com a rede já conectada, o mesmo botão soma mais uma conta dela */}
            {accounts.some((a) => a.platform === platform)
              ? `Adicionar outro ${ZERNIO_PLATFORM_LABELS[platform]}`
              : `Conectar ${ZERNIO_PLATFORM_LABELS[platform]}`}
          </Button>
        ))}
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto"
          onClick={() => void accountsQuery.refetch()}
          disabled={accountsQuery.isFetching}
        >
          <RefreshCw
            className={accountsQuery.isFetching ? "animate-spin" : undefined}
            aria-hidden="true"
          />
          Atualizar
        </Button>
      </div>

      {accountsQuery.isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : accountsQuery.isError ? (
        <p className="text-sm text-[var(--via-text-muted)]">
          Não foi possível listar as contas
          {accountsQuery.error instanceof Error
            ? ` — ${humanizeError(accountsQuery.error.message)}`
            : ""}
          . Clique em Atualizar para tentar de novo.
        </p>
      ) : accounts.length === 0 ? (
        <p className="border-t border-[var(--via-border-soft)] pt-3 text-sm text-[var(--via-text-muted)]">
          Nenhuma conta conectada ainda. Autorize acima a conta onde as peças serão publicadas.
        </p>
      ) : (
        <ul
          className="divide-y divide-[var(--via-border-soft)] border-y border-[var(--via-border-soft)]"
          aria-label="Contas conectadas no Zernio"
        >
          {accounts.map((account) => (
            <li key={account.accountId} className="flex items-center gap-3 py-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-[10px] border border-[var(--via-border-soft)] bg-[var(--via-navy-04)]">
                {zernioBrand(account.platform) ? (
                  <BrandIcon name={zernioBrand(account.platform)!} className="size-4" />
                ) : (
                  <Link2 className="size-4 text-[var(--via-text-muted)]" aria-hidden="true" />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-[var(--via-text-primary)]">
                  {account.name || account.username || account.accountId}
                </span>
                {account.username && account.name !== account.username ? (
                  <span className="block truncate text-xs text-[var(--via-text-muted)]">
                    @{account.username}
                  </span>
                ) : null}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-[var(--via-text-primary)]">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-[var(--via-navy)]" />
                {ZERNIO_PLATFORM_LABELS[account.platform as ZernioPlatform] ?? account.platform}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Plataforma do Zernio → marca ("twitter" é o X). */
function zernioBrand(platform: string) {
  return channelBrand(platform === "twitter" ? "x_" : platform);
}
