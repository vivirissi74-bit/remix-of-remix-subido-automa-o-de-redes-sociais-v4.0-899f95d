import { describe, expect, it } from "vitest";

import { abrirAbaEmBranco, levarAbaPara } from "./aba-de-autorizacao";

// T5 (revisão de 23/11): window.open(url, "_blank", "noopener") devolve null pela
// especificação, e a tela dizia sempre que o navegador bloqueou a aba
function abaFalsa() {
  const aba = {
    opener: {} as unknown,
    closed: false,
    document: { title: "", body: { textContent: "" } },
    location: { replace: (url: string) => void (aba.foiPara = url) },
    foiPara: "",
  };
  return aba;
}

describe("aba da autorização", () => {
  it("abre em branco no clique, sem noopener (que devolve null) e sem ligação com esta aba", () => {
    const aba = abaFalsa();
    const pedidos: unknown[][] = [];
    const aberta = abrirAbaEmBranco((...args) => {
      pedidos.push(args);
      return aba as unknown as Window;
    });
    expect(pedidos).toEqual([["about:blank", "_blank"]]);
    expect(aberta).toBe(aba);
    expect(aba.opener).toBeNull();
    expect(aba.document.body.textContent).toBe("Abrindo a autorização…");
    expect(levarAbaPara(aberta, "https://zernio.example/autorizar")).toBe("aberta");
    expect(aba.foiPara).toBe("https://zernio.example/autorizar");
  });

  it("aba bloqueada de verdade ou fechada antes do endereço: a tela oferece o Abrir", () => {
    expect(abrirAbaEmBranco(() => null)).toBeNull();
    expect(levarAbaPara(null, "https://x")).toBe("bloqueada");
    const fechada = { ...abaFalsa(), closed: true };
    expect(levarAbaPara(fechada as unknown as Window, "https://x")).toBe("fechada");
  });
});
