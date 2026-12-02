import { describe, expect, it } from "vitest";

import {
  CONECTOR_SEM_ENDERECO,
  enderecoAnunciado,
  enderecoDaInstancia,
  enderecoDoConector,
  enderecoParaTela,
  refDaInstancia,
} from "./endereco-da-instancia";

const ANTIGO = "https://rpsyfmvwdmzykggcwnoc.supabase.co";
const NOVO = "https://c--1fb6f13c-prod.lovable.cloud";

describe("endereço da instância para quem é de fora", () => {
  it("remix novo (lovable.cloud) com id: o endereço é o supabase.co do ref", () => {
    const env = { VITE_SUPABASE_URL: NOVO, VITE_SUPABASE_PROJECT_ID: "ubwesesnnsxnpzeeaswo" };
    expect(refDaInstancia(env)).toBe("ubwesesnnsxnpzeeaswo");
    expect(enderecoDaInstancia(env)).toBe("https://ubwesesnnsxnpzeeaswo.supabase.co");
  });

  it("remix novo (lovable.cloud) sem id: null, nunca o rótulo c--…-prod", () => {
    expect(refDaInstancia({ VITE_SUPABASE_URL: NOVO })).toBeNull();
    expect(
      enderecoDaInstancia({ VITE_SUPABASE_URL: NOVO, VITE_SUPABASE_PROJECT_ID: "" }),
    ).toBeNull();
  });

  it("instância antiga (supabase.co) com id: o mesmo endereço de sempre", () => {
    const env = { VITE_SUPABASE_URL: ANTIGO, VITE_SUPABASE_PROJECT_ID: "rpsyfmvwdmzykggcwnoc" };
    expect(refDaInstancia(env)).toBe("rpsyfmvwdmzykggcwnoc");
    expect(enderecoDaInstancia(env)).toBe(ANTIGO);
  });

  it("instância antiga (supabase.co) sem id: o ref sai do host", () => {
    expect(refDaInstancia({ VITE_SUPABASE_URL: `${ANTIGO}/` })).toBe("rpsyfmvwdmzykggcwnoc");
    expect(enderecoDaInstancia({ VITE_SUPABASE_URL: ANTIGO })).toBe(ANTIGO);
  });

  it("host supabase.co vence um id diferente: o app fala com o projeto do host", () => {
    expect(
      refDaInstancia({ VITE_SUPABASE_URL: ANTIGO, VITE_SUPABASE_PROJECT_ID: "outroref" }),
    ).toBe("rpsyfmvwdmzykggcwnoc");
  });

  it("id com espaço é aparado; id fora do formato não vale", () => {
    expect(refDaInstancia({ VITE_SUPABASE_PROJECT_ID: "  abc123  " })).toBe("abc123");
    expect(refDaInstancia({ VITE_SUPABASE_PROJECT_ID: "a b/c", VITE_SUPABASE_URL: ANTIGO })).toBe(
      "rpsyfmvwdmzykggcwnoc",
    );
    expect(
      refDaInstancia({ VITE_SUPABASE_PROJECT_ID: "a b/c", VITE_SUPABASE_URL: NOVO }),
    ).toBeNull();
  });

  it("sem nada, ou com endereço inválido ou parecido: null", () => {
    expect(refDaInstancia({})).toBeNull();
    expect(
      enderecoDaInstancia({ VITE_SUPABASE_URL: null, VITE_SUPABASE_PROJECT_ID: null }),
    ).toBeNull();
    expect(refDaInstancia({ VITE_SUPABASE_URL: "não é endereço" })).toBeNull();
    expect(refDaInstancia({ VITE_SUPABASE_URL: "https://abc.supabase.co.exemplo.com" })).toBeNull();
    expect(refDaInstancia({ VITE_SUPABASE_URL: "https://a.b.supabase.co" })).toBeNull();
  });

  it("endereço do conector: supabase.co do ref nos dois formatos; sem ref, null (a tela avisa)", () => {
    expect(
      enderecoDoConector({
        VITE_SUPABASE_URL: NOVO,
        VITE_SUPABASE_PROJECT_ID: "ubwesesnnsxnpzeeaswo",
      }),
    ).toBe("https://ubwesesnnsxnpzeeaswo.supabase.co/functions/v1/mcp-server");
    expect(enderecoDoConector({ VITE_SUPABASE_URL: ANTIGO })).toBe(
      `${ANTIGO}/functions/v1/mcp-server`,
    );
    // nunca o lovable.cloud, que o Claude recusa no login
    expect(enderecoDoConector({ VITE_SUPABASE_URL: NOVO })).toBeNull();
    expect(enderecoDoConector({})).toBeNull();
    expect(CONECTOR_SEM_ENDERECO).toMatch(/Fale com quem instalou o app\.$/);
  });

  it("endereço anunciado pelo servidor: o resource do protected-resource, como o Claude recebe", () => {
    // resposta real do mcp-server do TESTE 1 em 18/11 (pedida pelo lovable.cloud)
    const doTeste1 = {
      resource: "https://ubwesesnnsxnpzeeaswo.supabase.co/functions/v1/mcp-server",
      authorization_servers: ["https://ubwesesnnsxnpzeeaswo.supabase.co/functions/v1/mcp-server"],
      bearer_methods_supported: ["header"],
    };
    expect(enderecoAnunciado(doTeste1)).toBe(
      "https://ubwesesnnsxnpzeeaswo.supabase.co/functions/v1/mcp-server",
    );
    // se o servidor um dia se anunciar por outro domínio, a tela segue o servidor
    expect(
      enderecoAnunciado({ resource: "https://c--abc-prod.lovable.cloud/functions/v1/mcp-server/" }),
    ).toBe("https://c--abc-prod.lovable.cloud/functions/v1/mcp-server");
  });

  it("endereço anunciado fora do esperado: null (a tela usa a reserva calculada)", () => {
    expect(enderecoAnunciado(null)).toBeNull();
    expect(enderecoAnunciado("texto")).toBeNull();
    expect(enderecoAnunciado({})).toBeNull();
    expect(enderecoAnunciado({ resource: 42 })).toBeNull();
    expect(enderecoAnunciado({ resource: "não é endereço" })).toBeNull();
    expect(
      enderecoAnunciado({ resource: "http://abc.supabase.co/functions/v1/mcp-server" }),
    ).toBeNull();
    expect(
      enderecoAnunciado({ resource: "https://abc.supabase.co/functions/v1/outra" }),
    ).toBeNull();
    expect(
      enderecoAnunciado({ resource: "https://abc.supabase.co/functions/v1/mcp-server?x=1" }),
    ).toBeNull();
    expect(
      enderecoAnunciado({ resource: "https://u:p@abc.supabase.co/functions/v1/mcp-server" }),
    ).toBeNull();
  });

  it("endereço da tela: o anunciado vence; erro ou formato estranho, a reserva; conferindo, nada", () => {
    const anunciado = "https://ubwesesnnsxnpzeeaswo.supabase.co/functions/v1/mcp-server";
    const calculado = "https://outro.supabase.co/functions/v1/mcp-server";
    expect(enderecoParaTela({ isPending: true }, calculado)).toEqual({
      endereco: null,
      conferindo: true,
    });
    expect(enderecoParaTela({ isPending: false, data: anunciado }, calculado)).toEqual({
      endereco: anunciado,
      conferindo: false,
    });
    // servidor respondeu fora do formato (null) ou falhou (sem data): a reserva
    expect(enderecoParaTela({ isPending: false, data: null }, calculado).endereco).toBe(calculado);
    expect(enderecoParaTela({ isPending: false }, calculado).endereco).toBe(calculado);
    // sem reserva: null, e a tela mostra o aviso
    expect(enderecoParaTela({ isPending: false }, null)).toEqual({
      endereco: null,
      conferindo: false,
    });
  });
});
