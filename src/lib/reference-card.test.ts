import { describe, expect, it } from "vitest";

import { failureSummary } from "./reference-card";

const base = { platform: "instagram", slide_paths: [] as string[], error: null as string | null };

describe("failureSummary", () => {
  it("separa o motivo do próximo passo que o servidor já escreveu", () => {
    const out = failureSummary(
      {
        ...base,
        error: "Sua conta Treg está sem saldo. Próximo: recarregue no Treg ou envie os prints.",
      },
      false,
      true,
    );
    expect(out.motivo).not.toMatch(/Próximo/);
    expect(out.proximo).toMatch(/^recarregue no Treg/);
  });

  it("sem frase do servidor, diz que a análise não terminou e leva ao Tentar de novo", () => {
    const out = failureSummary(base, false, true);
    expect(out.motivo).toBe("A análise não terminou");
    expect(out.proximo).toContain("Tentar de novo");
  });

  it("leitura parada leva ao Ler de novo", () => {
    const out = failureSummary(base, true, true);
    expect(out.motivo).toBe("A leitura parou no meio");
    expect(out.proximo).toContain("Ler de novo");
  });

  it("prints que não foram guardados levam ao Criar", () => {
    const out = failureSummary({ platform: "upload", slide_paths: [], error: "x" }, false, true);
    expect(out.proximo).toContain("Criar");
  });

  it("quem não pode tentar de novo não recebe um passo que não consegue dar", () => {
    const out = failureSummary(
      { ...base, error: "Post privado. Próximo: clique em Tentar de novo." },
      false,
      false,
    );
    expect(out.proximo).toMatch(/administrador/);
  });

  it("encurta motivo longo", () => {
    const out = failureSummary({ ...base, error: "a".repeat(300) }, false, true);
    expect(out.motivo.length).toBeLessThanOrEqual(90);
    expect(out.motivo.endsWith("…")).toBe(true);
  });
});
