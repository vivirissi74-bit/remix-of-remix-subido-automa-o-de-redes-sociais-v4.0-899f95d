import { describe, expect, it } from "vitest";

import { marcaDoSlide } from "@/hooks/use-tweet-card-brand";
import { contaDaPeca, contaDe, lerConta } from "@/lib/conta-da-peca";

// F2 (app neutro): o nome e o @ do slide vêm da conta escolhida; sem conta, nada.

describe("conta da peça", () => {
  it("lê a conta gravada na peça e ignora o que não serve", () => {
    expect(
      contaDaPeca({
        adapted_content: { conta: { accountId: "a1", username: "@loja", name: "Loja" } },
      }),
    ).toEqual({
      accountId: "a1",
      username: "loja",
      name: "Loja",
    });
    expect(contaDaPeca({ adapted_content: {} })).toBeNull();
    expect(contaDaPeca(null)).toBeNull();
    expect(lerConta({ accountId: "", username: "x" })).toBeNull();
    expect(contaDe({ accountId: "a2", username: "@b", name: "" })).toEqual({
      accountId: "a2",
      username: "b",
      name: null,
    });
  });

  it("o slide sem conta sai sem nome, sem @ e sem identidade de marca", () => {
    expect(marcaDoSlide(null)).toEqual({
      name: "",
      handle: null,
      logoUrl: null,
      palette: {},
      typography: {},
    });
    expect(marcaDoSlide({ accountId: "a1", username: "loja", name: "Loja" })).toMatchObject({
      name: "Loja",
      handle: "loja",
      logoUrl: null,
    });
  });
});
