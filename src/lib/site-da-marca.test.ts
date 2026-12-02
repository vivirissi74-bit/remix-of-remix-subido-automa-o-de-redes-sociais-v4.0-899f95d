import { describe, expect, it } from "vitest";

import { siteNormalizado } from "./site-da-marca";

describe("siteNormalizado", () => {
  it("aceita com e sem protocolo e tira a barra final", () => {
    expect(siteNormalizado("suamarca.com.br")).toBe("https://suamarca.com.br");
    expect(siteNormalizado(" https://petz.com.br/ ")).toBe("https://petz.com.br");
    expect(siteNormalizado("http://loja.com/sobre")).toBe("http://loja.com/sobre");
  });
  it("recusa vazio e endereço sem domínio", () => {
    expect(siteNormalizado("")).toBeNull();
    expect(siteNormalizado("minhamarca")).toBeNull();
    expect(siteNormalizado("https://")).toBeNull();
  });
});
