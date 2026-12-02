import { describe, expect, it } from "vitest";

import { horaInicialDoEnvio, precisaGravarData } from "@/lib/agendar-envio";
import { horaDoAgendamento, paraCampoDeHora } from "@/lib/publicar-video";

const agora = new Date(2026, 10, 20, 17, 0, 0).getTime();

describe("horaInicialDoEnvio", () => {
  // o defeito de 20/11: sem data na peça (onboarding, ou data não salva), o
  // Agendar envio não abria; agora abre com amanhã às 9h, que já é válido
  it("sem data na peça, sugere amanhã às 9h e o horário já passa na conferência", () => {
    const campo = horaInicialDoEnvio(null, agora);
    expect(campo).toBe(paraCampoDeHora(new Date(2026, 10, 21, 9, 0, 0).getTime()));
    expect("iso" in horaDoAgendamento(campo, agora)).toBe(true);
  });

  it("usa a data já marcada na peça quando ela ainda dá para agendar", () => {
    const marcada = new Date(2026, 10, 25, 14, 30).toISOString();
    expect(horaInicialDoEnvio(marcada, agora)).toBe(
      paraCampoDeHora(new Date(2026, 10, 25, 14, 30).getTime()),
    );
  });

  it("data marcada que já passou (ou está a menos de 10 min) volta para a sugestão", () => {
    const passada = new Date(2026, 10, 19, 10, 0).toISOString();
    const emCimaDaHora = new Date(agora + 5 * 60_000).toISOString();
    const sugestao = paraCampoDeHora(new Date(2026, 10, 21, 9, 0, 0).getTime());
    expect(horaInicialDoEnvio(passada, agora)).toBe(sugestao);
    expect(horaInicialDoEnvio(emCimaDaHora, agora)).toBe(sugestao);
  });

  it("data inválida na peça volta para a sugestão", () => {
    expect(horaInicialDoEnvio("não é data", agora)).toBe(
      paraCampoDeHora(new Date(2026, 10, 21, 9, 0, 0).getTime()),
    );
  });
});

describe("bloqueio de horário no Agendar envio", () => {
  it("recusa horário no passado e a menos de 10 minutos", () => {
    expect(horaDoAgendamento(paraCampoDeHora(agora - 60_000), agora)).toEqual({
      erro: "Escolha um horário a pelo menos 10 minutos de agora.",
    });
    expect("erro" in horaDoAgendamento(paraCampoDeHora(agora + 5 * 60_000), agora)).toBe(true);
  });

  it("campo vazio pede o dia e a hora", () => {
    expect(horaDoAgendamento("", agora)).toEqual({ erro: "Escolha o dia e a hora." });
  });
});

describe("precisaGravarData", () => {
  const iso = new Date(2026, 10, 25, 14, 30).toISOString();

  it("peça sem data: grava antes de agendar", () => {
    expect(precisaGravarData(null, iso)).toBe(true);
  });

  it("mesma data ao minuto: não grava de novo", () => {
    const comSegundos = new Date(2026, 10, 25, 14, 30, 42).toISOString();
    expect(precisaGravarData(comSegundos, iso)).toBe(false);
  });

  it("data diferente: grava a nova", () => {
    expect(precisaGravarData(new Date(2026, 10, 25, 15, 0).toISOString(), iso)).toBe(true);
  });
});
