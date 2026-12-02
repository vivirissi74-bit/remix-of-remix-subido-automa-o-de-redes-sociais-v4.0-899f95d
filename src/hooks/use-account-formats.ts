import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef } from "react";

import { useAppSetting, useSecretStatus } from "@/hooks/use-app-settings";
import type { ChannelType } from "@/hooks/use-channels";
import { supabase } from "@/integrations/supabase/client";
import { esquecerRetrato } from "@/hooks/use-app-settings";
import type { Json } from "@/integrations/supabase/types";
import { toast } from "@/lib/toast";
import {
  CHANNEL_TYPES,
  canalOculto,
  formatoSaiNaRede,
  type ChannelType as Format,
} from "@/hooks/use-channels";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { useZernioAccounts } from "@/hooks/use-zernio";
import { formatosDoPadrao } from "@/lib/formatos-das-contas";
import { carryOverFormats, defaultFormats, type AccountRef } from "@/lib/zernio-analytics";

// ---------------------------------------------------------------------------
// O que cada conta publica: app_settings.zernio_account_formats =
// { [accountId]: { formats: ChannelType[] } }. Publicar oferece a conta que
// aceita o formato; com mais de uma, a pessoa escolhe.
// ---------------------------------------------------------------------------

export type AccountFormats = Record<string, { formats?: ChannelType[] }>;
const KEY = "zernio_account_formats";

export function useAccountFormats(enabled = true) {
  return useAppSetting<AccountFormats>(KEY, enabled);
}

/** Marca ou desmarca um formato; salva no clique. */
export function useToggleAccountFormat() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ accountId, type }: { accountId: string; type: ChannelType }) => {
      // Relê do BANCO antes de escrever: a escrita é da chave inteira e dois
      // cliques seguidos montavam o segundo a partir do estado anterior.
      const { data: fresh, error: readError } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", KEY)
        .maybeSingle();
      if (readError) throw new Error(readError.message);
      const current = (fresh?.value ?? {}) as AccountFormats;
      const now = current[accountId]?.formats ?? [];
      const next = now.includes(type) ? now.filter((t) => t !== type) : [...now, type];
      const value = { ...current, [accountId]: { formats: next } };
      esquecerRetrato(); // a abertura não serve mais o valor de antes (L5)
      const { data, error } = await supabase
        .from("app_settings")
        .update({ value: value as unknown as Json })
        .eq("key", KEY)
        .select("key");
      if (error) throw new Error(error.message);
      if (!data?.length) {
        throw new Error("Só um administrador muda o que cada conta publica.");
      }
      return value;
    },
    onSuccess: (value) => queryClient.setQueryData(["app-settings", KEY], value),
    onError: (error: Error) =>
      toast.error("Não foi possível salvar", { description: error.message }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["app-settings", KEY] }),
  });
}

/** Agendamentos ainda por sair nesta conta (a confirmação de desconectar diz quantos). */
export function useScheduledCount(accountId: string | null) {
  return useQuery({
    queryKey: ["published-posts", "scheduled-count", accountId],
    enabled: Boolean(accountId),
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from("published_posts")
        .select("id", { count: "exact", head: true })
        .eq("account_id", accountId as string)
        .in("status", ["scheduled", "pending"]);
      if (error) throw new Error(error.message);
      return count ?? 0;
    },
  });
}

/**
 * Conta reautorizada (outro id, mesmo @) herda o que a antiga publicava (A8).
 * Os @ dos ids antigos vêm das leituras gravadas (account_metrics_daily). Roda
 * uma vez por visita e só para admin: é ele quem pode gravar os formatos.
 */
// a herança tenta uma vez por sessão (também é chamada no publicar, F6b): sem isso cada
// abertura de peça com id órfão no mapa relia account_metrics_daily
let herancaTentada = false;

export function useCarryOverFormats(accounts: AccountRef[] | undefined, isAdmin: boolean) {
  const queryClient = useQueryClient();
  const formats = useAccountFormats();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || herancaTentada || !isAdmin || !accounts?.length || !formats.data) return;
    const connected = new Set(accounts.map((a) => a.accountId));
    const orphans = Object.keys(formats.data).filter((id) => !connected.has(id));
    const needing = accounts.some((a) => !(formats.data?.[a.accountId]?.formats ?? []).length);
    if (!orphans.length || !needing) return;
    done.current = true;
    herancaTentada = true;
    void (async () => {
      const { data: rows } = await supabase
        .from("account_metrics_daily")
        .select("account_id, platform, username")
        .in("account_id", orphans)
        .not("username", "is", null)
        .limit(200);
      const old = (rows ?? []).map((r) => ({
        accountId: r.account_id as string,
        platform: (r.platform as string | null) ?? null,
        username: (r.username as string | null) ?? null,
      }));
      const carry = carryOverFormats(formats.data ?? {}, accounts, old);
      if (!Object.keys(carry).length) return;
      const { data: fresh } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", KEY)
        .maybeSingle();
      const value = { ...((fresh?.value ?? {}) as AccountFormats), ...carry };
      esquecerRetrato(); // a abertura não serve mais o valor de antes (L5)
      const { error } = await supabase
        .from("app_settings")
        .update({ value: value as unknown as Json })
        .eq("key", KEY);
      if (!error) queryClient.setQueryData(["app-settings", KEY], value);
    })();
  }, [accounts, formats.data, isAdmin, queryClient]);
}

