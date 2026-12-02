import { describe, expect, it } from "vitest";

import {
  numeroDoPasso,
  passoAnterior,
  passoDoFluxo,
  proximoPasso,
  SETUP_FLOW_STEPS,
} from "@/components/setup/setup-steps";
import { appLiberado, DEFAULT_ONBOARDING, onboardingLiberado } from "@/hooks/use-onboarding";

// App neutro (F4, 22/11/2026): o fluxo é Conexões → Criar → Publicar. Os números
// gravados em `setup_step` (1, 4, 5) não mudam; 2 e 3 (a leitura da marca) são pulados.

describe("fluxo de configuração sem a leitura da marca", () => {
  it("tem 3 passos, com os números gravados de sempre", () => {
    expect(SETUP_FLOW_STEPS.map((p) => p.step)).toEqual([1, 4, 5]);
    expect(SETUP_FLOW_STEPS.map((p) => p.label)).toEqual(["Conexões", "Criar", "Publicar"]);
  });

  it("quem parou nos passos da marca vai ao Criar", () => {
    expect(passoDoFluxo(2)).toBe(4);
    expect(passoDoFluxo(3)).toBe(4);
    expect(passoDoFluxo(1)).toBe(1);
    expect(passoDoFluxo(5)).toBe(5);
  });

  it("anda e volta pulando os passos que saíram", () => {
    expect(proximoPasso(1)).toBe(4);
    expect(proximoPasso(4)).toBe(5);
    expect(proximoPasso(5)).toBe(5);
    expect(passoAnterior(4)).toBe(1);
    expect(passoAnterior(5)).toBe(4);
    expect(passoAnterior(1)).toBe(1);
  });

  it("a tela numera pela posição", () => {
    expect([1, 4, 5].map((s) => numeroDoPasso(s as 1 | 4 | 5))).toEqual([1, 2, 3]);
  });
});

describe("liberação do app pelo onboarding", () => {
  it("instância nova vai ao fluxo; concluída, antiga ou no meio do manual entra", () => {
    expect(onboardingLiberado(DEFAULT_ONBOARDING)).toBe(false);
    expect(onboardingLiberado({ ...DEFAULT_ONBOARDING, completed: true })).toBe(true);
    expect(onboardingLiberado({ ...DEFAULT_ONBOARDING, minimum_viable: true })).toBe(true);
    expect(onboardingLiberado({ ...DEFAULT_ONBOARDING, current_step: 5 })).toBe(true);
    expect(onboardingLiberado({ ...DEFAULT_ONBOARDING, completed_steps: [1, 2] })).toBe(true);
    // o ponteiro do fluxo novo sozinho não libera: fechar o fluxo grava `completed`
    expect(onboardingLiberado({ ...DEFAULT_ONBOARDING, setup_step: 4 })).toBe(false);
  });

  it("o app abre para quem passou das Conexões; o fluxo segue retomável", () => {
    // os links do fluxo (vídeo, a peça na Biblioteca) levam ao app: a guarda deixa entrar
    expect(appLiberado({ ...DEFAULT_ONBOARDING, setup_step: 4 })).toBe(true);
    expect(appLiberado({ ...DEFAULT_ONBOARDING, setup_step: 5 })).toBe(true);
    expect(appLiberado({ ...DEFAULT_ONBOARDING, setup_step: 1 })).toBe(false);
    expect(appLiberado(DEFAULT_ONBOARDING)).toBe(false);
  });
});
