import { describe, expect, it } from "vitest";

import { marcarNaoSalvo, naoSalvoAgora } from "./unsaved";

describe("alteração não salva", () => {
  it("sem nada pendente, não há o que perguntar", () => {
    expect(naoSalvoAgora()).toBeNull();
  });

  it("marca, informa e desmarca", () => {
    const desmarcar = marcarNaoSalvo("da Persona");
    expect(naoSalvoAgora()).toBe("da Persona");
    desmarcar();
    expect(naoSalvoAgora()).toBeNull();
  });

  it("duas telas: desmarcar uma não apaga a outra", () => {
    const a = marcarNaoSalvo("da Persona");
    const b = marcarNaoSalvo("das Regras da marca");
    expect(naoSalvoAgora()).toBe("das Regras da marca");
    b();
    expect(naoSalvoAgora()).toBe("da Persona");
    a();
  });
});
