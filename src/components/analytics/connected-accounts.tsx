import { Check, ChevronDown } from "lucide-react";
import { useId, useRef, useState } from "react";

import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ZernioAccount } from "@/hooks/use-zernio";
import { cn } from "@/lib/utils";
import {
  formatNumber,
  isOfAccount,
  latestFollowers,
  type FollowerSeries,
} from "@/lib/zernio-analytics";

import { platformLabel } from "./motion";
import { PlatformMark } from "./shared";

/** Acima disso, o seletor ganha busca (a lista já rola). */
const BUSCA_A_PARTIR_DE = 9;

const handleDe = (account: ZernioAccount) =>
  account.username ? `@${account.username.replace(/^@/, "")}` : account.name;

/** Valor do item no cmdk: o que a busca casa (o id só desempata contas de @ igual). */
const valorDe = (account: ZernioAccount) =>
  `${handleDe(account)} ${platformLabel(account.platform)} ${account.accountId}`;

const seguidores = (total: number | null) =>
  total === null ? "—" : `${formatNumber(total)} seguidores`;

// Contas conectadas: ícone da rede + @ + seguidores. Com uma conta, é a legenda
// do que o módulo mede. Com 2+, vira um seletor suspenso (cabe 10 contas ou mais),
// aberto na conta que a tela mostra (por padrão, a primeira da lista). Sem visão
// somada de todas as contas (decisão do Samuel, 23/11/2026).
export function ConnectedAccounts({
  accounts,
  followers,
  selectedId = null,
  onSelect,
}: {
  accounts: ZernioAccount[];
  followers: FollowerSeries[];
  selectedId?: string | null;
  onSelect?: (accountId: string) => void;
}) {
  const [open, setOpen] = useState(false);
  // sem a busca, o foco vai para a lista do cmdk (ela leva o aria-activedescendant;
  // as setas e o Enter sobem até a raiz, que os trata)
  const lista = useRef<HTMLDivElement>(null);
  const rotuloId = useId();
  const gatilhoId = useId();
  if (!accounts.length) return null;

  // a série pode ter ficado com o id da outra autorização da mesma conta
  const totalDe = (account: ZernioAccount) => {
    const series =
      followers.find((s) => s.accountId === account.accountId) ??
      followers.find((s) => isOfAccount(account, s));
    return series ? latestFollowers(series) : null;
  };

  const selectable = Boolean(onSelect) && accounts.length > 1;
  if (!selectable) {
    return (
      <ul className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-label="Contas conectadas">
        {accounts.map((account) => (
          <li key={account.accountId}>
            <span className="flex items-center gap-2.5 text-sm">
              <PlatformMark platform={account.platform} label />
              <span className="font-medium text-[var(--via-text-primary)]">
                {handleDe(account)}
              </span>
              <span className="text-[var(--via-text-muted)] tabular-nums">
                {seguidores(totalDe(account))}
              </span>
            </span>
          </li>
        ))}
      </ul>
    );
  }

  const escolhida = accounts.find((a) => a.accountId === selectedId) ?? accounts[0];

  const choose = (fn: () => void) => {
    fn();
    setOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <span
        id={rotuloId}
        className="text-xs font-medium uppercase tracking-wider text-[var(--via-text-muted)]"
      >
        Conta
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            role="combobox"
            aria-haspopup="listbox"
            id={gatilhoId}
            aria-expanded={open}
            aria-labelledby={`${rotuloId} ${gatilhoId}`}
            data-testid="desempenho-conta"
            className="flex min-w-[16rem] items-center gap-2.5 rounded-[var(--via-radius-md)] border border-[var(--via-border)] bg-[var(--via-surface)] px-3 py-2 text-left text-sm transition-colors duration-[var(--via-dur)] hover:bg-[var(--via-navy-06)] focus-visible:shadow-[var(--via-shadow-focus)] focus-visible:outline-none"
          >
            <PlatformMark platform={escolhida.platform} label />
            <span className="truncate font-medium text-[var(--via-text-primary)]">
              {handleDe(escolhida)}
            </span>
            <span className="text-[var(--via-text-muted)] tabular-nums">
              {seguidores(totalDe(escolhida))}
            </span>
            <ChevronDown
              className="ml-auto size-4 shrink-0 text-[var(--via-text-muted)]"
              aria-hidden="true"
            />
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          className="w-[var(--radix-popover-trigger-width)] min-w-[18rem] p-0"
          onOpenAutoFocus={(event) => {
            if (accounts.length >= BUSCA_A_PARTIR_DE) return; // a busca recebe o foco
            event.preventDefault();
            lista.current?.focus();
          }}
        >
          {/* as setas partem da conta que a tela mostra agora */}
          <Command label="Contas" defaultValue={valorDe(escolhida)}>
            {accounts.length >= BUSCA_A_PARTIR_DE ? (
              <CommandInput placeholder="Buscar conta" />
            ) : null}
            <CommandList ref={lista} className="max-h-80">
              <CommandEmpty>Nenhuma conta com esse nome.</CommandEmpty>
              {accounts.map((account) => {
                const selected = escolhida.accountId === account.accountId;
                return (
                  <CommandItem
                    key={account.accountId}
                    value={valorDe(account)}
                    onSelect={() => choose(() => onSelect?.(account.accountId))}
                    className="gap-2.5 py-2"
                  >
                    <PlatformMark platform={account.platform} label />
                    <span className="truncate font-medium text-[var(--via-text-primary)]">
                      {handleDe(account)}
                    </span>
                    <span className="text-[var(--via-text-muted)] tabular-nums">
                      {seguidores(totalDe(account))}
                    </span>
                    <Check
                      className={cn("ml-auto", selected ? "opacity-100" : "opacity-0")}
                      aria-hidden="true"
                    />
                  </CommandItem>
                );
              })}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
    </div>
  );
}
