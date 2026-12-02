import { useEffect, useRef } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useSecretStatus } from "@/hooks/use-app-settings";
import { redeAtiva } from "@/hooks/use-channels";
import { useZernioAccounts, type ZernioAccount } from "@/hooks/use-zernio";
import { contaDe, type ContaDaPeca } from "@/lib/conta-da-peca";
import { formatosDaRede } from "@/lib/formatos-das-contas";

// ---------------------------------------------------------------------------
// "Para qual conta?" do Criar (F2 de docs/plano-multicontas.md, 22/11/2026).
// Opcional: a conta escolhida dá o @ e o nome do slide; "Nenhuma" faz a peça sair
// sem @. A última conta usada já vem marcada (só neste navegador). Sem contas
// conectadas no Zernio, o seletor não aparece. A conta para publicar se escolhe de
// novo ao publicar.
// ---------------------------------------------------------------------------

const NENHUMA = "__nenhuma__";
const ULTIMA_CONTA_KEY = "criar:ultima-conta";

const REDE: Record<string, string> = {
  instagram: "Instagram",
  linkedin: "LinkedIn",
  tiktok: "TikTok",
};

function lerUltima(): string | null {
  try {
    return window.localStorage.getItem(ULTIMA_CONTA_KEY);
  } catch {
    return null;
  }
}

function gravarUltima(id: string | null) {
  try {
    if (id) window.localStorage.setItem(ULTIMA_CONTA_KEY, id);
    else window.localStorage.removeItem(ULTIMA_CONTA_KEY);
  } catch {
    // sem armazenamento (aba privada): só não lembra a última
  }
}

function rotulo(account: ZernioAccount): string {
  const rede = REDE[account.platform] ?? account.platform;
  const quem = account.username ? `@${account.username.replace(/^@+/, "")}` : account.name;
  return `${quem} · ${rede}`;
}

export function ContaPicker({
  value,
  onChange,
}: {
  value: ContaDaPeca | null;
  onChange: (next: ContaDaPeca | null) => void;
}) {
  const secrets = useSecretStatus();
  const zernioKey = secrets.data?.includes("ZERNIO_API_KEY") ?? false;
  const accounts = useZernioAccounts(zernioKey);
  // conta de rede fora do app (X, Threads, Facebook: saíram em 23/11/2026) não recebe peça
  // nova; o TikTok só recebe vídeo (de Vídeos): só redes com formato de peça entram aqui
  const lista = (accounts.data ?? []).filter(
    (account) =>
      account.status !== "over_limit" &&
      redeAtiva(account.platform) &&
      formatosDaRede(account.platform).length > 0,
  );

  // a última conta usada volta marcada, uma vez, quando a lista chega
  const aplicou = useRef(false);
  useEffect(() => {
    if (aplicou.current || !accounts.isSuccess) return;
    aplicou.current = true;
    if (value) return;
    const ultima = lerUltima();
    const achada = ultima ? lista.find((account) => account.accountId === ultima) : undefined;
    if (achada) onChange(contaDe(achada));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts.isSuccess]);

  // a conta escolhida saiu do Zernio no meio da sessão: o seletor e o pedido voltam a "Nenhuma"
  const sumiu = Boolean(
    value && accounts.isSuccess && !lista.some((a) => a.accountId === value.accountId),
  );
  useEffect(() => {
    if (sumiu) onChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sumiu]);

  if (secrets.isLoading || (zernioKey && accounts.isLoading)) {
    return (
      <div className="mt-3 flex items-center gap-2" aria-busy="true">
        <span className="via-eyebrow">Para qual conta?</span>
        <Skeleton className="h-9 w-48 rounded-md" />
      </div>
    );
  }
  if (!zernioKey || lista.length === 0) return null;

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2" data-testid="criar-conta">
      <label htmlFor="criar-conta-select" className="via-eyebrow mr-1">
        Para qual conta?
      </label>
      <Select
        value={value?.accountId ?? NENHUMA}
        onValueChange={(id) => {
          const achada = lista.find((account) => account.accountId === id);
          const proxima = achada ? contaDe(achada) : null;
          gravarUltima(proxima?.accountId ?? null);
          onChange(proxima);
        }}
      >
        <SelectTrigger
          id="criar-conta-select"
          className="h-9 w-full max-w-sm"
          data-testid="criar-conta-select"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-80">
          <SelectItem value={NENHUMA}>Nenhuma: a peça sai sem nome e sem @</SelectItem>
          <SelectSeparator />
          {lista.map((account) => (
            <SelectItem key={account.accountId} value={account.accountId}>
              <span className="block max-w-[18rem] truncate">{rotulo(account)}</span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
