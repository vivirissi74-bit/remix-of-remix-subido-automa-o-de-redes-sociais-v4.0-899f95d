import { useMemo } from "react";

import type { TweetCardBrand } from "@/components/tweet-card-render";
import type { ContaDaPeca } from "@/lib/conta-da-peca";

/**
 * Nome e @ do slide. App neutro (F2 de docs/plano-multicontas.md, 22/11/2026): sem
 * paleta, fontes, logo nem nome da marca. O nome e o @ são os da conta escolhida
 * para a peça ("Para qual conta?"); sem conta, o slide sai sem nome e sem @.
 */
export function marcaDoSlide(conta: ContaDaPeca | null | undefined): TweetCardBrand {
  return {
    name: conta?.name ?? conta?.username ?? "",
    handle: conta?.username ?? null,
    logoUrl: null,
    palette: {},
    typography: {},
  };
}

/** `marcaDoSlide` memorizado pela conta (mesma referência entre renders). */
export function useTweetCardBrand(conta?: ContaDaPeca | null): TweetCardBrand {
  const id = conta?.accountId ?? "";
  const username = conta?.username ?? null;
  const name = conta?.name ?? null;
  return useMemo(
    () => marcaDoSlide(id ? { accountId: id, username, name } : null),
    [id, username, name],
  );
}
