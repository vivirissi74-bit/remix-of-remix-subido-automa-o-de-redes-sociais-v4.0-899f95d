import { describe, expect, it } from "vitest";

import { caracteres, contadorDeCaracteres, numeroPtBr } from "@/lib/contador-de-caracteres";

describe("contador de caracteres", () => {
  it("escreve os números como na tela", () => {
    expect(numeroPtBr(2168)).toBe("2.168");
    expect(numeroPtBr(600)).toBe("600");
    expect(contadorDeCaracteres("a".repeat(1240), 2168).rotulo).toBe("1.240 de 2.168");
  });

  it("conta o texto que vai, sem espaço nas pontas", () => {
    expect(caracteres("  oi  ")).toBe(2);
    expect(contadorDeCaracteres("   ", 6000)).toMatchObject({ n: 0, rotulo: "0 de 6.000" });
  });

  it("no campo que corta no limite, conta o texto cru, como o maxLength", () => {
    expect(contadorDeCaracteres("  oi  ", 6000, { cru: true })).toMatchObject({
      n: 6,
      rotulo: "6 de 6.000",
    });
  });

  it("ganha peso a partir de 90% e mostra o que passou, sem cortar", () => {
    expect(contadorDeCaracteres("a".repeat(1950), 2168)).toMatchObject({
      perto: false,
      passou: false,
    });
    expect(contadorDeCaracteres("a".repeat(1952), 2168)).toMatchObject({
      perto: true,
      passou: false,
    });
    expect(contadorDeCaracteres("a".repeat(2310), 2168)).toMatchObject({
      rotulo: "2.310 de 2.168",
      perto: true,
      passou: true,
    });
  });
});
