import type { SetupFlowStep } from "@/hooks/use-onboarding";

/**
 * Os passos do fluxo único de configuração, na ordem em que aparecem.
 * App neutro (F4, 22/11/2026): sem leitura da marca, o fluxo é Conexões → Criar →
 * Publicar. Os números (1, 4, 5) são os gravados em `setup_step` e não mudam: os
 * passos 2 (Sua marca) e 3 (Marca pronta) só são pulados. Na tela, o número do
 * passo é a posição na lista (`numeroDoPasso`).
 */
export interface SetupStepMeta {
  step: SetupFlowStep;
  label: string;
  /** Linha de apoio no painel navy do assistente (o resultado do passo). */
  hint: string;
}

export const SETUP_FLOW_STEPS: SetupStepMeta[] = [
  { step: 1, label: "Conexões", hint: "IA, redes e contas" },
  { step: 4, label: "Criar", hint: "A primeira peça" },
  { step: 5, label: "Publicar", hint: "No ar, na sua conta" },
];

/** Passos gravados que saíram do fluxo (a leitura da marca): quem parou neles vai ao Criar. */
export function passoDoFluxo(step: SetupFlowStep): SetupFlowStep {
  return step === 2 || step === 3 ? 4 : step;
}

/** O passo antes deste, pulando os que saíram. */
export function passoAnterior(step: SetupFlowStep): SetupFlowStep {
  const index = SETUP_FLOW_STEPS.findIndex((item) => item.step === step);
  return index > 0 ? SETUP_FLOW_STEPS[index - 1].step : SETUP_FLOW_STEPS[0].step;
}

/** O passo depois deste, pulando os que saíram. */
export function proximoPasso(step: SetupFlowStep): SetupFlowStep {
  const index = SETUP_FLOW_STEPS.findIndex((item) => item.step === passoDoFluxo(step));
  return SETUP_FLOW_STEPS[Math.min(index + 1, SETUP_FLOW_STEPS.length - 1)].step;
}

/** O número que a tela mostra ("Passo 2"): a posição na lista, não o número gravado. */
export function numeroDoPasso(step: SetupFlowStep): number {
  const index = SETUP_FLOW_STEPS.findIndex((item) => item.step === passoDoFluxo(step));
  return index + 1;
}