/**
 * Formatos que a rede da conta comporta (o que a conta nova já nasce publicando): no
 * Instagram, post, carrossel, Reel e stories; no LinkedIn, post e carrossel (que sai lá
 * como documento PDF). Rede que saiu do app (X, Threads, Facebook) não tem nenhum.
 */
export const formatsOfPlatform = (platform: string): Format[] =>
  CHANNEL_TYPES.filter((type) => !canalOculto(type) && formatoSaiNaRede(type, platform));

/**
 * Conta recém-conectada já publica os formatos da rede dela, sem a pessoa ter
 * de abrir Contas e marcar um por um (defeito do teste de 11/11/2026: a peça
 * aprovada dizia "Nenhuma conta publica este formato"). Só grava para conta sem
 * chave no mapa; quando há id antigo a herdar, a herança (acima) vem primeiro.
 * Só admin grava.
 */
export function useDefaultAccountFormats(accounts: AccountRef[] | undefined, enabled = true) {
  const queryClient = useQueryClient();
  const { isAdmin } = useIsAdmin();
  // desligado (Desempenho): nem lê os formatos; sem o dado, o efeito abaixo não grava
  const formats = useAccountFormats(enabled);
  const tried = useRef<string>("");
  useEffect(() => {
    // `enabled` aqui também: o dado pode estar no cache de outra tela
    if (!enabled || !isAdmin || !accounts?.length || !formats.data) return;
    const connected = new Set(accounts.map((a) => a.accountId));
    if (Object.keys(formats.data).some((id) => !connected.has(id))) return;
    const add = defaultFormats(formats.data, accounts, formatsOfPlatform);
    const ids = Object.keys(add).sort().join(",");
    if (!ids || tried.current === ids) return;
    tried.current = ids;
    void (async () => {
      const { data: fresh } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", KEY)
        .maybeSingle();
      const current = (fresh?.value ?? {}) as AccountFormats;
      const value = { ...defaultFormats(current, accounts, formatsOfPlatform), ...current };
      esquecerRetrato(); // a abertura não serve mais o valor de antes (L5)
      const { data, error } = await supabase
        .from("app_settings")
        .upsert({ key: KEY, value: value as unknown as Json }, { onConflict: "key" })
        .select("key");
      if (!error && data?.length) queryClient.setQueryData(["app-settings", KEY], value);
    })();
  }, [accounts, enabled, formats.data, isAdmin, queryClient]);
}

/**
 * Os formatos das contas que publicam (F5): o padrão do Criar quando nada é marcado e
 * o que aparece primeiro, com "Você publica aqui". Sem chave do Zernio ou sem conta,
 * lista vazia (o servidor faz um carrossel). Mesmas consultas da tela Contas.
 *
 * Com a conta escolhida em "Para qual conta?" (F2), valem só os formatos dela: com uma
 * conta do LinkedIn, o post e o carrossel. `rede` é a rede dessa conta (null sem conta).
 */
export function useFormatosDasContas(conta?: { accountId: string } | null): {
  formatos: ChannelType[];
  rede: string | null;
  isLoading: boolean;
} {
  const secrets = useSecretStatus();
  const zernioKey = secrets.data?.includes("ZERNIO_API_KEY") ?? false;
  const accounts = useZernioAccounts(zernioKey);
  const mapa = useAccountFormats();
  const escolhida = conta
    ? ((accounts.data ?? []).find((a) => a.accountId === conta.accountId) ?? null)
    : null;
  const formatos = useMemo(
    () =>
      zernioKey
        ? formatosDoPadrao(escolhida ? [escolhida] : (accounts.data ?? []), mapa.data ?? {})
        : [],
    [zernioKey, escolhida, accounts.data, mapa.data],
  );
  return {
    formatos,
    rede: escolhida?.platform ?? null,
    isLoading: secrets.isLoading || (zernioKey && (accounts.isLoading || mapa.isLoading)),
  };
}
