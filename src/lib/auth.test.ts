import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  isInstancePrepared,
  isInstancePreparing,
  safeRedirectPath,
  skipsOnboardingGuard,
} from "@/lib/auth";

describe("guard do onboarding", () => {
  it("a autorização do Claude abre mesmo sem a marca configurada", () => {
    expect(skipsOnboardingGuard("/autorizar-claude")).toBe(true);
    expect(skipsOnboardingGuard("/autorizar-claude/")).toBe(true);
    // a página da janela anônima (Lote 67): logada, só admin, mas fora do onboarding
    expect(skipsOnboardingGuard("/conectar-claude")).toBe(true);
  });

  it("nenhuma outra tela escapa do onboarding", () => {
    for (const path of ["/", "/config", "/criar", "/autorizar-claude/outra", "/autorizar", ""]) {
      expect(skipsOnboardingGuard(path)).toBe(false);
    }
  });
});

describe("destino depois do login", () => {
  it("só aceita caminho interno", () => {
    expect(safeRedirectPath("/config?aba=integracoes")).toBe("/config?aba=integracoes");
    // o erro do /authorize passa pelo login sem perder o código
    expect(safeRedirectPath("/conectar-claude?erro=cliente")).toBe("/conectar-claude?erro=cliente");
    expect(safeRedirectPath("https://fora.com")).toBe("/");
    expect(safeRedirectPath("//fora.com")).toBe("/");
    expect(safeRedirectPath(undefined)).toBe("/");
  });
});

describe("preparo da instância", () => {
  it("só pronta e preparada contam como feito", () => {
    expect(isInstancePrepared("pronta")).toBe(true);
    expect(isInstancePrepared("preparada")).toBe(true);
    for (const result of [null, "sem_permissao", "incompleta: canais", "preparando", ""]) {
      expect(isInstancePrepared(result)).toBe(false);
    }
    expect(isInstancePreparing("preparando")).toBe(true);
    expect(isInstancePreparing("pronta")).toBe(false);
  });
});
