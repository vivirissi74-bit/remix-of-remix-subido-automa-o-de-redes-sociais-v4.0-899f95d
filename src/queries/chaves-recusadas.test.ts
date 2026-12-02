import { describe, expect, it, vi } from "vitest";

const lidas: string[] = [];
const banco: Record<string, unknown> = {
  "chave_recusada:openai": { motivo: "chave_expirada", em: "2026-11-24T12:00:00.000Z" },
  // valor estranho (gravado à mão, versão futura): não vira "Chave recusada"
  "chave_recusada:xai": { motivo: "outra_coisa", em: "2026-11-24T12:00:00.000Z" },
};
vi.mock("@/hooks/use-app-settings", () => ({
  lerAppSetting: (key: string) => {
    lidas.push(key);
    return Promise.resolve(banco[key] ?? null);
  },
}));

const { chavesRecusadasOpcoes, chavesRecusadasKeys } = await import("./chaves-recusadas");

describe("chaves de IA recusadas (app_settings chave_recusada:<provedor>)", () => {
  it("lê os três provedores numa consulta e devolve só os carimbos válidos", async () => {
    const opcoes = chavesRecusadasOpcoes();
    expect(opcoes.queryKey).toEqual(chavesRecusadasKeys.todas());
    const dados = await (opcoes.queryFn as () => Promise<unknown>)();
    expect(lidas.sort()).toEqual([
      "chave_recusada:anthropic",
      "chave_recusada:openai",
      "chave_recusada:xai",
    ]);
    expect(dados).toEqual({
      openai: { motivo: "chave_expirada", em: "2026-11-24T12:00:00.000Z" },
    });
  });
});
