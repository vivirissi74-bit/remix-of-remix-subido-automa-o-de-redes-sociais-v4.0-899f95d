import { describe, expect, it } from "vitest";

import { preferidaPendente } from "./prefer-pending";

describe("preferidaPendente", () => {
  it("sem peça preferida, nada a esperar", () => {
    expect(preferidaPendente([{ id: "a" }], [])).toBe(false);
  });
  it("peça desta geração ainda fora da lista: espera", () => {
    expect(preferidaPendente([{ id: "velha" }], ["nova"])).toBe(true);
    expect(preferidaPendente(undefined, ["nova"])).toBe(true);
  });
  it("basta uma das peças preferidas chegar", () => {
    expect(preferidaPendente([{ id: "velha" }, { id: "nova" }], ["nova", "outra"])).toBe(false);
  });
});
