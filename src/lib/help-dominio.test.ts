import { describe, expect, it } from "vitest";

import {
  comDominio,
  dominioDe,
  DUVIDAS,
  FRASE_DO_ACESSO_A_REDE,
  ONDE_FICA_O_ACESSO_A_REDE,
} from "@/lib/help";

describe("endereço a liberar no acesso à rede do Claude", () => {
  it("dominioDe tira o host do endereço do Supabase; sem endereço válido, null", () => {
    expect(dominioDe("https://abc123.supabase.co")).toBe("abc123.supabase.co");
    expect(dominioDe("https://abc123.supabase.co/functions/v1/mcp-server")).toBe(
      "abc123.supabase.co",
    );
    expect(dominioDe(undefined)).toBeNull();
    expect(dominioDe("")).toBeNull();
    expect(dominioDe("não é endereço")).toBeNull();
  });

  it("a dúvida da Ajuda sai com o domínio da instância, nunca com a marca crua", () => {
    const duvida = DUVIDAS.find((d) => d.resposta.includes(FRASE_DO_ACESSO_A_REDE));
    expect(duvida).toBeDefined();
    const texto = comDominio(duvida!.resposta, "https://abc123.supabase.co");
    expect(texto).toContain(
      `${FRASE_DO_ACESSO_A_REDE} abc123.supabase.co, ${ONDE_FICA_O_ACESSO_A_REDE}.`,
    );
    expect(texto).not.toContain("{");
    expect(comDominio(duvida!.resposta, undefined)).toContain("o endereço da sua instância");
  });
});
