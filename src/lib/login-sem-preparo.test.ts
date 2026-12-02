import { beforeEach, describe, expect, it, vi } from "vitest";

const chamadas: string[] = [];
let respostas: Record<string, { data: unknown; error: unknown }[]> = {};

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string) => {
      chamadas.push(nome);
      return respostas[nome]?.shift() ?? { data: null, error: { message: "sem resposta" } };
    },
  },
}));

beforeEach(() => {
  chamadas.length = 0;
  respostas = {};
  vi.resetModules();
});

describe("login: espera o preparo só em instância nova", () => {
  it("já tem admin: não chama preparar_instancia", async () => {
    respostas = { has_any_admin: [{ data: true, error: null }] };
    const { fetchSignupOpen } = await import("./auth");
    expect(await fetchSignupOpen()).toBe(false);
    expect(chamadas).toEqual(["has_any_admin"]);
  });

  it("sem admin: prepara e pergunta de novo (cadastro aberto)", async () => {
    respostas = {
      has_any_admin: [
        { data: false, error: null },
        { data: false, error: null },
      ],
      preparar_instancia: [{ data: "preparada", error: null }],
    };
    const { fetchSignupOpen } = await import("./auth");
    expect(await fetchSignupOpen()).toBe(true);
    expect(chamadas).toEqual(["has_any_admin", "preparar_instancia", "has_any_admin"]);
  });

  it("função sem resposta (remix sem o privilégio): prepara antes de decidir", async () => {
    respostas = {
      has_any_admin: [
        { data: null, error: { message: "permission denied" } },
        { data: false, error: null },
      ],
      preparar_instancia: [{ data: "preparada", error: null }],
    };
    const { fetchSignupOpen } = await import("./auth");
    expect(await fetchSignupOpen()).toBe(true);
    expect(chamadas[1]).toBe("preparar_instancia");
  });
});
