import { describe, expect, it } from "vitest";

import { brandFormMissing, brandFormToInput, type BrandFormValues } from "./brand-form";

const form = (over: Partial<BrandFormValues>): BrandFormValues => ({
  site: "",
  instagram: "",
  captionsRaw: "",
  noInstagram: false,
  noSite: false,
  ...over,
});

// Regra do Samuel (11/11/2026): basta um dos dois para ler a marca.
describe("o que falta para ler a marca", () => {
  it("só o site ou só o Instagram já libera", () => {
    expect(brandFormMissing(form({ site: "minhamarca.com.br" }))).toBeNull();
    expect(brandFormMissing(form({ instagram: "@minhamarca" }))).toBeNull();
    expect(
      brandFormMissing(form({ site: "minhamarca.com.br", instagram: "minhamarca" })),
    ).toBeNull();
  });

  it("os dois vazios: pede um dos dois", () => {
    expect(brandFormMissing(form({}))).toBe("Informe o site ou o @ do Instagram.");
    expect(brandFormMissing(form({ instagram: "@" }))).toBe("Informe o site ou o @ do Instagram.");
  });

  it("site mal digitado só trava quando é a única fonte", () => {
    expect(brandFormMissing(form({ site: "minhamarca" }))).toBe("Confira o endereço do site.");
    expect(brandFormMissing(form({ site: "minhamarca", instagram: "@minhamarca" }))).toBeNull();
  });

  it("campo vazio vai vazio para o servidor", () => {
    expect(brandFormToInput(form({ instagram: " @minhamarca " }))).toMatchObject({
      site: "",
      instagram: "@minhamarca",
    });
  });
});
